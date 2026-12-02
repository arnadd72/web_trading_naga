/**
 * Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/PriceFraction.kt`.
 *
 * Fraksi harga resmi Bursa Efek Indonesia (BEI):
 * - < 200      : Rp 1
 * - 200..498   : Rp 2
 * - 500..1995  : Rp 5
 * - 2000..4990 : Rp 10
 * - >= 5000    : Rp 25
 *
 * Catatan paritas: seluruh operasi pembagian integer Kotlin menggunakan `Math.trunc`.
 */
export const PriceFraction = {
  getTickSize(price: number): number {
    const p = Math.trunc(price);
    if (p < 200) return 1;
    if (p < 500) return 2;
    if (p < 2000) return 5;
    if (p < 5000) return 10;
    return 25;
  },

  roundToValidTick(price: number): number {
    const p = Math.trunc(price);
    if (p <= 0) return 0;
    const tick = this.getTickSize(p);
    return Math.trunc(p / tick) * tick;
  },

  roundUpToValidTick(price: number): number {
    const p = Math.trunc(price);
    if (p <= 0) return 0;
    const tick = this.getTickSize(p);
    const remainder = p % tick;
    return remainder === 0 ? p : p + (tick - remainder);
  },

  roundDownToValidTick(price: number): number {
    return this.roundToValidTick(price);
  },

  getNextTickUp(price: number, steps = 1): number {
    let current = Math.trunc(price) <= 0 ? 50 : Math.trunc(price);
    for (let i = 0; i < steps; i++) {
      const tick = this.getTickSize(current);
      current += tick;
      current = this.roundToValidTick(current);
    }
    return current;
  },

  getNextTickDown(price: number, steps = 1): number {
    let current = Math.trunc(price) <= 0 ? 50 : Math.trunc(price);
    for (let i = 0; i < steps; i++) {
      const tick = current <= 200 ? 1 : this.getTickSize(current - 1);
      current = Math.max(1, current - tick);
      current = this.roundToValidTick(current);
    }
    return Math.max(1, current);
  },
} as const;
