import { describe, expect, it } from "vitest";
import { LoginFormat } from "@/core/auth/login-models";
import { BSJPScoringEngine } from "@/core/engine/bsjp-scoring-engine";
import { MarketRegime } from "@/core/engine/market-regime";
import { MarketSession } from "@/core/engine/market-session";
import { OrderFlowAnalyzer } from "@/core/engine/order-flow-analyzer";
import { RankingStabilizer } from "@/core/engine/ranking-stabilizer";
import { ScoringEngine } from "@/core/engine/scoring-engine";
import { ScreenerScoringEngine } from "@/core/engine/screener-scoring-engine";
import { SmartMoneyAnalyzer } from "@/core/engine/smart-money-analyzer";
import { TechnicalAnalyzer } from "@/core/engine/technical-analyzer";
import {
  createOrderFlowResult,
  type BandarDetectorStat,
  type StockAnalysis,
} from "@/core/models/analysis";
import type { OrderBookSnapshot } from "@/core/models/orderbook";
import {
  ScreenerLivePrice,
  type IhsgSnapshot,
  type ScreenerStock,
} from "@/core/models/screener";
import {
  createTechnicalResult,
  type Candle,
} from "@/core/models/technical";

function makeUptrendCandles(count = 60, startPrice = 1000): Candle[] {
  const out: Candle[] = [];
  const baseTs = Math.floor(Date.UTC(2026, 10, 4, 2, 0, 0) / 1000); // 09:00 WIB
  for (let i = 0; i < count; i++) {
    const close = startPrice + i * 5;
    const open = close - 3;
    const high = close + 4;
    const low = open - 2;
    const volume = i === count - 1 ? 500_000 : 100_000;
    out.push({
      timestamp: baseTs + i * 300,
      open,
      high,
      low,
      close,
      volume,
    });
  }
  return out;
}

function makeSnapshot(overrides: Partial<OrderBookSnapshot> = {}): OrderBookSnapshot {
  const bidLevels = overrides.bidLevels ?? [
    { price: 1045, lot: 2500, frequency: 40 },
    { price: 1040, lot: 3000, frequency: 50 },
    { price: 1035, lot: 2000, frequency: 35 },
    { price: 1030, lot: 1800, frequency: 30 },
    { price: 1025, lot: 1500, frequency: 25 },
  ];
  const offerLevels = overrides.offerLevels ?? [
    { price: 1050, lot: 600, frequency: 15 },
    { price: 1055, lot: 700, frequency: 18 },
    { price: 1060, lot: 800, frequency: 20 },
    { price: 1065, lot: 900, frequency: 22 },
    { price: 1070, lot: 1000, frequency: 24 },
  ];
  return {
    ticker: "BBCA",
    lastPrice: 1050,
    changePercent: 3.5,
    timestamp: Date.UTC(2026, 10, 4, 3, 0, 0), // 10:00 WIB
    bidLevels,
    offerLevels,
    totalBidLot: bidLevels.reduce((a, b) => a + b.lot, 0),
    totalOfferLot: offerLevels.reduce((a, b) => a + b.lot, 0),
    araPrice: 0,
    arbPrice: 0,
    ...overrides,
  };
}

describe("MarketSession (WIB IDX schedule)", () => {
  it("classifies weekday Session 1 Prime, Friday Break, and Weekend Closed", () => {
    // Wed 2026-11-04 10:00 WIB = 03:00 UTC
    const s1Prime = MarketSession.getCurrentSession(Date.UTC(2026, 10, 4, 3, 0, 0));
    expect(s1Prime.phase.key).toBe("SESSION_1_PRIME");
    expect(s1Prime.phase.isTradeable).toBe(true);
    expect(s1Prime.phase.scoreBonus).toBe(8);

    // Fri 2026-11-06 11:45 WIB = 04:45 UTC (Friday break starts 11:30 WIB)
    const friBreak = MarketSession.getCurrentSession(Date.UTC(2026, 10, 6, 4, 45, 0));
    expect(friBreak.phase.key).toBe("BREAK");
    expect(friBreak.phase.isTradeable).toBe(false);

    // Fri 2026-11-06 14:15 WIB = 07:15 UTC (Friday session 2 opens at 14:00 WIB)
    const friS2 = MarketSession.getCurrentSession(Date.UTC(2026, 10, 6, 7, 15, 0));
    expect(friS2.phase.key).toBe("SESSION_2_PRIME");

    // Sat 2026-11-07 10:00 WIB = 03:00 UTC
    const weekend = MarketSession.getCurrentSession(Date.UTC(2026, 10, 7, 3, 0, 0));
    expect(weekend.phase.key).toBe("CLOSED");
  });

  it("reports BSJP stages accurately", () => {
    // 14:30 WIB = 07:30 UTC -> NONE
    expect(MarketSession.getBsjpStage(Date.UTC(2026, 10, 4, 7, 30, 0))).toBe("NONE");
    // 15:20 WIB = 08:20 UTC -> PROVISIONAL
    expect(MarketSession.getBsjpStage(Date.UTC(2026, 10, 4, 8, 20, 0))).toBe("PROVISIONAL");
    // 15:52 WIB = 08:52 UTC -> FINAL
    expect(MarketSession.getBsjpStage(Date.UTC(2026, 10, 4, 8, 52, 0))).toBe("FINAL");
  });
});

