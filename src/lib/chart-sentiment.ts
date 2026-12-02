import type { BandarDetectorStat } from "@/core/models/analysis";
import type { Candle, TechnicalResult } from "@/core/models/technical";
import {
  FIB_SETUP_STATE_LABEL,
  STRUCTURE_TREND_LABEL,
  type FibLevels,
  type MarketStructure,
  type OrderBlock,
} from "@/core/engine/smart-money-analyzer";
import { PriceFraction } from "@/core/engine/price-fraction";

export type IndicatorSignal = "BULL" | "BEAR" | "NEUTRAL";

export interface IndicatorRow {
  name: string;
  value: string;
  signal: IndicatorSignal;
  detail: string;
}

export type SentimentLabel =
  | "SANGAT BULLISH"
  | "BULLISH"
  | "NETRAL"
  | "BEARISH"
  | "SANGAT BEARISH";

export interface ChartSentimentReport {
  sentimentScore: number; // 0 - 100
  sentimentLabel: SentimentLabel;
  actionBias: "CARI ENTRY BUY" | "TUNGGU KONFIRMASI" | "HINDARI / TAKE PROFIT";
  bullishCount: number;
  neutralCount: number;
  bearishCount: number;
  indicators: IndicatorRow[];
  conclusion: string;
  keyLevels: {
    buyZoneLow: number;
    buyZoneHigh: number;
    targetPrice: number;
    invalidationSl: number;
  };
}

function fmtN(v: number): string {
  return Math.round(v).toLocaleString("en-US").replaceAll(",", ".");
}

