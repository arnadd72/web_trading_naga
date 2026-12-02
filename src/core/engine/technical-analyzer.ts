import {
  createTechnicalResult,
  technicalWithPrice,
  type Candle,
  type TechnicalResult,
} from "@/core/models/technical";
import { SmartMoneyAnalyzer } from "@/core/engine/smart-money-analyzer";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/TechnicalAnalyzer.kt`. */

const WIB_OFFSET_SEC = 7 * 3600;

function dayIndex(tsSec: number): number {
  return Math.trunc((tsSec + WIB_OFFSET_SEC) / 86400);
}

function average(nums: number[]): number {
  if (nums.length === 0) return 0;
  let sum = 0;
  for (const n of nums) sum += n;
  return sum / nums.length;
}

function computeVolumeRatio(today: Candle[], prev: Candle[]): number {
  const n = today.length;
  if (n === 0) return 1.0;
  let todayVol = 0;
  for (const c of today) todayVol += c.volume;
  if (todayVol <= 0) return 1.0;

  const grouped = new Map<number, Candle[]>();
  for (const c of prev) {
    const d = dayIndex(c.timestamp);
    const list = grouped.get(d);
    if (list) list.push(c);
    else grouped.set(d, [c]);
  }

  const sortedDays = Array.from(grouped.keys()).sort((a, b) => a - b);
  const last5 = sortedDays.slice(-5).map((d) => grouped.get(d)!);
  const perDay: number[] = [];
  for (const day of last5) {
    if (day.length < n) continue;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += day[i].volume;
    if (sum > 0) perDay.push(sum);
  }
  if (perDay.length === 0) return 1.0;
  return todayVol / average(perDay);
}

function calculateVWAP(candles: Candle[]): number {
  if (candles.length === 0) return 0;
  let cumulativeTypicalPriceVolume = 0;
  let cumulativeVolume = 0;
  for (const candle of candles) {
    const typicalPrice = (candle.high + candle.low + candle.close) / 3.0;
    cumulativeTypicalPriceVolume += typicalPrice * candle.volume;
    cumulativeVolume += candle.volume;
  }
  return cumulativeVolume > 0
    ? cumulativeTypicalPriceVolume / cumulativeVolume
    : 0;
}

function calculateMFI(candles: Candle[], period: number): number {
  if (candles.length <= period) return 50.0;
  let positiveMoneyFlow = 0;
  let negativeMoneyFlow = 0;
  const subset = candles.slice(-(period + 1));
  for (let i = 1; i < subset.length; i++) {
    const prev = subset[i - 1];
    const curr = subset[i];
    const prevTypical = (prev.high + prev.low + prev.close) / 3.0;
    const currTypical = (curr.high + curr.low + curr.close) / 3.0;
    const moneyFlow = currTypical * curr.volume;
    if (currTypical > prevTypical) positiveMoneyFlow += moneyFlow;
    else if (currTypical < prevTypical) negativeMoneyFlow += moneyFlow;
  }
  if (negativeMoneyFlow === 0) return 100.0;
  const moneyFlowRatio = positiveMoneyFlow / negativeMoneyFlow;
  return 100.0 - 100.0 / (1.0 + moneyFlowRatio);
}

function calculateEMA(data: number[], period: number): number[] {
  if (data.length === 0) return [];
  const k = 2.0 / (period + 1);
  const emaList: number[] = [];
  let ema = average(data.slice(0, period));
  emaList.push(ema);
  for (let i = period; i < data.length; i++) {
    ema = data[i] * k + ema * (1 - k);
    emaList.push(ema);
  }
  return emaList;
}

function calculateBollingerBands(
  data: number[],
  period: number,
  mult: number
): [number, number, number] {
  const subset = data.slice(-period);
  const sma = average(subset);
  const variance = average(subset.map((v) => (v - sma) * (v - sma)));
  const stdDev = Math.sqrt(variance);
  return [sma + mult * stdDev, sma, sma - mult * stdDev];
}

function calculateMACD(
  data: number[],
  fast: number,
  slow: number,
  signal: number
): [number, number, number] {
  const fastEMA = calculateEMA(data, fast);
  const slowEMA = calculateEMA(data, slow);
  const minSize = Math.min(fastEMA.length, slowEMA.length);

  const macdLineValues: number[] = [];
  for (let i = 0; i < minSize; i++) {
    macdLineValues.push(
      fastEMA[fastEMA.length - minSize + i] -
        slowEMA[slowEMA.length - minSize + i]
    );
  }

  const signalEMA = calculateEMA(macdLineValues, signal);
  const lastMacd = macdLineValues[macdLineValues.length - 1] ?? 0;
  const lastSignal = signalEMA[signalEMA.length - 1] ?? 0;
  return [lastMacd, lastSignal, lastMacd - lastSignal];
}

function calculateSupertrend(
  highs: number[],
  lows: number[],
  closes: number[],
  period: number,
  mult: number
): [number, boolean] {
  if (closes.length <= period) {
    return [closes[closes.length - 1] ?? 0, true];
  }

  const trList: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.max(
        Math.abs(highs[i] - closes[i - 1]),
        Math.abs(lows[i] - closes[i - 1])
      )
    );
    trList.push(tr);
  }

  const atrList: number[] = [];
  let currentATR = average(trList.slice(0, period));
  atrList.push(currentATR);
  for (let i = period; i < trList.length; i++) {
    currentATR = (currentATR * (period - 1) + trList[i]) / period;
    atrList.push(currentATR);
  }

  let finalUpperBand = 0;
  let finalLowerBand = 0;
  let isBullish = true;

  for (let i = period; i < closes.length; i++) {
    const hl2 = (highs[i] + lows[i]) / 2.0;
    const atr = atrList[i - period];
    const basicUpperBand = hl2 + mult * atr;
    const basicLowerBand = hl2 - mult * atr;
    const prevClose = closes[i - 1];

    if (finalUpperBand === 0) {
      finalUpperBand = basicUpperBand;
      finalLowerBand = basicLowerBand;
      isBullish = closes[i] > finalUpperBand;
    }

    const newFinalUpperBand =
      basicUpperBand < finalUpperBand || prevClose > finalUpperBand
        ? basicUpperBand
        : finalUpperBand;
    const newFinalLowerBand =
      basicLowerBand > finalLowerBand || prevClose < finalLowerBand
        ? basicLowerBand
        : finalLowerBand;

    if (isBullish && closes[i] <= newFinalLowerBand) {
      isBullish = false;
    } else if (!isBullish && closes[i] >= newFinalUpperBand) {
      isBullish = true;
    }

    finalUpperBand = newFinalUpperBand;
    finalLowerBand = newFinalLowerBand;
  }

  return [isBullish ? finalLowerBand : finalUpperBand, isBullish];
}

function calculateFibonacci(high: number, low: number): Record<string, number> {
  const diff = high - low;
  return {
    "0.0% (High)": high,
    "23.6%": high - diff * 0.236,
    "38.2%": high - diff * 0.382,
    "50.0%": high - diff * 0.5,
    "61.8%": high - diff * 0.618,
    "78.6%": high - diff * 0.786,
    "100% (Low)": low,
  };
}

export const TechnicalAnalyzer = {
  analyze(
    ticker: string,
    candles: Candle[],
    currentPrice: number
  ): TechnicalResult {
    if (candles.length < 26) {
      return createTechnicalResult({
        ticker,
        lastClosePrice: currentPrice,
        isProvisional: true,
      });
    }

    const closes = candles.map((c) => c.close);
    const highs = candles.map((c) => c.high);
    const lows = candles.map((c) => c.low);

    const priceToUse =
      currentPrice > 0 ? currentPrice : closes[closes.length - 1];

    const lastDay = dayIndex(candles[candles.length - 1].timestamp);
    const todayCandles = candles.filter((c) => dayIndex(c.timestamp) === lastDay);
    const prevCandles = candles.filter((c) => dayIndex(c.timestamp) < lastDay);
    const prevDayIdx =
      prevCandles.length > 0
        ? dayIndex(prevCandles[prevCandles.length - 1].timestamp)
        : null;
    const prevDayCandles =
      prevDayIdx !== null
        ? prevCandles.filter((c) => dayIndex(c.timestamp) === prevDayIdx)
        : [];

    const vwapValue = calculateVWAP(
      todayCandles.length > 0 ? todayCandles : candles
    );
    const mfiValue = calculateMFI(candles, 14);
    const volumeRatio = computeVolumeRatio(todayCandles, prevCandles);

    const todayHighVal =
      todayCandles.length > 0
        ? Math.max(...todayCandles.map((c) => c.high))
        : priceToUse;
    const todayLowVal =
      todayCandles.length > 0
        ? Math.min(...todayCandles.map((c) => c.low))
        : priceToUse;
    const prevCloseVal = prevDayCandles[prevDayCandles.length - 1]?.close ?? 0;
    const prevHighVal =
      prevDayCandles.length > 0
        ? Math.max(...prevDayCandles.map((c) => c.high))
        : 0;
    const prevLowVal =
      prevDayCandles.length > 0
        ? Math.min(...prevDayCandles.map((c) => c.low))
        : 0;

    const firstSecOfDay =
      todayCandles.length > 0
        ? (todayCandles[0].timestamp + WIB_OFFSET_SEC) % 86400
        : -1;
    const hasOpeningRange =
      todayCandles.length >= 2 &&
      firstSecOfDay >= 0 &&
      firstSecOfDay <= 9 * 3600 + 30 * 60;
    const orHigh = hasOpeningRange
      ? Math.max(todayCandles[0].high, todayCandles[1].high)
      : 0;
    const orLow = hasOpeningRange
      ? Math.min(todayCandles[0].low, todayCandles[1].low)
      : 0;

    const ma5Value =
      closes.length >= 5 ? average(closes.slice(-5)) : average(closes);
    const ma9Value =
      closes.length >= 9 ? average(closes.slice(-9)) : average(closes);
    const ma20Value =
      closes.length >= 20 ? average(closes.slice(-20)) : average(closes);

    const ema9Values = calculateEMA(closes, 9);
    const ema21Values = calculateEMA(closes, 21);
    const lastEma9 = ema9Values[ema9Values.length - 1];
    const lastEma21 = ema21Values[ema21Values.length - 1];

    let emaScore = 0;
    if (priceToUse > lastEma9 && lastEma9 > lastEma21) emaScore = 6;
    else if (priceToUse > lastEma9 && lastEma9 <= lastEma21) emaScore = 4;
    else if (priceToUse > lastEma21) emaScore = 2;

    const [bbUpper, bbMiddle, bbLower] = calculateBollingerBands(closes, 20, 2.0);
    let bbScore = 0;
    if (priceToUse <= bbLower * 1.01) bbScore = 6;
    else if (priceToUse >= bbLower && priceToUse <= bbMiddle) bbScore = 4;
    else if (priceToUse >= bbMiddle && priceToUse <= bbUpper * 0.98) bbScore = 3;
    else bbScore = 1;

    const [macdLine, macdSignal, macdHist] = calculateMACD(closes, 12, 26, 9);
    let macdScore = 0;
    if (macdLine > macdSignal && macdHist > 0) macdScore = 6;
    else if (macdLine > macdSignal && macdHist <= 0) macdScore = 4;
    else if (macdLine > 0) macdScore = 2;

    const [stValue, isSupertrendBullish] = calculateSupertrend(
      highs,
      lows,
      closes,
      10,
      3.0
    );
    const supertrendScore = isSupertrendBullish ? 6 : 0;

    const ema50Value =
      closes.length >= 50
        ? calculateEMA(closes, 50)[calculateEMA(closes, 50).length - 1]
        : 0;
    const isBelowEma50 = ema50Value > 0 && priceToUse < ema50Value;

    const fib = SmartMoneyAnalyzer.computeFibonacci(candles, 110);
    const premier = fib.premierLeg;
    const secondary = fib.secondaryLeg;

    const fibLevels: Record<string, number> = premier
      ? {
          "High Premier": premier.endPrice,
          "50.0%": premier.level05,
          "61.8%": premier.level0618,
          "85.0%": premier.level085,
          "Low Premier": premier.startPrice,
        }
      : calculateFibonacci(
          Math.max(...highs.slice(-50)),
          Math.min(...lows.slice(-50))
        );

    const structuralRaw: number[] = [];
    if (premier) {
      structuralRaw.push(
        premier.startPrice,
        premier.level0618,
        premier.level05,
        premier.endPrice
      );
    }
    if (secondary) {
      structuralRaw.push(secondary.zoneLow, secondary.zoneHigh);
    }
    structuralRaw.push(
      prevCloseVal,
      prevHighVal,
      prevLowVal,
      todayHighVal,
      todayLowVal,
      orHigh,
      orLow,
      stValue
    );
    const structuralLevels = Array.from(
      new Set(structuralRaw.filter((v) => v > 0))
    );
    const dynamicLevels = [
      vwapValue,
      lastEma9,
      lastEma21,
      bbLower,
      bbUpper,
    ].filter((v) => v > 0);

    let fibScore: number;
    if (!premier) fibScore = 2;
    else if (fib.state === "OVERSHOOT") fibScore = 0;
    else if (fib.state === "IN_SELL") fibScore = 1;
    else if (fib.state === "VALID") {
      fibScore = priceToUse <= fib.entryHigh * 1.01 ? 6 : 3;
    } else {
      fibScore = Math.abs(priceToUse - fib.entryHigh) / priceToUse < 0.015 ? 3 : 2;
    }

    const totalScore = Math.max(
      0,
      Math.min(30, emaScore + bbScore + macdScore + supertrendScore + fibScore)
    );

    const base = createTechnicalResult({
      ticker,
      lastClosePrice: closes[closes.length - 1] ?? currentPrice,
      vwap: vwapValue,
      mfi: mfiValue,
      ma5: ma5Value,
      ma9: ma9Value,
      ma20: ma20Value,
      ema9: lastEma9,
      ema21: lastEma21,
      emaScore,
      bbUpper,
      bbMiddle,
      bbLower,
      bbScore,
      macdLine,
      macdSignal,
      macdHistogram: macdHist,
      macdScore,
      supertrendValue: stValue,
      isSupertrendBullish,
      supertrendScore,
      fibLevels,
      fibScore,
      ema50: ema50Value,
      isBelowEma50,
      volumeRatio,
      todayHigh: todayHighVal,
      todayLow: todayLowVal,
      prevClose: prevCloseVal,
      prevDayHigh: prevHighVal,
      prevDayLow: prevLowVal,
      openingRangeHigh: orHigh,
      openingRangeLow: orLow,
      fibState: fib.state,
      fibBuyLow: premier ? fib.entryLow : 0,
      fibBuyHigh: premier ? fib.entryHigh : 0,
      fibSellLow: fib.sellLow,
      fibSellHigh: fib.sellHigh,
      fibSellProvisional: fib.secondaryLegProvisional,
      structuralLevels,
      dynamicLevels,
      totalScore,
    });

    const withP = technicalWithPrice(base, priceToUse);
    return {
      ...withP,
      lastClosePrice: closes[closes.length - 1] ?? currentPrice,
    };
  },
} as const;