describe("MarketRegime", () => {
  it("detects healthy normal vs crash/pressured IHSG", () => {
    const bull: IhsgSnapshot = {
      close: 7600,
      changePercent: 0.9,
      perfW: 2.0,
      perf1M: 4.5,
      perf3M: 8.0,
      ema20: 7500,
      ema50: 7400,
      ema200: 7200,
      rsi: 60,
      high52w: 7700,
    };
    const b = MarketRegime.evaluate(bull)!;
    expect(b.level.key).toBe("NORMAL");
    expect(b.isPressured).toBe(false);

    const bear: IhsgSnapshot = {
      close: 6500,
      changePercent: -1.8,
      perfW: -4.0,
      perf1M: -9.5,
      perf3M: -14.0,
      ema20: 6800,
      ema50: 7100,
      ema200: 7300,
      rsi: 28,
      high52w: 7700,
    };
    const r = MarketRegime.evaluate(bear)!;
    expect(r.level.key).toBe("CRASH");
    expect(r.isPressured).toBe(true);
  });
});

describe("RankingStabilizer", () => {
  it("smooths volatile score jumps and enforces 8s cadence unless urgent", () => {
    RankingStabilizer.reset();
    const baseItem = (ticker: string, score: number): StockAnalysis => ({
      ticker,
      score,
      recommendation: score >= 75 ? "STRONG_BUY" : "BUY",
      lastPrice: 1000,
      changePercent: 2.0,
      entryPrice: 1000,
      targetPrice: 1030,
      stopLoss: 980,
      riskRewardRatio: 1.5,
      style: "NORMAL",
      estimatedProfitPercent: 3.0,
      reasons: [],
      warnings: [],
      technical: createTechnicalResult({ ticker }),
      orderFlow: createOrderFlowResult({ ticker }),
      snapshotCount: 5,
      lastUpdated: 0,
    });

    const t0 = 1_000_000;
    const first = RankingStabilizer.arrange(
      "test_list",
      [baseItem("BBCA", 70), baseItem("BBRI", 65)],
      10,
      t0
    );
    expect(first[0].ticker).toBe("BBCA");

    // 2 seconds later, small score flip should not reorder immediately
    const second = RankingStabilizer.arrange(
      "test_list",
      [baseItem("BBCA", 68), baseItem("BBRI", 71)],
      10,
      t0 + 2000
    );
    expect(second[0].ticker).toBe("BBCA");
  });
});

describe("TechnicalAnalyzer & SmartMoneyAnalyzer", () => {
  it("computes EMA/VWAP/MFI/MACD and bullish trend on uptrend candles", () => {
    const candles = makeUptrendCandles(60, 1000);
    const tech = TechnicalAnalyzer.analyze("BBCA", candles, 1300);
    expect(tech.isProvisional).toBe(false);
    expect(tech.ema9).toBeGreaterThan(tech.ema21);
    expect(tech.vwap).toBeGreaterThan(0);
    expect(tech.mfi).toBeGreaterThan(50);
    expect(tech.totalScore).toBeGreaterThan(0);
  });

  it("analyzes structure and fibonacci levels via SmartMoneyAnalyzer", () => {
    const candles = makeUptrendCandles(60, 1000);
    const fib = SmartMoneyAnalyzer.computeFibonacci(candles, 60);
    expect(fib).not.toBeNull();
    expect(fib!.legHigh).toBeGreaterThan(fib!.legLow);
    const struct = SmartMoneyAnalyzer.analyzeStructure(candles);
    expect(struct.trend).toBeDefined();
  });
});

