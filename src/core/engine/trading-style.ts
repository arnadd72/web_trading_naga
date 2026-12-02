import type { CandleTimeframeKey } from "@/core/models/technical";

/** Port 1:1 dari `TradingStyle.kt`. */

export type TradingStyleKey = "DAYTRADE" | "SWING";

export interface TradingStyleConfig {
  key: TradingStyleKey;
  label: string;
  tagline: string;
  defaultTimeframe: CandleTimeframeKey;
  wVolume: number;
  wBandar: number;
  wMacd: number;
  wRsi: number;
  wMa: number;
  wFib: number;
  wSmc: number;
  wStructure: number;
  totalWeight: number;
}

export const TRADING_STYLES: Record<TradingStyleKey, TradingStyleConfig> = {
  DAYTRADE: {
    key: "DAYTRADE",
    label: "Daytrade",
    tagline: "Masuk & keluar di hari yang sama",
    defaultTimeframe: "BULAN3",
    wVolume: 20,
    wBandar: 18,
    wMacd: 12,
    wRsi: 10,
    wMa: 8,
    wFib: 12,
    wSmc: 15,
    wStructure: 5,
    totalWeight: 100,
  },
  SWING: {
    key: "SWING",
    label: "Swing 3-10 hari",
    tagline: "Ditahan 3-10 hari",
    defaultTimeframe: "BULAN3",
    wVolume: 15,
    wBandar: 15,
    wMacd: 10,
    wRsi: 10,
    wMa: 18,
    wFib: 15,
    wSmc: 12,
    wStructure: 5,
    totalWeight: 100,
  },
};
