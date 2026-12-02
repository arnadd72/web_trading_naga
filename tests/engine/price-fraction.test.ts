import { describe, expect, it } from "vitest";
import { PriceFraction } from "@/core/engine/price-fraction";

describe("PriceFraction (1:1 parity with PriceFraction.kt)", () => {
  it("mengembalikan fraksi tick BEI yang tepat di semua batas harga", () => {
    expect(PriceFraction.getTickSize(50)).toBe(1);
    expect(PriceFraction.getTickSize(199)).toBe(1);
    expect(PriceFraction.getTickSize(200)).toBe(2);
    expect(PriceFraction.getTickSize(498)).toBe(2);
    expect(PriceFraction.getTickSize(500)).toBe(5);
    expect(PriceFraction.getTickSize(1995)).toBe(5);
    expect(PriceFraction.getTickSize(2000)).toBe(10);
    expect(PriceFraction.getTickSize(4990)).toBe(10);
    expect(PriceFraction.getTickSize(5000)).toBe(25);
    expect(PriceFraction.getTickSize(9850)).toBe(25);
  });

  it("membulatkan ke bawah dan ke atas sesuai tick", () => {
    expect(PriceFraction.roundToValidTick(0)).toBe(0);
    expect(PriceFraction.roundToValidTick(201)).toBe(200);
    expect(PriceFraction.roundToValidTick(503)).toBe(500);
    expect(PriceFraction.roundToValidTick(5015)).toBe(5000);

    expect(PriceFraction.roundUpToValidTick(201)).toBe(202);
    expect(PriceFraction.roundUpToValidTick(500)).toBe(500);
    expect(PriceFraction.roundUpToValidTick(501)).toBe(505);
    expect(PriceFraction.roundUpToValidTick(5001)).toBe(5025);
  });

  it("menangani transisi lintas batas tick naik dan turun", () => {
    expect(PriceFraction.getNextTickUp(199, 2)).toBe(202);
    expect(PriceFraction.getNextTickUp(498, 2)).toBe(505);
    expect(PriceFraction.getNextTickUp(4990, 2)).toBe(5025);

    expect(PriceFraction.getNextTickDown(200, 1)).toBe(199);
    expect(PriceFraction.getNextTickDown(500, 1)).toBe(498);
    expect(PriceFraction.getNextTickDown(2000, 1)).toBe(1995);
    expect(PriceFraction.getNextTickDown(5000, 1)).toBe(4990);
    expect(PriceFraction.getNextTickDown(1, 3)).toBe(1);
  });
});
