import { describe, expect, it } from "vitest";
import { BsjpIepPlan } from "@/core/engine/bsjp-iep-plan";
import { createOrderFlowResult, type StockAnalysis } from "@/core/models/analysis";
import { createTechnicalResult } from "@/core/models/technical";

/** Port 1:1 dari `app/src/test/java/com/scalping/assistant/engine/BsjpIepPlanTest.kt`. */

const preClose = 15 * 60 + 55;
const afterClose = 16 * 60 + 6;
const justAfterBell = 16 * 60 + 2;

function item(entry = 180, profit = 2.5): StockAnalysis {
  return {
    ticker: "TEST",
    score: 70,
    recommendation: "BUY",
    lastPrice: entry,
    changePercent: 3.0,
    entryPrice: entry,
    targetPrice: 185,
    stopLoss: 176,
    riskRewardRatio: 1.2,
    style: "BSJP_BUY",
    estimatedProfitPercent: profit,
    reasons: ["Closing kuat"],
    warnings: [],
    technical: createTechnicalResult({ ticker: "TEST" }),
    orderFlow: createOrderFlowResult({ ticker: "TEST" }),
    snapshotCount: 0,
    lastUpdated: 0,
  };
}

describe("BsjpIepPlan (1:1 parity dengan BsjpIepPlanTest.kt)", () => {
  it("pre-closing - entry IEP plus satu tick, TP dan SL dari IEP", () => {
    const r = BsjpIepPlan.apply(item(), 182, null, preClose, true);
    expect(r.entryPrice).toBe(183);
    expect(r.targetPrice).toBe(186); // 182 * 1.025 = 186.55 -> tick 1
    expect(r.stopLoss).toBe(178); // 182 * 0.98 = 178.36
    expect(r.reasons[0].startsWith(BsjpIepPlan.NOTE_IEP)).toBe(true);
    expect(BsjpIepPlan.isClosingApplied(r)).toBe(false);
  });

  it("16-00 sampai 16-05 - closing belum dipercaya, plan IEP tetap tampil dan tidak dikunci", () => {
    const r = BsjpIepPlan.apply(item(), 182, 186, justAfterBell, true);
    expect(r.entryPrice).toBe(183);
    expect(BsjpIepPlan.isClosingApplied(r)).toBe(false);
  });

  it("tick mengikuti fraksi harga", () => {
    // 500 masuk fraksi Rp5, jadi IEP+1 tick = 505
    const r = BsjpIepPlan.apply(item(495), 500, null, preClose, true);
    expect(r.entryPrice).toBe(505);
  });

  it("closing di atas IEP plus satu tick - entry jadi closing dan ada peringatan tidak kebagian", () => {
    const r = BsjpIepPlan.apply(item(), 182, 186, afterClose, true);
    expect(r.entryPrice).toBe(186);
    expect(r.targetPrice).toBe(190); // 186 * 1.025 = 190.65
    expect(r.stopLoss).toBe(182); // 186 * 0.98 = 182.28
    expect(BsjpIepPlan.isClosingApplied(r)).toBe(true);
    expect(r.reasons[0]).toContain("tidak kebagian");
  });

  it("setelah closing harga dan persen di kartu mengikuti closing", () => {
    // item(): harga 180 saat dikunci, +3% -> penutupan kemarin ~174.76 (JUnit delta = 0.1)
    const r = BsjpIepPlan.apply(item(), 182, 189, afterClose, true);
    expect(r.lastPrice).toBe(189);
    expect(Math.abs(r.changePercent - 8.1)).toBeLessThanOrEqual(0.1);
  });

  it("pre-closing tidak mengubah harga di kartu", () => {
    const r = BsjpIepPlan.apply(item(), 182, null, preClose, true);
    expect(r.lastPrice).toBe(180);
    expect(r.changePercent).toBeCloseTo(3.0, 3);
  });

  it("closing sesuai IEP - TP dan SL tetap dihitung ulang dari closing tanpa peringatan", () => {
    const r = BsjpIepPlan.apply(item(), 182, 182, afterClose, true);
    expect(r.entryPrice).toBe(182);
    expect(r.reasons[0]).not.toContain("tidak kebagian");
  });

  it("closing di bawah IEP - TP SL ikut turun", () => {
    const r = BsjpIepPlan.apply(item(), 182, 178, afterClose, true);
    expect(r.entryPrice).toBe(178);
    expect(r.targetPrice).toBe(182); // 178 * 1.025 = 182.45
    expect(r.stopLoss).toBe(174); // 178 * 0.98 = 174.44
  });

  it("persentase target asli 4 persen dan 5 persen dipertahankan", () => {
    expect(
      BsjpIepPlan.apply(item(180, 4.0), 182, null, preClose, true).targetPrice
    ).toBe(189);
    expect(
      BsjpIepPlan.apply(item(180, 5.0), 182, null, preClose, true).targetPrice
    ).toBe(191);
  });

  it("tanpa IEP saat pre-closing - harga tidak berubah, ada catatan", () => {
    const base = item();
    const r = BsjpIepPlan.apply(base, null, null, preClose, true);
    expect(r.entryPrice).toBe(base.entryPrice);
    expect(r.targetPrice).toBe(base.targetPrice);
    expect(r.reasons[0]).toContain("belum terbaca");
  });

  it("idempoten setelah plan closing diterapkan", () => {
    const once = BsjpIepPlan.apply(item(), 182, 186, afterClose, true);
    const twice = BsjpIepPlan.apply(once, 182, 190, afterClose, true);
    expect(twice).toEqual(once);
  });

  it("sebelum 15-50 atau bukan hari yang sama - tidak diubah", () => {
    const base = item();
    expect(BsjpIepPlan.apply(base, 182, null, 15 * 60 + 30, true)).toEqual(
      base
    );
    expect(BsjpIepPlan.apply(base, 182, 186, afterClose, false)).toEqual(base);
  });

  it("setelah closing tapi harga closing belum terbaca - tidak diubah", () => {
    const base = item();
    expect(BsjpIepPlan.apply(base, 182, null, afterClose, true)).toEqual(base);
  });
});
