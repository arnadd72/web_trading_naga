import type { IhsgSnapshot } from "@/core/models/screener";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/MarketRegime.kt`. */

export type RegimeLevelKey = "NORMAL" | "WASPADA" | "TERTEKAN" | "CRASH";

export interface RegimeLevelInfo {
  key: RegimeLevelKey;
  label: string;
  emoji: string;
  colorHex: string;
}

export const REGIME_LEVELS: Record<RegimeLevelKey, RegimeLevelInfo> = {
  NORMAL: { key: "NORMAL", label: "Normal", emoji: "🟢", colorHex: "#4CC38A" },
  WASPADA: { key: "WASPADA", label: "Waspada", emoji: "🟡", colorHex: "#E8913A" },
  TERTEKAN: {
    key: "TERTEKAN",
    label: "Tertekan",
    emoji: "🟠",
    colorHex: "#EE9F55",
  },
  CRASH: {
    key: "CRASH",
    label: "Tertekan berat",
    emoji: "🔴",
    colorHex: "#E5604F",
  },
};

export interface MarketRegimeInfo {
  level: RegimeLevelInfo;
  ihsgClose: number;
  ihsgChange: number;
  perf1M: number;
  fromHigh52w: number;
  summary: string;
  araAdvice: string;
  accumulationAdvice: string;
  isPressured: boolean;
}

function fmtNum(v: number): string {
  return Math.round(v)
    .toLocaleString("en-US")
    .replaceAll(",", ".");
}

function fmtSign(v: number): string {
  return `${v > 0 ? "+" : ""}${v.toFixed(1).replace(".", ",")}`;
}

export const MarketRegime = {
  evaluate(
    s: IhsgSnapshot | null,
    liveClose = 0.0,
    liveChange: number | null = null
  ): MarketRegimeInfo | null {
    if (!s || s.close <= 0) return null;
    const close = liveClose > 0 ? liveClose : s.close;
    const change = liveChange ?? s.changePercent;
    const fromHigh = s.high52w > 0 ? (close / s.high52w - 1) * 100 : 0.0;

    let levelKey: RegimeLevelKey;
    if (s.perf1M <= -12.0 || (s.ema200 > 0 && close < s.ema200 && s.perf1M <= -8.0)) {
      levelKey = "CRASH";
    } else if (s.ema50 > 0 && close < s.ema50) {
      levelKey = "TERTEKAN";
    } else if (s.ema20 > 0 && close < s.ema20) {
      levelKey = "WASPADA";
    } else {
      levelKey = "NORMAL";
    }

    const level = REGIME_LEVELS[levelKey];
    const summary =
      `IHSG ${fmtNum(close)} (${fmtSign(change)}% hari ini · ${fmtSign(s.perf1M)}% sebulan · ` +
      `${fmtSign(fromHigh)}% dari puncak 52 mgg)`;

    const araAdvice =
      levelKey === "CRASH" || levelKey === "TERTEKAN"
        ? "Pasar tertekan: ARA tetap terjadi (lebih banyak saham lapis bawah), tapi peluang anjlok besoknya lebih tinggi. ARB kini 7%, jadi pasang SL dan pakai porsi kecil."
        : levelKey === "WASPADA"
          ? "IHSG di bawah EMA20: pilih ARA yang antreannya tebal, hindari ARA dengan transaksi jumbo."
          : "Rezim normal: ikuti peluang dan antrean, tetap disiplin SL.";

    const accumulationAdvice =
      levelKey === "CRASH"
        ? "IHSG masih jatuh: base akumulasi sering jebol di fase ini (backtest Sep 2026 -0,38R/sinyal). Pantau dulu; masuk porsi kecil hanya di area beli dengan stop disiplin. Pola ini paling berhasil saat pasar mulai memantul."
        : levelKey === "TERTEKAN"
          ? "Pasar tertekan: JANGAN kejar breakout (backtest rugi -0,22R). Beli bertahap di area bawah base, stop di bawah dasar base."
          : levelKey === "WASPADA"
            ? "Utamakan entry di area bawah base; breakout baru dikonfirmasi bila IHSG kembali di atas EMA20."
            : "Rezim normal: entry di base atau saat konfirmasi tembus high base.";

    return {
      level,
      ihsgClose: close,
      ihsgChange: change,
      perf1M: s.perf1M,
      fromHigh52w: fromHigh,
      summary,
      araAdvice,
      accumulationAdvice,
      isPressured: levelKey === "TERTEKAN" || levelKey === "CRASH",
    };
  },
} as const;
