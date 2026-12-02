"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Briefcase,
  Plus,
  Stethoscope,
  CheckCircle2,
  Trash2,
  X,
} from "lucide-react";
import { PriceFraction } from "@/core/engine/price-fraction";
import type { PortfolioTrade } from "@/core/models/screener";
import { fmtNum, fmtPct, fmtRp } from "@/lib/format";
import { useTerminalStore } from "@/store/terminal-store";

interface PortfolioViewProps {
  onRescueAi: (trade: PortfolioTrade) => void;
  onSelectTicker: (ticker: string) => void;
  prefill?: {
    ticker: string;
    entryPrice: number;
    targetPrice: number;
    stopLoss: number;
    lot?: number;
  } | null;
  onClearPrefill?: () => void;
}

export function PortfolioView({
  onRescueAi,
  onSelectTicker,
  prefill,
  onClearPrefill,
}: PortfolioViewProps) {
  const { trades, addTrade, closeTrade, deleteTrade } = useTerminalStore();
  const [showAdd, setShowAdd] = useState(Boolean(prefill));
  const [ticker, setTicker] = useState(prefill?.ticker ?? "");
  const [entry, setEntry] = useState(String(prefill?.entryPrice ?? ""));
  const [lot, setLot] = useState(
    String(prefill?.lot && prefill.lot > 0 ? prefill.lot : 10)
  );
  const [tp, setTp] = useState(String(prefill?.targetPrice ?? ""));
  const [sl, setSl] = useState(String(prefill?.stopLoss ?? ""));
  const [closingTrade, setClosingTrade] = useState<PortfolioTrade | null>(null);
  const [closePrice, setClosePrice] = useState("");

  // Sync prefill when triggered from Inspector or Chart Pro
  useEffect(() => {
    if (!prefill) return;
    setTicker(prefill.ticker);
    setEntry(String(prefill.entryPrice));
    if (prefill.lot && prefill.lot > 0) setLot(String(prefill.lot));
    setTp(String(prefill.targetPrice));
    setSl(String(prefill.stopLoss));
    setShowAdd(true);
    onClearPrefill?.();
  }, [prefill, onClearPrefill]);

  const activeTrades = trades.filter((t) => t.isActive);
  const historyTrades = trades.filter((t) => !t.isActive);

  const totalFloatingRp = activeTrades.reduce((a, t) => a + t.pnlRupiah, 0);
  const totalCapitalRp = activeTrades.reduce(
    (a, t) => a + t.entryPrice * t.lot * 100,
    0
  );
  const totalFloatingPct =
    totalCapitalRp > 0 ? (totalFloatingRp / totalCapitalRp) * 100 : 0;

  const winCount = historyTrades.filter((t) => t.pnlRupiah > 0).length;
  const winRate =
    historyTrades.length > 0 ? (winCount / historyTrades.length) * 100 : 0;
  const realizedRp = historyTrades.reduce((a, t) => a + t.pnlRupiah, 0);

  function handleAdd(e: FormEvent) {
    e.preventDefault();
    const rawEntry = Number(entry);
    const rawLot = Math.max(1, Math.trunc(Number(lot)));
    if (!ticker.trim() || rawEntry <= 0) return;

    const snappedEntry = PriceFraction.roundToValidTick(Math.round(rawEntry));
    const snappedTp =
      Number(tp) > 0
        ? PriceFraction.roundToValidTick(Math.round(Number(tp)))
        : PriceFraction.roundToValidTick(Math.round(snappedEntry * 1.03));
    const snappedSl =
      Number(sl) > 0
        ? PriceFraction.roundDownToValidTick(Math.round(Number(sl)))
        : PriceFraction.roundDownToValidTick(Math.round(snappedEntry * 0.98));

    addTrade({
      ticker: ticker.trim().toUpperCase(),
      entryPrice: snappedEntry,
      lot: rawLot,
      targetPrice: snappedTp,
      stopLoss: snappedSl,
    });
    setTicker("");
    setEntry("");
    setTp("");
    setSl("");
    setShowAdd(false);
  }

  function handleConfirmClose(status: "TP" | "SL" | "MANUAL") {
    if (!closingTrade) return;
    const px = Number(closePrice) || closingTrade.currentPrice;
    closeTrade(
      closingTrade.id,
      PriceFraction.roundToValidTick(Math.round(px)),
      status
    );
    setClosingTrade(null);
    setClosePrice("");
  }

  const rawPreviewEntry = Number(entry);
  const rawPreviewLot = Math.max(0, Math.trunc(Number(lot)));
  const snappedPreviewEntry =
    rawPreviewEntry > 0
      ? PriceFraction.roundToValidTick(Math.round(rawPreviewEntry))
      : 0;
  const snappedPreviewTp =
    snappedPreviewEntry > 0
      ? Number(tp) > 0
        ? PriceFraction.roundToValidTick(Math.round(Number(tp)))
        : PriceFraction.roundToValidTick(Math.round(snappedPreviewEntry * 1.03))
      : 0;
  const snappedPreviewSl =
    snappedPreviewEntry > 0
      ? Number(sl) > 0
        ? PriceFraction.roundDownToValidTick(Math.round(Number(sl)))
        : PriceFraction.roundDownToValidTick(Math.round(snappedPreviewEntry * 0.98))
      : 0;

  return (
    <div className="space-y-4">
      {/* Portfolio Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5">
          <div className="text-[11px] text-[#94A3B8]">Floating P&amp;L</div>
          <div
            className={`text-base font-bold font-mono tabular-nums mt-1 ${
              totalFloatingRp >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"
            }`}
          >
            {fmtRp(totalFloatingRp)}
          </div>
          <div className="text-[11px] font-mono text-[#64748B] tabular-nums">
            {fmtPct(totalFloatingPct)}
          </div>
        </div>
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5">
          <div className="text-[11px] text-[#94A3B8]">Modal Aktif</div>
          <div className="text-base font-bold font-mono tabular-nums text-[#F8FAFC] mt-1">
            {fmtRp(totalCapitalRp)}
          </div>
          <div className="text-[11px] text-[#64748B]">
            {activeTrades.length} posisi aktif
          </div>
        </div>
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5">
          <div className="text-[11px] text-[#94A3B8]">Win Rate Historis</div>
          <div className="text-base font-bold font-mono tabular-nums text-[#38BDF8] mt-1">
            {winRate.toFixed(0)}%
          </div>
          <div className="text-[11px] text-[#64748B]">
            {winCount}/{historyTrades.length} trade profit
          </div>
        </div>
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5">
          <div className="text-[11px] text-[#94A3B8]">Realized P&amp;L</div>
          <div
            className={`text-base font-bold font-mono tabular-nums mt-1 ${
              realizedRp >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"
            }`}
          >
            {fmtRp(realizedRp)}
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#22C55E] hover:underline cursor-pointer"
          >
            <Plus className="h-3 w-3" /> Catat Posisi Baru
          </button>
        </div>
      </div>

      {/* Add Position Inline Form */}
      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-[#22C55E]/40 bg-[#0F172A] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#4ADE80]">
              Catat Posisi Baru (Auto-Snap Fraksi IDX)
            </h3>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="text-[#94A3B8] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label
                htmlFor="pos-ticker"
                className="block text-[11px] font-semibold text-[#CBD5E1] mb-1"
              >
                Kode Saham
              </label>
              <input
                id="pos-ticker"
                type="text"
                placeholder="Mis. BBCA"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                required
                className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] focus:border-[#22C55E] focus:outline-none text-xs font-mono text-[#F8FAFC]"
              />
              <span className="block text-[10px] text-[#64748B] mt-1">
                Kode emiten IDX
              </span>
            </div>

            <div>
              <label
                htmlFor="pos-entry"
                className="block text-[11px] font-semibold text-[#CBD5E1] mb-1"
              >
                Harga Beli / Entry (Rp)
              </label>
              <input
                id="pos-entry"
                type="number"
                placeholder="Mis. 266"
                value={entry}
                onChange={(e) => setEntry(e.target.value)}
                required
                min={1}
                className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] focus:border-[#22C55E] focus:outline-none text-xs font-mono text-[#F8FAFC]"
              />
              <span className="block text-[10px] text-[#64748B] mt-1">
                Harga beli per lembar
              </span>
            </div>

            <div>
              <label
                htmlFor="pos-lot"
                className="block text-[11px] font-semibold text-[#CBD5E1] mb-1"
              >
                Jumlah Lot
              </label>
              <input
                id="pos-lot"
                type="number"
                placeholder="Mis. 10"
                value={lot}
                onChange={(e) => setLot(e.target.value)}
                required
                min={1}
                className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] focus:border-[#22C55E] focus:outline-none text-xs font-mono text-[#F8FAFC]"
              />
              <span className="block text-[10px] text-[#64748B] mt-1">
                1 lot = 100 lembar
              </span>
            </div>

            <div>
              <label
                htmlFor="pos-tp"
                className="block text-[11px] font-semibold text-[#4ADE80] mb-1"
              >
                Target Profit / TP (Rp)
              </label>
              <input
                id="pos-tp"
                type="number"
                placeholder="Opsional (+3%)"
                value={tp}
                onChange={(e) => setTp(e.target.value)}
                min={1}
                className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] focus:border-[#22C55E] focus:outline-none text-xs font-mono text-[#F8FAFC]"
              />
              <span className="block text-[10px] text-[#64748B] mt-1">
                Target harga jual untung
              </span>
            </div>

            <div>
              <label
                htmlFor="pos-sl"
                className="block text-[11px] font-semibold text-[#FCA5A5] mb-1"
              >
                Stop Loss / SL (Rp)
              </label>
              <input
                id="pos-sl"
                type="number"
                placeholder="Opsional (-2%)"
                value={sl}
                onChange={(e) => setSl(e.target.value)}
                min={1}
                className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] focus:border-[#EF4444] focus:outline-none text-xs font-mono text-[#F8FAFC]"
              />
              <span className="block text-[10px] text-[#64748B] mt-1">
                Batas harga cut loss
              </span>
            </div>
          </div>

          {snappedPreviewEntry > 0 && rawPreviewLot > 0 && (
            <div className="rounded-lg border border-[#1E293B] bg-[#0B1224] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className="text-[#CBD5E1]">
                Modal Beli:{" "}
                <strong className="text-[#F8FAFC]">
                  {fmtRp(snappedPreviewEntry * rawPreviewLot * 100)}
                </strong>{" "}
                <span className="text-[#64748B]">
                  ({fmtNum(rawPreviewLot * 100)} lbr)
                </span>
              </span>
              <span className="text-[#4ADE80]">
                Est. Profit TP: +
                {fmtRp(
                  (snappedPreviewTp - snappedPreviewEntry) * rawPreviewLot * 100
                )}{" "}
                ({fmtPct(((snappedPreviewTp - snappedPreviewEntry) / snappedPreviewEntry) * 100, 1)})
              </span>
              <span className="text-[#FCA5A5]">
                Maks. Risiko SL:{" "}
                {fmtRp(
                  (snappedPreviewSl - snappedPreviewEntry) * rawPreviewLot * 100
                )}{" "}
                ({fmtPct(((snappedPreviewSl - snappedPreviewEntry) / snappedPreviewEntry) * 100, 1)})
              </span>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="h-8 px-3 rounded-lg border border-[#334155] text-xs text-[#94A3B8] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="h-8 px-4 rounded-lg bg-[#22C55E] text-[#020617] text-xs font-bold cursor-pointer"
            >
              Simpan Posisi
            </button>
          </div>
        </form>
      )}

      {/* Active Positions List */}
      <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1E293B] flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#CBD5E1] flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-[#22C55E]" />
            Posisi Aktif ({activeTrades.length})
          </h3>
          {!showAdd && (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="h-7 px-2.5 rounded-md bg-[#22C55E]/15 border border-[#22C55E]/35 text-[#4ADE80] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Tambah
            </button>
          )}
        </div>

        {activeTrades.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Belum ada posisi aktif. Catat transaksi Anda untuk pantau P&amp;L realtime &amp; aktifkan Dokter Portfolio AI.
          </div>
        ) : (
          <div className="divide-y divide-[#1E293B]">
            {activeTrades.map((t) => (
              <div
                key={t.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#1E293B]/35 transition-colors"
              >
                <div
                  className="cursor-pointer"
                  onClick={() => onSelectTicker(t.ticker)}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-[#F8FAFC]">
                      {t.ticker}
                    </span>
                    <span className="font-mono text-xs text-[#94A3B8]">
                      {fmtNum(t.lot)} lot @ {fmtRp(t.entryPrice)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 font-mono text-xs tabular-nums">
                    <span className="text-[#CBD5E1]">
                      Last: {fmtRp(t.currentPrice)}
                    </span>
                    <span className="text-[#4ADE80]">
                      TP {fmtNum(t.targetPrice)}
                    </span>
                    <span className="text-[#FCA5A5]">
                      SL {fmtNum(t.stopLoss)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3">
                  <div className="text-right font-mono tabular-nums">
                    <div
                      className={`text-sm font-bold ${
                        t.pnlRupiah >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"
                      }`}
                    >
                      {fmtRp(t.pnlRupiah)}
                    </div>
                    <div
                      className={`text-[11px] ${
                        t.pnlPercent >= 0 ? "text-[#86EFAC]" : "text-[#FCA5A5]"
                      }`}
                    >
                      {fmtPct(t.pnlPercent)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRescueAi(t)}
                      className="h-8 px-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 text-[#FCD34D] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Stethoscope className="h-3.5 w-3.5" />
                      AI Rescue
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setClosingTrade(t);
                        setClosePrice(String(t.currentPrice));
                      }}
                      className="h-8 px-2.5 rounded-lg border border-[#334155] bg-[#1E293B] text-[#E2E8F0] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E]" />
                      Tutup
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Close Trade Inline Modal */}
      {closingTrade && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#1E293B] bg-[#0F172A] p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#F8FAFC]">
              Tutup Posisi {closingTrade.ticker} ({closingTrade.lot} lot)
            </h3>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">
                Harga Jual (Rp)
              </label>
              <input
                type="number"
                value={closePrice}
                onChange={(e) => setClosePrice(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#020617] border border-[#334155] font-mono text-sm text-[#F8FAFC]"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleConfirmClose("TP")}
                className="h-9 rounded-lg bg-[#22C55E] text-[#020617] text-xs font-bold cursor-pointer"
              >
                Hit TP
              </button>
              <button
                type="button"
                onClick={() => handleConfirmClose("SL")}
                className="h-9 rounded-lg bg-[#EF4444] text-white text-xs font-bold cursor-pointer"
              >
                Cut SL
              </button>
              <button
                type="button"
                onClick={() => handleConfirmClose("MANUAL")}
                className="h-9 rounded-lg border border-[#334155] text-[#CBD5E1] text-xs font-semibold cursor-pointer"
              >
                Manual
              </button>
            </div>
            <button
              type="button"
              onClick={() => setClosingTrade(null)}
              className="w-full text-xs text-[#64748B] hover:text-white cursor-pointer"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Track Record History */}
      {historyTrades.length > 0 && (
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#1E293B] text-xs font-bold uppercase tracking-wider text-[#94A3B8]">
            Riwayat Transaksi ({historyTrades.length})
          </div>
          <div className="divide-y divide-[#1E293B]">
            {historyTrades.map((t) => (
              <div
                key={t.id}
                className="px-4 py-2.5 flex items-center justify-between text-xs font-mono tabular-nums"
              >
                <div>
                  <span className="font-bold text-[#F8FAFC]">{t.ticker}</span>{" "}
                  <span className="text-[#94A3B8]">
                    {t.lot} lot · {fmtNum(t.entryPrice)} &rarr; {fmtNum(t.closePrice)}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`font-semibold ${
                      t.pnlRupiah >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"
                    }`}
                  >
                    {fmtRp(t.pnlRupiah)} ({fmtPct(t.pnlPercent, 1)})
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteTrade(t.id)}
                    aria-label="Hapus riwayat"
                    className="text-[#64748B] hover:text-[#EF4444] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
