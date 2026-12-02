import { describe, expect, it } from "vitest";
import { PriceFraction } from "@/core/engine/price-fraction";
import { SwingRiskPlanner } from "@/core/engine/swing-risk-plan";

/** Port 1:1 dari `app/src/test/java/com/scalping/assistant/engine/SwingRiskPlanTest.kt`. */

describe("SwingRiskPlanner (1:1 parity dengan SwingRiskPlanTest.kt)", () => {
  it("levelsFollowAtrAndValidTicks", () => {
    // entry 1.000 (fraksi 5), ATR 43 -> SL 955, TP1 1.040, TP2 1.085
    const p = SwingRiskPlanner.build(1000.0, 43.0, 10_000_000.0, 1.0)!;
    expect(p).not.toBeNull();
    expect(p.entry).toBe(1000);
    expect(p.stopLoss).toBe(955);
    expect(p.tp1).toBe(1040);
    expect(p.tp2).toBe(1085);
    for (const x of [p.stopLoss, p.tp1, p.tp2]) {
      expect(x % PriceFraction.getTickSize(x)).toBe(0);
    }
  });

  it("lotsLimitedByRisk", () => {
    // risiko Rp100.000 / (45 x 100) = 22 lot; modal cukup untuk 100 lot
    const p = SwingRiskPlanner.build(1000.0, 43.0, 10_000_000.0, 1.0)!;
    expect(p.lots).toBe(22);
    expect(p.lossAtStop).toBeLessThanOrEqual(100_000.0);
    expect(p.cappedByCapital).toBe(false);
  });

  it("lotsLimitedByCapital", () => {
    // risiko 5% dari Rp1 jt = Rp50 rb / (45 x 100) = 11 lot, modal hanya cukup 10 lot
    const p = SwingRiskPlanner.build(1000.0, 43.0, 1_000_000.0, 5.0)!;
    expect(p.lots).toBe(10);
    expect(p.cappedByCapital).toBe(true);
  });

  it("cheapStockWarnsAboutTickSize", () => {
    // harga 85: 1 fraksi = 1,2% harga
    const p = SwingRiskPlanner.build(85.0, 4.0, 10_000_000.0, 1.0)!;
    expect(p.warnings.some((w) => w.includes("fraksi"))).toBe(true);
    expect(p.stopLoss).toBe(81);
  });

  it("invalidInputReturnsNull", () => {
    expect(SwingRiskPlanner.build(0.0, 10.0, 1e7, 1.0)).toBeNull();
    expect(SwingRiskPlanner.build(1000.0, 0.0, 1e7, 1.0)).toBeNull();
  });
});
