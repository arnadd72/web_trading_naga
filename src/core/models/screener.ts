import type { Candle } from "@/core/models/technical";
import type { TradingStyleKey } from "@/core/engine/trading-style";

/** Port 1:1 model Screener dari `TradingViewScreenerRepository.kt` + `PortfolioTrade`. */

export interface ScreenerStock {
  ticker: string;
  name: string;
  companyName: string;
  close: number;
  changePercent: number;
  volume: number;
  relativeVolume: number;
  rsi: number;
  atr: number;
  recommendAll: number;
  sector: string;
  supertrendDir: number;
  ema9: number;
  ema21: number;
  ema20: number;
  ema50: number;
  ema200: number;
  macdMacd: number;
  macdSignal: number;
  moneyFlow: number;
  high: number;
  low: number;
  vwap: number;
}

export function isBullishEmaStack(s: ScreenerStock): boolean {
  return s.ema9 > 0 && s.ema21 > 0 && s.ema9 > s.ema21;
}

export function isSupertrendBullish(s: ScreenerStock): boolean {
  return s.supertrendDir > 0;
}

export function isRecommendBuy(s: ScreenerStock): boolean {
  return s.recommendAll >= 0.3;
}

export function macdHistogramOf(s: ScreenerStock): number {
  return s.macdMacd - s.macdSignal;
}

export const ScreenerLivePrice = {
  wibDay(tsSec: number): number {
    return Math.trunc((tsSec + 7 * 3600) / 86400);
  },

  /** Port 1:1 `ScreenerLivePrice.fromIntraday`. */
  fromIntraday(
    candles: Candle[],
    nowMs = Date.now()
  ): { price: number; changePercent: number } {
    const last = candles[candles.length - 1];
    if (!last || last.close <= 0) return { price: 0, changePercent: 0 };

    const today = this.wibDay(last.timestamp);
    if (today !== this.wibDay(Math.trunc(nowMs / 1000))) {
      return { price: 0, changePercent: 0 };
    }

    let prevClose = 0;
    for (let i = candles.length - 1; i >= 0; i--) {
      if (this.wibDay(candles[i].timestamp) < today) {
        prevClose = candles[i].close;
        break;
      }
    }
    const changePercent =
      prevClose > 0 ? ((last.close - prevClose) / prevClose) * 100 : 0;
    return { price: last.close, changePercent };
  },
};

export interface UniverseRow {
  ticker: string;
  companyName: string;
  close: number;
  changePercent: number;
  volume: number;
  relativeVolume: number;
  avgVolume30: number;
  high1M: number;
  low1M: number;
  perf1M: number;
  perf3M: number;
  perf6M: number;
  valueTraded: number;
  sector: string;
  high: number;
  low: number;
  open: number;
}

export interface IhsgSnapshot {
  close: number;
  changePercent: number;
  perfW: number;
  perf1M: number;
  perf3M: number;
  ema20: number;
  ema50: number;
  ema200: number;
  rsi: number;
  high52w: number;
}

export type CandleSource = "STOCKBIT" | "YAHOO" | "NONE";

export type ScreenerPresetKey =
  | "DAY_LIKUID"
  | "DAY_MOMENTUM"
  | "DAY_REVERSAL"
  | "DAY_SEMUA"
  | "SWING_TREN"
  | "SWING_PULLBACK"
  | "SWING_AKUMULASI"
  | "SWING_SEMUA";

export interface ScreenerPresetInfo {
  key: ScreenerPresetKey;
  label: string;
  style: TradingStyleKey;
}

export const SCREENER_PRESETS: ScreenerPresetInfo[] = [
  { key: "DAY_LIKUID", label: "Likuid", style: "DAYTRADE" },
  { key: "DAY_MOMENTUM", label: "Momentum", style: "DAYTRADE" },
  { key: "DAY_REVERSAL", label: "Reversal", style: "DAYTRADE" },
  { key: "DAY_SEMUA", label: "Semua Aktif", style: "DAYTRADE" },
  { key: "SWING_TREN", label: "Tren Naik", style: "SWING" },
  { key: "SWING_PULLBACK", label: "Pullback", style: "SWING" },
  { key: "SWING_AKUMULASI", label: "Akumulasi", style: "SWING" },
  { key: "SWING_SEMUA", label: "Semua Aktif", style: "SWING" },
];

export function presetsForStyle(style: TradingStyleKey): ScreenerPresetInfo[] {
  return SCREENER_PRESETS.filter((p) => p.style === style);
}

export interface PortfolioTrade {
  id: string;
  ticker: string;
  entryPrice: number;
  lot: number;
  buyTime: number;
  currentPrice: number;
  pnlPercent: number;
  pnlRupiah: number;
  aiAction: string;
  aiReason: string;
  targetPrice: number;
  stopLoss: number;
  isActive: boolean;
  closePrice: number;
  closeTime: number;
  status: "ACTIVE" | "TP" | "SL" | "MANUAL";
}
