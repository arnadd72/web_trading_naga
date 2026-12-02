import { describe, expect, it } from "vitest";
import { SmartMoneyAnalyzer } from "@/core/engine/smart-money-analyzer";
import { TechnicalAnalyzer } from "@/core/engine/technical-analyzer";
import type { PortfolioTrade } from "@/core/models/screener";
import type { Candle } from "@/core/models/technical";
import {
  detectNewSignals,
  evaluatePriceAlerts,
  type PriceAlert,
} from "@/lib/alerts";
import {
  calculateAverageDown,
  calculateLotsForTargetAvg,
} from "@/lib/avg-down";
import {
  nextBsjpLockExpiryMs,
  resolveBsjpDisplayList,
  selectTopBsjpCandidates,
} from "@/lib/bsjp-lock";
import type { StockAnalysis } from "@/core/models/analysis";
import { buildChartSentiment } from "@/lib/chart-sentiment";
import { computeJournalStats, tradesToCsv } from "@/lib/journal-stats";

describe("Alerts Engine", () => {
  it("triggers ABOVE/BELOW price alerts once and skips already triggered", () => {
    const alerts: PriceAlert[] = [
      {
        id: "1",
        ticker: "BBCA",
        direction: "ABOVE",
        price: 10000,
        note: "",
        createdAt: 1,
        triggeredAt: null,
        triggeredPrice: null,
      },
      {
        id: "2",
        ticker: "BBRI",
        direction: "BELOW",
        price: 4500,
        note: "",
        createdAt: 1,
        triggeredAt: null,
        triggeredPrice: null,
      },
      {
        id: "3",
        ticker: "TLKM",
        direction: "ABOVE",
        price: 3000,
        note: "",
        createdAt: 1,
        triggeredAt: 999,
        triggeredPrice: 3050,
      },
    ];
    const hits = evaluatePriceAlerts(alerts, {
      BBCA: 10050,
      BBRI: 4600,
      TLKM: 3200,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].alert.id).toBe("1");
  });

  it("detects new BUY/STRONG_BUY transitions without spamming initial load", () => {
    expect(
      detectNewSignals({}, [{ ticker: "BBCA", recommendation: "STRONG_BUY", score: 85 }])
    ).toEqual([]);

    const fired = detectNewSignals(
      { BBCA: "WATCH", BBRI: "BUY", TLKM: "STRONG_BUY" },
      [
        { ticker: "BBCA", recommendation: "BUY", score: 72 },
        { ticker: "BBRI", recommendation: "STRONG_BUY", score: 86 },
        { ticker: "TLKM", recommendation: "STRONG_BUY", score: 88 },
      ]
    );
    expect(fired.map((x) => x.ticker)).toEqual(["BBCA", "BBRI"]);
  });
});

describe("Journal Stats & CSV Export", () => {
  it("computes win rate, profit factor, max drawdown, equity curve, and CSV", () => {
    const trades: PortfolioTrade[] = [
      {
        id: "t1",
        ticker: "BBCA",
        entryPrice: 10000,
        lot: 10,
        buyTime: 1_000_000,
        currentPrice: 10300,
        pnlPercent: 3.0,
        pnlRupiah: 300_000,
        aiAction: "",
        aiReason: "",
        targetPrice: 10300,
        stopLoss: 9800,
        isActive: false,
        closePrice: 10300,
        closeTime: 2_000_000,
        status: "TP",
      },
      {
        id: "t2",
        ticker: "BBRI",
        entryPrice: 5000,
        lot: 10,
        buyTime: 2_000_000,
        currentPrice: 4900,
        pnlPercent: -2.0,
        pnlRupiah: -100_000,
        aiAction: "",
        aiReason: "",
        targetPrice: 5200,
        stopLoss: 4900,
        isActive: false,
        closePrice: 4900,
        closeTime: 3_000_000,
        status: "SL",
      },
    ];
    const stats = computeJournalStats(trades);
    expect(stats.totalTrades).toBe(2);
    expect(stats.winRatePct).toBe(50);
    expect(stats.totalPnlRp).toBe(200_000);
    expect(stats.profitFactor).toBeCloseTo(3.0, 2);
    expect(stats.maxDrawdownRp).toBe(100_000);
    expect(stats.equityCurve).toHaveLength(2);

    const csv = tradesToCsv(trades);
    expect(csv).toContain("Ticker,Status,Lot");
    expect(csv).toContain("BBCA,TP,10");
  });
});

describe("Chart Pro Multi-Indicator Sentiment", () => {
  it("evaluates bullish uptrend candles into a bullish sentiment report and key levels", () => {
    const baseTs = Math.floor(Date.UTC(2026, 10, 4, 2, 0, 0) / 1000);
    const candles: Candle[] = Array.from({ length: 70 }, (_, i) => {
      const close = 1000 + i * 8;
      return {
        timestamp: baseTs + i * 86400,
        open: close - 4,
        high: close + 6,
        low: close - 6,
        close,
        volume: 1_000_000 + i * 10_000,
      };
    });
    const lastClose = candles[candles.length - 1].close;
    const technical = TechnicalAnalyzer.analyze("BBCA", candles, lastClose);
    const structure = SmartMoneyAnalyzer.analyzeStructure(candles);
    const fibonacci = SmartMoneyAnalyzer.computeFibonacci(candles, 70);
    const orderBlocks = SmartMoneyAnalyzer.findOrderBlocks(candles);

    const report = buildChartSentiment({
      ticker: "BBCA",
      candles,
      technical,
      structure,
      fibonacci,
      orderBlocks,
    });
    expect(report.sentimentScore).toBeGreaterThanOrEqual(60);
    expect(report.indicators.length).toBeGreaterThanOrEqual(7);
    expect(report.keyLevels.buyZoneLow).toBeGreaterThan(0);
    expect(report.keyLevels.invalidationSl).toBeLessThan(report.keyLevels.buyZoneHigh);
    expect(report.conclusion).toContain("BBCA");
  });
});

