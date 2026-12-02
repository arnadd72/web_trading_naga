"use client";

import { useMemo } from "react";
import {
  BookOpen,
  Download,
  TrendingDown,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { computeJournalStats, tradesToCsv } from "@/lib/journal-stats";
import { fmtPct, fmtRp } from "@/lib/format";
import { useTerminalStore } from "@/store/terminal-store";

function EquityCurve({
  points,
}: {
  points: Array<{ time: number; equity: number }>;
}) {
  if (points.length < 2) {
    return (
      <div className="h-32 flex items-center justify-center text-xs text-[#64748B]">
        Butuh minimal 2 transaksi tertutup untuk menggambar kurva ekuitas.
      </div>
    );
  }
  const W = 600;
  const H = 140;
  const pad = 8;
  const ys = points.map((p) => p.equity);
  const min = Math.min(0, ...ys);
  const max = Math.max(0, ...ys);
  const span = max - min || 1;
  const x = (i: number) => pad + (i / (points.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - min) / span) * (H - pad * 2);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.equity)}`).join(" ");
  const last = points[points.length - 1].equity;
  const up = last >= 0;
  const zeroY = y(0);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-36"
      role="img"
      aria-label="Kurva ekuitas kumulatif"
      preserveAspectRatio="none"
    >
      <line
        x1={pad}
        x2={W - pad}
        y1={zeroY}
        y2={zeroY}
        stroke="#334155"
        strokeDasharray="4 4"
        strokeWidth={1}
      />
      <path
        d={`${path} L${x(points.length - 1)},${zeroY} L${x(0)},${zeroY} Z`}
        fill={up ? "rgba(34,197,94,0.14)" : "rgba(239,68,68,0.14)"}
      />
      <path
        d={path}
        fill="none"
        stroke={up ? "#22C55E" : "#EF4444"}
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "bad" | "neutral" | "info";
}) {
  const color =
    tone === "good"
      ? "text-[#4ADE80]"
      : tone === "bad"
        ? "text-[#FCA5A5]"
        : tone === "info"
          ? "text-[#38BDF8]"
          : "text-[#F8FAFC]";
  return (
    <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5">
      <div className="text-[11px] text-[#94A3B8]">{label}</div>
      <div className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-1 ${color}`}>
        {value}
      </div>
      {sub && <div className="text-[11px] text-[#64748B] mt-0.5">{sub}</div>}
    </div>
  );
}

