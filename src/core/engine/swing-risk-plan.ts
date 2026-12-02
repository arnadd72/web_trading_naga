import { PriceFraction } from "@/core/engine/price-fraction";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/SwingRiskPlan.kt`. */

export interface SwingRiskPlan {
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  riskPerShare: number;
  lots: number;
  lossAtStop: number;
  positionValue: number;
  cappedByCapital: boolean;
  tickPct: number;
  warnings: string[];
}

export const SwingRiskPlanner = {
  HIST_TP1_PCT: 48,
  HIST_TP2_PCT: 30,
  FEE_ROUND_TRIP_PCT: 0.4,

  build(
    entryPrice: number,
    atr: number,
    capital: number,
    riskPct: number
  ): SwingRiskPlan | null {
    if (entryPrice <= 0 || atr <= 0 || capital <= 0 || riskPct <= 0) return null;
    const entry = PriceFraction.roundToValidTick(Math.round(entryPrice));
    if (entry <= 0) return null;
    const tick = PriceFraction.getTickSize(entry);
    const atrInt = Math.max(Math.round(atr), tick);

    const stop = Math.max(1, PriceFraction.roundDownToValidTick(entry - atrInt));
    const tp1 = Math.max(
      entry + tick,
      PriceFraction.roundDownToValidTick(entry + atrInt)
    );
    const tp2 = Math.max(
      tp1 + tick,
      PriceFraction.roundDownToValidTick(entry + 2 * atrInt)
    );
    const riskPerShare = entry - stop;
    if (riskPerShare <= 0) return null;

    const budget = (capital * riskPct) / 100.0;
    const lotsByRisk = Math.floor(budget / (riskPerShare * 100.0));
    const lotsByCapital = Math.floor(capital / (entry * 100.0));
    const lots = Math.max(0, Math.min(lotsByRisk, lotsByCapital));
    const capped = lotsByCapital < lotsByRisk;

    const tickPct = (tick * 100.0) / entry;
    const warnings: string[] = [];
    if (riskPerShare < 2 * tick) {
      warnings.push(
        `ATR hanya ${Math.trunc(riskPerShare / tick)} fraksi — terlalu sempit, SL mudah tersapu antrean`
      );
    }
    if (tickPct >= 1.0) {
      warnings.push(
        `1 fraksi = ${tickPct.toFixed(1)}% harga: spread beli/jual memakan sebagian besar target`
      );
    }
    if (lots === 0) {
      warnings.push("Modal/risiko tidak cukup untuk 1 lot dengan SL ini");
    }

    return {
      entry,
      stopLoss: stop,
      tp1,
      tp2,
      riskPerShare,
      lots,
      lossAtStop: lots * 100.0 * riskPerShare,
      positionValue: lots * 100.0 * entry,
      cappedByCapital: capped && lots > 0,
      tickPct,
      warnings,
    };
  },
} as const;
