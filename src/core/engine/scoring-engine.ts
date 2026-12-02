import type { OrderBookSnapshot, PriceLevel } from "@/core/models/orderbook";
import type { TechnicalResult } from "@/core/models/technical";
import {
  hasRecentTapeData,
  recentHakaLot,
  recentHakiLot,
  RECOMMENDATION_META,
  type BandarDetectorStat,
  type OrderFlowResult,
  type Recommendation,
  type StockAnalysis,
  type TapeReadingStat,
} from "@/core/models/analysis";
import type { SessionInfo } from "@/core/engine/market-session";
import { PriceFraction } from "@/core/engine/price-fraction";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/ScoringEngine.kt`. */

const TAPE_MIN_LOT = 150;
const PROVISIONAL_SCORE_CAP = 55;

function formatPrice(price: number): string {
  return Math.trunc(price).toLocaleString("en-US").replaceAll(",", ".");
}

function avgLot(levels: PriceLevel[]): number {
  if (levels.length === 0) return 0;
  let sum = 0;
  for (const l of levels) sum += l.lot;
  return sum / levels.length;
}

function maxLot(levels: PriceLevel[]): number {
  let m = 0;
  for (const l of levels) if (l.lot > m) m = l.lot;
  return m;
}

export const ScoringEngine = {
  generateAnalysis(
    snapshot: OrderBookSnapshot,
    orderFlow: OrderFlowResult,
    technical: TechnicalResult,
    sessionInfo: SessionInfo,
    prevRec: Recommendation | null = null,
    snapshotCount = 0,
    tapeReading: TapeReadingStat | null = null,
    bandarDetector: BandarDetectorStat | null = null,
    nowMs = Date.now()
  ): StockAnalysis {
    const ticker = snapshot.ticker;
    const currentPrice =
      snapshot.lastPrice > 0
        ? snapshot.lastPrice
        : snapshot.offerLevels.length > 0
          ? snapshot.offerLevels[0].price
          : snapshot.bidLevels.length > 0
            ? snapshot.bidLevels[0].price
            : Math.trunc(technical.lastClosePrice);

    const bestOffer = snapshot.offerLevels[0]?.price ?? currentPrice;
    const bestBid = snapshot.bidLevels[0]?.price ?? currentPrice;

    const isConfirmedBreakout =
      orderFlow.hasBreakoutSignal && orderFlow.deltaVolumeScore >= 22;

    const avgBidLot = avgLot(snapshot.bidLevels);
    const maxBidLot = maxLot(snapshot.bidLevels);

    let thickBidWall: PriceLevel | null = null;
    for (const lv of snapshot.bidLevels) {
      const value = lv.lot * 100 * lv.price;
      const isProminent = lv.lot >= maxBidLot * 0.8;
      const isTwiceAverage = lv.lot > avgBidLot * 1.5;
      if (
        lv.price <= currentPrice &&
        lv.price >= currentPrice * 0.96 &&
        (isProminent || isTwiceAverage) &&
        value > 500_000_000
      ) {
        if (!thickBidWall || lv.price > thickBidWall.price) thickBidWall = lv;
      }
    }

    let rawEntry: number;
    let entryNote = "";

    if (isConfirmedBreakout) {
      rawEntry = bestOffer;
      entryNote = "Buy on Breakout (Hajar Offer)";
    } else if (thickBidWall) {
      const bidTick = PriceFraction.getTickSize(thickBidWall.price);
      const frontRunBid = thickBidWall.price + bidTick;
      if (frontRunBid < currentPrice) {
        rawEntry = frontRunBid;
        entryNote = `Buy on Bid Support (+1 Tick di Rp ${frontRunBid})`;
      } else {
        rawEntry = thickBidWall.price;
        entryNote = `Buy on Bid Wall (Rp ${thickBidWall.price})`;
      }
    } else {
      const pullbackTarget = currentPrice * 0.992;
      if (
        technical.nearestSupport >= currentPrice * 0.97 &&
        technical.nearestSupport <= pullbackTarget
      ) {
        entryNote = "Buy on Support Teknikal";
        rawEntry = technical.nearestSupport;
      } else if (bestBid < currentPrice && bestBid >= currentPrice * 0.99) {
        entryNote = "Buy on Queue (Best Bid)";
        rawEntry = bestBid;
      } else {
        entryNote = "Momentum (Beli Bertahap)";
        rawEntry = bestBid;
      }
    }

    const entryPrice = PriceFraction.roundToValidTick(Math.round(rawEntry));

    const minProfitTarget = entryPrice * 1.02;
    const normalProfitTarget = entryPrice * 1.028;

    const avgOfferLot = avgLot(snapshot.offerLevels);
    const maxOfferLot = maxLot(snapshot.offerLevels);

    let thickWallLevel: PriceLevel | null = null;
    for (const lv of snapshot.offerLevels) {
      const value = lv.lot * 100 * lv.price;
      const isProminent = lv.lot >= maxOfferLot * 0.8;
      const isTwiceAverage = lv.lot > avgOfferLot * 1.5;
      if (
        lv.price > entryPrice &&
        (isProminent || isTwiceAverage) &&
        value > 500_000_000
      ) {
        if (!thickWallLevel || lv.price < thickWallLevel.price) {
          thickWallLevel = lv;
        }
      }
    }

    let rawTarget: number;
    if (thickWallLevel) {
      const tick = PriceFraction.getTickSize(thickWallLevel.price);
      const frontRunPrice = thickWallLevel.price - tick;
      rawTarget =
        frontRunPrice >= minProfitTarget ? frontRunPrice : normalProfitTarget;
    } else {
      rawTarget = normalProfitTarget;
    }

    if (rawTarget > entryPrice * 1.04) rawTarget = entryPrice * 1.028;
    if (rawTarget < minProfitTarget) rawTarget = normalProfitTarget;
    const targetPrice = PriceFraction.roundUpToValidTick(Math.round(rawTarget));

    const maxStopLoss = entryPrice * 0.985;
    let rawSL: number;
    if (thickBidWall) {
      const bidTick = PriceFraction.getTickSize(thickBidWall.price);
      const wallSL = thickBidWall.price - bidTick;
      if (wallSL >= entryPrice * 0.95 && wallSL <= maxStopLoss) {
        rawSL = wallSL;
      } else if (
        technical.nearestSupport >= entryPrice * 0.96 &&
        technical.nearestSupport <= maxStopLoss
      ) {
        rawSL = technical.nearestSupport;
      } else {
        rawSL = entryPrice * 0.985;
      }
    } else if (
      technical.nearestSupport >= entryPrice * 0.96 &&
      technical.nearestSupport <= maxStopLoss
    ) {
      rawSL = technical.nearestSupport;
    } else if (
      technical.bbLower >= entryPrice * 0.96 &&
      technical.bbLower <= maxStopLoss
    ) {
      rawSL = technical.bbLower;
    } else {
      rawSL = entryPrice * 0.985;
    }

    if (rawSL < entryPrice * 0.96) rawSL = entryPrice * 0.985;
    const stopLoss = PriceFraction.roundDownToValidTick(Math.round(rawSL));

    const risk = Math.max(1, entryPrice - stopLoss);
    const reward = Math.max(1, targetPrice - entryPrice);
    const rrRatio = Number((reward / risk).toFixed(2)) || 1.5;
    const profitPercent =
      entryPrice > 0 ? Number(((reward / entryPrice) * 100).toFixed(2)) : 2.5;

    const ofScore = orderFlow.totalScore;
    const techProvisional = technical.isProvisional;
    const isNewIpo = !techProvisional && technical.totalScore === 0;
    let effectiveTechScore = techProvisional
      ? 2
      : isNewIpo
        ? 15
        : technical.totalScore;

    if (technical.vwap > 0) {
      if (snapshot.lastPrice < technical.vwap * 0.99) effectiveTechScore -= 5;
      else if (snapshot.lastPrice > technical.vwap) effectiveTechScore += 2;
    }

    if (technical.mfi > 0 && snapshot.changePercent > 5.0 && technical.mfi < 40) {
      effectiveTechScore -= 15;
    }

    const sessionBonus = sessionInfo.phase.scoreBonus;
    const spreadTicks =
      orderFlow.spreadTicks > 0
        ? orderFlow.spreadTicks
        : bestOffer > bestBid
          ? Math.trunc(
              (bestOffer - bestBid) / PriceFraction.getTickSize(bestOffer)
            )
          : 1;
    const spreadScore =
      spreadTicks === 1 ? 6 : spreadTicks === 2 ? 4 : spreadTicks === 3 ? 2 : 0;

    let bookValue = 0;
    for (const l of snapshot.bidLevels) bookValue += l.lot * 100 * l.price;
    for (const l of snapshot.offerLevels) bookValue += l.lot * 100 * l.price;
    const volScore =
      bookValue > 2_000_000_000
        ? 6
        : bookValue > 750_000_000
          ? 4
          : bookValue > 250_000_000
            ? 2
            : bookValue > 0
              ? -6
              : -10;

    let bookPressureScore = 0;
    if (!orderFlow.isOneSided) {
      if (orderFlow.imbalanceRatio >= 0.68 && orderFlow.microPricePressure > 0.15) {
        bookPressureScore = 4;
      } else if (orderFlow.imbalanceRatio >= 0.58) {
        bookPressureScore = 2;
      } else if (
        orderFlow.imbalanceRatio <= 0.32 &&
        orderFlow.microPricePressure < -0.15
      ) {
        bookPressureScore = -4;
      } else if (orderFlow.imbalanceRatio <= 0.42) {
        bookPressureScore = -2;
      }
    }

    const marketScore = Math.max(
      0,
      Math.min(20, sessionBonus + spreadScore + volScore + bookPressureScore)
    );

    const rrPenalty = rrRatio < 1.2 ? -8 : 0;
    let overboughtPenalty =
      snapshot.changePercent >= 20.0
        ? -15
        : snapshot.changePercent >= 14.0
          ? -8
          : 0;
    if (
      overboughtPenalty < 0 &&
      isConfirmedBreakout &&
      technical.isSupertrendBullish
    ) {
      overboughtPenalty = 0;
    } else if (overboughtPenalty < 0 && orderFlow.deltaVolumeScore >= 22) {
      overboughtPenalty = Math.trunc(overboughtPenalty / 2);
    }

    let tapeReadingScore = 0;
    let isHakiMasif = false;
    let isHakaMasif = false;
    if (tapeReading) {
      const hasRecent = hasRecentTapeData(tapeReading);
      const haka = hasRecent
        ? recentHakaLot(tapeReading)
        : tapeReading.totalHakaLot;
      const haki = hasRecent
        ? recentHakiLot(tapeReading)
        : tapeReading.totalHakiLot;
      if (haka + haki >= TAPE_MIN_LOT) {
        if (haka > haki * 2) {
          tapeReadingScore = 15;
          isHakaMasif = true;
        } else if (haka > haki * 1.3) {
          tapeReadingScore = 8;
        } else if (haki > haka * 2) {
          tapeReadingScore = -20;
          isHakiMasif = true;
        } else if (haki > haka * 1.3) {
          tapeReadingScore = -10;
        }
      }
    }

    let bandarScore = 0;
    let isBandarBigAcc = false;
    let isBandarAcc = false;
    let isBandarDist = false;
    let isBandarBigDist = false;
    let isRetailTrap = false;
    let isRetailMomentum = false;
    let isPureBandarAcc = false;
    let isScalperBandar = false;

    if (bandarDetector) {
      switch (bandarDetector.accdistStatus) {
        case "Big Acc":
          bandarScore = 3;
          isBandarBigAcc = true;
          break;
        case "Acc":
          bandarScore = 1;
          isBandarAcc = true;
          break;
        case "Dist":
          bandarScore = -2;
          isBandarDist = true;
          break;
        case "Big Dist":
          bandarScore = -4;
          isBandarBigDist = true;
          break;
      }

      switch (bandarDetector.bandarProfile) {
        case "RETAIL_TRAP":
          bandarScore -= 2;
          isRetailTrap = true;
          break;
        case "RETAIL_MOMENTUM":
          bandarScore += 1;
          isRetailMomentum = true;
          break;
        case "PURE_ACCUMULATION":
          bandarScore += 2;
          isPureBandarAcc = true;
          break;
        case "SCALPER_ACTIVE":
          bandarScore += 1;
          isScalperBandar = true;
          break;
        case "DISTRIBUTION":
          bandarScore -= 2;
          isBandarDist = true;
          break;
      }

      if (
        bandarDetector.smartMoneySummary.includes("SMART MONEY ACCUMULATION") ||
        bandarDetector.foreignFlow.includes("Big Acc") ||
        bandarDetector.foreignFlowMultiDay.includes("Big Acc")
      ) {
        bandarScore += 3;
      } else if (
        bandarDetector.smartMoneySummary.includes("SMART MONEY DISTRIBUTION") ||
        bandarDetector.foreignFlow.includes("Big Dist") ||
        bandarDetector.foreignFlowMultiDay.includes("Big Dist")
      ) {
        bandarScore -= 4;
      }
    }

    let maBonus = 0;
    if (technical.ma5 > 0 && technical.ma9 > 0 && technical.ma20 > 0) {
      if (
        currentPrice > technical.ma5 &&
        technical.ma5 > technical.ma9 &&
        technical.ma9 > technical.ma20
      ) {
        maBonus = 6;
      } else if (
        currentPrice < technical.ma5 &&
        technical.ma5 < technical.ma9 &&
        technical.ma9 < technical.ma20
      ) {
        maBonus = -8;
      }
    }

    const confidencePenalty =
      snapshotCount < 3
        ? -20
        : snapshotCount < 5
          ? -12
          : snapshotCount < 8
            ? -5
            : 0;

    const finalScore = Math.max(
      0,
      Math.min(
        100,
        ofScore +
          effectiveTechScore +
          marketScore +
          tapeReadingScore +
          bandarScore +
          maBonus +
          rrPenalty +
          overboughtPenalty +
          confidencePenalty
      )
    );

    const phaseKey = sessionInfo.phase.key;
    const isMarketNotTrading =
      phaseKey === "CLOSED" || phaseKey === "PRE_OPEN" || phaseKey === "BREAK";
    const isOpeningSession = phaseKey === "SESSION_1_OPEN";

    const volumeRatio = technical.volumeRatio;
    const volumePenalty =
      isMarketNotTrading || isOpeningSession || techProvisional
        ? 0
        : volumeRatio < 0.4
          ? -15
          : volumeRatio < 0.7
            ? -8
            : 0;
    const lowVolumeBlock =
      !isMarketNotTrading &&
      !isOpeningSession &&
      !techProvisional &&
      volumeRatio < 0.5;

    const isBelowEma50 = technical.isBelowEma50 && !techProvisional;
    const ema50Penalty = isBelowEma50 ? -12 : 0;

    const todayHigh = techProvisional ? 0 : technical.todayHigh;
    const dropFromHigh =
      todayHigh > 0 ? (todayHigh - currentPrice) / todayHigh : 0;
    const dropPenalty =
      dropFromHigh >= 0.03 ? -15 : dropFromHigh >= 0.02 ? -8 : 0;
    const hardDropBlock = dropFromHigh >= 0.03;

    const isEarlyMomentum =
      snapshot.changePercent >= 0.5 &&
      snapshot.changePercent <= 5.0 &&
      (isMarketNotTrading || isOpeningSession || volumeRatio >= 0.7) &&
      (isBandarBigAcc ||
        isBandarAcc ||
        isHakaMasif ||
        orderFlow.deltaVolumeScore >= 18) &&
      !isBelowEma50;
    const earlyMomentumBonus = isEarlyMomentum ? 8 : 0;

    const isHighPriceZone =
      snapshot.changePercent >= 7.0 && dropFromHigh < 0.02;
    const isTrendBearish = !technical.isSupertrendBullish && !techProvisional;
    const isTrulyBearish =
      (orderFlow.hasFakeWall && (isTrendBearish || effectiveTechScore < 10)) ||
      isHakiMasif ||
      dropFromHigh >= 0.035;
    const isAra = snapshot.araPrice > 0 && currentPrice >= snapshot.araPrice;
    const isTooExpensive = currentPrice >= 2000;

    const isSuperMomentum =
      isHighPriceZone &&
      !isAra &&
      !isTooExpensive &&
      (isHakaMasif ||
        (tapeReading !== null &&
          recentHakaLot(tapeReading) + recentHakiLot(tapeReading) >=
            TAPE_MIN_LOT &&
          recentHakaLot(tapeReading) > recentHakiLot(tapeReading) * 2.0) ||
        orderFlow.deltaVolumeScore >= 20) &&
      (thickBidWall !== null || orderFlow.stabilityScore >= 10) &&
      !isTrulyBearish &&
      !isBelowEma50;

    const isAtPucuk = isHighPriceZone && !isSuperMomentum;

    const isPulledBackFromHigh =
      (snapshot.changePercent >= 3.5 || todayHigh >= currentPrice * 1.04) &&
      dropFromHigh >= 0.015 &&
      dropFromHigh <= 0.055;
    let isValidPullback = false;
    let isTrapPullback = false;

    if (isPulledBackFromHigh) {
      if (isHakiMasif || dropFromHigh >= 0.04) {
        isTrapPullback = true;
      } else if (
        (isHakaMasif || orderFlow.deltaVolumeScore >= 10) &&
        (thickBidWall !== null || technical.nearestSupport > 0)
      ) {
        isValidPullback = true;
      }
    }

    const superMomentumBonus = isSuperMomentum ? 10 : 0;
    const rawFiltered = Math.max(
      0,
      Math.min(
        100,
        finalScore +
          volumePenalty +
          ema50Penalty +
          dropPenalty +
          earlyMomentumBonus +
          superMomentumBonus
      )
    );
    const filteredScore = techProvisional
      ? Math.min(rawFiltered, PROVISIONAL_SCORE_CAP)
      : rawFiltered;

    const prevWasHighScore = prevRec === "STRONG_BUY" || prevRec === "BUY";

    let recommendation: Recommendation;
    if (isAra || isTooExpensive || isTrapPullback) recommendation = "AVOID";
    else if (isHakiMasif) recommendation = "AVOID";
    else if (isBelowEma50 && !isConfirmedBreakout) recommendation = "WATCH";
    else if (isSuperMomentum && isHakaMasif && filteredScore >= 80)
      recommendation = "STRONG_BUY";
    else if (isSuperMomentum) recommendation = "BUY";
    else if (isAtPucuk && !prevWasHighScore) recommendation = "WATCH";
    else if (isValidPullback && filteredScore >= 65 && rrRatio >= 1.3)
      recommendation = "BUY";
    else if (
      filteredScore >= 88 &&
      rrRatio >= 1.5 &&
      !isTrulyBearish &&
      snapshotCount >= 5 &&
      !lowVolumeBlock &&
      !hardDropBlock &&
      prevWasHighScore &&
      !isAtPucuk
    ) {
      recommendation = "STRONG_BUY";
    } else if (
      (isHakaMasif || isBandarBigAcc) &&
      filteredScore >= 80 &&
      rrRatio >= 1.3 &&
      !isTrulyBearish &&
      !hardDropBlock &&
      !isAtPucuk
    ) {
      recommendation = "STRONG_BUY";
    } else if (
      prevRec === "STRONG_BUY" &&
      filteredScore >= 70 &&
      !isTrulyBearish &&
      !hardDropBlock &&
      !isAtPucuk
    ) {
      recommendation = "STRONG_BUY";
    } else if (
      isRetailMomentum &&
      filteredScore >= 72 &&
      (isHakaMasif || orderFlow.deltaVolumeScore >= 18) &&
      !isAtPucuk
    ) {
      recommendation = "BUY";
    } else if (
      filteredScore >= 75 &&
      rrRatio >= 1.3 &&
      !isTrulyBearish &&
      snapshotCount >= 5 &&
      !isAtPucuk
    ) {
      recommendation = "BUY";
    } else if (
      isEarlyMomentum &&
      filteredScore >= 68 &&
      rrRatio >= 1.3 &&
      !isTrulyBearish &&
      !isAtPucuk
    ) {
      recommendation = "BUY";
    } else if (
      prevWasHighScore &&
      filteredScore >= 50 &&
      !isTrulyBearish &&
      !hardDropBlock
    ) {
      recommendation = "BUY";
    } else if (filteredScore >= 48) {
      recommendation = "WATCH";
    } else if (prevRec === "WATCH" && filteredScore >= 38 && !isTrulyBearish) {
      recommendation = "WATCH";
    } else {
      recommendation = "AVOID";
    }

    let style: string;
    if (isRetailMomentum && (isHakaMasif || orderFlow.deltaVolumeScore >= 18)) {
      style = "Scalping Kilat (Ritel Ramai)";
    } else if (isSuperMomentum) {
      style = "Super Momentum (Ride the Wave)";
    } else if (isAtPucuk && prevWasHighScore) {
      style = "Trailing Profit (Ride the Gain)";
    } else if (isAtPucuk) {
      style = "Anti-Pucuk (Tunggu Pullback)";
    } else if (isValidPullback) {
      style = "Buy on Pullback (Bantalan Support)";
    } else if (isEarlyMomentum) {
      style = "Early Momentum (Akan Naik)";
    } else if (isConfirmedBreakout) {
      style = "Buy on Breakout (Tembus Offer Terverifikasi)";
    } else if (thickBidWall) {
      style = entryNote || "Buy on Bid Support (Tembok Tebal)";
    } else if (
      orderFlow.hasAccumulation &&
      !isBandarBigDist &&
      !isBandarDist &&
      !isHakiMasif
    ) {
      style = "Buy on Weakness (Bandar Akumulasi — Tunggu Pantulan)";
    } else if (orderFlow.hasAbsorption && !isBandarBigDist && !isBandarDist) {
      style = "Buy on Dip (Penjualan Terserap Kuat)";
    } else if (
      technical.nearestSupport > 0 &&
      currentPrice <= technical.nearestSupport * 1.015
    ) {
      style = "Buy on Support (Pantulan Bawah)";
    } else {
      style = entryNote || "Momentum / Follow Trend";
    }

    const effectiveStopLoss = isSuperMomentum
      ? PriceFraction.roundDownToValidTick(
          Math.max(
            Math.trunc(entryPrice * 0.985),
            entryPrice - PriceFraction.getTickSize(entryPrice) * 2
          )
        )
      : stopLoss;

    const reasons: string[] = [];
    const warnings: string[] = [];
    const recLabel = RECOMMENDATION_META[recommendation].label;

    let primaryReason: string;
    if (recommendation === "AVOID") {
      if (isRetailTrap) {
        primaryReason =
          "🚨 AVOID: Terdeteksi PERANGKAP RITEL! Pembeli teratas didominasi broker ritel, rawan diguyur bandar!";
      } else if (isBandarBigDist || isBandarDist) {
        primaryReason = `⛔ AVOID: Terdeteksi Distribusi Bandar (${bandarDetector?.accdistStatus ?? "Big Dist"}). Rawan guyuran tajam!`;
      } else if (isTrapPullback) {
        primaryReason =
          "🚨 AVOID: Jebakan Pullback! Penurunan harga disertai tekanan jual/distribusi.";
      } else if (isAra) {
        primaryReason =
          "⛔ AVOID: Saham sudah mentok batas ARA (Auto Reject Atas).";
      } else if (isTooExpensive) {
        primaryReason =
          "⛔ AVOID: Harga saham > Rp 2.000 (di luar preferensi scalping).";
      } else if (isTrulyBearish) {
        primaryReason =
          "⛔ AVOID: Tekanan jual (HAKI) mendominasi dan struktur orderbook bearish.";
      } else {
        primaryReason = `⛔ AVOID: Skor momentum & orderflow tidak memenuhi kriteria scalping (${filteredScore}/100).`;
      }
    } else if (recommendation === "WATCH") {
      if (isRetailTrap) {
        primaryReason =
          "⚠️ WATCH: Pembelian didominasi broker ritel. Tahan entri sampai ada akumulasi bandar nyata!";
      } else if (isRetailMomentum) {
        primaryReason =
          "🔍 WATCH: Saham ramai ditransaksikan broker ritel. Tunggu volume HAKA meledak untuk konfirmasi scalping kilat.";
      } else if (isAtPucuk) {
        primaryReason = `🛑 WATCH: Saham sudah naik tinggi (+${snapshot.changePercent.toFixed(1)}%) di area pucuk! Dilarang FOMO — tunggu pullback.`;
      } else if (isBelowEma50 && technical.ema50 > 0) {
        primaryReason = `📉 WATCH: Harga di bawah EMA 50 (${formatPrice(technical.ema50)}) tren mayor bearish. Menunggu konfirmasi breakout.`;
      } else if (hardDropBlock) {
        primaryReason = `🔻 WATCH: Harga terkoreksi ${(dropFromHigh * 100).toFixed(1)}% dari high. Menunggu stabilisasi.`;
      } else if (lowVolumeBlock) {
        primaryReason =
          "⏳ WATCH: Likuiditas/volume transaksi belum mengonfirmasi kenaikan.";
      } else if (snapshotCount < 3) {
        primaryReason = `⏳ WATCH: Mengumpulkan data awal (${snapshotCount} data) — jangan buru-buru masuk.`;
      } else {
        primaryReason =
          "🔍 WATCH: Pantau antrean bid/offer untuk konfirmasi arah momentum.";
      }
    } else {
      if (isSuperMomentum) {
        primaryReason = `🚀 ${recLabel}: Super Momentum (Ride the Wave) +${snapshot.changePercent.toFixed(1)}%! HAKA masif & bandar akumulasi menuju ARA!`;
      } else if (isAtPucuk && prevWasHighScore) {
        primaryReason = `🚀 ${recLabel}: Trailing Profit (Ride the Gain) +${snapshot.changePercent.toFixed(1)}%! Pasang trailing stop dekat support.`;
      } else if (isEarlyMomentum) {
        primaryReason = `🚀 ${recLabel}: Early Momentum (Akan Naik) +${snapshot.changePercent.toFixed(1)}% didukung akumulasi aktif!`;
      } else if (isRetailMomentum) {
        primaryReason = `⚡ ${recLabel}: Scalping Kilat! Saham ramai didorong broker ritel (+${snapshot.changePercent.toFixed(1)}%). Amankan profit 1-3 tick!`;
      } else if (isValidPullback) {
        const modalStr =
          (bandarDetector?.averagePrice ?? 0) > 0
            ? ` (Modal Bandar: Rp ${formatPrice(bandarDetector!.averagePrice)})`
            : "";
        primaryReason = `🎯 ${recLabel}: Pullback Sehat tertahan di bantalan Support${modalStr}! Potensi pantulan kembali.`;
      } else if (isConfirmedBreakout) {
        primaryReason = `💥 ${recLabel}: Breakout Terkonfirmasi! Tembus tembok offer dengan volume masif!`;
      } else if (isBandarBigAcc || isBandarAcc) {
        primaryReason = `💎 ${recLabel}: Akumulasi masif bandar (${bandarDetector?.accdistStatus}) terdeteksi!`;
      } else if (thickBidWall) {
        primaryReason = `🛡️ ${recLabel}: Tembok bid tebal di Rp ${formatPrice(thickBidWall.price)} menjaga bantalan harga.`;
      } else {
        primaryReason = `✅ ${recLabel}: Sinyal momentum & teknikal selaras positif (${filteredScore}/100).`;
      }
    }

    reasons.push(primaryReason);
    if (isRetailMomentum) {
      warnings.push(
        "⚡ Catatan Scalper: Top buyer didominasi broker ritel. Disiplin TP cepat 1-3 tick & pasang trailing stop!"
      );
    }

    for (const d of orderFlow.details) {
      const low = d.toLowerCase();
      const isContradictory =
        (isBandarBigDist ||
          isBandarDist ||
          isHakiMasif ||
          recommendation === "AVOID") &&
        (low.includes("akumulasi") ||
          low.includes("tampung") ||
          low.includes("hajar kanan aktif"));
      const isRedundant =
        low.includes("snapshot pertama hari ini") ||
        low.includes("tekanan beli dan jual relatif seimbang");
      if (!isContradictory && !isRedundant) reasons.push(d);
    }

    if (
      orderFlow.hasAccumulation &&
      !isBandarBigDist &&
      !isBandarDist &&
      !isHakiMasif &&
      recommendation !== "AVOID"
    ) {
      reasons.push(
        "🏦 Terdeteksi pola AKUMULASI: Ritel jual, bandar tampung. Harga kemungkinan dijaga."
      );
    }

    if (recommendation !== "AVOID") {
      if (technical.isSupertrendBullish) {
        reasons.push("🚀 Supertrend Bullish (arah tren utama mendukung).");
      }
      if (technical.emaScore >= 4) {
        reasons.push(
          "📈 Indikator EMA 9 & EMA 21 membentuk pola golden cross uptrend."
        );
      }
      if (technical.macdScore >= 4) {
        reasons.push(
          "📊 MACD Histogram positif mengonfirmasi momentum kenaikan."
        );
      }
      if (technical.bbScore >= 4) {
        reasons.push("〰️ Harga berada di area pantulan Bollinger Band.");
      }
      if (technical.ma5 > 0 && technical.ma9 > 0 && technical.ma20 > 0) {
        if (
          currentPrice > technical.ma5 &&
          technical.ma5 > technical.ma9 &&
          technical.ma9 > technical.ma20
        ) {
          reasons.push(
            "📈 Bullish MA Alignment: Harga > MA5 > MA9 > MA20 (Super Momentum)."
          );
        } else if (
          currentPrice < technical.ma5 &&
          technical.ma5 < technical.ma9 &&
          technical.ma9 < technical.ma20
        ) {
          warnings.push(
            "📉 Bearish MA Alignment: Harga < MA5 < MA9 < MA20 (Tekanan Jual Kuat)."
          );
        }
      }
      if (spreadTicks <= 1) {
        reasons.push(
          "💧 Spread tipis (1 tick), sangat likuid dan mudah keluar masuk."
        );
      }
    } else {
      if (!technical.isSupertrendBullish && technical.totalScore > 0) {
        warnings.push(
          "⚠️ Supertrend Bearish. Tren utama dalam tekanan jual."
        );
      }
      if (
        technical.ma5 > 0 &&
        technical.ma9 > 0 &&
        technical.ma20 > 0 &&
        currentPrice < technical.ma5 &&
        technical.ma5 < technical.ma9 &&
        technical.ma9 < technical.ma20
      ) {
        warnings.push(
          "📉 Bearish MA Alignment: Harga < MA5 < MA9 < MA20 (Downtrend Terkonfirmasi)."
        );
      }
    }

    if (bandarDetector) {
      const avgPriceFormatted =
        bandarDetector.averagePrice > 0
          ? ` @ Rp ${formatPrice(bandarDetector.averagePrice)}`
          : "";
      if (isBandarBigAcc) {
        reasons.push(
          `💎 Bandar Detector: BIG ACCUMULATION${avgPriceFormatted}!`
        );
      } else if (isBandarAcc) {
        reasons.push(
          `📈 Bandar Detector: Akumulasi Positif (${bandarDetector.accdistStatus})${avgPriceFormatted}.`
        );
      } else if (isBandarBigDist) {
        warnings.push(
          "🚨 Bandar Detector: BIG DISTRIBUTION! Bandar buang barang masif!"
        );
      } else if (isBandarDist) {
        warnings.push(
          `⚠️ Bandar Detector: Distribusi (${bandarDetector.accdistStatus}). Waspada guyuran!`
        );
      }

      if (
        bandarDetector.foreignFlow.includes("Big Acc") ||
        bandarDetector.foreignFlowMultiDay.includes("Big Acc")
      ) {
        reasons.push(
          `🌐 Broker Asing Akumulasi Masif (${bandarDetector.foreignFlow || bandarDetector.foreignFlowMultiDay})`
        );
      } else if (
        bandarDetector.foreignFlow.includes("Big Dist") ||
        bandarDetector.foreignFlowMultiDay.includes("Big Dist")
      ) {
        warnings.push(
          `⚠️ Broker Asing Distribusi Besar (${bandarDetector.foreignFlow || bandarDetector.foreignFlowMultiDay})`
        );
      }

      if (bandarDetector.smartMoneySummary.includes("SMART MONEY ACCUMULATION")) {
        reasons.push(
          "⚡ Smart Money Flow: Broker Asing serok barang dari ritel!"
        );
      } else if (
        bandarDetector.smartMoneySummary.includes("SMART MONEY DISTRIBUTION")
      ) {
        warnings.push(
          "🚨 Smart Money Warning: Broker Asing guyur barang ke ritel!"
        );
      }
    }

    if (tapeReading) {
      const recent = hasRecentTapeData(tapeReading);
      const haka = recent
        ? recentHakaLot(tapeReading)
        : tapeReading.totalHakaLot;
      const haki = recent
        ? recentHakiLot(tapeReading)
        : tapeReading.totalHakiLot;
      const wLabel = recent ? "10 mnt terakhir" : "hari ini";
      if (haka + haki >= TAPE_MIN_LOT) {
        if (haka > haki * 1.5) {
          reasons.push(
            `🏃 Tape Reading (${wLabel}): HAKA masif (${haka}L vs ${haki}L)!`
          );
        } else if (haki > haka * 1.5) {
          warnings.push(
            `🏃 Tape Reading (${wLabel}): HAKI masif (${haki}L vs ${haka}L)!`
          );
        }
      }
    }

    if (spreadTicks >= 4) {
      warnings.push(
        `⚠️ Spread ${spreadTicks} tick — selisih bid/offer lebar, biaya masuk-keluar menggerus profit scalping.`
      );
    }
    if (orderFlow.isOneSided) {
      warnings.push(
        "⚠️ Antrean satu sisi (ARA/ARB) — harga tidak bisa dinilai dari imbalance orderbook."
      );
    } else if (orderFlow.flowConfidence < 0.2 && snapshotCount >= 3) {
      warnings.push(
        "ℹ️ Aliran dana dibaca dari puncak antrean dan belum dikonfirmasi pergerakan harga — sebagian bisa jadi order yang ditarik, bukan transaksi."
      );
    }
    if (orderFlow.hasIceberg) {
      reasons.push(
        "🧊 Order tersembunyi (iceberg) di antrean beli — pembeli besar memecah order agar tidak terlihat."
      );
    }
    if (orderFlow.hasOfferSpoof) {
      reasons.push(
        "👻 Tembok offer sempat hilang tanpa disentuh harga — tekanan jual di layar belum tentu nyata."
      );
    }

    if (thickBidWall && recommendation !== "AVOID") {
      reasons.push(
        `🛡️ Tembok bid tebal di Rp ${formatPrice(thickBidWall.price)} (${formatPrice(thickBidWall.lot)} lot) sebagai penahan harga/support.`
      );
    }
    if (thickWallLevel && targetPrice < thickWallLevel.price) {
      reasons.push(
        `🧱 Terdapat tembok offer tebal di Rp ${formatPrice(thickWallLevel.price)}. Waspada area ini.`
      );
    }

    if (isRetailTrap) {
      warnings.push(
        "⚠️ PERANGKAP RITEL (FAKE ACC): Pembeli teratas didominasi broker ritel. Rawan guyuran dari bandar!"
      );
    }
    if (isPureBandarAcc) {
      reasons.push(
        "🔥 AKUMULASI BANDAR MURNI: Broker bandar/asing agresif serok barang dari ritel yang panik!"
      );
    }
    if (isScalperBandar) {
      reasons.push(
        "⚡ BANDAR SCALPER AKTIF: Broker scalper (MG/CP/AZ) terdeteksi di top buyer. Gerakan sangat cepat!"
      );
      warnings.push(
        "⚡ Peringatan Scalper Bandar: Volatilitas tinggi, jangan hold lama — disiplin Take Profit kilat!"
      );
    }
    if (isSuperMomentum) {
      warnings.push(
        `⚡ PERINGATAN SUPER MOMENTUM: Kereta cepat menuju ARA. Wajib disiplin Stop Loss ketat di Rp ${formatPrice(effectiveStopLoss)} (1-2 tik)!`
      );
    }
    if (isAtPucuk) {
      warnings.push(
        `🛑 ANTI-PUCUK: Saham sudah naik tinggi (+${snapshot.changePercent.toFixed(1)}%) di area High! Dilarang beli di pucuk — tunggu pullback ke support.`
      );
    }
    if (isTrapPullback) {
      warnings.push(
        `🚨 JEBAKAN PULLBACK: Terdeteksi Distribusi Bandar (${bandarDetector?.accdistStatus ?? "HAKI Guyuran"}). Jangan tangkap pisau jatuh!`
      );
    }
    if (isAra) {
      warnings.push(
        "🚨 SAHAM ARA! Tidak bisa dibeli lagi karena sudah limit auto reject atas."
      );
    } else if (
      snapshot.changePercent >= 12.0 &&
      !isAtPucuk &&
      !isSuperMomentum
    ) {
      warnings.push(
        `🔥 Saham sudah naik tinggi (+${snapshot.changePercent.toFixed(1)}%). Waspadai aksi profit taking / guyuran bandar!`
      );
    }
    if (isBelowEma50 && technical.ema50 > 0) {
      warnings.push(
        `📉 Harga di bawah EMA 50 (${formatPrice(technical.ema50)}) — tren mayor BEARISH. Sinyal BUY dikunci, max WATCH.`
      );
    }
    if (hardDropBlock) {
      warnings.push(
        `🔻 Harga sudah drop ${(dropFromHigh * 100).toFixed(1)}% dari high hari ini (${formatPrice(todayHigh)}). Strong Buy dikunci!`
      );
    } else if (dropFromHigh >= 0.02 && !isValidPullback) {
      warnings.push(
        `⬇️ Harga turun ${(dropFromHigh * 100).toFixed(1)}% dari high hari ini. Pertimbangkan tunggu stabilisasi.`
      );
    }
    if (
      !isMarketNotTrading &&
      !isOpeningSession &&
      volumeRatio < 0.7 &&
      technical.volumeRatio > 0
    ) {
      warnings.push(
        `🔇 Volume di bawah rata-rata (${(volumeRatio * 100).toFixed(0)}% normal). Waspada sinyal palsu.`
      );
    }
    if (orderFlow.hasFakeWall) {
      warnings.push("⚠️ Terdeteksi indikasi Fake Wall pada antrean orderbook.");
    }
    if (entryPrice >= bestOffer) {
      warnings.push(
        `⚡ Entry harga offer (hajar kanan) — risiko slippage. Pertimbangkan antre di ${formatPrice(bestBid)} jika mau aman.`
      );
    }
    if (confidencePenalty < 0) {
      warnings.push(
        `⏳ Sedang mengumpulkan data orderbook (${snapshotCount} snapshot). Sinyal belum terkonfirmasi penuh.`
      );
    }
    if (techProvisional) {
      warnings.push(
        `⏳ Candle belum terunduh — indikator teknikal (VWAP, EMA, volume, high hari ini) belum dihitung. Skor dibatasi maksimal ${PROVISIONAL_SCORE_CAP} sampai data tiba.`
      );
    }

    return {
      ticker,
      score: filteredScore,
      recommendation,
      lastPrice: currentPrice,
      changePercent: snapshot.changePercent,
      entryPrice,
      targetPrice,
      stopLoss: effectiveStopLoss,
      riskRewardRatio: rrRatio,
      style,
      estimatedProfitPercent: profitPercent,
      reasons,
      warnings,
      technical,
      orderFlow,
      tapeReading,
      bandarDetector,
      snapshotCount,
      lastUpdated: nowMs,
    };
  },
} as const;