export function JournalView() {
  const trades = useTerminalStore((s) => s.trades);
  const stats = useMemo(() => computeJournalStats(trades), [trades]);

  function exportCsv() {
    const csv = tradesToCsv(trades);
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jurnal-trading-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  const pf =
    stats.profitFactor === Infinity ? "∞" : stats.profitFactor.toFixed(2);
  const holdLabel =
    stats.avgHoldMinutes >= 1440
      ? `${(stats.avgHoldMinutes / 1440).toFixed(1)} hari`
      : stats.avgHoldMinutes >= 60
        ? `${(stats.avgHoldMinutes / 60).toFixed(1)} jam`
        : `${Math.round(stats.avgHoldMinutes)} menit`;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[#F8FAFC] flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#38BDF8]" />
            Jurnal &amp; Statistik Trading
          </h2>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Dihitung dari posisi yang sudah ditutup di tab Posisi. Data tersimpan di browser ini.
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          disabled={stats.totalTrades === 0}
          className="h-9 px-3 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 hover:bg-[#38BDF8]/20 disabled:opacity-40 disabled:cursor-not-allowed text-[#7DD3FC] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      {stats.totalTrades === 0 ? (
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-10 text-center space-y-2">
          <div className="text-sm font-semibold text-[#CBD5E1]">
            Belum ada transaksi tertutup
          </div>
          <p className="text-xs text-[#64748B] max-w-sm mx-auto">
            Catat posisi di tab <b>Posisi</b>, lalu tutup dengan Hit TP / Cut SL / Manual. Statistik win rate, profit factor, dan kurva ekuitas muncul di sini.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi
              label="Total P&L Terealisasi"
              value={fmtRp(stats.totalPnlRp)}
              sub={`${stats.totalTrades} transaksi`}
              tone={stats.totalPnlRp >= 0 ? "good" : "bad"}
            />
            <Kpi
              label="Win Rate"
              value={`${stats.winRatePct.toFixed(0)}%`}
              sub={`${stats.wins} menang · ${stats.losses} kalah`}
              tone={stats.winRatePct >= 50 ? "good" : "bad"}
            />
            <Kpi
              label="Profit Factor"
              value={pf}
              sub={stats.profitFactor >= 1.5 ? "Sehat (≥ 1,5)" : stats.profitFactor >= 1 ? "Tipis (1,0 - 1,5)" : "Merugi (< 1,0)"}
              tone={stats.profitFactor >= 1.5 ? "good" : stats.profitFactor >= 1 ? "info" : "bad"}
            />
            <Kpi
              label="Ekspektasi / Trade"
              value={fmtPct(stats.expectancyPct)}
              sub="rata-rata P&L per transaksi"
              tone={stats.expectancyPct >= 0 ? "good" : "bad"}
            />
            <Kpi
              label="Rata-rata Menang"
              value={fmtPct(stats.avgWinPct)}
              tone="good"
            />
            <Kpi
              label="Rata-rata Kalah"
              value={fmtPct(stats.avgLossPct)}
              tone="bad"
            />
            <Kpi
              label="Max Drawdown"
              value={fmtRp(-stats.maxDrawdownRp)}
              sub="penurunan terdalam dari puncak ekuitas"
              tone={stats.maxDrawdownRp > 0 ? "bad" : "neutral"}
            />
            <Kpi
              label="Rata-rata Durasi"
              value={holdLabel}
              sub={`TP ${stats.tpCount} · SL ${stats.slCount} · Manual ${stats.manualCount}`}
            />
          </div>

          <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5">
            <div className="text-xs font-bold text-[#CBD5E1] mb-2">
              Kurva Ekuitas Kumulatif
            </div>
            <EquityCurve points={stats.equityCurve} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {stats.best && (
              <div className="rounded-xl border border-[#22C55E]/30 bg-[#0F172A] p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Trophy className="h-5 w-5 text-[#F59E0B] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#94A3B8]">Trade Terbaik</div>
                    <div className="font-mono font-bold text-sm text-[#F8FAFC]">
                      {stats.best.ticker}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-sm font-bold text-[#4ADE80] flex items-center justify-end gap-1">
                    <TrendingUp className="h-3.5 w-3.5" />
                    {fmtRp(stats.best.pnlRupiah)}
                  </div>
                  <div className="text-[11px] text-[#86EFAC]">{fmtPct(stats.best.pnlPercent)}</div>
                </div>
              </div>
            )}
            {stats.worst && (
              <div className="rounded-xl border border-[#EF4444]/30 bg-[#0F172A] p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <TrendingDown className="h-5 w-5 text-[#EF4444] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#94A3B8]">Trade Terburuk</div>
                    <div className="font-mono font-bold text-sm text-[#F8FAFC]">
                      {stats.worst.ticker}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-sm font-bold text-[#FCA5A5]">
                    {fmtRp(stats.worst.pnlRupiah)}
                  </div>
                  <div className="text-[11px] text-[#FCA5A5]">{fmtPct(stats.worst.pnlPercent)}</div>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#1E293B] bg-[#0B1224] text-xs font-bold text-[#CBD5E1]">
              Performa per Emiten
            </div>
            <div className="divide-y divide-[#1E293B]">
              {stats.byTicker.map((t) => (
                <div
                  key={t.ticker}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-bold text-[#F8FAFC] w-14">
                      {t.ticker}
                    </span>
                    <span className="text-[#94A3B8] font-mono tabular-nums">
                      {t.wins}/{t.trades} menang
                    </span>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <span
                      className={`font-semibold ${
                        t.totalPnlRp >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"
                      }`}
                    >
                      {fmtRp(t.totalPnlRp)}
                    </span>
                    <span className="text-[#64748B] ml-2">
                      avg {fmtPct(t.avgPnlPct, 1)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <p className="text-[10px] text-[#475569] text-center">
            Statistik historis dari transaksi Anda sendiri · Bukan nasihat investasi.
          </p>
        </>
      )}
    </div>
  );
}
