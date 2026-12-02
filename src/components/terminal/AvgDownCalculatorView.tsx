"use client";

import { useMemo, useState } from "react";
import { Calculator, Layers, RotateCcw, Target } from "lucide-react";
import {
  calculateAverageDown,
  calculateLotsForTargetAvg,
} from "@/lib/avg-down";
import { fmtNum, fmtPct, fmtRp } from "@/lib/format";
import { useTerminalStore } from "@/store/terminal-store";

export function AvgDownCalculatorView() {
  const trades = useTerminalStore((s) => s.trades);
  const activeTrades = trades.filter((t) => t.isActive);

  const [mode, setMode] = useState<"simulate" | "target">("simulate");
  const [tickerLabel, setTickerLabel] = useState("BBCA");
  const [initialPrice, setInitialPrice] = useState("10000");
  const [initialLots, setInitialLots] = useState("10");
  const [addPrice, setAddPrice] = useState("9200");
  const [addLots, setAddLots] = useState("10");
  const [targetAvg, setTargetAvg] = useState("9500");
  const [buyFeePct, setBuyFeePct] = useState("0.15");
  const [sellFeePct, setSellFeePct] = useState("0.25");

  const sim = useMemo(
    () =>
      calculateAverageDown({
        initialPrice: Number(initialPrice) || 0,
        initialLots: Number(initialLots) || 0,
        addPrice: Number(addPrice) || 0,
        addLots: Number(addLots) || 0,
        buyFeePct: Number(buyFeePct) || 0,
        sellFeePct: Number(sellFeePct) || 0,
      }),
    [initialPrice, initialLots, addPrice, addLots, buyFeePct, sellFeePct]
  );

  const targetRes = useMemo(
    () =>
      calculateLotsForTargetAvg({
        initialPrice: Number(initialPrice) || 0,
        initialLots: Number(initialLots) || 0,
        marketPrice: Number(addPrice) || 0,
        targetAvg: Number(targetAvg) || 0,
        buyFeePct: Number(buyFeePct) || 0,
      }),
    [initialPrice, initialLots, addPrice, targetAvg, buyFeePct]
  );

  function loadFromTrade(t: (typeof activeTrades)[number]) {
    setTickerLabel(t.ticker);
    setInitialPrice(String(t.entryPrice));
    setInitialLots(String(t.lot));
    const cur = t.currentPrice > 0 ? t.currentPrice : t.entryPrice;
    setAddPrice(String(cur));
    setAddLots(String(t.lot));
    if (cur !== t.entryPrice) {
      setTargetAvg(String(Math.round((t.entryPrice + cur) / 2)));
    }
  }

  function applyQuickPreset(kind: "down" | "up") {
    const p0 = Number(initialPrice) || 10000;
    if (kind === "down") {
      const pAdd = Math.max(50, Math.round(p0 * 0.92));
      setAddPrice(String(pAdd));
      setTargetAvg(String(Math.round((p0 + pAdd) / 2)));
    } else {
      const pAdd = Math.round(p0 * 1.08);
      setAddPrice(String(pAdd));
      setTargetAvg(String(Math.round((p0 + pAdd) / 2)));
    }
  }

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[#F8FAFC] flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#22C55E]" />
            Kalkulator Average Down &amp; Average Up
          </h2>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Hitung rata-rata baru, titik impas (BEP + fee), buffer profit pyramiding, dan modal tambahan.
          </p>
        </div>

        <div className="flex rounded-lg bg-[#0F172A] p-1 border border-[#1E293B]">
          <button
            type="button"
            onClick={() => setMode("simulate")}
            className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              mode === "simulate"
                ? "bg-[#22C55E] text-[#020617]"
                : "text-[#94A3B8] hover:text-white"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Simulasi Lot
          </button>
          <button
            type="button"
            onClick={() => setMode("target")}
            className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              mode === "target"
                ? "bg-[#38BDF8] text-[#020617]"
                : "text-[#94A3B8] hover:text-white"
            }`}
          >
            <Target className="h-3.5 w-3.5" />
            Target Avg
          </button>
        </div>
      </div>

      {/* Quick Load from Active Portfolio Positions */}
      {activeTrades.length > 0 && (
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-[#94A3B8]">
            Muat dari Posisi Aktif:
          </span>
          {activeTrades.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => loadFromTrade(t)}
              className="h-7 px-2.5 rounded-md border border-[#334155] bg-[#020617] hover:border-[#22C55E] text-[11px] font-mono text-[#E2E8F0] cursor-pointer"
            >
              {t.ticker} ({t.lot} lot @ {fmtNum(t.entryPrice)})
            </button>
          ))}
        </div>
      )}

      {/* Input Card */}
      <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#CBD5E1]">
              Parameter Posisi ({tickerLabel})
            </span>
            {sim && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                  sim.mode === "AVG_UP"
                    ? "bg-[#22C55E]/20 text-[#4ADE80] border border-[#22C55E]/40"
                    : sim.mode === "AVG_DOWN"
                      ? "bg-[#F59E0B]/20 text-[#FCD34D] border border-[#F59E0B]/40"
                      : "bg-[#1E293B] text-[#94A3B8]"
                }`}
              >
                {sim.mode === "AVG_UP"
                  ? "AVERAGE UP (PYRAMIDING)"
                  : sim.mode === "AVG_DOWN"
                    ? "AVERAGE DOWN"
                    : "FLAT"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => applyQuickPreset("down")}
              className="h-7 px-2 rounded-md border border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[10px] font-semibold text-[#FCD34D] cursor-pointer"
            >
              Contoh Avg Down (-8%)
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset("up")}
              className="h-7 px-2 rounded-md border border-[#22C55E]/35 bg-[#22C55E]/10 text-[10px] font-semibold text-[#4ADE80] cursor-pointer"
            >
              Contoh Avg Up (+8%)
            </button>
            <button
              type="button"
              onClick={() => {
                setInitialPrice("10000");
                setInitialLots("10");
                setAddPrice("9200");
                setAddLots("10");
                setTargetAvg("9500");
                setBuyFeePct("0.15");
                setSellFeePct("0.25");
              }}
              className="text-[11px] text-[#94A3B8] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="block text-[11px] text-[#94A3B8]">Harga Beli Awal (Rp)</span>
            <input
              type="number"
              inputMode="numeric"
              value={initialPrice}
              onChange={(e) => setInitialPrice(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#020617] border border-[#334155] font-mono text-sm text-[#F8FAFC] focus:outline-none focus:border-[#22C55E]"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#94A3B8]">Lot Awal</span>
            <input
              type="number"
              inputMode="numeric"
              value={initialLots}
              onChange={(e) => setInitialLots(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#020617] border border-[#334155] font-mono text-sm text-[#F8FAFC] focus:outline-none focus:border-[#22C55E]"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-[#94A3B8]">
              {mode === "simulate" ? "Harga Beli Tambahan (Rp)" : "Harga Pasar Sekarang (Rp)"}
            </span>
            <input
              type="number"
              inputMode="numeric"
              value={addPrice}
              onChange={(e) => setAddPrice(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#020617] border border-[#334155] font-mono text-sm text-[#F8FAFC] focus:outline-none focus:border-[#22C55E]"
            />
          </label>
          {mode === "simulate" ? (
            <label className="space-y-1">
              <span className="block text-[11px] text-[#94A3B8]">Lot Tambahan</span>
              <input
                type="number"
                inputMode="numeric"
                value={addLots}
                onChange={(e) => setAddLots(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#020617] border border-[#334155] font-mono text-sm text-[#F8FAFC] focus:outline-none focus:border-[#22C55E]"
              />
            </label>
          ) : (
            <label className="space-y-1">
              <span className="block text-[11px] text-[#38BDF8] font-semibold">
                Target Avg Diinginkan (Rp)
              </span>
              <input
                type="number"
                inputMode="numeric"
                value={targetAvg}
                onChange={(e) => setTargetAvg(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#020617] border border-[#38BDF8]/60 font-mono text-sm text-[#F8FAFC] focus:outline-none focus:border-[#38BDF8]"
              />
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#1E293B]">
          <label className="space-y-1">
            <span className="block text-[10px] text-[#64748B]">Fee Beli Broker (%)</span>
            <input
              type="number"
              step="0.01"
              value={buyFeePct}
              onChange={(e) => setBuyFeePct(e.target.value)}
              className="w-full h-8 px-2.5 rounded-lg bg-[#020617] border border-[#1E293B] font-mono text-xs text-[#CBD5E1]"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] text-[#64748B]">Fee Jual Broker (%)</span>
            <input
              type="number"
              step="0.01"
              value={sellFeePct}
              onChange={(e) => setSellFeePct(e.target.value)}
              className="w-full h-8 px-2.5 rounded-lg bg-[#020617] border border-[#1E293B] font-mono text-xs text-[#CBD5E1]"
            />
          </label>
        </div>
      </div>

      {/* Mode Target Output */}
      {mode === "target" && (
        <div className="rounded-xl border border-[#38BDF8]/40 bg-[#0F172A] p-4 space-y-2.5">
          <div className="text-xs font-bold text-[#7DD3FC]">
            {targetRes.mode === "AVG_UP"
              ? `Batas Maksimal Avg Up agar Avg Baru ≤ Rp ${fmtNum(Number(targetAvg) || 0)}`
              : `Kebutuhan Avg Down untuk Menurunkan Avg ke Rp ${fmtNum(Number(targetAvg) || 0)}`}
          </div>
          {!targetRes.feasible ? (
            <p className="text-xs text-[#FCA5A5]">{targetRes.reason}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono tabular-nums">
              <div className="rounded-lg bg-[#020617] border border-[#1E293B] p-3">
                <div className="text-[10px] font-sans text-[#64748B]">
                  {targetRes.mode === "AVG_UP" ? "Maks. Lot Tambahan" : "Lot Tambahan Wajib"}
                </div>
                <div className="text-xl font-bold text-[#38BDF8]">
                  {fmtNum(targetRes.requiredLots)} lot
                </div>
              </div>
              <div className="rounded-lg bg-[#020617] border border-[#1E293B] p-3">
                <div className="text-[10px] font-sans text-[#64748B]">Modal Tambahan (+Fee)</div>
                <div className="text-xl font-bold text-[#F59E0B]">
                  {fmtRp(targetRes.requiredCapitalRp)}
                </div>
              </div>
              <div className="rounded-lg bg-[#020617] border border-[#1E293B] p-3">
                <div className="text-[10px] font-sans text-[#64748B]">Avg Akhir</div>
                <div className="text-xl font-bold text-[#4ADE80]">
                  {fmtRp(targetRes.resultingAvg)}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mode Simulasi Output */}
      {mode === "simulate" && sim && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="rounded-xl border border-[#22C55E]/35 bg-[#0F172A] p-3.5">
              <div className="text-[11px] font-sans text-[#94A3B8]">Harga Avg Baru</div>
              <div className="text-xl font-bold text-[#4ADE80] mt-1">
                {fmtRp(sim.newAvgPrice)}
              </div>
              <div className="text-[11px] text-[#86EFAC]">
                {fmtPct(sim.avgChangePct)} dari awal
              </div>
            </div>

            <div className="rounded-xl border border-[#38BDF8]/35 bg-[#0F172A] p-3.5">
              <div className="text-[11px] font-sans text-[#94A3B8]">Titik Impas (BEP + Fee)</div>
              <div className="text-xl font-bold text-[#38BDF8] mt-1">
                {fmtRp(sim.breakevenPrice)}
              </div>
              <div
                className={`text-[11px] ${
                  sim.mode === "AVG_UP" && sim.profitBufferPct > 0
                    ? "text-[#4ADE80]"
                    : "text-[#94A3B8]"
                }`}
              >
                {sim.mode === "AVG_UP" && sim.profitBufferPct > 0
                  ? `Buffer profit +${sim.profitBufferPct.toFixed(1)}%`
                  : `Butuh rebound ${fmtPct(sim.reboundNeededPct, 1)}`}
              </div>
            </div>

            <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5">
              <div className="text-[11px] font-sans text-[#94A3B8]">Modal Tambahan</div>
              <div className="text-lg font-bold text-[#F59E0B] mt-1">
                {fmtRp(sim.addCostRp)}
              </div>
              <div className="text-[11px] text-[#64748B]">
                +{fmtNum(Number(addLots) || 0)} lot
              </div>
            </div>

            <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5">
              <div className="text-[11px] font-sans text-[#94A3B8]">Total Modal &amp; Lot</div>
              <div className="text-lg font-bold text-[#F8FAFC] mt-1">
                {fmtRp(sim.totalCapitalRp)}
              </div>
              <div className="text-[11px] text-[#64748B]">
                Total {fmtNum(sim.totalLots)} lot
              </div>
            </div>
          </div>

          {/* Scenario Table */}
          <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#1E293B] bg-[#0B1224] text-xs font-bold text-[#CBD5E1]">
              Simulasi P&amp;L Bersih Setelah Fee (Total {fmtNum(sim.totalLots)} lot)
            </div>
            <div className="divide-y divide-[#1E293B]">
              {sim.scenarios.map((sc) => (
                <div
                  key={sc.label}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#E2E8F0]">{sc.label}</div>
                    <div className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                      Harga jual {fmtRp(sc.price)}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div
                      className={`font-bold ${
                        sc.pnlRupiah >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"
                      }`}
                    >
                      {fmtRp(sc.pnlRupiah)}
                    </div>
                    <div
                      className={`text-[11px] ${
                        sc.pnlPct >= 0 ? "text-[#86EFAC]" : "text-[#FCA5A5]"
                      }`}
                    >
                      {fmtPct(sc.pnlPct)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
