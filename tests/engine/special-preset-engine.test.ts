import { describe, expect, it } from "vitest";
import { AccumulationEngine } from "@/core/engine/accumulation-engine";
import { AraHunterEngine } from "@/core/engine/ara-hunter-engine";
import type { BookLevel, LiveBook } from "@/core/models/orderbook";
import type { UniverseRow } from "@/core/models/screener";
import type { Candle } from "@/core/models/technical";

/** Port 1:1 dari `app/src/test/java/com/scalping/assistant/engine/SpecialPresetEngineTest.kt`. */

function daily(closes: number[], vol = 1_000_000): Candle[] {
  return closes.map((c, i) => ({
    timestamp: i * 86400,
    open: c,
    high: c,
    low: c,
    close: c,
    volume: vol,
  }));
}

function book(opts: {
  last: number;
  prev: number;
  high?: number;
  ara: number;
  bids?: BookLevel[];
  offers?: BookLevel[];
  value?: number;
  iep?: number;
  volumeShares?: number;
}): LiveBook {
  const high = opts.high ?? opts.last;
  return {
    ticker: "TEST",
    last: opts.last,
    previous: opts.prev,
    open: opts.prev,
    high,
    low: opts.prev,
    changePercent: ((opts.last - opts.prev) * 100.0) / opts.prev,
    volumeShares: opts.volumeShares ?? 10_000_000,
    value: opts.value ?? 5e8,
    ara: opts.ara,
    nextAra: opts.ara,
    arb: 0,
    bids: opts.bids ?? [],
    offers: opts.offers ?? [],
    iep: opts.iep ?? 0,
    iev: 0,
    notations: [],
    uma: false,
    foreignNet: 0.0,
    fetchedAt: 0,
  };
}

function accumulationSeries(): Candle[] {
  const out: Candle[] = [];
  let t = 0;
  const add = (c: number, v: number, hi = c * 1.01, lo = c * 0.99) => {
    out.push({ timestamp: t, open: c, high: hi, low: lo, close: c, volume: v });
    t += 86400;
  };
  for (let i = 0; i < 30; i++) add(200.0, 1_000_000);
  for (let k = 0; k < 80; k++) add(200.0 - k * (90.0 / 79), 1_000_000);
  for (let k = 0; k < 30; k++) {
    const up = k % 2 === 0;
    add(up ? 116.0 : 112.0, up ? 1_600_000 : 500_000, 118.0, 108.0);
  }
  return out;
}

