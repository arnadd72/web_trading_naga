import type { OrderBookSnapshot, PriceLevel } from "@/core/models/orderbook";
import {
  createOrderFlowResult,
  type OrderFlowResult,
} from "@/core/models/analysis";
import { PriceFraction } from "@/core/engine/price-fraction";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/OrderFlowAnalyzer.kt`. */

const WIB_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const FLOW_WINDOW_MS = 600_000;
const MIN_FLOW_SNAPSHOTS = 4;
const MAX_FLOW_PAIRS = 20;
const MIN_FLOW_VALUE = 25_000_000;
const DEPTH = 5;
const TOP_OF_BOOK_WEIGHT = 0.5;

function dayIndex(timestampMs: number): number {
  return Math.trunc((timestampMs + WIB_OFFSET_MS) / DAY_MS);
}

function levelValue(lot: number, price: number): number {
  return lot * 100 * price;
}

function sumLevelsValue(levels: PriceLevel[], takeCount: number): number {
  let sum = 0;
  const end = Math.min(takeCount, levels.length);
  for (let i = 0; i < end; i++) {
    sum += levelValue(levels[i].lot, levels[i].price);
  }
  return sum;
}

function maxLevelByValue(levels: PriceLevel[]): PriceLevel | null {
  let best: PriceLevel | null = null;
  let bestVal = -1;
  for (const lv of levels) {
    const val = levelValue(lv.lot, lv.price);
    if (val > bestVal) {
      bestVal = val;
      best = lv;
    }
  }
  return best;
}

interface FlowStep {
  buyValue: number;
  sellValue: number;
  buyLot: number;
  sellLot: number;
  confident: boolean;
  strong: boolean;
}

function inferFlow(prev: OrderBookSnapshot, curr: OrderBookSnapshot): FlowStep {
  if (prev.lastPrice <= 0 || curr.lastPrice <= 0) {
    return {
      buyValue: 0,
      sellValue: 0,
      buyLot: 0,
      sellLot: 0,
      confident: false,
      strong: false,
    };
  }

  const prevOffer = new Map<number, number>();
  for (const l of prev.offerLevels) prevOffer.set(l.price, l.lot);
  const currOffer = new Map<number, number>();
  for (const l of curr.offerLevels) currOffer.set(l.price, l.lot);
  const prevBid = new Map<number, number>();
  for (const l of prev.bidLevels) prevBid.set(l.price, l.lot);
  const currBid = new Map<number, number>();
  for (const l of curr.bidLevels) currBid.set(l.price, l.lot);

  const topOfferPrice = prev.offerLevels[0]?.price;
  const topBidPrice = prev.bidLevels[0]?.price;

  let buyValue = 0;
  let sellValue = 0;
  let buyLot = 0;
  let sellLot = 0;
  let any = false;
  let strong = false;

  for (const [price, lotBefore] of prevOffer) {
    const touched = price <= curr.lastPrice;
    const topOfBook = price === topOfferPrice;
    if (!touched && !topOfBook) continue;

    const lotNow = currOffer.get(price) ?? 0;
    if (lotNow >= lotBefore) continue;

    const eaten = lotBefore - lotNow;
    const value = levelValue(eaten, price);
    if (touched) {
      buyLot += eaten;
      buyValue += value;
      strong = true;
    } else {
      buyLot += Math.trunc(eaten * TOP_OF_BOOK_WEIGHT);
      buyValue += Math.trunc(value * TOP_OF_BOOK_WEIGHT);
    }
    any = true;
  }

  for (const [price, lotBefore] of prevBid) {
    const touched = price >= curr.lastPrice;
    const topOfBook = price === topBidPrice;
    if (!touched && !topOfBook) continue;

    const lotNow = currBid.get(price) ?? 0;
    if (lotNow >= lotBefore) continue;

    const eaten = lotBefore - lotNow;
    const value = levelValue(eaten, price);
    if (touched) {
      sellLot += eaten;
      sellValue += value;
      strong = true;
    } else {
      sellLot += Math.trunc(eaten * TOP_OF_BOOK_WEIGHT);
      sellValue += Math.trunc(value * TOP_OF_BOOK_WEIGHT);
    }
    any = true;
  }

  return { buyValue, sellValue, buyLot, sellLot, confident: any, strong };
}

function detectSpoof(
  history: OrderBookSnapshot[],
  wallFloor: number
): { bidSpoofCount: number; offerSpoofCount: number } {
  if (history.length < 4) return { bidSpoofCount: 0, offerSpoofCount: 0 };
  const window = history.slice(-Math.min(14, history.length));
  const last = window[window.length - 1];

  let bidSpoof = 0;
  let offerSpoof = 0;

  for (let i = 0; i < window.length - 2; i++) {
    const snap = window[i];

    const bWall = maxLevelByValue(snap.bidLevels);
    if (bWall && levelValue(bWall.lot, bWall.price) >= wallFloor) {
      const stillThere = last.bidLevels.some(
        (lv) => lv.price === bWall.price && lv.lot >= Math.trunc(bWall.lot / 2)
      );
      let priceTouched = false;
      for (let k = i + 1; k < window.length; k++) {
        if (window[k].lastPrice <= bWall.price) {
          priceTouched = true;
          break;
        }
      }
      if (!stillThere && !priceTouched) bidSpoof++;
    }

    const oWall = maxLevelByValue(snap.offerLevels);
    if (oWall && levelValue(oWall.lot, oWall.price) >= wallFloor) {
      const stillThere = last.offerLevels.some(
        (lv) => lv.price === oWall.price && lv.lot >= Math.trunc(oWall.lot / 2)
      );
      let priceTouched = false;
      for (let k = i + 1; k < window.length; k++) {
        if (window[k].lastPrice >= oWall.price) {
          priceTouched = true;
          break;
        }
      }
      if (!stillThere && !priceTouched) offerSpoof++;
    }
  }

  return { bidSpoofCount: bidSpoof, offerSpoofCount: offerSpoof };
}

function countRefills(history: OrderBookSnapshot[]): number {
  if (history.length < 3) return 0;
  const window = history.slice(-Math.min(12, history.length));
  let refills = 0;

  for (let i = 2; i < window.length; i++) {
    const a = new Map(window[i - 2].bidLevels.map((l) => [l.price, l.lot]));
    const b = new Map(window[i - 1].bidLevels.map((l) => [l.price, l.lot]));
    const c = new Map(window[i].bidLevels.map((l) => [l.price, l.lot]));

    for (const [price, lotA] of a) {
      const lotB = b.get(price);
      const lotC = c.get(price);
      if (lotB === undefined || lotC === undefined) continue;
      if (lotB < lotA * 0.6 && lotC >= lotA * 0.9) refills++;
    }
  }
  return refills;
}

function typicalLevelValue(history: OrderBookSnapshot[]): number {
  const samples = history.slice(-10);
  const values: number[] = [];
  for (const snap of samples) {
    for (const lv of snap.bidLevels.slice(0, DEPTH)) {
      const v = levelValue(lv.lot, lv.price);
      if (v > 0) values.push(v);
    }
    for (const lv of snap.offerLevels.slice(0, DEPTH)) {
      const v = levelValue(lv.lot, lv.price);
      if (v > 0) values.push(v);
    }
  }
  if (values.length === 0) return MIN_FLOW_VALUE;
  values.sort((a, b) => a - b);
  return values[Math.trunc(values.length / 2)];
}

function windowLabel(window: OrderBookSnapshot[]): string {
  if (window.length < 2) return "-";
  const seconds = Math.trunc(
    (window[window.length - 1].timestamp - window[0].timestamp) / 1000
  );
  return seconds < 90 ? `${seconds} dtk` : `${Math.trunc(seconds / 60)} mnt`;
}

function rupiah(value: number): string {
  if (value >= 1_000_000_000) {
    return `Rp ${(value / 1_000_000_000).toFixed(1)} M`;
  }
  if (value >= 1_000_000) {
    return `Rp ${(value / 1_000_000).toFixed(0)} jt`;
  }
  return `Rp ${value}`;
}

function fmtPct(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function fmtRatio(value: number): string {
  return `${value.toFixed(1)}x`;
}

function computeStaticBookMetrics(latest: OrderBookSnapshot) {
  const oneSided =
    latest.bidLevels.length === 0 || latest.offerLevels.length === 0;
  const bidValueTop = sumLevelsValue(latest.bidLevels, DEPTH);
  const offerValueTop = sumLevelsValue(latest.offerLevels, DEPTH);
  const bookTotal = bidValueTop + offerValueTop;
  const imbalance = bookTotal > 0 ? bidValueTop / bookTotal : 0.5;

  const bestBid = latest.bidLevels[0] ?? null;
  const bestOffer = latest.offerLevels[0] ?? null;
  const level1Ratio =
    bestBid && bestOffer && bestOffer.lot > 0
      ? bestBid.lot / bestOffer.lot
      : 0;

  const spreadTicks =
    bestBid && bestOffer && bestOffer.price > bestBid.price
      ? Math.max(
          1,
          Math.trunc(
            (bestOffer.price - bestBid.price) /
              PriceFraction.getTickSize(bestBid.price)
          )
        )
      : 0;

  let microPressure = 0;
  if (bestBid && bestOffer && bestBid.lot + bestOffer.lot > 0) {
    const micro =
      (bestBid.price * bestOffer.lot + bestOffer.price * bestBid.lot) /
      (bestBid.lot + bestOffer.lot);
    const mid = (bestBid.price + bestOffer.price) / 2.0;
    const halfSpread = (bestOffer.price - bestBid.price) / 2.0;
    if (halfSpread > 0) {
      microPressure = Math.max(-1, Math.min(1, (micro - mid) / halfSpread));
    }
  }

  let imbalanceQuality: number;
  if (oneSided) imbalanceQuality = 2;
  else if (imbalance >= 0.7) imbalanceQuality = 6;
  else if (imbalance >= 0.58) imbalanceQuality = 5;
  else if (imbalance >= 0.45) imbalanceQuality = 3;
  else if (imbalance >= 0.35) imbalanceQuality = 1;
  else imbalanceQuality = 0;

  const spreadQuality =
    spreadTicks === 1 ? 3 : spreadTicks === 2 ? 2 : spreadTicks === 3 ? 1 : 0;

  const bidWall = maxLevelByValue(latest.bidLevels);
  const offerWall = maxLevelByValue(latest.offerLevels);
  const bidWallValue = bidWall ? levelValue(bidWall.lot, bidWall.price) : 0;
  const offerWallValue = offerWall
    ? levelValue(offerWall.lot, offerWall.price)
    : 0;

  return {
    oneSided,
    imbalance,
    level1Ratio,
    spreadTicks,
    microPressure,
    imbalanceQuality,
    spreadQuality,
    bidWall,
    offerWall,
    bidWallValue,
    offerWallValue,
  };
}

export const OrderFlowAnalyzer = {
  sessionHistory(history: OrderBookSnapshot[]): OrderBookSnapshot[] {
    const last = history[history.length - 1];
    if (!last) return history;
    const today = dayIndex(last.timestamp);
    return history.filter((s) => dayIndex(s.timestamp) === today);
  },

  analyze(ticker: string, rawHistory: OrderBookSnapshot[]): OrderFlowResult {
    const history = this.sessionHistory(rawHistory);
    if (history.length === 0) return createOrderFlowResult({ ticker });

    const latest = history[history.length - 1];
    const details: string[] = [];
    const bookMetrics = computeStaticBookMetrics(latest);
    const {
      oneSided,
      imbalance,
      level1Ratio,
      spreadTicks,
      microPressure,
      imbalanceQuality,
      spreadQuality,
      bidWall,
      offerWall,
      bidWallValue,
      offerWallValue,
    } = bookMetrics;

    if (history.length < 2) {
      const stabilityScore = Math.max(
        0,
        Math.min(15, 6 + imbalanceQuality + spreadQuality)
      );
      const deltaScore = 12;
      const totalScore = Math.max(0, Math.min(50, deltaScore + stabilityScore));
      const pressureLabel = oneSided
        ? "Antrean satu sisi (ARA/ARB)"
        : imbalance >= 0.62
          ? "Antrean beli lebih tebal"
          : imbalance <= 0.38
            ? "Antrean jual lebih tebal"
            : "Seimbang";

      if (!oneSided) {
        details.push(
          `⚖️ Imbalance ${Math.trunc(imbalance * 100)}% bid (5 level) • spread ${spreadTicks} tick` +
            (level1Ratio > 0 ? ` • level-1 ${fmtRatio(level1Ratio)}` : "")
        );
      } else {
        details.push(
          "🚦 Antrean satu sisi (ARA/ARB) — metrik imbalance tidak berlaku."
        );
      }
      if (bidWallValue >= 150_000_000 && bidWall) {
        details.push(`🧱 Bantalan bid ${rupiah(bidWallValue)} di Rp ${bidWall.price}.`);
      }
      if (offerWallValue >= 150_000_000 && offerWall) {
        details.push(
          `🧱 Tembok offer ${rupiah(offerWallValue)} di Rp ${offerWall.price}.`
        );
      }

      return createOrderFlowResult({
        ticker,
        deltaVolumeScore: deltaScore,
        stabilityScore,
        totalScore,
        imbalanceRatio: imbalance,
        level1Ratio,
        spreadTicks,
        microPricePressure: microPressure,
        bidWallValue,
        offerWallValue,
        bidWallPrice: bidWall?.price ?? 0,
        offerWallPrice: offerWall?.price ?? 0,
        isOneSided: oneSided,
        pressureLabel,
        details,
      });
    }

    const cutoff = latest.timestamp - FLOW_WINDOW_MS;
    const byTime = history.filter((s) => s.timestamp >= cutoff);
    const windowed =
      byTime.length >= MIN_FLOW_SNAPSHOTS
        ? byTime
        : history.slice(-Math.max(MIN_FLOW_SNAPSHOTS, byTime.length));
    const pairs = windowed.slice(-(MAX_FLOW_PAIRS + 1));

    let buyValue = 0;
    let sellValue = 0;
    let buyLot = 0;
    let sellLot = 0;
    let confidentPairs = 0;
    let strongPairs = 0;
    let buySteps = 0;
    let sellSteps = 0;

    for (let i = 1; i < pairs.length; i++) {
      const flow = inferFlow(pairs[i - 1], pairs[i]);
      if (!flow.confident) continue;
      confidentPairs++;
      if (flow.strong) strongPairs++;
      buyValue += flow.buyValue;
      sellValue += flow.sellValue;
      buyLot += flow.buyLot;
      sellLot += flow.sellLot;
      if (flow.buyValue > flow.sellValue) buySteps++;
      if (flow.sellValue > flow.buyValue) sellSteps++;
    }

    const netValue = buyValue - sellValue;
    const netLot = buyLot - sellLot;
    const totalFlow = buyValue + sellValue;
    const buyShare = totalFlow > 0 ? buyValue / totalFlow : 0.5;
    const flowConfidence =
      pairs.length > 1
        ? Math.max(0, Math.min(1, strongPairs / (pairs.length - 1)))
        : 0;

    const typicalLevel = typicalLevelValue(history);
    const wallFloor = Math.max(typicalLevel * 3, 150_000_000);

    const spoof = detectSpoof(history, wallFloor);
    const refills = countRefills(history);
    const hasIceberg = refills >= 2;

    let bidCollapse = 0;
    let offerThinning = 0;
    for (let i = 1; i < pairs.length; i++) {
      const prev = pairs[i - 1];
      const curr = pairs[i];
      const prevTop = sumLevelsValue(prev.bidLevels, 3);
      const currTop = sumLevelsValue(curr.bidLevels, 3);
      if (prevTop > 0 && currTop < prevTop * 0.6 && curr.lastPrice <= prev.lastPrice) {
        bidCollapse++;
      }

      const prevOfferTop = sumLevelsValue(prev.offerLevels, 3);
      const currOfferTop = sumLevelsValue(curr.offerLevels, 3);
      if (prevOfferTop > 0 && currOfferTop < prevOfferTop * 0.7) {
        offerThinning++;
      }
    }

    const firstPrice = windowed[0].lastPrice;
    const lastPrice = latest.lastPrice;
    const priceMove = lastPrice - firstPrice;
    const priceMovePct = firstPrice > 0 ? (priceMove / firstPrice) * 100.0 : 0;

    const sellPressure = sellValue >= Math.max(typicalLevel * 2, MIN_FLOW_VALUE);
    const buyPressure = buyValue >= Math.max(typicalLevel * 2, MIN_FLOW_VALUE);

    const hasAccumulation =
      sellPressure && sellValue > buyValue && priceMove >= 0 && bidCollapse === 0;
    const hasAbsorption =
      sellPressure && priceMove >= 0 && (imbalance >= 0.45 || hasIceberg);

    const offerWallEaten = offerThinning >= 2 && priceMove > 0;
    const hasBreakout =
      buyPressure &&
      buyShare >= 0.65 &&
      offerWallEaten &&
      netValue >= Math.max(typicalLevel * 4, 100_000_000);

    const hasBearTrap =
      priceMove < 0 &&
      sellValue < Math.max(typicalLevel, MIN_FLOW_VALUE) &&
      buyShare >= 0.45 &&
      bidCollapse === 0;

    const base = Math.max(typicalLevel, MIN_FLOW_VALUE);
    const significance = netValue / base;
    const consistent = buySteps > sellSteps;
    const sellConsistent = sellSteps > buySteps;

    let deltaScore: number;
    if (significance >= 4.0 && buyShare >= 0.65 && consistent) deltaScore = 25;
    else if (significance >= 2.0 && buyShare >= 0.6) deltaScore = 22;
    else if (significance >= 1.0) deltaScore = 18;
    else if (significance >= 0.3) deltaScore = 15;
    else if (significance > -0.3) deltaScore = 12;
    else if (significance > -1.0) deltaScore = 9;
    else if (significance > -2.0 && !sellConsistent) deltaScore = 7;
    else if (significance > -2.0) deltaScore = 5;
    else if (significance > -4.0) deltaScore = 3;
    else deltaScore = 1;

    if (flowConfidence < 0.2) deltaScore = Math.min(deltaScore, 13);
    if (hasAccumulation) deltaScore = Math.max(deltaScore, 15);

    const resilience = bidCollapse === 0 ? 6 : bidCollapse === 1 ? 3 : 0;
    const stabilityScore = Math.max(
      0,
      Math.min(15, resilience + imbalanceQuality + spreadQuality)
    );

    const fakeWallPenalty =
      spoof.bidSpoofCount >= 2 && !hasAccumulation
        ? -10
        : spoof.bidSpoofCount >= 2
          ? -4
          : spoof.bidSpoofCount === 1
            ? -2
            : 0;

    const absorptionBonus = hasAbsorption || hasAccumulation ? 10 : 0;
    const breakoutBonus = hasBreakout ? 10 : 0;
    const totalScore = Math.max(
      0,
      Math.min(
        50,
        deltaScore +
          stabilityScore +
          fakeWallPenalty +
          absorptionBonus +
          breakoutBonus
      )
    );

    let pressureLabel: string;
    if (oneSided) pressureLabel = "Antrean satu sisi (ARA/ARB)";
    else if (buyShare >= 0.68 && significance >= 1.0)
      pressureLabel = "Pembeli agresif dominan";
    else if (buyShare <= 0.32 && significance <= -1.0)
      pressureLabel = "Penjual agresif dominan";
    else if (hasAccumulation) pressureLabel = "Jualan terserap (akumulasi)";
    else if (imbalance >= 0.62) pressureLabel = "Antrean beli lebih tebal";
    else if (imbalance <= 0.38) pressureLabel = "Antrean jual lebih tebal";
    else pressureLabel = "Seimbang";

    if (confidentPairs > 0) {
      const mutu =
        flowConfidence >= 0.5
          ? "terkonfirmasi harga"
          : flowConfidence >= 0.2
            ? "sebagian terkonfirmasi"
            : "dari puncak antrean, belum dikonfirmasi harga";
      details.push(
        `💵 Aliran ${windowLabel(windowed)}: beli ${rupiah(buyValue)} vs jual ${rupiah(sellValue)} ` +
          `(net ${netValue >= 0 ? "+" : "-"}${rupiah(Math.abs(netValue))}) — ${mutu}.`
      );
    } else {
      details.push(
        "⏳ Antrean belum berubah di level yang bisa dinilai — aliran dana belum terbaca."
      );
    }

    if (!oneSided) {
      details.push(
        `⚖️ Imbalance ${Math.trunc(imbalance * 100)}% bid (5 level) • spread ${spreadTicks} tick` +
          (level1Ratio > 0 ? ` • level-1 ${fmtRatio(level1Ratio)}` : "")
      );
    } else {
      details.push(
        "🚦 Antrean satu sisi (ARA/ARB) — metrik imbalance tidak berlaku."
      );
    }

    if (hasAccumulation) {
      details.push(
        `🏦 AKUMULASI: jualan ${rupiah(sellValue)} diserap, harga bertahan ${fmtPct(priceMovePct)}.`
      );
    } else if (hasAbsorption) {
      details.push("🔥 Absorpsi: tekanan jual tertampung, harga tidak turun.");
    }
    if (hasIceberg) {
      details.push(
        `🧊 Iceberg: antrean beli diisi ulang ${refills} kali setelah dimakan — pembeli besar menyembunyikan ukuran.`
      );
    }
    if (hasBreakout) {
      details.push(
        `🚀 BREAKOUT: tembok offer dimakan sambil harga naik ${fmtPct(priceMovePct)}.`
      );
    }
    if (spoof.bidSpoofCount >= 2) {
      details.push(
        `🚨 Tembok bid palsu (${spoof.bidSpoofCount} kali hilang tanpa disentuh harga).`
      );
    } else if (spoof.bidSpoofCount === 1) {
      details.push(
        "⚠️ Indikasi tembok bid palsu (1 kejadian) — belum terkonfirmasi."
      );
    }
    if (spoof.offerSpoofCount >= 2) {
      details.push(
        `👻 Tembok offer palsu (${spoof.offerSpoofCount} kali) — tekanan jual di layar belum tentu nyata.`
      );
    }
    if (bidWallValue >= wallFloor && bidWall) {
      details.push(`🧱 Bantalan bid ${rupiah(bidWallValue)} di Rp ${bidWall.price}.`);
    }
    if (offerWallValue >= wallFloor && offerWall) {
      details.push(
        `🧱 Tembok offer ${rupiah(offerWallValue)} di Rp ${offerWall.price}.`
      );
    }
    if (hasBearTrap) {
      details.push(
        `⚠️ POTENSI BEAR TRAP: harga turun ${fmtPct(priceMovePct)} tapi nilai jual agresif kecil (${rupiah(sellValue)}).`
      );
    }
    if (spreadTicks >= 4) {
      details.push(
        `⚠️ Spread ${spreadTicks} tick — biaya masuk-keluar mahal, kurang layak untuk scalping.`
      );
    }
    if (bidCollapse >= 2) {
      details.push(
        `⚠️ Antrean bid 3 level teratas ambruk ${bidCollapse} kali.`
      );
    }

    return createOrderFlowResult({
      ticker,
      deltaVolumeScore: deltaScore,
      stabilityScore,
      fakeWallPenalty,
      absorptionBonus,
      breakoutBonus,
      totalScore,
      hasFakeWall: spoof.bidSpoofCount >= 2,
      hasAbsorption,
      hasAccumulation,
      hasBreakoutSignal: hasBreakout,
      hasBearTrap,
      cumulativeDelta: netLot,
      details,
      aggressiveBuyValue: buyValue,
      aggressiveSellValue: sellValue,
      netFlowValue: netValue,
      flowConfidence,
      imbalanceRatio: imbalance,
      level1Ratio,
      spreadTicks,
      microPricePressure: microPressure,
      bidWallValue,
      offerWallValue,
      bidWallPrice: bidWall?.price ?? 0,
      offerWallPrice: offerWall?.price ?? 0,
      hasIceberg,
      hasOfferSpoof: spoof.offerSpoofCount >= 2,
      isOneSided: oneSided,
      pressureLabel,
    });
  },

  /**
   * Lengkapi agresivitas Beli/Jual Rupiah dari Trade Book sesi hari ini bila snapshot delta
   * masih 0 (misal inspeksi awal sebelum 2+ snapshot terkumpul atau di luar jam trading).
   */
  enrichWithTradeBook(
    of: OrderFlowResult,
    buyValueRaw: number,
    sellValueRaw: number,
    buyLot = 0,
    sellLot = 0
  ): OrderFlowResult {
    if (
      of.aggressiveBuyValue > 0 ||
      of.aggressiveSellValue > 0 ||
      (buyValueRaw <= 0 && sellValueRaw <= 0)
    ) {
      return of;
    }

    const total = buyValueRaw + sellValueRaw;
    const buyShare = total > 0 ? buyValueRaw / total : 0.5;
    const netValue = buyValueRaw - sellValueRaw;

    const deltaScore =
      buyShare >= 0.65
        ? 22
        : buyShare >= 0.56
          ? 18
          : buyShare >= 0.52
            ? 15
            : buyShare >= 0.48
              ? 12
              : buyShare >= 0.42
                ? 9
                : buyShare >= 0.35
                  ? 5
                  : 3;

    const totalScore = Math.max(
      0,
      Math.min(
        50,
        deltaScore +
          of.stabilityScore +
          of.fakeWallPenalty +
          of.absorptionBonus +
          of.breakoutBonus
      )
    );

    const pressureLabel = of.isOneSided
      ? of.pressureLabel
      : buyShare >= 0.6
        ? "HAKA dominan (beli agresif)"
        : buyShare <= 0.4
          ? "HAKI dominan (jual agresif)"
          : of.pressureLabel || "Seimbang";

    return {
      ...of,
      deltaVolumeScore: deltaScore,
      totalScore,
      aggressiveBuyValue: buyValueRaw,
      aggressiveSellValue: sellValueRaw,
      netFlowValue: netValue,
      cumulativeDelta: buyLot - sellLot,
      pressureLabel,
    };
  },
} as const;
