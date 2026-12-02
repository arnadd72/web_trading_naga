"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { PortfolioTrade, ScreenerPresetKey } from "@/core/models/screener";
import type { CandleTimeframeKey } from "@/core/models/technical";
import type { TradingStyleKey } from "@/core/engine/trading-style";
import type { StockAnalysis } from "@/core/models/analysis";
import type { LiveBook } from "@/core/models/orderbook";
import type { PriceAlert, PriceAlertDirection } from "@/lib/alerts";

export type MainTab =
  | "manual"
  | "movers"
  | "market"
  | "top_picks"
  | "screener"
  | "chart"
  | "alerts"
  | "portfolio"
  | "calculator"
  | "journal";
export type ScreenerSubMode = "naga" | "ara" | "accumulation";
export type MoverSort = "frequency" | "value" | "change" | "volume";

export interface SelectedStockContext {
  ticker: string;
  companyName?: string;
  analysis?: StockAnalysis | null;
  book?: LiveBook | null;
  liveBook?: boolean;
  candleSource?: "STOCKBIT" | "YAHOO" | "NONE";
}

interface TerminalState {
  activeTab: MainTab;
  setActiveTab: (tab: MainTab) => void;

  // Watchlist (Tab Manual)
  watchlist: string[];
  addTicker: (ticker: string) => void;
  removeTicker: (ticker: string) => void;

  // Movers sort
  moverSort: MoverSort;
  setMoverSort: (sort: MoverSort) => void;

  // Screener controls
  screenerSubMode: ScreenerSubMode;
  setScreenerSubMode: (mode: ScreenerSubMode) => void;
  screenerStyle: TradingStyleKey;
  setScreenerStyle: (style: TradingStyleKey) => void;
  screenerPreset: ScreenerPresetKey;
  setScreenerPreset: (preset: ScreenerPresetKey) => void;
  screenerTf: CandleTimeframeKey;
  setScreenerTf: (tf: CandleTimeframeKey) => void;
  riskCapital: number;
  riskPct: number;
  setRiskConfig: (capital: number, riskPct: number) => void;

  // Inspector selection (ephemeral, not persisted)
  selected: SelectedStockContext | null;
  setSelected: (ctx: SelectedStockContext | null) => void;

  // Portfolio trades (persisted in localStorage)
  trades: PortfolioTrade[];
  addTrade: (input: {
    ticker: string;
    entryPrice: number;
    lot: number;
    targetPrice: number;
    stopLoss: number;
  }) => void;
  closeTrade: (id: string, closePrice: number, status: "TP" | "SL" | "MANUAL") => void;
  deleteTrade: (id: string) => void;
  updateTradePrices: (priceMap: Record<string, number>) => void;

  // User optional settings (Stockbit override token + AI config)
  stockbitToken: string;
  setStockbitToken: (token: string) => void;

  // Alert harga & sinyal
  alerts: PriceAlert[];
  addAlert: (input: {
    ticker: string;
    direction: PriceAlertDirection;
    price: number;
    note?: string;
  }) => void;
  removeAlert: (id: string) => void;
  markAlertTriggered: (id: string, price: number) => void;
  clearTriggeredAlerts: () => void;
  alertSound: boolean;
  alertNotify: boolean;
  signalAlert: boolean;
  setAlertPrefs: (p: {
    sound?: boolean;
    notify?: boolean;
    signal?: boolean;
  }) => void;
  aiBaseUrl: string;
  aiApiKey: string;
  aiModel: string;
  setAiConfig: (baseUrl: string, apiKey: string, model: string) => void;
  clearSecrets: () => void;
}

const DEFAULT_WATCHLIST = ["BBCA", "BBRI", "BMRI", "TLKM", "GOTO", "ANTM", "ADRO", "BREN"];

