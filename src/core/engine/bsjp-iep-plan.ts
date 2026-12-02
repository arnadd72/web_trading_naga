import type { StockAnalysis } from "@/core/models/analysis";
import { PriceFraction } from "@/core/engine/price-fraction";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/BsjpIepPlan.kt`. */

const PRE_CLOSE_START = 15 * 60 + 50;
const CLOSE_PRINTED = 16 * 60 + 5;

export const BsjpIepPlan = {
  NOTE_IEP: "Plan IEP: ",
  NOTE_CLOSING: "Plan closing: ",

  isClosingApplied(item: StockAnalysis): boolean {
    return item.reasons.some((r) => r.startsWith(this.NOTE_CLOSING));
  },

  apply(
    item: StockAnalysis,
    iep: number | null,
    closing: number | null,
    minutesWib: number,
    sameDay: boolean
  ): StockAnalysis {
    if (!sameDay || this.isClosingApplied(item)) return item;

    const closingPrinted = minutesWib >= CLOSE_PRINTED;
    const preClose =
      minutesWib >= PRE_CLOSE_START && minutesWib < CLOSE_PRINTED;

    let note: string;
    let entry: number;
    let base: number;

    if (closingPrinted && closing !== null && closing > 0) {
      entry = closing;
      base = closing;
      const iepText = iep !== null ? ` (IEP ${iep})` : "";
      const miss = iep !== null && closing > PriceFraction.getNextTickUp(iep);
      note =
        `${this.NOTE_CLOSING}Rp ${closing}${iepText}, entry = harga closing, TP/SL dihitung ulang dari closing.` +
        (miss
          ? " Closing di atas IEP+1 tick, order di IEP+1 tick kemungkinan tidak kebagian."
          : "");
    } else if (preClose && iep !== null && iep > 0) {
      entry = PriceFraction.getNextTickUp(iep);
      base = iep;
      note =
        `${this.NOTE_IEP}Rp ${iep}, pasang beli di Rp ${entry} (IEP +1 tick) agar tidak ketinggalan antrean. ` +
        "TP/SL dari IEP, disesuaikan lagi saat closing.";
    } else if (preClose) {
      return {
        ...item,
        reasons: this.withNote(
          item.reasons,
          `${this.NOTE_IEP}belum terbaca untuk saham ini, entry memakai harga sebelum lelang.`
        ),
      };
    } else {
      return item;
    }

    const mult =
      item.estimatedProfitPercent >= 4.5
        ? 0.05
        : item.estimatedProfitPercent >= 3.5
          ? 0.04
          : 0.025;

    let target = PriceFraction.roundToValidTick(Math.trunc(base * (1 + mult)));
    if (target <= entry) target = PriceFraction.getNextTickUp(entry);
    let stop = PriceFraction.roundDownToValidTick(Math.trunc(base * 0.98));
    if (stop >= entry) stop = PriceFraction.getNextTickDown(entry);

    const reward = target - entry;
    const risk = entry - stop;

    const closingPlan = closingPrinted && closing !== null && closing > 0;
    const prevClose = item.lastPrice / (1 + item.changePercent / 100.0);
    const shownPrice = closingPlan ? closing! : item.lastPrice;
    const shownChange =
      closingPlan && prevClose > 0
        ? ((closing! - prevClose) / prevClose) * 100
        : item.changePercent;

    return {
      ...item,
      lastPrice: shownPrice,
      changePercent: shownChange,
      entryPrice: entry,
      targetPrice: target,
      stopLoss: stop,
      riskRewardRatio: risk > 0 ? Math.round((reward / risk) * 10) / 10.0 : 1.0,
      estimatedProfitPercent: (reward / entry) * 100,
      reasons: this.withNote(item.reasons, note),
    };
  },

  withNote(reasons: string[], note: string): string[] {
    return [
      note,
      ...reasons.filter(
        (r) => !r.startsWith(this.NOTE_IEP) && !r.startsWith(this.NOTE_CLOSING)
      ),
    ];
  },
} as const;
