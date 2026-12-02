"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CandlestickChart as CandlestickIcon,
  Gauge,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { SmartMoneyAnalyzer } from "@/core/engine/smart-money-analyzer";
import { TechnicalAnalyzer } from "@/core/engine/technical-analyzer";
import type { BandarDetectorStat } from "@/core/models/analysis";
import {
  CANDLE_TIMEFRAMES,
  type Candle,
  type CandleTimeframeKey,
} from "@/core/models/technical";
import { buildChartSentiment } from "@/lib/chart-sentiment";
import { apiHeaders, fmtNum, fmtRp } from "@/lib/format";
import { useTerminalStore } from "@/store/terminal-store";
import {
  CandlestickChart,
  type ChartOverlayFlags,
} from "@/components/terminal/CandlestickChart";

interface ChartStudioViewProps {
  initialTicker?: string;
  onQuickBuy: (plan: {
    ticker: string;
    entryPrice: number;
    targetPrice: number;
    stopLoss: number;
  }) => void;
}

type TemplateKey = "smc_fibo" | "scalping" | "swing" | "clean";

const TEMPLATES: Record<
  TemplateKey,
  { label: string; overlays: ChartOverlayFlags }
> = {
  smc_fibo: {
    label: "SMC + Fibo",
    overlays: { ema21: true, fib: true, smc: true },
  },
  scalping: {
    label: "Scalping Pro",
    overlays: { ema9: true, ema21: true, bb: true, vwapLine: true },
  },
  swing: {
    label: "Trend Swing",
    overlays: { ema9: true, ema21: true, ema50: true, fib: true, smc: true },
  },
  clean: {
    label: "Price Action",
    overlays: {},
  },
};

const TF_OPTIONS: Array<{ key: CandleTimeframeKey; label: string }> = [
  { key: "INTRADAY", label: "15M" },
  { key: "BULAN1", label: "1H" },
  { key: "BULAN3", label: "1D (3B)" },
  { key: "BULAN6", label: "1D (6B)" },
];

