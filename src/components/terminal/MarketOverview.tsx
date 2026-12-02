"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Flame,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import type { MarketRegimeInfo } from "@/core/engine/market-regime";
import type { IhsgSnapshot } from "@/core/models/screener";
import type {
  MarketMover,
  SectorStat,
} from "@/app/api/market/overview/route";
import { apiHeaders, fmtCompactRp, fmtNum, fmtPct } from "@/lib/format";
import { useTerminalStore } from "@/store/terminal-store";

interface OverviewData {
  ihsg: IhsgSnapshot | null;
  regime: MarketRegimeInfo | null;
  live?: boolean;
  breadth: {
    advancers: number;
    decliners: number;
    unchanged: number;
    total: number;
    totalValue: number;
  };
  sectors: SectorStat[];
  gainers: MarketMover[];
  losers: MarketMover[];
  mostActive: MarketMover[];
  volumeSpikes: MarketMover[];
  updatedAt: number;
}

interface MarketOverviewProps {
  onSelectTicker: (ticker: string, name?: string) => void;
}

function sectorColor(avg: number): string {
  if (avg >= 2) return "bg-[#16A34A]/70 border-[#22C55E]/60 text-white";
  if (avg >= 0.75) return "bg-[#22C55E]/35 border-[#22C55E]/40 text-[#DCFCE7]";
  if (avg > 0.1) return "bg-[#22C55E]/15 border-[#22C55E]/25 text-[#BBF7D0]";
  if (avg >= -0.1) return "bg-[#1E293B] border-[#334155] text-[#CBD5E1]";
  if (avg > -0.75) return "bg-[#EF4444]/15 border-[#EF4444]/25 text-[#FECACA]";
  if (avg > -2) return "bg-[#EF4444]/35 border-[#EF4444]/40 text-[#FEE2E2]";
  return "bg-[#DC2626]/70 border-[#EF4444]/60 text-white";
}