describe("SpecialPresetEngine (1:1 parity dengan SpecialPresetEngineTest.kt)", () => {
  // ---------------- Batas ARA ----------------

  it("araPrice_matchesRealAraCloses", () => {
    expect(AraHunterEngine.araPrice(18)).toBe(24); // MKNT 4 Nov
    expect(AraHunterEngine.araPrice(159)).toBe(214); // BOBA 4 Nov (fraksi Rp2 di >= 200)
    expect(AraHunterEngine.araPrice(234)).toBe(292); // TMPO 4 Nov
    expect(AraHunterEngine.araPrice(605)).toBe(755); // AIMS 4 Nov
    expect(AraHunterEngine.araPrice(730)).toBe(910); // YUPI 4 Nov
    expect(AraHunterEngine.araPrice(186)).toBe(250); // calcuid: 251,10 -> 250
    expect(AraHunterEngine.araPrice(8075)).toBe(9675); // BSWD 3 Nov, ARA 20%
    expect(AraHunterEngine.araPrice(5)).toBe(6); // Rp1-10: +Rp1
  });

  // ---------------- ARA Hunter ----------------

  it("afterClose_araFieldIsNextSession_todayStillDetectedAsAra", () => {
    const b = book({
      last: 24,
      prev: 18,
      ara: 32,
      bids: [{ price: 24, lots: 5_000, orders: 40 }],
    });
    const c = AraHunterEngine.evaluate(
      "MKNT",
      "",
      null,
      b,
      daily([...Array(30).fill(18.0), 24.0]),
      "KANDIDAT_BESOK",
      23 * 60,
      false
    )!;
    expect(c).not.toBeNull();
    expect(c.araStreak).toBeGreaterThanOrEqual(1);
    expect(c.locked).toBe(true);
    expect(c.bidLotsAtAra).toBe(5_000);
    expect(c.araPrice).toBe(32);
    expect(c.dropRiskPct).not.toBeNull();
  });

  it("session_lockedEarly_gives86Percent", () => {
    const b = book({
      last: 292,
      prev: 234,
      ara: 292,
      bids: [{ price: 292, lots: 100_000, orders: 800 }],
    });
    const c = AraHunterEngine.evaluate(
      "TMPO",
      "",
      null,
      b,
      daily([...Array(30).fill(234.0), 292.0]),
      "SESI_1",
      10 * 60,
      false
    )!;
    expect(c.locked).toBe(true);
    expect(c.oddsPct).toBe(86);
  });

  it("session_touchedThenReleased_gives19Percent", () => {
    const b = book({
      last: 280,
      prev: 234,
      high: 292,
      ara: 292,
      offers: [{ price: 282, lots: 10, orders: 1 }],
    });
    const c = AraHunterEngine.evaluate(
      "TMPO",
      "",
      null,
      b,
      daily(Array(31).fill(234.0)),
      "SESI_2",
      14 * 60,
      false
    )!;
    expect(c.touchedReleased).toBe(true);
    expect(c.oddsPct).toBe(19);
  });

  it("preOpen_iepAtAra_gives66Percent", () => {
    const b = book({ last: 100, prev: 100, ara: 135, iep: 135 });
    const c = AraHunterEngine.evaluate(
      "XXXX",
      "",
      null,
      b,
      daily(Array(31).fill(100.0)),
      "PRA_BUKA",
      8 * 60 + 50,
      false
    )!;
    expect(c.oddsPct).toBe(66);
  });

  it("candleVolumeUnit_detectsLotsAndShares", () => {
    expect(
      AraHunterEngine.candleVolumeUnit(30_000.0, 10_000.0, 3_000_000, 0.0)
    ).toBe(100.0);
    expect(
      AraHunterEngine.candleVolumeUnit(3_000_000.0, 1_000_000.0, 3_000_000, 0.0)
    ).toBe(1.0);
    expect(
      AraHunterEngine.candleVolumeUnit(9_000.0, 10_000.0, 3_000_000, 1_000_000.0)
    ).toBe(100.0);
    expect(
      AraHunterEngine.candleVolumeUnit(9_000.0, 10_000.0, 3_000_000, 0.0)
    ).toBeNull();
  });

  it("session_volRatioUsesLiveBookWhenTodayBarMissing", () => {
    const row: UniverseRow = {
      ticker: "TEST",
      companyName: "",
      close: 120.0,
      changePercent: 20.0,
      volume: 0,
      relativeVolume: 0.0,
      avgVolume30: 1_000_000.0,
      high1M: 0.0,
      low1M: 0.0,
      perf1M: 0.0,
      perf3M: 0.0,
      perf6M: 0.0,
      valueTraded: 0.0,
      sector: "",
      high: 0.0,
      low: 0.0,
      open: 0.0,
    };
    const b = book({
      last: 120,
      prev: 100,
      ara: 135,
      volumeShares: 3_000_000,
    });
    const c = AraHunterEngine.evaluate(
      "TEST",
      "",
      row,
      b,
      daily(Array(31).fill(100.0), 10_000),
      "SESI_1",
      10 * 60,
      false
    )!;
    expect(c.volRatio).toBeCloseTo(3.0, 2);
  });

  it("nextDay_pressuredRegimeLowersOdds", () => {
    const b = book({ last: 1250, prev: 1000, ara: 1560, value: 5e8 });
    const d = daily([...Array(30).fill(1000.0), 1250.0]);
    const normal = AraHunterEngine.evaluate(
      "X",
      "",
      null,
      b,
      d,
      "KANDIDAT_BESOK",
      23 * 60,
      false
    )!;
    const bear = AraHunterEngine.evaluate(
      "X",
      "",
      null,
      b,
      d,
      "KANDIDAT_BESOK",
      23 * 60,
      true
    )!;
    expect(bear.oddsPct).toBeLessThan(normal.oddsPct);
  });

  // ---------------- Akumulasi ----------------

  it("accumulation_detectsPostMarkdownBase", () => {
    const r = AccumulationEngine.evaluate(
      "ACC",
      "",
      accumulationSeries(),
      112,
      0.0,
      null,
      true,
      true
    );
    expect(r).not.toBeNull();
    expect(r!.markdownPct).toBeLessThanOrEqual(-35.0);
    expect(r!.obvSlope).toBeGreaterThan(0.15);
    expect(r!.upDownRatio).toBeGreaterThanOrEqual(1.3);
    expect(r!.plan.stopLoss).toBeLessThan(108);
    expect(r!.plan.target2R).toBeGreaterThan(112);
  });

  it("accumulation_rejectsBrokenBase", () => {
    expect(
      AccumulationEngine.evaluate(
        "ACC",
        "",
        accumulationSeries(),
        95,
        0.0,
        null,
        true,
        true
      )
    ).toBeNull();
  });

  it("accumulation_warnsWhenIhsgStillFalling", () => {
    const r = AccumulationEngine.evaluate(
      "ACC",
      "",
      accumulationSeries(),
      112,
      0.0,
      null,
      true,
      true,
      -18.8
    )!;
    expect(r.warnings[0].startsWith("IHSG masih jatuh")).toBe(true);
  });
});