describe("OrderFlowAnalyzer & ScoringEngine", () => {
  it("evaluates 10-level rupiah orderflow and respects provisional score cap", () => {
    const s1 = makeSnapshot({ timestamp: Date.UTC(2026, 10, 4, 3, 0, 0) });
    const s2 = makeSnapshot({
      timestamp: Date.UTC(2026, 10, 4, 3, 0, 5),
      lastPrice: 1055,
      bidLevels: [
        { price: 1050, lot: 4000, frequency: 60 },
        { price: 1045, lot: 3500, frequency: 50 },
        { price: 1040, lot: 3000, frequency: 40 },
      ],
      offerLevels: [
        { price: 1055, lot: 400, frequency: 12 },
        { price: 1060, lot: 500, frequency: 14 },
      ],
    });

    const of = OrderFlowAnalyzer.analyze("BBCA", [s1, s2]);
    expect(of.totalScore).toBeGreaterThan(0);
    expect(of.imbalanceRatio).toBeGreaterThan(0.5);

    const session = MarketSession.getCurrentSession(Date.UTC(2026, 10, 4, 3, 0, 5));
    const tech = TechnicalAnalyzer.analyze("BBCA", makeUptrendCandles(60, 1000), 1055);

    // snapshotCount = 1 (< 3) -> provisional cap 55, cannot be BUY/STRONG_BUY
    const provisional = ScoringEngine.generateAnalysis(s2, of, tech, session, null, 1);
    expect(provisional.score).toBeLessThanOrEqual(55);
    expect(provisional.recommendation).not.toBe("STRONG_BUY");
    expect(provisional.recommendation).not.toBe("BUY");

    // snapshotCount = 5 -> full scoring allowed
    const confirmed = ScoringEngine.generateAnalysis(s2, of, tech, session, null, 5);
    expect(confirmed.entryPrice).toBeGreaterThan(0);
    expect(confirmed.targetPrice).toBeGreaterThan(confirmed.entryPrice);
    expect(confirmed.stopLoss).toBeLessThan(confirmed.entryPrice);
  });

  it("computes real imbalance/spread on a single snapshot and enriches aggressive flow from Trade Book", () => {
    const single = makeSnapshot(); // bid 1045, offer 1050, bidValue > offerValue
    const ofSingle = OrderFlowAnalyzer.analyze("BBCA", [single]);
    expect(ofSingle.imbalanceRatio).toBeGreaterThan(0.6);
    expect(ofSingle.spreadTicks).toBeGreaterThanOrEqual(1);
    expect(ofSingle.pressureLabel).not.toBe("Menunggu data");

    const enriched = OrderFlowAnalyzer.enrichWithTradeBook(
      ofSingle,
      12_600_000_000,
      4_200_000_000,
      50_000,
      16_000
    );
    expect(enriched.aggressiveBuyValue).toBe(12_600_000_000);
    expect(enriched.aggressiveSellValue).toBe(4_200_000_000);
    expect(enriched.netFlowValue).toBe(8_400_000_000);
    expect(enriched.pressureLabel).toBe("HAKA dominan (beli agresif)");
    expect(enriched.totalScore).toBeGreaterThan(ofSingle.totalScore);
  });

  it("blocks BUY when stock is already ARA (+25% on >200 price)", () => {
    const araSnap = makeSnapshot({
      lastPrice: 500,
      changePercent: 25.0,
      araPrice: 500,
      offerLevels: [],
    });
    const of = OrderFlowAnalyzer.analyze("TEST", [araSnap]);
    const tech = TechnicalAnalyzer.analyze("TEST", makeUptrendCandles(60, 400), 500);
    const session = MarketSession.getCurrentSession(Date.UTC(2026, 10, 4, 3, 0, 5));
    const res = ScoringEngine.generateAnalysis(araSnap, of, tech, session, null, 10);
    expect(res.recommendation).toBe("AVOID");
    expect(res.warnings.some((w) => w.includes("SAHAM ARA"))).toBe(true);
  });
});