export const useTerminalStore = create<TerminalState>()(
  persist(
    (set) => ({
      activeTab: "manual",
      setActiveTab: (activeTab) => set({ activeTab }),

      watchlist: DEFAULT_WATCHLIST,
      addTicker: (raw) =>
        set((s) => {
          const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
          if (clean.length < 3 || clean.length > 6) return s;
          if (s.watchlist.includes(clean)) return s;
          return { watchlist: [clean, ...s.watchlist].slice(0, 15) };
        }),
      removeTicker: (ticker) =>
        set((s) => ({
          watchlist: s.watchlist.filter((t) => t !== ticker),
        })),

      moverSort: "frequency",
      setMoverSort: (moverSort) => set({ moverSort }),

      screenerSubMode: "naga",
      setScreenerSubMode: (screenerSubMode) => set({ screenerSubMode }),
      screenerStyle: "DAYTRADE",
      setScreenerStyle: (screenerStyle) =>
        set({
          screenerStyle,
          screenerPreset: screenerStyle === "DAYTRADE" ? "DAY_LIKUID" : "SWING_TREN",
          screenerTf: screenerStyle === "DAYTRADE" ? "INTRADAY_BULAN1" : "BULAN3",
        }),
      screenerPreset: "DAY_LIKUID",
      setScreenerPreset: (screenerPreset) => set({ screenerPreset }),
      screenerTf: "INTRADAY_BULAN1",
      setScreenerTf: (screenerTf) => set({ screenerTf }),
      riskCapital: 10_000_000,
      riskPct: 1.0,
      setRiskConfig: (riskCapital, riskPct) => set({ riskCapital, riskPct }),

      selected: null,
      setSelected: (selected) => set({ selected }),

      trades: [],
      addTrade: ({ ticker, entryPrice, lot, targetPrice, stopLoss }) =>
        set((s) => {
          const clean = ticker.trim().toUpperCase();
          const newTrade: PortfolioTrade = {
            id: `${clean}-${Date.now()}`,
            ticker: clean,
            entryPrice,
            lot,
            buyTime: Date.now(),
            currentPrice: entryPrice,
            pnlPercent: 0,
            pnlRupiah: 0,
            aiAction: "HOLD",
            aiReason: "",
            targetPrice,
            stopLoss,
            isActive: true,
            closePrice: 0,
            closeTime: 0,
            status: "ACTIVE",
          };
          return { trades: [newTrade, ...s.trades] };
        }),
      closeTrade: (id, closePrice, status) =>
        set((s) => ({
          trades: s.trades.map((t) => {
            if (t.id !== id) return t;
            const pnlPercent =
              t.entryPrice > 0
                ? ((closePrice - t.entryPrice) / t.entryPrice) * 100
                : 0;
            const pnlRupiah = (closePrice - t.entryPrice) * t.lot * 100;
            return {
              ...t,
              isActive: false,
              currentPrice: closePrice,
              closePrice,
              closeTime: Date.now(),
              pnlPercent,
              pnlRupiah,
              status,
            };
          }),
        })),
      deleteTrade: (id) =>
        set((s) => ({ trades: s.trades.filter((t) => t.id !== id) })),
      updateTradePrices: (priceMap) =>
        set((s) => ({
          trades: s.trades.map((t) => {
            if (!t.isActive) return t;
            const px = priceMap[t.ticker];
            if (!px || px <= 0) return t;
            const pnlPercent =
              t.entryPrice > 0 ? ((px - t.entryPrice) / t.entryPrice) * 100 : 0;
            const pnlRupiah = (px - t.entryPrice) * t.lot * 100;
            return { ...t, currentPrice: px, pnlPercent, pnlRupiah };
          }),
        })),

      stockbitToken: "",
      setStockbitToken: (stockbitToken) => set({ stockbitToken }),

      alerts: [],
      addAlert: ({ ticker, direction, price, note }) =>
        set((s) => {
          const clean = ticker.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
          if (clean.length < 3 || clean.length > 6 || !(price > 0)) return s;
          const activeCount = s.alerts.filter((a) => a.triggeredAt === null).length;
          if (activeCount >= 30) return s;
          const alert: PriceAlert = {
            id: `${clean}-${direction}-${Date.now()}`,
            ticker: clean,
            direction,
            price,
            note: (note ?? "").slice(0, 80),
            createdAt: Date.now(),
            triggeredAt: null,
            triggeredPrice: null,
          };
          return { alerts: [alert, ...s.alerts].slice(0, 100) };
        }),
      removeAlert: (id) =>
        set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),
      markAlertTriggered: (id, price) =>
        set((s) => ({
          alerts: s.alerts.map((a) =>
            a.id === id && a.triggeredAt === null
              ? { ...a, triggeredAt: Date.now(), triggeredPrice: price }
              : a
          ),
        })),
      clearTriggeredAlerts: () =>
        set((s) => ({ alerts: s.alerts.filter((a) => a.triggeredAt === null) })),
      alertSound: true,
      alertNotify: true,
      signalAlert: true,
      setAlertPrefs: (p) =>
        set((s) => ({
          alertSound: p.sound ?? s.alertSound,
          alertNotify: p.notify ?? s.alertNotify,
          signalAlert: p.signal ?? s.signalAlert,
        })),
      aiBaseUrl: "https://tokenharbor.ai/v1",
      aiApiKey: "",
      aiModel: "tokenharbor/deepseek-v4.1-flash:free",
      setAiConfig: (aiBaseUrl, aiApiKey, aiModel) =>
        set({ aiBaseUrl, aiApiKey, aiModel }),
      clearSecrets: () => set({ stockbitToken: "", aiApiKey: "" }),
    }),
    {
      name: "scalping-ai-terminal-v1",
      partialize: (state) => ({
        watchlist: state.watchlist,
        moverSort: state.moverSort,
        screenerStyle: state.screenerStyle,
        screenerPreset: state.screenerPreset,
        screenerTf: state.screenerTf,
        riskCapital: state.riskCapital,
        riskPct: state.riskPct,
        trades: state.trades,
        alerts: state.alerts,
        alertSound: state.alertSound,
        alertNotify: state.alertNotify,
        signalAlert: state.signalAlert,
        aiBaseUrl: state.aiBaseUrl,
        aiModel: state.aiModel,
      }),
    }
  )
);
