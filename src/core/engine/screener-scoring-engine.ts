import {
  CANDLE_TIMEFRAMES,
  type Candle,
  type CandleTimeframeKey,
} from "@/core/models/technical";
import {
  isBullishEmaStack,
  type ScreenerStock,
} from "@/core/models/screener";
import {
  SmartMoneyAnalyzer,
  type FibLevels,
  type MarketStructure,
  type OrderBlock,
} from "@/core/engine/smart-money-analyzer";
import {
  TRADING_STYLES,
  type TradingStyleKey,
} from "@/core/engine/trading-style";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/ScreenerScoringEngine.kt`. */

export interface ScoreComponent {
  name: string;
  earned: number;
  max: number;
  note: string;
  ratio: number;
}

export interface ScreenerScore {
  total: number;
  components: ScoreComponent[];
  grade: string;
  gradeEmoji: string;
  structure: MarketStructure | null;
  fibonacci: FibLevels | null;
  hasBullishOrderBlock: boolean;
  hasBearishOrderBlock: boolean;
  summary: string;
  timeframe: CandleTimeframeKey;
  style: TradingStyleKey;
}

function points(ratio: number, weight: number): number {
  const clamped = Math.max(0, Math.min(1, ratio));
  return Math.max(0, Math.min(weight, Math.round(clamped * weight)));
}

function makeComp(
  name: string,
  earned: number,
  max: number,
  note: string
): ScoreComponent {
  return {
    name,
    earned,
    max,
    note,
    ratio: max === 0 ? 0 : earned / max,
  };
}

function fmt(value: number): string {
  return Math.round(value).toLocaleString("en-US").replaceAll(",", ".");
}

function scoreVolume(
  s: ScreenerStock,
  weight: number,
  style: TradingStyleKey,
  reasons: string[]
): ScoreComponent {
  const rvol = s.relativeVolume;
  const ratio =
    rvol >= 5.0
      ? 1.0
      : rvol >= 3.0
        ? 0.8
        : rvol >= 2.0
          ? 0.6
          : rvol >= 1.5
            ? 0.4
            : rvol >= 1.0
              ? 0.2
              : 0.0;
  const prefix = style === "DAYTRADE" ? "Likuiditas" : "Minat pasar";
  const note =
    rvol >= 5.0
      ? `${prefix}: RVOL ${fmt(rvol)}x (sangat ramai)`
      : rvol >= 3.0
        ? `${prefix}: RVOL ${fmt(rvol)}x (ramai)`
        : rvol >= 2.0
          ? `${prefix}: RVOL ${fmt(rvol)}x (di atas rata-rata)`
          : rvol >= 1.5
            ? `${prefix}: RVOL ${fmt(rvol)}x (sedikit di atas rata-rata)`
            : rvol >= 1.0
              ? `${prefix}: RVOL ${fmt(rvol)}x (normal)`
              : `${prefix}: RVOL ${fmt(rvol)}x (sepi)`;
  if (ratio >= 0.6) reasons.push(`Volume melonjak ${fmt(rvol)}x`);
  return makeComp("Volume / RVOL", points(ratio, weight), weight, note);
}

function scoreBandarmology(
  s: ScreenerStock,
  moneyFlow: number,
  weight: number,
  reasons: string[]
): ScoreComponent {
  const hasMf = moneyFlow > 0;
  const mfRatio = !hasMf
    ? 0.0
    : moneyFlow >= 80
      ? 0.8
      : moneyFlow >= 65
        ? 0.65
        : moneyFlow >= 55
          ? 0.45
          : moneyFlow >= 45
            ? 0.2
            : 0.0;

  const ratingRatio =
    s.recommendAll >= 0.5
      ? 0.2
      : s.recommendAll >= 0.3
        ? 0.13
        : s.recommendAll >= 0.0
          ? 0.07
          : 0.0;

  const ratio = mfRatio + ratingRatio;
  const mfInt = Math.trunc(moneyFlow);
  const note = hasMf
    ? moneyFlow >= 65
      ? `MoneyFlow ${mfInt} (akumulasi)`
      : moneyFlow >= 50
        ? `MoneyFlow ${mfInt} (aliran masuk)`
        : moneyFlow >= 35
          ? `MoneyFlow ${mfInt} (netral)`
          : `MoneyFlow ${mfInt} (distribusi)`
    : "MoneyFlow tidak tersedia";

  if (mfRatio >= 0.65) reasons.push(`Bandar akumulasi (MF ${mfInt})`);
  return makeComp("Bandarmology", points(ratio, weight), weight, note);
}

function scoreMacd(
  s: ScreenerStock,
  weight: number,
  reasons: string[]
): ScoreComponent {
  const histogram = s.macdMacd - s.macdSignal;
  const ratio =
    histogram > 0 && s.macdMacd > 0
      ? 1.0
      : histogram > 0
        ? 0.7
        : histogram > -0.5
          ? 0.2
          : 0.0;
  const note =
    histogram > 0 && s.macdMacd > 0
      ? "MACD di atas signal & di atas nol (bullish kuat)"
      : histogram > 0
        ? "MACD memotong ke atas signal"
        : histogram > -0.5
          ? "MACD hampir berpotongan"
          : "MACD di bawah signal (bearish)";
  if (ratio >= 1.0) reasons.push("MACD bullish");
  return makeComp("MACD", points(ratio, weight), weight, note);
}

function scoreRsi(
  s: ScreenerStock,
  weight: number,
  style: TradingStyleKey,
  reasons: string[]
): ScoreComponent {
  const rsi = s.rsi;
  const rsiInt = Math.round(rsi);
  let ratio: number;
  let note: string;

  if (style === "DAYTRADE") {
    if (rsi >= 78) {
      ratio = 0.0;
      note = `RSI ${rsiInt} (terlalu panas untuk intraday)`;
    } else if (rsi >= 60) {
      ratio = 1.0;
      note = `RSI ${rsiInt} (momentum kuat, belum jenuh)`;
    } else if (rsi >= 50) {
      ratio = 0.8;
      note = `RSI ${rsiInt} (condong naik)`;
    } else if (rsi >= 45) {
      ratio = 0.5;
      note = `RSI ${rsiInt} (netral)`;
    } else if (rsi >= 30) {
      ratio = 0.6;
      note = `RSI ${rsiInt} (lemah, kandidat pantulan)`;
    } else {
      ratio = 0.8;
      note = `RSI ${rsiInt} (oversold, kandidat pantulan kuat)`;
    }
  } else {
    if (rsi >= 78) {
      ratio = 0.0;
      note = `RSI ${rsiInt} (terlalu panas, rawan koreksi)`;
    } else if (rsi >= 60) {
      ratio = 1.0;
      note = `RSI ${rsiInt} (momentum sehat, masih ada ruang)`;
    } else if (rsi >= 50) {
      ratio = 0.85;
      note = `RSI ${rsiInt} (condong naik)`;
    } else if (rsi >= 45) {
      ratio = 0.7;
      note = `RSI ${rsiInt} (netral, cocok untuk entry)`;
    } else if (rsi >= 35) {
      ratio = 0.6;
      note = `RSI ${rsiInt} (pullback dalam tren)`;
    } else if (rsi >= 30) {
      ratio = 0.4;
      note = `RSI ${rsiInt} (lemah)`;
    } else {
      ratio = 0.2;
      note = `RSI ${rsiInt} (tren turun, belum layak swing)`;
    }
  }

  if (ratio >= 0.8 && rsi < 78) reasons.push(`RSI ${rsiInt} sehat`);
  return makeComp("RSI 14", points(ratio, weight), weight, note);
}

function scoreMovingAverage(
  s: ScreenerStock,
  weight: number,
  reasons: string[]
): ScoreComponent {
  const close = s.close;
  let ratio = 0;
  if (isBullishEmaStack(s)) ratio += 0.33;
  if (s.ema20 > 0 && close > s.ema20) ratio += 0.27;
  if (s.ema50 > 0 && close > s.ema50) ratio += 0.2;
  if (s.ema200 > 0 && close > s.ema200) ratio += 0.2;

  const note =
    ratio >= 0.8
      ? "Harga di atas EMA20/50/200, susunan menanjak (tren kuat)"
      : ratio >= 0.5
        ? "Harga di atas mayoritas EMA"
        : ratio >= 0.25
          ? "Sebagian EMA terlewati"
          : "Harga tertahan di bawah EMA";
  if (ratio >= 0.7) reasons.push("Tren EMA menanjak");
  return makeComp("Moving Average", points(ratio, weight), weight, note);
}

function scoreFibonacci(
  fib: FibLevels | null,
  weight: number,
  reasons: string[]
): ScoreComponent {
  if (!fib) {
    return makeComp("Fibonacci", 0, weight, "Data candle tidak cukup");
  }
  const entry = `beli ${fmt(fib.entryLow)}-${fmt(fib.entryHigh)}`;
  const sell = `jual ${fmt(fib.sellLow)}-${fmt(fib.sellHigh)}`;

  let ratio: number;
  let note: string;
  switch (fib.state) {
    case "VALID":
      ratio = 1.0;
      note = `Konfirmasi beli di zona 0,5-0,618 (${entry})`;
      break;
    case "WAITING":
      ratio = 0.5;
      note = `Pola premier ada, menunggu koreksi ke 0,5 (${entry})`;
      break;
    case "IN_SELL":
      ratio = 0.2;
      note = fib.secondaryLegProvisional
        ? `Harga sudah mendekati proyeksi target ${sell} (pola sekunder belum terbentuk — zona ini proyeksi, bukan zona jual sekunder yang sah)`
        : `Harga sudah di zona jual ${sell} (terlambat untuk entry)`;
      break;
    case "OVERSHOOT":
      ratio = 0.1;
      note = "Koreksi menembus 0,618 — setup beli gugur";
      break;
    default:
      ratio = 0.0;
      note = "Pola premier belum terbentuk";
  }

  if (ratio >= 0.5) reasons.push(fib.rationale);
  return makeComp("Fibonacci", points(ratio, weight), weight, note);
}

function scoreSmc(
  structure: MarketStructure | null,
  bullishOb: OrderBlock | null,
  bearishOb: OrderBlock | null,
  lastClose: number,
  weight: number,
  reasons: string[]
): ScoreComponent {
  if (!structure) {
    return makeComp(
      "Smart Money (OB/BOS/CHoCH)",
      0,
      weight,
      "Data candle tidak cukup"
    );
  }

  let ratio = 0;
  const notes: string[] = [];

  if (structure.bosBullish) {
    ratio += 0.47;
    notes.push("BOS bullish (tembus swing high)");
  }
  if (structure.bosBearish) {
    ratio += 0.13;
    notes.push("BOS bearish");
  }
  if (structure.chochBullish) {
    ratio += 0.33;
    notes.push("CHoCH bullish (pembalikan naik)");
  }
  if (structure.chochBearish) {
    ratio += 0.07;
    notes.push("CHoCH bearish");
  }

  if (bullishOb && lastClose >= bullishOb.low && lastClose <= bullishOb.high) {
    ratio += 0.2;
    notes.push("Harga di Order Block bullish");
  } else if (bullishOb && !bullishOb.mitigated) {
    ratio += 0.13;
    notes.push("Ada Order Block bullish belum tersentuh");
  }

  if (bearishOb && !bearishOb.mitigated) {
    ratio -= 0.07;
    notes.push("Ada Order Block bearish di atas");
  }

  const clamped = Math.max(0, Math.min(1, ratio));
  if (clamped >= 0.5) {
    reasons.push(notes[0] ?? "Struktur SMC mendukung");
  }
  return makeComp(
    "Smart Money (OB/BOS/CHoCH)",
    points(clamped, weight),
    weight,
    notes.length > 0 ? notes.join("; ") : "Tidak ada sinyal SMC"
  );
}

function scoreStructure(
  structure: MarketStructure | null,
  weight: number,
  reasons: string[]
): ScoreComponent {
  if (!structure) {
    return makeComp("Struktur Pasar", 0, weight, "Data candle tidak cukup");
  }
  let ratio: number;
  let note: string;
  if (structure.trend === "BULLISH") {
    ratio = 1.0;
    note = "HH + HL terdeteksi (tren naik)";
  } else if (structure.trend === "RANGING") {
    ratio = 0.4;
    note = "Struktur menyamping (belum jelas)";
  } else {
    ratio = 0.0;
    note = "LH + LL terdeteksi (tren turun)";
  }
  if (ratio >= 1.0) reasons.push("Struktur HH/HL naik");
  return makeComp("Struktur Pasar", points(ratio, weight), weight, note);
}

export const ScreenerScoringEngine = {
  OVERHEATED_SCORE: 80,

  isOverheated(total: number): boolean {
    return total >= this.OVERHEATED_SCORE;
  },

  gradeFor(total: number): string {
    if (total >= this.OVERHEATED_SCORE) return "TEKNIKAL PANAS";
    if (total >= 65) return "TEKNIKAL KUAT";
    if (total >= 50) return "TEKNIKAL SEDANG";
    if (total >= 35) return "TEKNIKAL LEMAH";
    return "TEKNIKAL SANGAT LEMAH";
  },

  emojiFor(total: number): string {
    if (total >= this.OVERHEATED_SCORE) return "🌡️";
    if (total >= 65) return "✅";
    if (total >= 50) return "🟡";
    if (total >= 35) return "⚠️";
    return "❌";
  },

  score(
    stock: ScreenerStock,
    candles: Candle[] = [],
    moneyFlow = 0.0,
    timeframe: CandleTimeframeKey = "BULAN3",
    style: TradingStyleKey = "SWING"
  ): ScreenerScore {
    const cfg = TRADING_STYLES[style];
    const tfInfo = CANDLE_TIMEFRAMES[timeframe];
    const components: ScoreComponent[] = [];
    const reasons: string[] = [];

    components.push(scoreVolume(stock, cfg.wVolume, style, reasons));
    components.push(scoreBandarmology(stock, moneyFlow, cfg.wBandar, reasons));
    components.push(scoreMacd(stock, cfg.wMacd, reasons));
    components.push(scoreRsi(stock, cfg.wRsi, style, reasons));
    components.push(scoreMovingAverage(stock, cfg.wMa, reasons));

    const structure =
      candles.length >= 15 ? SmartMoneyAnalyzer.analyzeStructure(candles) : null;
    const fibonacci =
      candles.length >= 10
        ? SmartMoneyAnalyzer.computeFibonacci(candles, tfInfo.analysisWindow)
        : null;
    const orderBlocks =
      candles.length >= 10 ? SmartMoneyAnalyzer.findOrderBlocks(candles) : [];

    const lastClose = candles[candles.length - 1]?.close ?? stock.close;
    let bullishOb: OrderBlock | null = null;
    let bearishOb: OrderBlock | null = null;
    for (let i = orderBlocks.length - 1; i >= 0; i--) {
      if (!bullishOb && orderBlocks[i].bullish) bullishOb = orderBlocks[i];
      if (!bearishOb && !orderBlocks[i].bullish) bearishOb = orderBlocks[i];
      if (bullishOb && bearishOb) break;
    }

    components.push(scoreFibonacci(fibonacci, cfg.wFib, reasons));
    components.push(
      scoreSmc(structure, bullishOb, bearishOb, lastClose, cfg.wSmc, reasons)
    );
    components.push(scoreStructure(structure, cfg.wStructure, reasons));

    const total = Math.max(
      0,
      Math.min(
        100,
        components.reduce((acc, c) => acc + c.earned, 0)
      )
    );

    const summaryBase =
      reasons.slice(0, 3).join(" · ") || "Skor dari indikator snapshot.";

    return {
      total,
      components,
      grade: this.gradeFor(total),
      gradeEmoji: this.emojiFor(total),
      structure,
      fibonacci,
      hasBullishOrderBlock: bullishOb !== null,
      hasBearishOrderBlock: bearishOb !== null,
      summary:
        (this.isOverheated(total) ? "⚠️ Panas — historis rawan koreksi · " : "") +
        summaryBase,
      timeframe,
      style,
    };
  },
} as const;