function MoverList({
  title,
  icon,
  rows,
  metric,
  onSelect,
}: {
  title: string;
  icon: React.ReactNode;
  rows: MarketMover[];
  metric: "change" | "value" | "rvol";
  onSelect: (t: string, n?: string) => void;
}) {
  return (
    <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-[#1E293B] bg-[#0B1224] text-xs font-bold text-[#CBD5E1] flex items-center gap-2">
        {icon}
        {title}
      </div>
      {rows.length === 0 ? (
        <div className="p-5 text-center text-xs text-[#64748B]">Belum ada data.</div>
      ) : (
        <div className="divide-y divide-[#1E293B]">
          {rows.map((r) => (
            <button
              key={r.ticker}
              type="button"
              onClick={() => onSelect(r.ticker, r.name)}
              className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#1E293B]/45 active:bg-[#1E293B]/70 transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <div className="font-mono font-bold text-sm text-[#F8FAFC]">
                  {r.ticker}
                </div>
                <div className="text-[10px] text-[#64748B] truncate max-w-[150px]">
                  {r.name}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-xs font-semibold text-[#F8FAFC]">
                  {fmtNum(r.close)}
                </div>
                <div
                  className={`text-[11px] font-semibold ${
                    metric === "change"
                      ? r.changePercent >= 0
                        ? "text-[#4ADE80]"
                        : "text-[#FCA5A5]"
                      : "text-[#7DD3FC]"
                  }`}
                >
                  {metric === "change" && fmtPct(r.changePercent)}
                  {metric === "value" && fmtCompactRp(r.value)}
                  {metric === "rvol" && `${r.relativeVolume.toFixed(1)}x RVOL`}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MarketOverview({ onSelectTicker }: MarketOverviewProps) {
  const stockbitToken = useTerminalStore((s) => s.stockbitToken);
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/market/overview", {
        headers: apiHeaders(stockbitToken),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as OverviewData);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 45_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockbitToken]);

  const b = data?.breadth;
  const advPct = b && b.total > 0 ? (b.advancers / b.total) * 100 : 0;
  const decPct = b && b.total > 0 ? (b.decliners / b.total) * 100 : 0;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[#F8FAFC] flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#22C55E]" />
            Ringkasan Pasar IDX
          </h2>
          <p className="text-[11px] text-[#64748B] mt-0.5 flex flex-wrap items-center gap-1.5">
            {data?.live ? (
              <>
                <span className="px-1.5 py-0.5 rounded bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/40 font-mono text-[10px] font-bold">
                  LIVE
                </span>
                <span>
                  IHSG &amp; Top Movers Realtime · Peta Sektor IDX · auto-refresh 45 detik
                </span>
              </>
            ) : (
              <span>Data universe IDX (mode delay) · auto-refresh 45 detik</span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="h-9 px-3 rounded-lg border border-[#334155] bg-[#020617] hover:bg-[#1E293B] text-xs font-semibold text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && !data && (
        <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-xs text-[#FCA5A5]">
          Gagal memuat ringkasan pasar ({error}). Coba refresh.
        </div>
      )}

      {!data && !error && (
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-10 text-center text-xs text-[#64748B]">
          Memuat ringkasan pasar...
        </div>
      )}

      {data && (
        <>
          {/* IHSG + Breadth */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase tracking-wider text-[#64748B] font-mono">
                  IHSG
                </span>
                {data.regime && (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      data.regime.isPressured
                        ? "bg-[#EF4444]/15 text-[#FCA5A5] border border-[#EF4444]/35"
                        : data.regime.level.key === "WASPADA"
                          ? "bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/35"
                          : "bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/35"
                    }`}
                  >
                    Rezim {data.regime.level.label}
                  </span>
                )}
              </div>
              {data.ihsg ? (
                <>
                  <div className="flex items-baseline gap-3 font-mono tabular-nums">
                    <span className="text-2xl font-bold text-[#F8FAFC]">
                      {fmtNum(data.ihsg.close)}
                    </span>
                    <span
                      className={`text-sm font-semibold flex items-center gap-0.5 ${
                        data.ihsg.changePercent >= 0
                          ? "text-[#4ADE80]"
                          : "text-[#FCA5A5]"
                      }`}
                    >
                      {data.ihsg.changePercent >= 0 ? (
                        <ArrowUpRight className="h-4 w-4" />
                      ) : (
                        <ArrowDownRight className="h-4 w-4" />
                      )}
                      {fmtPct(data.ihsg.changePercent)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                    {[
                      { l: "1 Minggu", v: data.ihsg.perfW },
                      { l: "1 Bulan", v: data.ihsg.perf1M },
                      { l: "3 Bulan", v: data.ihsg.perf3M },
                    ].map((p) => (
                      <div
                        key={p.l}
                        className="rounded bg-[#020617] border border-[#1E293B] px-2 py-1.5"
                      >
                        <div className="text-[10px] font-sans text-[#64748B]">{p.l}</div>
                        <div
                          className={
                            p.v >= 0 ? "text-[#4ADE80] font-semibold" : "text-[#FCA5A5] font-semibold"
                          }
                        >
                          {fmtPct(p.v, 1)}
                        </div>
                      </div>
                    ))}
                  </div>
                  {data.regime && (
                    <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                      {data.regime.summary}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-[#64748B]">Data IHSG belum tersedia.</p>
              )}
            </div>

            <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase tracking-wider text-[#64748B] font-mono">
                  Breadth Pasar
                </span>
                <span className="text-[11px] font-mono text-[#94A3B8] tabular-nums">
                  {b?.total ?? 0} emiten aktif · {fmtCompactRp(b?.totalValue ?? 0)}
                </span>
              </div>
              <div className="h-3 w-full rounded-full overflow-hidden flex bg-[#1E293B]">
                <div className="h-full bg-[#22C55E]" style={{ width: `${advPct}%` }} />
                <div
                  className="h-full bg-[#64748B]"
                  style={{ width: `${Math.max(0, 100 - advPct - decPct)}%` }}
                />
                <div className="h-full bg-[#EF4444]" style={{ width: `${decPct}%` }} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
                <div className="rounded bg-[#020617] border border-[#22C55E]/25 py-2">
                  <div className="text-lg font-bold text-[#4ADE80]">{b?.advancers ?? 0}</div>
                  <div className="text-[10px] font-sans text-[#64748B]">Naik</div>
                </div>
                <div className="rounded bg-[#020617] border border-[#334155] py-2">
                  <div className="text-lg font-bold text-[#CBD5E1]">{b?.unchanged ?? 0}</div>
                  <div className="text-[10px] font-sans text-[#64748B]">Tetap</div>
                </div>
                <div className="rounded bg-[#020617] border border-[#EF4444]/25 py-2">
                  <div className="text-lg font-bold text-[#FCA5A5]">{b?.decliners ?? 0}</div>
                  <div className="text-[10px] font-sans text-[#64748B]">Turun</div>
                </div>
              </div>
              <p className="text-[11px] text-[#94A3B8]">
                {advPct >= 55
                  ? "Pasar didominasi pembeli (risk-on). Momentum breakout lebih mudah bertahan."
                  : decPct >= 55
                    ? "Pasar didominasi penjual (risk-off). Perkecil porsi dan disiplin stop loss."
                    : "Pasar seimbang. Pilih saham dengan relative strength sendiri."}
              </p>
            </div>
          </div>

          {/* Heatmap Sektor */}
          <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-[#CBD5E1] flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#38BDF8]" />
              Heatmap Sektor (rata-rata perubahan harga)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {data.sectors.map((s) => (
                <div
                  key={s.sector}
                  className={`rounded-lg border p-2.5 ${sectorColor(s.avgChange)}`}
                >
                  <div className="text-[11px] font-semibold leading-tight line-clamp-2 min-h-[28px]">
                    {s.sector}
                  </div>
                  <div className="mt-1 font-mono tabular-nums text-sm font-bold">
                    {fmtPct(s.avgChange)}
                  </div>
                  <div className="font-mono text-[10px] opacity-80 tabular-nums">
                    {s.advancers}↑ {s.decliners}↓ · {s.count} emiten
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Daftar Mover */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <MoverList
              title="Top Gainer (likuid)"
              icon={<TrendingUp className="h-4 w-4 text-[#22C55E]" />}
              rows={data.gainers}
              metric="change"
              onSelect={onSelectTicker}
            />
            <MoverList
              title="Top Loser (likuid)"
              icon={<TrendingDown className="h-4 w-4 text-[#EF4444]" />}
              rows={data.losers}
              metric="change"
              onSelect={onSelectTicker}
            />
            <MoverList
              title="Paling Ramai (nilai transaksi)"
              icon={<Flame className="h-4 w-4 text-[#F59E0B]" />}
              rows={data.mostActive}
              metric="value"
              onSelect={onSelectTicker}
            />
            <MoverList
              title="Lonjakan Volume (RVOL ≥ 3x)"
              icon={<Zap className="h-4 w-4 text-[#38BDF8]" />}
              rows={data.volumeSpikes}
              metric="rvol"
              onSelect={onSelectTicker}
            />
          </div>

          <p className="text-[10px] text-[#475569] text-center">
            Universe delayed 10-15 menit. Gunakan tab Manual/Movers untuk data realtime.
          </p>
        </>
      )}
    </div>
  );
}
