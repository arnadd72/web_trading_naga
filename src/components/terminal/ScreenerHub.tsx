"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Search,
  RefreshCw,
  Flame,
  Radar,
  Layers,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";
import {
  presetsForStyle,
  type ScreenerPresetKey,
} from "@/core/models/screener";
import type { CandleTimeframeKey } from "@/core/models/technical";
import { ARA_PHASE_META, type AraCandidate, type AraPhaseKey } from "@/core/engine/ara-hunter-engine";
import type { AccumulationResult } from "@/core/engine/accumulation-engine";
import type { MarketRegimeInfo } from "@/core/engine/market-regime";
import type { ScoredScreenerItem } from "@/app/api/screener/scan/route";
import { apiHeaders, fmtCompactRp, fmtNum, fmtPct, fmtRp, scoreColorClass } from "@/lib/format";
import { useTerminalStore } from "@/store/terminal-store";

interface ScreenerHubProps {
  onSelectTicker: (ticker: string, companyName?: string) => void;
}

const TF_CHOICES: Array<{ key: CandleTimeframeKey; label: string }> = [
  { key: "INTRADAY_BULAN1", label: "15M" },
  { key: "BULAN1", label: "1H" },
  { key: "BULAN3", label: "1D (3B)" },
  { key: "BULAN6", label: "1D (6B)" },
];