describe("BSJPScoringEngine & ScreenerScoringEngine", () => {
  it("disqualifies BSJP candidate when bandar is Big Dist", () => {
    const snap = makeSnapshot({ lastPrice: 1050, changePercent: 4.0 });
    const tech = TechnicalAnalyzer.analyze("BBCA", makeUptrendCandles(60, 1000), 1050);
    const distBandar: BandarDetectorStat = {
      ticker: "BBCA",
      accdistStatus: "Big Dist",
      averagePrice: 1040,
      avgCalculationSource: "top3",
      bandarProfile: "INSTITUTIONAL",
      bandarProfileLabel: "Institusi",
      amountRupiah: -5_000_000_000,
      volumeLot: 50000,
      topBrokers: "YP, PD",
      topConcentration: "Top 3: 45%",
      foreignFlow: "Net Sell",
      foreignFlowMultiDay: "",
      smartMoneySummary: "",
      retailVsBandarSummary: "",
      lastUpdated: Date.now(),
    };
    const res = BSJPScoringEngine.evaluate("BBCA", snap, tech, distBandar, null, 1055, 1005, 1010);
    expect(res).toBeNull();
  });

  it("scores ScreenerStock differently for DAYTRADE vs SWING weights", () => {
    const stock: ScreenerStock = {
      ticker: "BBCA",
      name: "BBCA",
      companyName: "Bank Central Asia",
      close: 10000,
      changePercent: 3.2,
      volume: 10_000_000,
      relativeVolume: 3.5,
      rsi: 62,
      atr: 200,
      recommendAll: 0.65,
      sector: "Finance",
      supertrendDir: 1,
      ema9: 9950,
      ema21: 9850,
      ema20: 9860,
      ema50: 9600,
      ema200: 9200,
      macdMacd: 45,
      macdSignal: 20,
      moneyFlow: 70,
      high: 10050,
      low: 9700,
      vwap: 9900,
    };
    const candles = makeUptrendCandles(60, 9700);
    const dayScore = ScreenerScoringEngine.score(stock, candles, 2_000_000_000, "INTRADAY", "DAYTRADE");
    const swingScore = ScreenerScoringEngine.score(stock, candles, 2_000_000_000, "BULAN3", "SWING");
    expect(dayScore.total).toBeGreaterThanOrEqual(50);
    expect(swingScore.total).toBeGreaterThanOrEqual(50);
    expect(dayScore.components.reduce((acc, c) => acc + c.max, 0)).toBe(100);
    expect(swingScore.components.reduce((acc, c) => acc + c.max, 0)).toBe(100);
  });

  it("computes ScreenerLivePrice.fromIntraday with WIB day boundary", () => {
    const yesterday = Math.floor(Date.UTC(2026, 10, 3, 8, 0, 0) / 1000); // 15:00 WIB
    const today = Math.floor(Date.UTC(2026, 10, 4, 3, 0, 0) / 1000); // 10:00 WIB
    const nowMs = Date.UTC(2026, 10, 4, 3, 5, 0);
    const res = ScreenerLivePrice.fromIntraday(
      [
        { timestamp: yesterday, open: 1000, high: 1010, low: 990, close: 1000, volume: 100 },
        { timestamp: today, open: 1010, high: 1050, low: 1005, close: 1050, volume: 200 },
      ],
      nowMs
    );
    expect(res.price).toBe(1050);
    expect(res.changePercent).toBeCloseTo(5.0, 2);
  });
});

describe("LoginFormat (Redeem Code & Lifetime Parity)", () => {
  it("normalizes redeem code and resolves lifetime=true or absent expiresAt", () => {
    expect(LoginFormat.normalizeCode(" sclp-ab12-cd34 ")).toBe("SCLPAB12CD34");
    expect(LoginFormat.isWellFormed("SCLPAB12CD34")).toBe(true);
    expect(LoginFormat.isWellFormed("INVALID")).toBe(false);

    expect(
      LoginFormat.resolveExpiry({ lifetime: true, expiresAt: 1700000000000 })
    ).toBe(LoginFormat.LIFETIME_MILLIS);
    expect(LoginFormat.resolveExpiry({ lifetime: false })).toBe(
      LoginFormat.LIFETIME_MILLIS
    );
    expect(
      LoginFormat.resolveExpiry({ lifetime: false, expiresAt: 1900000000000 })
    ).toBe(1900000000000);
    expect(LoginFormat.isLifetime(LoginFormat.LIFETIME_MILLIS)).toBe(true);
    expect(LoginFormat.formatExpiry(LoginFormat.LIFETIME_MILLIS)).toBe(
      "Selamanya"
    );
  });
});