export function buildChartSentiment(params: {
  ticker: string;
  candles: Candle[];
  technical: TechnicalResult;
  structure: MarketStructure;
  fibonacci: FibLevels | null;
  orderBlocks: OrderBlock[];
  bandar?: BandarDetectorStat | null;
}): ChartSentimentReport {
  const { ticker, candles, technical, structure, fibonacci, orderBlocks, bandar } =
    params;
  const lastPrice =
    candles[candles.length - 1]?.close || technical.lastClosePrice || 0;

  const indicators: IndicatorRow[] = [];

  // 1. Smart Money Structure (BOS / CHoCH / HH-HL)
  let smcSignal: IndicatorSignal = "NEUTRAL";
  let smcDetail = `Tren struktur ${STRUCTURE_TREND_LABEL[structure.trend]}`;
  if (structure.bosBullish || structure.chochBullish || structure.trend === "BULLISH") {
    smcSignal = "BULL";
    smcDetail = structure.bosBullish
      ? "BOS Bullish terkonfirmasi — struktur naik berlanjut"
      : structure.chochBullish
        ? "CHoCH Bullish — indikasi perubahan karakter ke naik"
        : "Struktur HH + HL (tren naik sehat)";
  } else if (
    structure.bosBearish ||
    structure.chochBearish ||
    structure.trend === "BEARISH"
  ) {
    smcSignal = "BEAR";
    smcDetail = structure.bosBearish
      ? "BOS Bearish — struktur turun berlanjut"
      : structure.chochBearish
        ? "CHoCH Bearish — waspadai pembalikan turun"
        : "Struktur LH + LL (tren turun)";
  }
  indicators.push({
    name: "SMC Struktur",
    value: structure.bosBullish
      ? "BOS Bull"
      : structure.chochBullish
        ? "CHoCH Bull"
        : structure.bosBearish
          ? "BOS Bear"
          : structure.chochBearish
            ? "CHoCH Bear"
            : STRUCTURE_TREND_LABEL[structure.trend],
    signal: smcSignal,
    detail: smcDetail,
  });

  // 2. SMC Order Block Aktif
  const activeBullOb = [...orderBlocks]
    .reverse()
    .find((ob) => ob.bullish && !ob.mitigated);
  const activeBearOb = [...orderBlocks]
    .reverse()
    .find((ob) => !ob.bullish && !ob.mitigated);
  let obSignal: IndicatorSignal = "NEUTRAL";
  let obValue = "Netral";
  let obDetail = "Belum ada order block aktif dekat harga";
  if (activeBullOb && lastPrice >= activeBullOb.low * 0.98 && lastPrice <= activeBullOb.high * 1.04) {
    obSignal = "BULL";
    obValue = `Bull OB ${fmtN(activeBullOb.low)}-${fmtN(activeBullOb.high)}`;
    obDetail = "Harga berada dekat demand zone Bullish Order Block";
  } else if (activeBearOb && lastPrice >= activeBearOb.low * 0.96 && lastPrice <= activeBearOb.high * 1.02) {
    obSignal = "BEAR";
    obValue = `Bear OB ${fmtN(activeBearOb.low)}-${fmtN(activeBearOb.high)}`;
    obDetail = "Harga mendekati supply zone Bearish Order Block";
  } else if (activeBullOb) {
    obValue = `Bull OB ${fmtN(activeBullOb.low)}-${fmtN(activeBullOb.high)}`;
    obDetail = "Support demand instituisi di bawah harga sekarang";
  }
  indicators.push({
    name: "Order Block",
    value: obValue,
    signal: obSignal,
    detail: obDetail,
  });

  // 3. Fibonacci Retracement & Golden Zone
  let fibSignal: IndicatorSignal = "NEUTRAL";
  let fibValue = "Belum terbentuk";
  let fibDetail = "Menunggu swing yang cukup untuk tarikan Fibonacci";
  if (fibonacci) {
    fibValue = `${fibonacci.state} (${fmtN(fibonacci.retrace05)}-${fmtN(fibonacci.retrace0618)})`;
    fibDetail = fibonacci.rationale || FIB_SETUP_STATE_LABEL[fibonacci.state];
    if (fibonacci.inBuyZone || fibonacci.state === "VALID") {
      fibSignal = "BULL";
    } else if (fibonacci.inSellZone || fibonacci.state === "IN_SELL" || fibonacci.state === "OVERSHOOT") {
      fibSignal = "BEAR";
    }
  }
  indicators.push({
    name: "Fibonacci",
    value: fibValue,
    signal: fibSignal,
    detail: fibDetail,
  });

  // 4. EMA 9 / 21 / 50 Alignment
  let emaSignal: IndicatorSignal = "NEUTRAL";
  let emaValue = `EMA9 ${fmtN(technical.ema9)} / EMA21 ${fmtN(technical.ema21)}`;
  let emaDetail = "Harga di area konsolidasi EMA";
  if (technical.ema9 > 0 && technical.ema21 > 0) {
    if (lastPrice > technical.ema9 && technical.ema9 > technical.ema21) {
      emaSignal = "BULL";
      emaDetail =
        technical.ema50 > 0 && lastPrice > technical.ema50
          ? "Bullish stack penuh (Harga > EMA9 > EMA21 & di atas EMA50)"
          : "Bullish stack jangka pendek (Harga > EMA9 > EMA21)";
    } else if (lastPrice < technical.ema9 && technical.ema9 < technical.ema21) {
      emaSignal = "BEAR";
      emaDetail = "Bearish stack (Harga < EMA9 < EMA21)";
    }
  } else {
    emaValue = "-";
  }
  indicators.push({
    name: "EMA 9 / 21",
    value: emaValue,
    signal: emaSignal,
    detail: emaDetail,
  });

  // 5. VWAP Position
  const vwapSignal: IndicatorSignal =
    technical.vwap <= 0
      ? "NEUTRAL"
      : lastPrice >= technical.vwap
        ? "BULL"
        : "BEAR";
  indicators.push({
    name: "VWAP",
    value: technical.vwap > 0 ? `Rp ${fmtN(technical.vwap)}` : "-",
    signal: vwapSignal,
    detail:
      technical.vwap <= 0
        ? "Data volume belum cukup"
        : lastPrice >= technical.vwap
          ? "Harga di atas VWAP — buyer mengontrol rata-rata sesi"
          : "Harga di bawah VWAP — penjual mendominasi rata-rata sesi",
  });

  // 6. MACD Momentum
  const macdSignal: IndicatorSignal =
    technical.macdHistogram > 0
      ? "BULL"
      : technical.macdHistogram < 0
        ? "BEAR"
        : "NEUTRAL";
  indicators.push({
    name: "MACD",
    value: `Hist ${technical.macdHistogram >= 0 ? "+" : ""}${technical.macdHistogram.toFixed(1)}`,
    signal: macdSignal,
    detail:
      macdSignal === "BULL"
        ? "Histogram positif — momentum naik aktif"
        : macdSignal === "BEAR"
          ? "Histogram negatif — tekanan turun"
          : "Momentum datar",
  });

  // 7. Supertrend + MFI
  const stSignal: IndicatorSignal = technical.isSupertrendBullish ? "BULL" : "BEAR";
  indicators.push({
    name: "Supertrend & MFI",
    value: `${technical.isSupertrendBullish ? "Bullish" : "Bearish"} · MFI ${technical.mfi.toFixed(0)}`,
    signal: stSignal,
    detail:
      technical.mfi >= 80
        ? "Arus dana sangat panas (rawan profit taking)"
        : technical.mfi <= 25
          ? "Area jenuh jual (potensi pantulan)"
          : technical.isSupertrendBullish
            ? "Tren Supertrend mengarah naik"
            : "Tren Supertrend mengarah turun",
  });

  // 8. Bandar Detector (bila tersedia)
  if (bandar) {
    const acc = bandar.accdistStatus.toLowerCase();
    const bSignal: IndicatorSignal = acc.includes("acc")
      ? "BULL"
      : acc.includes("dist")
        ? "BEAR"
        : "NEUTRAL";
    indicators.push({
      name: "Bandarmologi",
      value: bandar.accdistStatus,
      signal: bSignal,
      detail: bandar.bandarProfileLabel || bandar.smartMoneySummary || "-",
    });
  }

  const bullishCount = indicators.filter((i) => i.signal === "BULL").length;
  const bearishCount = indicators.filter((i) => i.signal === "BEAR").length;
  const neutralCount = indicators.filter((i) => i.signal === "NEUTRAL").length;
  const total = Math.max(1, indicators.length);

  // Skor sentimen 0-100 (50 = netral)
  const sentimentScore = Math.max(
    0,
    Math.min(100, Math.round(50 + ((bullishCount - bearishCount) / total) * 50))
  );

  let sentimentLabel: SentimentLabel;
  let actionBias: ChartSentimentReport["actionBias"];
  if (sentimentScore >= 75) {
    sentimentLabel = "SANGAT BULLISH";
    actionBias = "CARI ENTRY BUY";
  } else if (sentimentScore >= 60) {
    sentimentLabel = "BULLISH";
    actionBias = "CARI ENTRY BUY";
  } else if (sentimentScore >= 42) {
    sentimentLabel = "NETRAL";
    actionBias = "TUNGGU KONFIRMASI";
  } else if (sentimentScore >= 25) {
    sentimentLabel = "BEARISH";
    actionBias = "HINDARI / TAKE PROFIT";
  } else {
    sentimentLabel = "SANGAT BEARISH";
    actionBias = "HINDARI / TAKE PROFIT";
  }

  // Key Levels dari Fibonacci + Order Block + Support/Resistance
  const rawBuyLow =
    fibonacci && fibonacci.entryLow > 0
      ? fibonacci.entryLow
      : activeBullOb
        ? activeBullOb.low
        : technical.nearestSupport > 0
          ? technical.nearestSupport
          : lastPrice * 0.98;
  const rawBuyHigh =
    fibonacci && fibonacci.entryHigh > 0
      ? fibonacci.entryHigh
      : activeBullOb
        ? activeBullOb.high
        : lastPrice;

  const buyZoneLow = PriceFraction.roundToValidTick(Math.round(Math.min(rawBuyLow, rawBuyHigh)));
  const buyZoneHigh = PriceFraction.roundToValidTick(Math.round(Math.max(rawBuyLow, rawBuyHigh)));
  const rawTarget =
    fibonacci && fibonacci.extension1618 > lastPrice
      ? fibonacci.extension1618
      : technical.nearestResistance > lastPrice
        ? technical.nearestResistance
        : lastPrice * 1.05;
  const targetPrice = PriceFraction.roundToValidTick(Math.round(rawTarget));
  const rawSl = Math.min(buyZoneLow * 0.98, structure.lastSwingLow > 0 ? structure.lastSwingLow * 0.99 : buyZoneLow * 0.97);
  const invalidationSl = Math.max(1, PriceFraction.roundDownToValidTick(Math.round(rawSl)));

  const conclusion =
    actionBias === "CARI ENTRY BUY"
      ? `Sentimen ${ticker} ${sentimentLabel} (${bullishCount} dari ${total} indikator bullish). Struktur ${STRUCTURE_TREND_LABEL[structure.trend]} mendukung pembelian bertahap di zona Rp ${fmtN(buyZoneLow)}–${fmtN(buyZoneHigh)} dengan target Rp ${fmtN(targetPrice)} dan batas stop loss Rp ${fmtN(invalidationSl)}.`
      : actionBias === "TUNGGU KONFIRMASI"
        ? `Sentimen ${ticker} masih NETRAL (${bullishCount} bullish vs ${bearishCount} bearish). Tunggu breakout valid di atas resisten atau pullback bersih ke area support Rp ${fmtN(buyZoneLow)} sebelum masuk posisi.`
        : `Sentimen ${ticker} ${sentimentLabel} (${bearishCount} dari ${total} indikator bearish). Tekanan jual masih dominan — hindari entry baru atau amankan profit/stop loss di bawah Rp ${fmtN(invalidationSl)}.`;

  return {
    sentimentScore,
    sentimentLabel,
    actionBias,
    bullishCount,
    neutralCount,
    bearishCount,
    indicators,
    conclusion,
    keyLevels: {
      buyZoneLow,
      buyZoneHigh,
      targetPrice,
      invalidationSl,
    },
  };
}
