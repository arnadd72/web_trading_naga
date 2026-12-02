import { PriceFraction } from "@/core/engine/price-fraction";

/** Port 1:1 dari `TechnicalData.kt` + `CandleTimeframe` di `YahooFinanceRepository.kt`. */

export interface Candle {
  /** Unix timestamp dalam DETIK (bukan milidetik). */
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type CandleTimeframeKey =
  | "INTRADAY"
  | "INTRADAY_BULAN1"
  | "BULAN1"
  | "BULAN3"
  | "BULAN6";

export interface CandleTimeframeInfo {
  key: CandleTimeframeKey;
  label: string;
  interval: "15m" | "60m" | "1d";
  range: string;
  analysisWindow: number;
  horizon: string;
  cacheKey: string;
  isDaily: boolean;
}

export const CANDLE_TIMEFRAMES: Record<CandleTimeframeKey, CandleTimeframeInfo> = {
  INTRADAY: {
    key: "INTRADAY",
    label: "15M",
    interval: "15m",
    range: "5d",
    analysisWindow: 120,
    horizon: "~5 hari",
    cacheKey: "15m|5d",
    isDaily: false,
  },
  INTRADAY_BULAN1: {
    key: "INTRADAY_BULAN1",
    label: "15M",
    interval: "15m",
    range: "1mo",
    analysisWindow: 100,
    horizon: "~1 bulan",
    cacheKey: "15m|1mo",
    isDaily: false,
  },
  BULAN1: {
    key: "BULAN1",
    label: "1H",
    interval: "60m",
    range: "1mo",
    analysisWindow: 100,
    horizon: "~1 bulan",
    cacheKey: "60m|1mo",
    isDaily: false,
  },
  BULAN3: {
    key: "BULAN3",
    label: "1D",
    interval: "1d",
    range: "3mo",
    analysisWindow: 100,
    horizon: "~3 bulan",
    cacheKey: "1d|3mo",
    isDaily: true,
  },
  BULAN6: {
    key: "BULAN6",
    label: "1D",
    interval: "1d",
    range: "6mo",
    analysisWindow: 100,
    horizon: "~6 bulan",
    cacheKey: "1d|6mo",
    isDaily: true,
  },
};

export interface TechnicalResult {
  ticker: string;
  lastClosePrice: number;
  vwap: number;
  mfi: number;

  ma5: number;
  ma9: number;
  ma20: number;

  ema9: number;
  ema21: number;
  emaScore: number; // 0 - 6

  bbUpper: number;
  bbMiddle: number;
  bbLower: number;
  bbScore: number; // 0 - 6

  macdLine: number;
  macdSignal: number;
  macdHistogram: number;
  macdScore: number; // 0 - 6

  supertrendValue: number;
  isSupertrendBullish: boolean;
  supertrendScore: number; // 0 - 6

  fibLevels: Record<string, number>;
  fibScore: number; // 0 - 6
  nearestResistance: number;
  nearestSupport: number;

  nearestResistance2: number;
  nearestSupport2: number;

  // === Filter Penguatan Sinyal (5-Layer) ===
  ema50: number;
  isBelowEma50: boolean;
  volumeRatio: number;
  todayHigh: number;
  prevHighScore: number;

  // === Level harian & Fibonacci dua tarikan (premier/sekunder) ===
  todayLow: number;
  prevClose: number;
  prevDayHigh: number;
  prevDayLow: number;
  openingRangeHigh: number;
  openingRangeLow: number;
  /** NONE / WAITING / VALID / OVERSHOOT / IN_SELL (kosong = belum dihitung). */
  fibState: string;
  fibBuyLow: number;
  fibBuyHigh: number;
  fibSellLow: number;
  fibSellHigh: number;
  fibSellProvisional: boolean;

  isProvisional: boolean;

  structuralLevels: number[];
  dynamicLevels: number[];

  totalScore: number; // 0 - 30
}

export function createTechnicalResult(
  partial: Partial<TechnicalResult> & { ticker: string }
): TechnicalResult {
  return {
    lastClosePrice: 0,
    vwap: 0,
    mfi: 0,
    ma5: 0,
    ma9: 0,
    ma20: 0,
    ema9: 0,
    ema21: 0,
    emaScore: 0,
    bbUpper: 0,
    bbMiddle: 0,
    bbLower: 0,
    bbScore: 0,
    macdLine: 0,
    macdSignal: 0,
    macdHistogram: 0,
    macdScore: 0,
    supertrendValue: 0,
    isSupertrendBullish: false,
    supertrendScore: 0,
    fibLevels: {},
    fibScore: 0,
    nearestResistance: 0,
    nearestSupport: 0,
    nearestResistance2: 0,
    nearestSupport2: 0,
    ema50: 0,
    isBelowEma50: false,
    volumeRatio: 1.0,
    todayHigh: 0,
    prevHighScore: 0,
    todayLow: 0,
    prevClose: 0,
    prevDayHigh: 0,
    prevDayLow: 0,
    openingRangeHigh: 0,
    openingRangeLow: 0,
    fibState: "",
    fibBuyLow: 0,
    fibBuyHigh: 0,
    fibSellLow: 0,
    fibSellHigh: 0,
    fibSellProvisional: false,
    isProvisional: false,
    structuralLevels: [],
    dynamicLevels: [],
    totalScore: 0,
    ...partial,
  };
}

/** Port 1:1 `TechnicalResult.withPrice(price)`. */
export function technicalWithPrice(
  tech: TechnicalResult,
  price: number
): TechnicalResult {
  if (price <= 0) return tech;
  if (tech.structuralLevels.length === 0 && tech.dynamicLevels.length === 0) {
    return { ...tech, lastClosePrice: price };
  }

  const belowStruct = tech.structuralLevels.filter((v) => v < price);
  const aboveStruct = tech.structuralLevels.filter((v) => v > price);
  const s1 = belowStruct.length > 0 ? Math.max(...belowStruct) : price * 0.97;
  const r1 = aboveStruct.length > 0 ? Math.min(...aboveStruct) : price * 1.03;

  const belowDyn = tech.dynamicLevels.filter((v) => v > 0 && v <= price);
  const aboveDyn = tech.dynamicLevels.filter((v) => v > price);
  const s2 = belowDyn.length > 0 ? Math.max(...belowDyn) : s1;
  const r2 = aboveDyn.length > 0 ? Math.min(...aboveDyn) : r1;

  return {
    ...tech,
    lastClosePrice: price,
    nearestSupport: PriceFraction.roundDownToValidTick(Math.trunc(s1)),
    nearestResistance: PriceFraction.roundUpToValidTick(Math.trunc(r1)),
    nearestSupport2: PriceFraction.roundDownToValidTick(Math.trunc(s2)),
    nearestResistance2: PriceFraction.roundUpToValidTick(Math.trunc(r2)),
    isBelowEma50: tech.ema50 > 0 ? price < tech.ema50 : tech.isBelowEma50,
  };
}
