import type { Candle } from "@/core/models/technical";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/SmartMoneyAnalyzer.kt`. */

export interface SwingPoint {
  index: number;
  price: number;
  isHigh: boolean;
}

export type StructureTrend = "BULLISH" | "BEARISH" | "RANGING";

export const STRUCTURE_TREND_LABEL: Record<StructureTrend, string> = {
  BULLISH: "Bullish",
  BEARISH: "Bearish",
  RANGING: "Ranging",
};

export interface MarketStructure {
  trend: StructureTrend;
  labels: string[];
  lastSwingHigh: number;
  lastSwingLow: number;
  bosBullish: boolean;
  bosBearish: boolean;
  chochBullish: boolean;
  chochBearish: boolean;
}

export interface OrderBlock {
  bullish: boolean;
  high: number;
  low: number;
  index: number;
  mitigated: boolean;
  mid: number;
}

export type FibKind = "PREMIER" | "SECONDARY";

export type FibSetupState =
  | "NONE"
  | "WAITING"
  | "VALID"
  | "OVERSHOOT"
  | "IN_SELL";

export const FIB_SETUP_STATE_LABEL: Record<FibSetupState, string> = {
  NONE: "Pola premier belum terbentuk",
  WAITING: "Menunggu koreksi ke 0,5",
  VALID: "Konfirmasi beli (0,5 - 0,618)",
  OVERSHOOT: "Gagal - menembus 0,618",
  IN_SELL: "Harga di zona jual 0,5 - 0,618",
};

export interface FibLeg {
  kind: FibKind;
  startPrice: number;
  endPrice: number;
  isUp: boolean;
  level05: number;
  level0618: number;
  level085: number;
  extension1618: number;
  range: number;
  zoneLow: number;
  zoneHigh: number;
}

export interface FibLevels {
  legHigh: number;
  legLow: number;
  retrace05: number;
  retrace0618: number;
  retrace085: number;
  extension1618: number;
  nearestLabel: string;
  nearestDistancePercent: number;
  inGoldenZone: boolean;
  inDeepZone: boolean;
  premierLeg: FibLeg | null;
  secondaryLeg: FibLeg | null;
  state: FibSetupState;
  inBuyZone: boolean;
  inSellZone: boolean;
  entryLow: number;
  entryHigh: number;
  sellLow: number;
  sellHigh: number;
  secondaryLegProvisional: boolean;
  rationale: string;
}

const MIN_SWINGS = 4;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function fmtPrice(value: number): string {
  return Math.round(value)
    .toLocaleString("en-US")
    .replaceAll(",", ".");
}

function makeLeg(
  kind: FibKind,
  start: number,
  end: number,
  isUp: boolean
): FibLeg {
  const range = end - start;
  const level05 = end - 0.5 * range;
  const level0618 = end - 0.618 * range;
  const level085 = end - 0.85 * range;
  return {
    kind,
    startPrice: start,
    endPrice: end,
    isUp,
    level05,
    level0618,
    level085,
    extension1618: isUp ? start + 1.618 * range : start - 1.618 * range,
    range: Math.abs(range),
    zoneLow: Math.min(level05, level0618),
    zoneHigh: Math.max(level05, level0618),
  };
}

function emptyFib(window: Candle[] = []): FibLevels {
  const hi = window.length > 0 ? Math.max(...window.map((c) => c.high)) : 0;
  const lo = window.length > 0 ? Math.min(...window.map((c) => c.low)) : 0;
  return {
    legHigh: hi,
    legLow: lo,
    retrace05: hi,
    retrace0618: hi,
    retrace085: hi,
    extension1618: hi,
    nearestLabel: "-",
    nearestDistancePercent: 100.0,
    inGoldenZone: false,
    inDeepZone: false,
    premierLeg: null,
    secondaryLeg: null,
    state: "NONE",
    inBuyZone: false,
    inSellZone: false,
    entryLow: 0,
    entryHigh: 0,
    sellLow: 0,
    sellHigh: 0,
    secondaryLegProvisional: false,
    rationale:
      "Pola premier belum terbentuk (belum ada kenaikan signifikan setelah swing low).",
  };
}

function adaptiveImpulseThreshold(candles: Candle[], lookahead: number): number {
  if (candles.length < lookahead + 1) return 0.8;

  let sum = 0;
  let count = 0;
  for (let i = 0; i < candles.length - lookahead; i++) {
    const base = candles[i].low;
    if (base <= 0) continue;
    let hi = -Number.MAX_VALUE;
    for (let j = i + 1; j <= i + lookahead; j++) {
      if (candles[j].high > hi) hi = candles[j].high;
    }
    if (hi > -Number.MAX_VALUE) {
      sum += ((hi - base) / base) * 100.0;
      count++;
    }
  }
  if (count === 0) return 0.8;
  return clamp((sum / count) * 0.8, 0.5, 3.0);
}

function isMitigated(
  candles: Candle[],
  fromIndex: number,
  high: number,
  low: number
): boolean {
  for (let j = fromIndex; j < candles.length; j++) {
    if (candles[j].low <= high && candles[j].high >= low) return true;
  }
  return false;
}

function zigZagReversalThreshold(window: Candle[]): number {
  let sum = 0;
  let count = 0;
  for (const c of window) {
    if (c.low <= 0) continue;
    sum += ((c.high - c.low) / c.low) * 100.0;
    count++;
  }
  if (count === 0) return 1.0;
  return clamp((sum / count) * 1.5, 0.6, 3.0);
}

function lowestPriorLow(
  window: Candle[],
  swingLows: SwingPoint[],
  zigzagLows: SwingPoint[],
  beforeIndex: number
): [number, number] | null {
  for (let i = zigzagLows.length - 1; i >= 0; i--) {
    if (zigzagLows[i].index < beforeIndex) {
      return [zigzagLows[i].index, zigzagLows[i].price];
    }
  }
  let bestSwing: SwingPoint | null = null;
  for (const sl of swingLows) {
    if (sl.index < beforeIndex) {
      if (!bestSwing || sl.price < bestSwing.price) bestSwing = sl;
    }
  }
  if (bestSwing) return [bestSwing.index, bestSwing.price];
  if (beforeIndex <= 0) return null;

  let minIdx = 0;
  for (let i = 1; i < beforeIndex; i++) {
    if (window[i].low < window[minIdx].low) minIdx = i;
  }
  return [minIdx, window[minIdx].low];
}

function findPremierLeg(
  window: Candle[],
  highs: SwingPoint[],
  swingLows: SwingPoint[],
  zigzagLows: SwingPoint[]
): [number, number] | null {
  const minImpulse = adaptiveImpulseThreshold(window, 5);

  let lastHigh: SwingPoint | null = null;
  for (let i = highs.length - 1; i >= 0; i--) {
    if (highs[i].index > 0) {
      lastHigh = highs[i];
      break;
    }
  }

  if (lastHigh) {
    const anchor = lowestPriorLow(window, swingLows, zigzagLows, lastHigh.index);
    if (anchor) {
      const [lowIndex, lowPrice] = anchor;
      if (lowPrice > 0) {
        const impulse = ((lastHigh.price - lowPrice) / lowPrice) * 100.0;
        if (impulse >= minImpulse) return [lowIndex, lastHigh.index];
      }
    }
  }

  for (let i = highs.length - 1; i >= 0; i--) {
    const high = highs[i];
    if (high.index <= 0 || high.index === lastHigh?.index) continue;
    const anchor = lowestPriorLow(window, swingLows, zigzagLows, high.index);
    if (!anchor) continue;
    const [lowIndex, lowPrice] = anchor;
    if (lowPrice <= 0) continue;
    const impulse = ((high.price - lowPrice) / lowPrice) * 100.0;
    if (impulse >= minImpulse) return [lowIndex, high.index];
  }

  return null;
}

export const SmartMoneyAnalyzer = {
  findSwings(candles: Candle[], lookback = 2): SwingPoint[] {
    const out: SwingPoint[] = [];
    if (candles.length < lookback * 2 + 1) return out;

    for (let i = lookback; i < candles.length - lookback; i++) {
      let isHigh = true;
      let isLow = true;
      for (let j = 1; j <= lookback; j++) {
        if (
          candles[i].high <= candles[i - j].high ||
          candles[i].high <= candles[i + j].high
        ) {
          isHigh = false;
        }
        if (
          candles[i].low >= candles[i - j].low ||
          candles[i].low >= candles[i + j].low
        ) {
          isLow = false;
        }
      }
      if (isHigh) out.push({ index: i, price: candles[i].high, isHigh: true });
      if (isLow) out.push({ index: i, price: candles[i].low, isHigh: false });
    }
    return out.sort((a, b) => a.index - b.index);
  },

  findSwingsAdaptive(candles: Candle[], preferred: number): SwingPoint[] {
    let lookback = Math.max(1, preferred);
    let swings = this.findSwings(candles, lookback);
    while (swings.length < MIN_SWINGS && lookback > 1) {
      lookback--;
      swings = this.findSwings(candles, lookback);
    }
    return swings;
  },

  analyzeStructure(candles: Candle[], lookback = 3): MarketStructure {
    const swings = this.findSwingsAdaptive(candles, lookback);
    const highs = swings.filter((s) => s.isHigh);
    const lows = swings.filter((s) => !s.isHigh);

    const labels: string[] = [];
    let prevHigh: number | null = null;
    let prevLow: number | null = null;

    for (const sp of swings) {
      if (sp.isHigh) {
        labels.push(
          prevHigh === null ? "H" : sp.price > prevHigh ? "HH" : "LH"
        );
        prevHigh = sp.price;
      } else {
        labels.push(prevLow === null ? "L" : sp.price > prevLow ? "HL" : "LL");
        prevLow = sp.price;
      }
    }

    const recent = labels.slice(-4);
    const bulls = recent.filter((l) => l === "HH" || l === "HL").length;
    const bears = recent.filter((l) => l === "LH" || l === "LL").length;

    let trend: StructureTrend;
    if (bulls > 0 && bears === 0) trend = "BULLISH";
    else if (bears > 0 && bulls === 0) trend = "BEARISH";
    else if (bulls > bears) trend = "BULLISH";
    else if (bears > bulls) trend = "BEARISH";
    else trend = "RANGING";

    const lastSwingHigh =
      highs[highs.length - 1]?.price ??
      (candles.length > 0 ? Math.max(...candles.map((c) => c.high)) : 0);
    const lastSwingLow =
      lows[lows.length - 1]?.price ??
      (candles.length > 0 ? Math.min(...candles.map((c) => c.low)) : 0);
    const lastClose = candles[candles.length - 1]?.close ?? 0;

    let bosBullish = false;
    let bosBearish = false;
    let chochBullish = false;
    let chochBearish = false;

    if (trend === "BULLISH") {
      bosBullish = lastClose > lastSwingHigh;
      chochBearish = lastClose < lastSwingLow;
    } else if (trend === "BEARISH") {
      bosBearish = lastClose < lastSwingLow;
      chochBullish = lastClose > lastSwingHigh;
    } else {
      chochBullish = lastClose > lastSwingHigh;
      chochBearish = lastClose < lastSwingLow;
    }

    return {
      trend,
      labels,
      lastSwingHigh,
      lastSwingLow,
      bosBullish,
      bosBearish,
      chochBullish,
      chochBearish,
    };
  },

  findOrderBlocks(
    candles: Candle[],
    lookahead = 5,
    impulsePercent = -1.0
  ): OrderBlock[] {
    const out: OrderBlock[] = [];
    if (candles.length < lookahead + 2) return out;

    const threshold =
      impulsePercent > 0
        ? impulsePercent
        : adaptiveImpulseThreshold(candles, lookahead);

    for (let i = 0; i < candles.length - lookahead - 1; i++) {
      const c = candles[i];
      if (c.low <= 0) continue;

      const isBearish = c.close < c.open;
      const isBullish = c.close > c.open;

      let futureHigh = -Number.MAX_VALUE;
      let futureLow = Number.MAX_VALUE;
      const endJ = Math.min(i + lookahead, candles.length - 1);
      for (let j = i + 1; j <= endJ; j++) {
        if (candles[j].high > futureHigh) futureHigh = candles[j].high;
        if (candles[j].low < futureLow) futureLow = candles[j].low;
      }

      if (isBearish && c.high > 0) {
        const movePct = ((futureHigh - c.high) / c.high) * 100.0;
        if (movePct >= threshold) {
          out.push({
            bullish: true,
            high: c.high,
            low: c.low,
            index: i,
            mitigated: isMitigated(candles, i + lookahead, c.high, c.low),
            mid: (c.high + c.low) / 2.0,
          });
        }
      }
      if (isBullish) {
        const movePct = ((c.low - futureLow) / c.low) * 100.0;
        if (movePct >= threshold) {
          out.push({
            bullish: false,
            high: c.high,
            low: c.low,
            index: i,
            mitigated: isMitigated(candles, i + lookahead, c.high, c.low),
            mid: (c.high + c.low) / 2.0,
          });
        }
      }
    }
    return out;
  },

  findZigZagPivots(candles: Candle[], thresholdPercent: number): SwingPoint[] {
    if (candles.length < 2) return [];
    const th = Math.max(0.01, thresholdPercent);
    const out: SwingPoint[] = [];

    let dir = 0;
    let maxIdx = 0;
    let maxPrice = candles[0].high;
    let minIdx = 0;
    let minPrice = candles[0].low;

    for (let k = 1; k < candles.length; k++) {
      const h = candles[k].high;
      const l = candles[k].low;
      if (h > maxPrice) {
        maxPrice = h;
        maxIdx = k;
      }
      if (l < minPrice) {
        minPrice = l;
        minIdx = k;
      }

      const dropFromMax =
        maxPrice > 0 ? ((maxPrice - l) / maxPrice) * 100.0 : 0;
      const riseFromMin =
        minPrice > 0 ? ((h - minPrice) / minPrice) * 100.0 : 0;

      if (dir === 0) {
        if (riseFromMin >= th && minIdx < maxIdx) {
          out.push({ index: minIdx, price: minPrice, isHigh: false });
          dir = 1;
          maxIdx = k;
          maxPrice = h;
        } else if (dropFromMax >= th && maxIdx < minIdx) {
          out.push({ index: maxIdx, price: maxPrice, isHigh: true });
          dir = -1;
          minIdx = k;
          minPrice = l;
        }
      } else if (dir === 1) {
        if (dropFromMax >= th) {
          out.push({ index: maxIdx, price: maxPrice, isHigh: true });
          dir = -1;
          minIdx = k;
          minPrice = l;
        }
      } else {
        if (riseFromMin >= th) {
          out.push({ index: minIdx, price: minPrice, isHigh: false });
          dir = 1;
          maxIdx = k;
          maxPrice = h;
        }
      }
    }

    const lastIdx = out[out.length - 1]?.index;
    if (dir === 1) {
      if (maxIdx !== lastIdx)
        out.push({ index: maxIdx, price: maxPrice, isHigh: true });
    } else if (dir === -1) {
      if (minIdx !== lastIdx)
        out.push({ index: minIdx, price: minPrice, isHigh: false });
    } else if (out.length === 0) {
      if (maxIdx >= minIdx)
        out.push({ index: maxIdx, price: maxPrice, isHigh: true });
      else out.push({ index: minIdx, price: minPrice, isHigh: false });
    }

    return out.sort((a, b) => a.index - b.index);
  },

  computeFibonacci(candles: Candle[], windowSize = 120): FibLevels {
    const window = candles.slice(-windowSize);
    if (window.length < 10) return emptyFib(window);

    const close = window[window.length - 1].close;
    if (close <= 0) return emptyFib(window);

    const swingLows = this.findSwingsAdaptive(window, 3).filter(
      (s) => !s.isHigh
    );
    const zigzagPivots = this.findZigZagPivots(
      window,
      zigZagReversalThreshold(window)
    );
    const zigzagHighs = zigzagPivots.filter((s) => s.isHigh);
    const zigzagLows = zigzagPivots.filter((s) => !s.isHigh);
    if (zigzagHighs.length === 0 || swingLows.length === 0) {
      return emptyFib(window);
    }

    const premierPair = findPremierLeg(window, zigzagHighs, swingLows, zigzagLows);
    if (!premierPair) return emptyFib(window);

    const premierLeg = makeLeg(
      "PREMIER",
      window[premierPair[0]].low,
      window[premierPair[1]].high,
      true
    );

    const afterHigh = window.slice(premierPair[1] + 1);
    const hasCorrectionAfterHigh = zigzagLows.some(
      (z) => z.index > premierPair[1]
    );
    const secondaryProvisional = !hasCorrectionAfterHigh;

    const minAfterHigh =
      afterHigh.length > 0 ? Math.min(...afterHigh.map((c) => c.low)) : null;

    let sekunderLow: number | null = null;
    if (hasCorrectionAfterHigh) {
      sekunderLow = minAfterHigh !== null && minAfterHigh > 0 ? minAfterHigh : null;
    } else {
      let priorZigLow: number | null = null;
      for (let i = zigzagLows.length - 1; i >= 0; i--) {
        if (zigzagLows[i].index < premierPair[1]) {
          priorZigLow = zigzagLows[i].price;
          break;
        }
      }
      sekunderLow =
        priorZigLow ??
        (minAfterHigh !== null && minAfterHigh > 0 ? minAfterHigh : null);
    }

    const secondaryLeg =
      sekunderLow !== null
        ? makeLeg("SECONDARY", premierLeg.endPrice, sekunderLow, false)
        : null;

    const entryHigh = premierLeg.level05;
    const entryLow = premierLeg.level0618;
    const lowestAfterHigh = minAfterHigh ?? close;

    const dippedBelow05 = lowestAfterHigh <= entryHigh;
    const heldAbove0618 = lowestAfterHigh >= entryLow;

    const inBuyZone = close >= entryLow && close <= entryHigh;
    const inSellZone =
      secondaryLeg !== null &&
      close >= secondaryLeg.zoneLow &&
      close <= secondaryLeg.zoneHigh;

    let state: FibSetupState;
    if (inSellZone) state = "IN_SELL";
    else if (!dippedBelow05) state = "WAITING";
    else if (!heldAbove0618) state = "OVERSHOOT";
    else state = "VALID";

    const deepLow = Math.min(premierLeg.level0618, premierLeg.level085);
    const deepHigh = Math.max(premierLeg.level0618, premierLeg.level085);
    const inDeep = close >= deepLow && close <= deepHigh;

    const levels: Array<[string, number]> = [
      ["0.5", premierLeg.level05],
      ["0.618", premierLeg.level0618],
      ["0.85", premierLeg.level085],
      ["1.618", premierLeg.extension1618],
    ];
    let nearest: [string, number] = ["-", close];
    let bestDist = Number.MAX_VALUE;
    for (const pair of levels) {
      const d = Math.abs(pair[1] - close);
      if (d < bestDist) {
        bestDist = d;
        nearest = pair;
      }
    }
    const distPct = (Math.abs(nearest[1] - close) / close) * 100.0;

    let rationale = FIB_SETUP_STATE_LABEL[state];
    if (secondaryLeg) {
      if (secondaryProvisional) {
        rationale += ` · proyeksi target ${fmtPrice(secondaryLeg.zoneLow)}-${fmtPrice(secondaryLeg.zoneHigh)} (pola sekunder belum terbentuk)`;
      } else {
        rationale += ` · jual ${fmtPrice(secondaryLeg.zoneLow)}-${fmtPrice(secondaryLeg.zoneHigh)}`;
      }
    }

    return {
      legHigh: premierLeg.endPrice,
      legLow: premierLeg.startPrice,
      retrace05: premierLeg.level05,
      retrace0618: premierLeg.level0618,
      retrace085: premierLeg.level085,
      extension1618: premierLeg.extension1618,
      nearestLabel: nearest[0],
      nearestDistancePercent: distPct,
      inGoldenZone: inBuyZone,
      inDeepZone: inDeep,
      premierLeg,
      secondaryLeg,
      state,
      inBuyZone,
      inSellZone,
      entryLow,
      entryHigh,
      sellLow: secondaryLeg?.zoneLow ?? 0,
      sellHigh: secondaryLeg?.zoneHigh ?? 0,
      secondaryLegProvisional: secondaryProvisional,
      rationale,
    };
  },
} as const;