describe("Average Down & Breakeven Calculator", () => {
  it("computes new average price, BEP with round-trip fee, and reverse target lots", () => {
    const res = calculateAverageDown({
      initialPrice: 10000,
      initialLots: 10,
      addPrice: 9200,
      addLots: 10,
      buyFeePct: 0.15,
      sellFeePct: 0.25,
    })!;
    expect(res.newAvgPrice).toBe(9600);
    expect(res.totalLots).toBe(20);
    expect(res.breakevenPrice).toBeGreaterThanOrEqual(9650); // fraksi 25, >= 9600 + 0.4% fee
    expect(res.scenarios.length).toBe(6);

    const target = calculateLotsForTargetAvg({
      initialPrice: 10000,
      initialLots: 10,
      marketPrice: 9200,
      targetAvg: 9500,
    });
    expect(target.feasible).toBe(true);
    expect(target.mode).toBe("AVG_DOWN");
    expect(target.requiredLots).toBe(17); // 10*(10000-9500)/(9500-9200) = 16.67 -> 17 lot
    expect(target.resultingAvg).toBeLessThanOrEqual(9500);

    // Average Up (Pyramiding)
    const up = calculateAverageDown({
      initialPrice: 1000,
      initialLots: 10,
      addPrice: 1200,
      addLots: 10,
    })!;
    expect(up.mode).toBe("AVG_UP");
    expect(up.newAvgPrice).toBe(1100);
    expect(up.profitBufferPct).toBeGreaterThan(7);

    const upTarget = calculateLotsForTargetAvg({
      initialPrice: 1000,
      initialLots: 10,
      marketPrice: 1200,
      targetAvg: 1100,
    });
    expect(upTarget.feasible).toBe(true);
    expect(upTarget.mode).toBe("AVG_UP");
    expect(upTarget.requiredLots).toBe(10);
    expect(upTarget.resultingAvg).toBeLessThanOrEqual(1100);
  });
});

describe("BSJP Android Parity Orchestration", () => {
  const mockAnalysis = (
    ticker: string,
    score: number,
    rr = 1.6,
    rec: StockAnalysis["recommendation"] = "BUY"
  ): StockAnalysis => ({
    ticker,
    score,
    recommendation: rec,
    lastPrice: 1000,
    changePercent: 3.5,
    orderFlow: {} as StockAnalysis["orderFlow"],
    technical: {} as StockAnalysis["technical"],
    entryPrice: 1000,
    targetPrice: 1040,
    stopLoss: 980,
    estimatedProfitPercent: 4,
    riskRewardRatio: rr,
    style: "SCALPING",
    reasons: ["Momentum kuat"],
    warnings: [],
    lastUpdated: 0,
    snapshotCount: 6,
  });

  it("caps pure BSJP to Top 3 and falls back to BSJP_FALLBACK when pure is empty", () => {
    const pure = [
      mockAnalysis("AAAA", 70),
      mockAnalysis("BBBB", 88),
      mockAnalysis("CCCC", 79),
      mockAnalysis("DDDD", 65),
    ];
    const top3 = selectTopBsjpCandidates(pure, [], 3);
    expect(top3.isFallback).toBe(false);
    expect(top3.items.map((x) => x.ticker)).toEqual(["BBBB", "CCCC", "AAAA"]);

    const scalping = [
      mockAnalysis("BBRI", 74, 1.5, "BUY"),
      mockAnalysis("TLKM", 55, 1.5, "WATCH"), // score < 60 -> excluded
      mockAnalysis("ASII", 68, 1.0, "BUY"), // rr < 1.2 -> excluded
      mockAnalysis("GOTO", 80, 1.8, "AVOID"), // AVOID -> excluded
    ];
    const fb = selectTopBsjpCandidates([], scalping, 3);
    expect(fb.isFallback).toBe(true);
    expect(fb.items.map((x) => x.ticker)).toEqual(["BBRI"]);
    expect(fb.items[0].style).toBe("BSJP_FALLBACK");
    expect(fb.items[0].reasons[0]).toContain("Alternatif BSJP");
  });

  it("locks FINAL stage list until next 08:00 WIB and falls back to lastGoodToday", () => {
    // 2026-12-02 15:50 WIB = 2026-12-02 08:50 UTC
    const at1550 = Date.UTC(2026, 11, 2, 8, 50, 0);
    const expiry = nextBsjpLockExpiryMs(at1550);
    // Next 08:00 WIB = 2026-12-03 01:00 UTC
    expect(expiry).toBe(Date.UTC(2026, 11, 3, 1, 0, 0));

    const lastGood = [mockAnalysis("BBCA", 82)];
    const res = resolveBsjpDisplayList({
      stage: "FINAL",
      freshBsjp: [],
      existingLock: null,
      lastGoodToday: lastGood,
      nowMs: at1550,
    });
    expect(res.isLocked).toBe(true);
    expect(res.shouldPersistLock).toBe(true);
    expect(res.items.map((x) => x.ticker)).toEqual(["BBCA"]);
  });
});