export function ChartStudioView({
  initialTicker = "BBCA",
  onQuickBuy,
}: ChartStudioViewProps) {
  const watchlist = useTerminalStore((s) => s.watchlist);
  const stockbitToken = useTerminalStore((s) => s.stockbitToken);

  const [ticker, setTicker] = useState(initialTicker.toUpperCase());
  const [tickerInput, setTickerInput] = useState(initialTicker.toUpperCase());
  const [tf, setTf] = useState<CandleTimeframeKey>("BULAN3");
  const [activeTemplate, setActiveTemplate] = useState<TemplateKey>("smc_fibo");
  const [overlays, setOverlays] = useState<ChartOverlayFlags>(
    TEMPLATES.smc_fibo.overlays
  );

  const [candles, setCandles] = useState<Candle[]>([]);
  const [bandar, setBandar] = useState<BandarDetectorStat | null>(null);
  const [source, setSource] = useState<"STOCKBIT" | "YAHOO" | "NONE">("NONE");
  const [loading, setLoading] = useState(false);

  const loadChart = useCallback(async () => {
    setLoading(true);
    try {
      const headers = apiHeaders(stockbitToken);
      const [chartRes, bandarRes] = await Promise.all([
        fetch(
          `/api/stockbit/chartbit?ticker=${encodeURIComponent(ticker)}&tf=${tf}`,
          { headers }
        ).then((r) => (r.ok ? r.json() : null)),
        fetch(`/api/stockbit/bandar?ticker=${encodeURIComponent(ticker)}`, {
          headers,
        }).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (chartRes?.candles) {
        setCandles(chartRes.candles);
        setSource(chartRes.source === "STOCKBIT" ? "STOCKBIT" : "YAHOO");
      } else {
        setCandles([]);
      }
      setBandar(bandarRes?.bandar ?? null);
    } finally {
      setLoading(false);
    }
  }, [ticker, tf, stockbitToken]);

  useEffect(() => {
    loadChart();
  }, [loadChart]);

  const analysisPack = useMemo(() => {
    if (candles.length < 10) return null;
    const lastClose = candles[candles.length - 1]?.close ?? 0;
    const technical = TechnicalAnalyzer.analyze(ticker, candles, lastClose);
    const structure = SmartMoneyAnalyzer.analyzeStructure(candles);
    const fibonacci = SmartMoneyAnalyzer.computeFibonacci(
      candles,
      CANDLE_TIMEFRAMES[tf].analysisWindow
    );
    const orderBlocks = SmartMoneyAnalyzer.findOrderBlocks(candles);
    const sentiment = buildChartSentiment({
      ticker,
      candles,
      technical,
      structure,
      fibonacci,
      orderBlocks,
      bandar,
    });
    return { lastClose, technical, structure, fibonacci, orderBlocks, sentiment };
  }, [candles, ticker, tf, bandar]);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const clean = tickerInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (clean.length >= 3 && clean.length <= 6) {
      setTicker(clean);
    }
  }

  function applyTemplate(key: TemplateKey) {
    setActiveTemplate(key);
    setOverlays({ ...TEMPLATES[key].overlays });
  }

  function toggleOverlay(key: keyof ChartOverlayFlags) {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const s = analysisPack?.sentiment;

  return (
    <div className="space-y-3.5">
      {/* Top Studio Controls */}
      <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <form onSubmit={handleSearch} className="flex items-center gap-1.5">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={tickerInput}
                  onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                  placeholder="Kode (BBCA)"
                  maxLength={6}
                  className="h-9 w-32 pl-8 pr-2.5 rounded-lg bg-[#020617] border border-[#334155] text-xs font-mono font-bold text-[#F8FAFC] focus:outline-none focus:border-[#22C55E]"
                />
              </div>
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#020617] text-xs font-bold cursor-pointer"
              >
                Buka
              </button>
            </form>

            {/* Quick Watchlist Chips */}
            <div className="flex items-center gap-1 flex-wrap">
              {watchlist.slice(0, 6).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    setTicker(w);
                    setTickerInput(w);
                  }}
                  className={`h-7 px-2 rounded-md text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                    ticker === w
                      ? "bg-[#22C55E]/20 text-[#4ADE80] border border-[#22C55E]/40"
                      : "bg-[#020617] text-[#94A3B8] border border-[#1E293B] hover:text-white"
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {TF_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setTf(opt.key)}
                className={`h-8 px-2.5 rounded-lg text-[11px] font-mono font-semibold cursor-pointer ${
                  tf === opt.key
                    ? "bg-[#38BDF8]/20 text-[#7DD3FC] border border-[#38BDF8]/40"
                    : "bg-[#020617] text-[#94A3B8] border border-[#1E293B]"
                }`}
              >
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={loadChart}
              disabled={loading}
              aria-label="Muat ulang chart"
              className="h-8 w-8 rounded-lg border border-[#334155] bg-[#020617] hover:bg-[#1E293B] flex items-center justify-center text-[#CBD5E1] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Template Indikator + Toggle Pills */}
        <div className="pt-2.5 border-t border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-[#94A3B8] inline-flex items-center gap-1 mr-1">
              <Layers className="h-3.5 w-3.5 text-[#38BDF8]" />
              Template:
            </span>
            {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => applyTemplate(k)}
                className={`h-7 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                  activeTemplate === k
                    ? "bg-[#38BDF8] text-[#020617]"
                    : "bg-[#020617] text-[#CBD5E1] border border-[#1E293B] hover:border-[#334155]"
                }`}
              >
                {TEMPLATES[k].label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                { k: "ema9", label: "EMA 9", color: "#38BDF8" },
                { k: "ema21", label: "EMA 21", color: "#F59E0B" },
                { k: "ema50", label: "EMA 50", color: "#A855F7" },
                { k: "bb", label: "BB(20)", color: "#94A3B8" },
                { k: "vwapLine", label: "VWAP", color: "#FACC15" },
                { k: "fib", label: "Fibo", color: "#22C55E" },
                { k: "smc", label: "SMC OB/BOS", color: "#4ADE80" },
              ] as Array<{
                k: keyof ChartOverlayFlags;
                label: string;
                color: string;
              }>
            ).map((ind) => {
              const on = Boolean(overlays[ind.k]);
              return (
                <button
                  key={ind.k}
                  type="button"
                  onClick={() => toggleOverlay(ind.k)}
                  className={`h-7 px-2 rounded text-[10px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer border transition-colors ${
                    on
                      ? "bg-[#1E293B] text-[#F8FAFC] border-[#475569]"
                      : "bg-[#020617] text-[#64748B] border-[#1E293B]"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: on ? ind.color : "#475569" }}
                  />
                  {ind.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Chart Card */}
      <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5">
            <CandlestickIcon className="h-4 w-4 text-[#22C55E]" />
            <span className="font-mono font-bold text-base text-[#F8FAFC]">
              {ticker}
            </span>
            {analysisPack && (
              <span className="font-mono font-bold text-base text-[#4ADE80] tabular-nums">
                {fmtRp(analysisPack.lastClose)}
              </span>
            )}
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                source === "STOCKBIT"
                  ? "bg-[#22C55E]/15 text-[#4ADE80]"
                  : "bg-[#F59E0B]/15 text-[#FCD34D]"
              }`}
            >
              {source === "STOCKBIT" ? "LIVE" : "DELAY"}
            </span>
          </div>
          {s && (
            <button
              type="button"
              onClick={() =>
                onQuickBuy({
                  ticker,
                  entryPrice: s.keyLevels.buyZoneHigh,
                  targetPrice: s.keyLevels.targetPrice,
                  stopLoss: s.keyLevels.invalidationSl,
                })
              }
              className="h-8 px-3 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#020617] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Catat Plan ke Posisi
            </button>
          )}
        </div>

        <CandlestickChart
          candles={candles}
          overlays={overlays}
          fibonacci={analysisPack?.fibonacci}
          orderBlocks={analysisPack?.orderBlocks}
          structure={analysisPack?.structure}
          height={420}
        />
      </div>

      {/* Sentiment Gauge + Multi-Indicator Conclusion Matrix */}
      {s && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* Left: Sentiment & Conclusion */}
          <div className="lg:col-span-5 rounded-xl border border-[#1E293B] bg-[#0F172A] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#CBD5E1] flex items-center gap-1.5">
                <Gauge className="h-4 w-4 text-[#38BDF8]" />
                Sentimen &amp; Kesimpulan Emiten
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                  s.sentimentScore >= 60
                    ? "bg-[#22C55E]/20 text-[#4ADE80] border border-[#22C55E]/40"
                    : s.sentimentScore >= 42
                      ? "bg-[#F59E0B]/20 text-[#FCD34D] border border-[#F59E0B]/40"
                      : "bg-[#EF4444]/20 text-[#FCA5A5] border border-[#EF4444]/40"
                }`}
              >
                {s.sentimentLabel}
              </span>
            </div>

            {/* Sentiment Meter */}
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-2xl font-bold text-[#F8FAFC]">
                  {s.sentimentScore}
                  <span className="text-xs text-[#64748B]">/100</span>
                </span>
                <span className="text-xs font-semibold text-[#38BDF8]">
                  {s.actionBias}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-[#1E293B]">
                <div
                  className="h-full bg-[#22C55E]"
                  style={{
                    width: `${(s.bullishCount / Math.max(1, s.indicators.length)) * 100}%`,
                  }}
                />
                <div
                  className="h-full bg-[#64748B]"
                  style={{
                    width: `${(s.neutralCount / Math.max(1, s.indicators.length)) * 100}%`,
                  }}
                />
                <div
                  className="h-full bg-[#EF4444]"
                  style={{
                    width: `${(s.bearishCount / Math.max(1, s.indicators.length)) * 100}%`,
                  }}
                />
              </div>
              <div className="flex justify-between text-[11px] font-mono tabular-nums">
                <span className="text-[#4ADE80]">{s.bullishCount} Bullish</span>
                <span className="text-[#94A3B8]">{s.neutralCount} Netral</span>
                <span className="text-[#FCA5A5]">{s.bearishCount} Bearish</span>
              </div>
            </div>

            {/* Conclusion Text */}
            <div className="rounded-lg border border-[#1E293B] bg-[#020617] p-3 text-xs text-[#E2E8F0] leading-relaxed flex items-start gap-2">
              <Sparkles className="h-4 w-4 text-[#38BDF8] shrink-0 mt-0.5" />
              <p>{s.conclusion}</p>
            </div>

            {/* Key Levels */}
            <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-xs">
              <div className="rounded-lg bg-[#020617] border border-[#38BDF8]/30 p-2">
                <div className="text-[10px] font-sans text-[#64748B]">Zona Beli</div>
                <div className="font-bold text-[#38BDF8]">
                  {fmtNum(s.keyLevels.buyZoneLow)}-{fmtNum(s.keyLevels.buyZoneHigh)}
                </div>
              </div>
              <div className="rounded-lg bg-[#020617] border border-[#22C55E]/30 p-2">
                <div className="text-[10px] font-sans text-[#64748B]">Target</div>
                <div className="font-bold text-[#4ADE80]">
                  {fmtNum(s.keyLevels.targetPrice)}
                </div>
              </div>
              <div className="rounded-lg bg-[#020617] border border-[#EF4444]/30 p-2">
                <div className="text-[10px] font-sans text-[#64748B]">Invalidation SL</div>
                <div className="font-bold text-[#FCA5A5]">
                  {fmtNum(s.keyLevels.invalidationSl)}
                </div>
              </div>
            </div>
          </div>

          {/* Right: Multi-Indicator Matrix */}
          <div className="lg:col-span-7 rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#1E293B] bg-[#0B1224] text-xs font-bold text-[#CBD5E1]">
              Rincian Multi-Indikator ({s.indicators.length} sinyal)
            </div>
            <div className="divide-y divide-[#1E293B]">
              {s.indicators.map((row) => (
                <div
                  key={row.name}
                  className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-[#F8FAFC]">
                        {row.name}
                      </span>
                      <span className="font-mono text-[11px] text-[#94A3B8]">
                        {row.value}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-0.5">
                      {row.detail}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                      row.signal === "BULL"
                        ? "bg-[#22C55E]/20 text-[#4ADE80]"
                        : row.signal === "BEAR"
                          ? "bg-[#EF4444]/20 text-[#FCA5A5]"
                          : "bg-[#1E293B] text-[#94A3B8]"
                    }`}
                  >
                    {row.signal === "BULL"
                      ? "BULLISH"
                      : row.signal === "BEAR"
                        ? "BEARISH"
                        : "NETRAL"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