export function ScreenerHub({ onSelectTicker }: ScreenerHubProps) {
  const {
    screenerSubMode,
    setScreenerSubMode,
    screenerStyle,
    setScreenerStyle,
    screenerPreset,
    setScreenerPreset,
    screenerTf,
    setScreenerTf,
    riskCapital,
    riskPct,
    setRiskConfig,
    stockbitToken,
  } = useTerminalStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [nagaItems, setNagaItems] = useState<ScoredScreenerItem[]>([]);
  const [araItems, setAraItems] = useState<AraCandidate[]>([]);
  const [araPhase, setAraPhase] = useState<AraPhaseKey>("SESI_1");
  const [accumItems, setAccumItems] = useState<AccumulationResult[]>([]);
  const [regime, setRegime] = useState<MarketRegimeInfo | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(
    async (force = false) => {
      setLoading(true);
      try {
        const headers = apiHeaders(stockbitToken);
        if (screenerSubMode === "naga") {
          const isSearch = searchQuery.trim().length > 0;
          const params = new URLSearchParams({
            mode: isSearch ? "search" : "naga",
            style: screenerStyle,
            preset: screenerPreset,
            tf: screenerTf,
            capital: String(riskCapital),
            riskPct: String(riskPct),
            ...(isSearch ? { q: searchQuery.trim() } : {}),
            ...(force ? { force: "1" } : {}),
          });
          const res = await fetch(`/api/screener/scan?${params}`, { headers });
          if (res.ok) {
            const data = await res.json();
            setNagaItems(data.items ?? []);
          }
        } else if (screenerSubMode === "ara") {
          const res = await fetch("/api/screener/scan?mode=ara", { headers });
          if (res.ok) {
            const data = await res.json();
            setAraItems(data.candidates ?? []);
            if (data.phase) setAraPhase(data.phase);
            if (data.regime) setRegime(data.regime);
          }
        } else {
          const res = await fetch("/api/screener/scan?mode=accumulation", {
            headers,
          });
          if (res.ok) {
            const data = await res.json();
            setAccumItems(data.candidates ?? []);
            if (data.regime) setRegime(data.regime);
          }
        }
      } finally {
        setLoading(false);
      }
    },
    [
      screenerSubMode,
      screenerStyle,
      screenerPreset,
      screenerTf,
      riskCapital,
      riskPct,
      searchQuery,
      stockbitToken,
    ]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData(false);
    }, searchQuery ? 300 : 0);
    return () => clearTimeout(timer);
  }, [loadData, searchQuery]);

  // Auto-refresh ARA (20s) & Accumulation (60s)
  useEffect(() => {
    if (screenerSubMode === "naga") return;
    const ms = screenerSubMode === "ara" ? 20_000 : 60_000;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") loadData(false);
    }, ms);
    return () => clearInterval(id);
  }, [screenerSubMode, loadData]);

  const presets = presetsForStyle(screenerStyle);

  return (
    <div className="space-y-3.5">
      {/* Sub-mode Segmented Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E293B] bg-[#0F172A] p-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScreenerSubMode("naga")}
            className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              screenerSubMode === "naga"
                ? "bg-[#22C55E] text-[#020617]"
                : "text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
            }`}
          >
            <Radar className="h-3.5 w-3.5" />
            Screener Naga
          </button>
          <button
            type="button"
            onClick={() => setScreenerSubMode("ara")}
            className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              screenerSubMode === "ara"
                ? "bg-[#F59E0B] text-[#020617]"
                : "text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            ARA Hunter
          </button>
          <button
            type="button"
            onClick={() => setScreenerSubMode("accumulation")}
            className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              screenerSubMode === "accumulation"
                ? "bg-[#38BDF8] text-[#020617]"
                : "text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Akumulasi Bandar
          </button>
        </div>

        <button
          type="button"
          onClick={() => loadData(true)}
          disabled={loading}
          className="h-9 px-3 rounded-lg border border-[#334155] bg-[#020617] hover:bg-[#1E293B] text-xs font-semibold text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Market Regime Banner for ARA / Accumulation */}
      {screenerSubMode !== "naga" && regime && (
        <div
          className={`rounded-xl border p-3.5 text-xs space-y-1 ${
            regime.isPressured
              ? "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FECACA]"
              : regime.level.key === "WASPADA"
                ? "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FDE68A]"
                : "border-[#22C55E]/35 bg-[#22C55E]/10 text-[#BBF7D0]"
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-semibold">
            <span className="flex items-center gap-1.5">
              {regime.isPressured ? (
                <AlertTriangle className="h-4 w-4 text-[#EF4444]" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-[#22C55E]" />
              )}
              Rezim Pasar: {regime.level.label}
            </span>
            <span className="font-mono text-[11px]">{regime.summary}</span>
          </div>
          <p className="text-[11px] opacity-90">
            {screenerSubMode === "ara"
              ? regime.araAdvice
              : regime.accumulationAdvice}
          </p>
        </div>
      )}

      {/* SUB-MODE 1: SCREENER NAGA */}
      {screenerSubMode === "naga" && (
        <>
          <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5 space-y-3">
            {/* Top row: Style + Search + TF */}
            <div className="flex flex-col md:flex-row gap-2.5">
              <div className="flex rounded-lg bg-[#020617] p-1 border border-[#1E293B] shrink-0">
                {(["DAYTRADE", "SWING"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setScreenerStyle(st)}
                    className={`h-7 px-3 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                      screenerStyle === st
                        ? "bg-[#1E293B] text-[#F8FAFC]"
                        : "text-[#64748B] hover:text-[#CBD5E1]"
                    }`}
                  >
                    {st === "DAYTRADE" ? "Daytrade" : "Swing (3-10H)"}
                  </button>
                ))}
              </div>

              <div className="relative flex-1">
                <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari 844 emiten IDX (mis. BBCA, bank, telkom)..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#020617] border border-[#334155] text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#22C55E]"
                />
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {TF_CHOICES.map((tf) => (
                  <button
                    key={tf.key}
                    type="button"
                    onClick={() => setScreenerTf(tf.key)}
                    className={`h-9 px-2.5 rounded-lg text-[11px] font-mono font-semibold cursor-pointer ${
                      screenerTf === tf.key
                        ? "bg-[#38BDF8]/20 text-[#7DD3FC] border border-[#38BDF8]/40"
                        : "bg-[#020617] text-[#94A3B8] border border-[#1E293B]"
                    }`}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Preset Chips + Swing Risk Config */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1E293B]">
              <div className="flex flex-wrap items-center gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setScreenerPreset(p.key as ScreenerPresetKey);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      !searchQuery && screenerPreset === p.key
                        ? "bg-[#22C55E]/20 text-[#4ADE80] border border-[#22C55E]/40"
                        : "bg-[#020617] text-[#94A3B8] border border-[#1E293B] hover:text-white"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px] font-mono text-[#94A3B8]">
                <span>Modal:</span>
                <input
                  type="number"
                  value={riskCapital}
                  step={1_000_000}
                  onChange={(e) =>
                    setRiskConfig(
                      Math.max(500_000, Number(e.target.value) || 10_000_000),
                      riskPct
                    )
                  }
                  className="w-28 h-7 px-2 rounded bg-[#020617] border border-[#334155] text-[#F8FAFC]"
                />
                <span>Risk%:</span>
                <input
                  type="number"
                  value={riskPct}
                  step={0.5}
                  min={0.25}
                  max={5}
                  onChange={(e) =>
                    setRiskConfig(
                      riskCapital,
                      Math.max(0.25, Math.min(5, Number(e.target.value) || 1))
                    )
                  }
                  className="w-14 h-7 px-2 rounded bg-[#020617] border border-[#334155] text-[#F8FAFC]"
                />
              </div>
            </div>
          </div>

          {/* Naga Results List: Mobile Cards (< 640px) + Desktop Table (>= 640px) */}
          <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
            {/* Mobile Cards */}
            <div className="sm:hidden divide-y divide-[#1E293B]">
              {nagaItems.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[#64748B]">
                  {loading
                    ? "Memindai universe IDX & menghitung SMC/Fibonacci..."
                    : "Tidak ada kandidat yang cocok dengan filter ini."}
                </div>
              ) : (
                nagaItems.map((row) => {
                  const px =
                    row.livePrice > 0 ? row.livePrice : row.stock.close;
                  const chg =
                    row.livePrice > 0
                      ? row.liveChangePercent
                      : row.stock.changePercent;
                  const hot = row.score.total >= 80;
                  return (
                    <div
                      key={row.stock.ticker}
                      onClick={() =>
                        onSelectTicker(
                          row.stock.ticker,
                          row.stock.companyName
                        )
                      }
                      className="p-3 space-y-2 cursor-pointer active:bg-[#1E293B]/60 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-sm text-[#F8FAFC]">
                              {row.stock.ticker}
                            </span>
                            <span
                              className={`px-1 py-0.5 rounded text-[9px] font-mono ${
                                row.candleSource === "STOCKBIT"
                                  ? "bg-[#22C55E]/15 text-[#4ADE80]"
                                  : row.candleSource === "YAHOO"
                                    ? "bg-[#F59E0B]/15 text-[#FCD34D]"
                                    : "bg-[#1E293B] text-[#94A3B8]"
                              }`}
                            >
                              {row.candleSource === "STOCKBIT"
                                ? "LIVE"
                                : row.candleSource === "YAHOO"
                                  ? "DLY"
                                  : "SNAP"}
                            </span>
                            {hot && (
                              <span className="px-1 py-0.5 rounded text-[9px] font-mono bg-[#F59E0B]/20 text-[#FCD34D]">
                                PANAS
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[#64748B] truncate">
                            {row.stock.companyName}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                          <div className="text-right">
                            <div className="text-sm font-bold text-[#F8FAFC]">
                              {fmtRp(px)}
                            </div>
                            <div
                              className={`text-[11px] font-semibold ${
                                chg >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"
                              }`}
                            >
                              {fmtPct(chg)} · {row.stock.relativeVolume.toFixed(1)}x
                            </div>
                          </div>
                          <div className="h-9 w-9 rounded-lg bg-[#020617] border border-[#1E293B] flex flex-col items-center justify-center">
                            <span
                              className={`text-xs font-bold leading-none ${scoreColorClass(
                                row.score.total
                              )}`}
                            >
                              {row.score.total}
                            </span>
                            <span className="text-[8px] text-[#64748B]">SKOR</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-[11px] text-[#CBD5E1] line-clamp-1">
                        <span className="font-semibold">{row.score.grade}</span> ·{" "}
                        <span className="text-[#94A3B8]">{row.score.summary}</span>
                      </div>

                      {row.swingPlan && (
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums bg-[#020617] rounded-lg px-2.5 py-1.5 border border-[#1E293B]">
                          <span className="text-[#38BDF8] font-semibold">
                            {row.swingPlan.lots} lot
                          </span>
                          <span className="text-[#FCA5A5]">
                            SL {fmtNum(row.swingPlan.stopLoss)}
                          </span>
                          <span className="text-[#4ADE80]">
                            TP {fmtNum(row.swingPlan.tp1)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1E293B] bg-[#0B1224] text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
                    <th className="py-2.5 px-3">Emiten</th>
                    <th className="py-2.5 px-2 text-right">Harga</th>
                    <th className="py-2.5 px-2 text-right">RVOL</th>
                    <th className="py-2.5 px-2 text-center">Skor</th>
                    <th className="py-2.5 px-2">Grade &amp; Ringkasan</th>
                    <th className="py-2.5 px-3 text-right">Plan ATR (Lot / SL / TP)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B] text-xs">
                  {nagaItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-10 text-center text-[#64748B]"
                      >
                        {loading
                          ? "Memindai universe IDX & menghitung SMC/Fibonacci..."
                          : "Tidak ada kandidat yang cocok dengan filter ini."}
                      </td>
                    </tr>
                  ) : (
                    nagaItems.map((row) => {
                      const px =
                        row.livePrice > 0 ? row.livePrice : row.stock.close;
                      const chg =
                        row.livePrice > 0
                          ? row.liveChangePercent
                          : row.stock.changePercent;
                      const hot = row.score.total >= 80;
                      return (
                        <tr
                          key={row.stock.ticker}
                          onClick={() =>
                            onSelectTicker(
                              row.stock.ticker,
                              row.stock.companyName
                            )
                          }
                          className="hover:bg-[#1E293B]/45 cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-[#F8FAFC]">
                                {row.stock.ticker}
                              </span>
                              <span
                                className={`px-1 py-0.5 rounded text-[9px] font-mono ${
                                  row.candleSource === "STOCKBIT"
                                    ? "bg-[#22C55E]/15 text-[#4ADE80]"
                                    : row.candleSource === "YAHOO"
                                      ? "bg-[#F59E0B]/15 text-[#FCD34D]"
                                      : "bg-[#1E293B] text-[#94A3B8]"
                                }`}
                              >
                                {row.candleSource === "STOCKBIT"
                                  ? "LIVE"
                                  : row.candleSource === "YAHOO"
                                    ? "DLY"
                                    : "SNAP"}
                              </span>
                            </div>
                            <div className="text-[10px] text-[#64748B] truncate max-w-[140px]">
                              {row.stock.companyName}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                            <div className="font-semibold text-[#F8FAFC]">
                              {fmtNum(px)}
                            </div>
                            <div
                              className={`text-[10px] ${
                                chg >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"
                              }`}
                            >
                              {fmtPct(chg)}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {row.stock.relativeVolume.toFixed(1)}x
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                            <span
                              className={`font-bold text-sm ${scoreColorClass(
                                row.score.total
                              )}`}
                            >
                              {row.score.total}
                            </span>
                            {hot && (
                              <div className="text-[9px] text-[#F59E0B] font-semibold">
                                PANAS
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-2 max-w-[260px]">
                            <div className="text-[11px] font-semibold text-[#CBD5E1]">
                              {row.score.grade}
                            </div>
                            <div className="text-[10px] text-[#94A3B8] line-clamp-1">
                              {row.score.summary}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] tabular-nums">
                            {row.swingPlan ? (
                              <div>
                                <div className="text-[#38BDF8] font-semibold">
                                  {row.swingPlan.lots} lot
                                </div>
                                <div className="text-[10px] text-[#94A3B8]">
                                  SL {fmtNum(row.swingPlan.stopLoss)} · TP{" "}
                                  {fmtNum(row.swingPlan.tp1)}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[#64748B]">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* SUB-MODE 2: ARA HUNTER */}
      {screenerSubMode === "ara" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs px-1">
            <span className="font-semibold text-[#FCD34D]">
              Fase: {ARA_PHASE_META[araPhase].label}
            </span>
            <span className="font-mono text-[#64748B]">
              Auto-refresh 20 detik · {araItems.length} kandidat
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {araItems.length === 0 ? (
              <div className="col-span-full rounded-xl border border-[#1E293B] bg-[#0F172A] p-8 text-center text-xs text-[#64748B]">
                {loading
                  ? "Memindai kandidat ARA & batas Auto Reject IDX..."
                  : "Belum ada kandidat ARA aktif saat ini."}
              </div>
            ) : (
              araItems.map((c) => (
                <div
                  key={c.ticker}
                  onClick={() => onSelectTicker(c.ticker, c.company)}
                  className="rounded-xl border border-[#1E293B] hover:border-[#F59E0B]/50 bg-[#0F172A] p-3.5 space-y-2.5 cursor-pointer transition-colors"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-[#F8FAFC]">
                          {c.ticker}
                        </span>
                        {c.locked && (
                          <span className="px-1.5 py-0.5 rounded bg-[#22C55E]/20 text-[#4ADE80] text-[10px] font-mono font-bold">
                            LOCKED ARA
                          </span>
                        )}
                        {c.touchedReleased && (
                          <span className="px-1.5 py-0.5 rounded bg-[#EF4444]/20 text-[#FCA5A5] text-[10px] font-mono font-bold">
                            JEBOL ARA
                          </span>
                        )}
                        {c.araStreak > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F59E0B]/20 text-[#FCD34D] text-[10px] font-mono">
                            {c.araStreak}x Streak
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono tabular-nums mt-1">
                        <span className="text-[#F8FAFC] font-bold">
                          {fmtRp(c.price)}
                        </span>{" "}
                        <span className="text-[#4ADE80]">
                          {fmtPct(c.changePercent)}
                        </span>{" "}
                        <span className="text-[#64748B]">
                          (ARA {fmtNum(c.araPrice)})
                        </span>
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-lg font-bold text-[#FCD34D]">
                        {c.oddsPct}%
                      </div>
                      <div className="text-[10px] font-sans text-[#94A3B8]">
                        {c.oddsLabel}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums bg-[#020617] rounded-lg p-2 border border-[#1E293B]">
                    <div>
                      <div className="text-[10px] font-sans text-[#64748B]">
                        Antre ARA
                      </div>
                      <div className="text-[#F8FAFC]">
                        {fmtNum(c.bidLotsAtAra)} lot
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-[#64748B]">
                        Vol Ratio
                      </div>
                      <div className="text-[#38BDF8]">
                        {c.volRatio.toFixed(1)}x
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-[#64748B]">
                        Nilai Hari Ini
                      </div>
                      <div className="text-[#CBD5E1]">
                        {fmtCompactRp(c.valueToday)}
                      </div>
                    </div>
                  </div>

                  {c.reasons.length > 0 && (
                    <div className="text-[11px] text-[#94A3B8] line-clamp-2">
                      {c.reasons.join(" · ")}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUB-MODE 3: AKUMULASI BANDAR */}
      {screenerSubMode === "accumulation" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs px-1">
            <span className="font-semibold text-[#7DD3FC]">
              Wyckoff Post-Markdown Base + IPOT Broker Flow (30 Hari)
            </span>
            <span className="font-mono text-[#64748B]">
              Auto-refresh 60 detik · {accumItems.length} kandidat
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {accumItems.length === 0 ? (
              <div className="col-span-full rounded-xl border border-[#1E293B] bg-[#0F172A] p-8 text-center text-xs text-[#64748B]">
                {loading
                  ? "Memindai pola base akumulasi & broker summary IPOT..."
                  : "Belum ada kandidat akumulasi valid hari ini."}
              </div>
            ) : (
              accumItems.map((a) => (
                <div
                  key={a.ticker}
                  onClick={() => onSelectTicker(a.ticker, a.company)}
                  className="rounded-xl border border-[#1E293B] hover:border-[#38BDF8]/50 bg-[#0F172A] p-3.5 space-y-2.5 cursor-pointer transition-colors"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-[#F8FAFC]">
                          {a.ticker}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#38BDF8]/15 text-[#7DD3FC] text-[10px] font-semibold">
                          {a.phase}
                        </span>
                      </div>
                      <div className="text-xs font-mono tabular-nums mt-1">
                        <span className="font-bold text-[#F8FAFC]">
                          {fmtRp(a.price)}
                        </span>{" "}
                        <span className="text-[#94A3B8]">
                          Markdown {a.markdownPct.toFixed(0)}% · Base{" "}
                          {a.baseRangePct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className={`text-lg font-bold ${scoreColorClass(a.score)}`}>
                        {a.score}
                      </div>
                      <div className="text-[10px] font-sans text-[#94A3B8]">
                        {a.grade}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums bg-[#020617] rounded-lg p-2 border border-[#1E293B]">
                    <div>
                      <div className="text-[10px] font-sans text-[#64748B]">
                        Area Beli
                      </div>
                      <div className="text-[#38BDF8]">
                        {fmtNum(a.plan.entryLow)}-{fmtNum(a.plan.entryHigh)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-[#64748B]">
                        Stop Loss
                      </div>
                      <div className="text-[#FCA5A5]">
                        {fmtNum(a.plan.stopLoss)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-[#64748B]">
                        Target 2R
                      </div>
                      <div className="text-[#4ADE80]">
                        {fmtNum(a.plan.target2R)}
                      </div>
                    </div>
                  </div>

                  {a.bandar && (
                    <div className="text-[11px] font-mono text-[#86EFAC]">
                      IPOT 30H: {a.bandar.signal} (Net Top5{" "}
                      {fmtPct(a.bandar.top5NetPct, 1)} · Avg{" "}
                      {fmtRp(a.bandar.top5BuyAvg)})
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
