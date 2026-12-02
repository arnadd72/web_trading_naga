"use client";

import { useEffect, useState } from "react";
import {
  Sparkles,
  Plus,
  X,
  AlertTriangle,
  CheckCircle2,
  BarChart3,
  RefreshCw,
  Maximize2,
  Minimize2,
  Calculator,
  Zap,
} from "lucide-react";
import { OrderFlowAnalyzer } from "@/core/engine/order-flow-analyzer";
import type { Candle, CandleTimeframeKey } from "@/core/models/technical";
import type {
  BandarDetectorStat,
  OrderFlowResult,
  StockAnalysis,
} from "@/core/models/analysis";
import type { LiveBook } from "@/core/models/orderbook";
import type { RunningTradeSummary } from "@/lib/server/stockbit-client";
import {
  apiHeaders,
  fmtCompactRp,
  fmtNum,
  fmtPct,
  fmtRp,
  recBadgeClass,
  recLabel,
  scoreColorClass,
} from "@/lib/format";
import { useTerminalStore, type SelectedStockContext } from "@/store/terminal-store";
import { CandlestickChart } from "@/components/terminal/CandlestickChart";
import { OrderbookDepth } from "@/components/terminal/OrderbookDepth";

interface StockInspectorProps {
  selected: SelectedStockContext | null;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onCloseMobile?: () => void;
  onConsultAi: (mode: "SCALPING" | "SWING", item: StockAnalysis) => void;
  onQuickBuy: (item: {
    ticker: string;
    entryPrice: number;
    targetPrice: number;
    stopLoss: number;
    lot?: number;
  }) => void;
}

const TF_OPTIONS: Array<{ key: CandleTimeframeKey; label: string }> = [
  { key: "INTRADAY", label: "15M" },
  { key: "BULAN1", label: "1H" },
  { key: "BULAN3", label: "1D (3B)" },
  { key: "BULAN6", label: "1D (6B)" },
];

export function StockInspector({
  selected,
  expanded = false,
  onToggleExpand,
  onCloseMobile,
  onConsultAi,
  onQuickBuy,
}: StockInspectorProps) {
  const stockbitToken = useTerminalStore((s) => s.stockbitToken);
  const riskCapital = useTerminalStore((s) => s.riskCapital);
  const riskPct = useTerminalStore((s) => s.riskPct);
  const setRiskConfig = useTerminalStore((s) => s.setRiskConfig);
  const [tf, setTf] = useState<CandleTimeframeKey>("INTRADAY");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [candleSource, setCandleSource] = useState<"STOCKBIT" | "YAHOO" | "NONE">("NONE");
  const [book, setBook] = useState<LiveBook | null>(selected?.book ?? null);
  const [fetchedOrderFlow, setFetchedOrderFlow] =
    useState<OrderFlowResult | null>(null);
  const [bandar, setBandar] = useState<BandarDetectorStat | null>(
    selected?.analysis?.bandarDetector ?? null
  );
  const [tape, setTape] = useState<RunningTradeSummary | null>(null);
  const [loadingChart, setLoadingChart] = useState(false);

  const ticker = selected?.ticker ?? "";
  const analysis = selected?.analysis ?? null;

  useEffect(() => {
    setBook(selected?.book ?? null);
    setFetchedOrderFlow(null);
    setBandar(selected?.analysis?.bandarDetector ?? null);
  }, [selected?.ticker, selected?.book, selected?.analysis]);

  useEffect(() => {
    if (!ticker) return;
    let cancelled = false;

    async function load() {
      setLoadingChart(true);
      try {
        const headers = apiHeaders(stockbitToken);
        const needBookOrFlow = !selected?.book || !selected?.analysis?.orderFlow;
        const [chartRes, bookRes, bandarRes, tapeRes] = await Promise.all([
          fetch(`/api/stockbit/chartbit?ticker=${encodeURIComponent(ticker)}&tf=${tf}`, {
            headers,
          }).then((r) => (r.ok ? r.json() : null)),
          needBookOrFlow
            ? fetch(`/api/stockbit/orderbook?ticker=${encodeURIComponent(ticker)}`, {
                headers,
              }).then((r) => (r.ok ? r.json() : null))
            : Promise.resolve(null),
          !selected?.analysis?.bandarDetector
            ? fetch(`/api/stockbit/bandar?ticker=${encodeURIComponent(ticker)}`, {
                headers,
              }).then((r) => (r.ok ? r.json() : null))
            : Promise.resolve(null),
          fetch(`/api/stockbit/running-trade?ticker=${encodeURIComponent(ticker)}`, {
            headers,
          }).then((r) => (r.ok ? r.json() : null)),
        ]);

        if (cancelled) return;
        if (chartRes?.candles) {
          setCandles(chartRes.candles);
          setCandleSource(chartRes.source === "STOCKBIT" ? "STOCKBIT" : "YAHOO");
        }
        if (bookRes?.book) setBook(bookRes.book);
        if (bookRes?.orderFlow) setFetchedOrderFlow(bookRes.orderFlow);
        if (bandarRes?.bandar) setBandar(bandarRes.bandar);
        if (tapeRes) setTape(tapeRes.tape ?? null);
      } finally {
        if (!cancelled) setLoadingChart(false);
      }
    }

    load();

    // Auto-refresh Running Trade setiap 6 detik saat tab aktif
    const tapeInterval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetch(`/api/stockbit/running-trade?ticker=${encodeURIComponent(ticker)}`, {
        headers: apiHeaders(stockbitToken),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!cancelled && d) setTape(d.tape ?? null);
        })
        .catch(() => {});
    }, 6_000);

    return () => {
      cancelled = true;
      clearInterval(tapeInterval);
    };
  }, [ticker, tf, stockbitToken, selected?.book, selected?.analysis?.bandarDetector]);

  if (!selected) {
    return (
      <div className="h-full min-h-[420px] rounded-xl border border-[#1E293B] bg-[#0F172A] p-6 flex flex-col items-center justify-center text-center gap-3">
        <div className="h-12 w-12 rounded-xl bg-[#020617] border border-[#1E293B] flex items-center justify-center text-[#475569]">
          <BarChart3 className="h-6 w-6" />
        </div>
        <div>
          <p className="text-sm font-semibold text-[#CBD5E1]">
            Pilih Emiten untuk Inspeksi Mendalam
          </p>
          <p className="text-xs text-[#64748B] mt-1 max-w-xs">
            Klik baris saham mana saja di tabel untuk membuka chart candlestick, 10-level orderbook depth, bandar detector, dan opini AI.
          </p>
        </div>
      </div>
    );
  }

  const lastPrice =
    book?.last || analysis?.lastPrice || candles[candles.length - 1]?.close || 0;
  const changePct = book?.changePercent ?? analysis?.changePercent ?? 0;
  const isLive = book !== null || candleSource === "STOCKBIT";

  const baseOrderFlow = fetchedOrderFlow ?? analysis?.orderFlow ?? null;
  const effectiveOrderFlow =
    baseOrderFlow && tape && (tape.buyValueRaw > 0 || tape.sellValueRaw > 0)
      ? OrderFlowAnalyzer.enrichWithTradeBook(
          baseOrderFlow,
          tape.buyValueRaw,
          tape.sellValueRaw,
          tape.totalHakaLot,
          tape.totalHakiLot
        )
      : baseOrderFlow;

  // Fitur #4: Kalkulator Position Sizing / Lot Cepat
  const planEntry = analysis?.entryPrice || Math.round(lastPrice);
  const planTp = analysis?.targetPrice || Math.round(lastPrice * 1.03);
  const planSl = analysis?.stopLoss || Math.round(lastPrice * 0.98);
  const riskPerShare = Math.max(1, planEntry - planSl);
  const riskBudget = (riskCapital * riskPct) / 100;
  const lotsByRisk =
    planEntry > planSl ? Math.floor(riskBudget / (riskPerShare * 100)) : 0;
  const lotsByCapital =
    planEntry > 0 ? Math.floor(riskCapital / (planEntry * 100)) : 0;
  const calcLots = Math.max(0, Math.min(lotsByRisk, lotsByCapital));
  const calcPositionRp = calcLots * 100 * planEntry;
  const calcProfitRp = calcLots * 100 * Math.max(0, planTp - planEntry);
  const calcLossRp = calcLots * 100 * Math.max(0, planEntry - planSl);

  return (
    <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#1E293B] flex items-start justify-between gap-2 bg-[#0B1224]">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold font-mono tracking-tight text-[#F8FAFC]">
              {ticker}
            </h2>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                isLive
                  ? "bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/30"
                  : "bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/30"
              }`}
            >
              {isLive ? "LIVE 0-DELAY" : "DELAY"}
            </span>
            {analysis && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-semibold font-mono ${recBadgeClass(
                  analysis.recommendation
                )}`}
              >
                {recLabel(analysis.recommendation)}
              </span>
            )}
          </div>
          {selected.companyName && (
            <p className="text-[11px] text-[#64748B] mt-0.5 line-clamp-1">
              {selected.companyName}
            </p>
          )}
          <div className="flex items-baseline gap-2.5 mt-1 font-mono tabular-nums">
            <span className="text-xl font-bold text-[#F8FAFC]">
              {fmtRp(lastPrice)}
            </span>
            <span
              className={`text-xs font-semibold ${
                changePct > 0
                  ? "text-[#4ADE80]"
                  : changePct < 0
                    ? "text-[#FCA5A5]"
                    : "text-[#94A3B8]"
              }`}
            >
              {fmtPct(changePct)}
            </span>
            {analysis && (
              <span
                className={`text-xs font-bold ml-1 ${scoreColorClass(
                  analysis.score
                )}`}
              >
                Skor {analysis.score}/100
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              title={expanded ? "Kembalikan ukuran normal" : "Perluas panel detail"}
              aria-label={expanded ? "Perkecil panel detail" : "Perluas panel detail"}
              className="hidden lg:flex h-8 w-8 rounded-lg border border-[#334155] bg-[#0F172A] hover:bg-[#1E293B] items-center justify-center text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Tutup inspector"
              className="lg:hidden h-8 w-8 rounded-lg border border-[#334155] flex items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Action Buttons Row */}
      <div className="px-4 py-2.5 border-b border-[#1E293B] flex flex-wrap gap-2 bg-[#0F172A]">
        <button
          type="button"
          onClick={() =>
            onQuickBuy({
              ticker,
              entryPrice: planEntry,
              targetPrice: planTp,
              stopLoss: planSl,
              lot: calcLots > 0 ? calcLots : 10,
            })
          }
          className="h-8 px-3 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#020617] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Catat Posisi{calcLots > 0 ? ` (${calcLots} lot)` : ""}
        </button>

        {analysis && (
          <>
            <button
              type="button"
              onClick={() => onConsultAi("SCALPING", { ...analysis, bandarDetector: bandar })}
              className="h-8 px-3 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 hover:bg-[#38BDF8]/20 text-[#7DD3FC] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Scalper
            </button>
            <button
              type="button"
              onClick={() => onConsultAi("SWING", { ...analysis, bandarDetector: bandar })}
              className="h-8 px-3 rounded-lg border border-[#334155] bg-[#1E293B]/60 hover:bg-[#1E293B] text-[#CBD5E1] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#F59E0B]" />
              AI Swing
            </button>
          </>
        )}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="p-3.5 sm:p-4 space-y-4 overflow-y-auto overscroll-contain max-h-[calc(92dvh-165px)] lg:max-h-[calc(100dvh-210px)]">
        {/* Candlestick Chart Section */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 flex-wrap">
              {TF_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTf(opt.key)}
                  className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                    tf === opt.key
                      ? "bg-[#22C55E]/20 text-[#4ADE80] border border-[#22C55E]/40"
                      : "bg-[#020617] text-[#94A3B8] border border-[#1E293B] hover:text-[#F8FAFC]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-mono text-[#64748B] flex items-center gap-1 shrink-0">
              {loadingChart && <RefreshCw className="h-3 w-3 animate-spin" />}
              {candleSource === "STOCKBIT" ? "Feed Realtime" : "Feed Delayed"}
            </span>
          </div>

          <CandlestickChart
            candles={candles}
            entryPrice={analysis?.entryPrice}
            targetPrice={analysis?.targetPrice}
            stopLoss={analysis?.stopLoss}
            vwap={analysis?.technical.vwap}
            height={expanded ? 320 : 275}
          />
        </div>

        {/* Trade Plan Card */}
        {analysis && (
          <div className="rounded-lg border border-[#1E293B] bg-[#020617] p-3 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#CBD5E1]">
                Trading Plan ({analysis.style})
              </span>
              <span className="font-mono text-[11px] text-[#38BDF8] tabular-nums">
                R:R 1:{analysis.riskRewardRatio.toFixed(1)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
              <div className="rounded bg-[#0F172A] p-2 border border-[#1E293B]">
                <div className="text-[10px] font-sans text-[#64748B]">Entry</div>
                <div className="text-sm font-bold text-[#38BDF8]">
                  {fmtNum(analysis.entryPrice)}
                </div>
              </div>
              <div className="rounded bg-[#0F172A] p-2 border border-[#22C55E]/25">
                <div className="text-[10px] font-sans text-[#64748B]">
                  Target ({fmtPct(analysis.estimatedProfitPercent, 1)})
                </div>
                <div className="text-sm font-bold text-[#4ADE80]">
                  {fmtNum(analysis.targetPrice)}
                </div>
              </div>
              <div className="rounded bg-[#0F172A] p-2 border border-[#EF4444]/25">
                <div className="text-[10px] font-sans text-[#64748B]">Stop Loss</div>
                <div className="text-sm font-bold text-[#FCA5A5]">
                  {fmtNum(analysis.stopLoss)}
                </div>
              </div>
            </div>

            {/* Fitur #4: Kalkulator Position Sizing / Lot Cepat */}
            <div className="pt-2 border-t border-[#1E293B] space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[#CBD5E1] flex items-center gap-1.5">
                  <Calculator className="h-3.5 w-3.5 text-[#38BDF8]" />
                  Kalkulator Lot &amp; Risk
                </span>
                <span className="font-mono text-[#4ADE80] font-bold tabular-nums">
                  {calcLots} lot ({fmtCompactRp(calcPositionRp)})
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label className="flex items-center justify-between gap-1.5 rounded bg-[#0F172A] px-2 py-1 border border-[#1E293B]">
                  <span className="text-[#64748B]">Modal</span>
                  <input
                    type="number"
                    min={500000}
                    step={1000000}
                    value={riskCapital}
                    onChange={(e) =>
                      setRiskConfig(
                        Math.max(500_000, Number(e.target.value) || 10_000_000),
                        riskPct
                      )
                    }
                    className="w-24 bg-transparent text-right font-mono text-[#F8FAFC] focus:outline-none"
                  />
                </label>
                <label className="flex items-center justify-between gap-1.5 rounded bg-[#0F172A] px-2 py-1 border border-[#1E293B]">
                  <span className="text-[#64748B]">Risk %</span>
                  <input
                    type="number"
                    min={0.25}
                    max={5}
                    step={0.25}
                    value={riskPct}
                    onChange={(e) =>
                      setRiskConfig(
                        riskCapital,
                        Math.max(0.25, Math.min(5, Number(e.target.value) || 1))
                      )
                    }
                    className="w-14 bg-transparent text-right font-mono text-[#F8FAFC] focus:outline-none"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#94A3B8]">
                <span className="text-[#4ADE80]">
                  Est. Profit TP: +{fmtCompactRp(calcProfitRp)}
                </span>
                <span className="text-[#FCA5A5]">
                  Est. Risk SL: -{fmtCompactRp(calcLossRp)}
                </span>
              </div>
            </div>

            {/* Technical & Score Breakdown */}
            <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono tabular-nums text-[#94A3B8]">
              <div>
                Tech:{" "}
                <span className="text-[#F8FAFC] font-semibold">
                  {analysis.technical.totalScore}/30
                </span>
              </div>
              <div>
                VWAP:{" "}
                <span className="text-[#FCD34D]">
                  {analysis.technical.vwap > 0
                    ? fmtNum(analysis.technical.vwap)
                    : "-"}
                </span>
              </div>
              <div>
                MFI:{" "}
                <span className="text-[#F8FAFC]">
                  {analysis.technical.mfi.toFixed(0)}
                </span>
              </div>
            </div>

            {/* Warnings */}
            {analysis.warnings.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-[#1E293B]">
                {analysis.warnings.map((w, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-1.5 text-[11px] text-[#FCA5A5] leading-snug"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#EF4444]" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Reasons */}
            {analysis.reasons.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-[#1E293B]">
                {analysis.reasons.slice(0, 6).map((r, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-1.5 text-[11px] text-[#CBD5E1] leading-snug"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#22C55E]" />
                    <span>{r}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 10-Level Orderbook & Bandar Detector */}
        <OrderbookDepth
          book={book}
          orderFlow={effectiveOrderFlow}
          bandar={bandar}
          lastPrice={lastPrice}
        />

        {/* Fitur #5: Running Trade / Tape Reading Live (HAKA vs HAKI) */}
        <div className="rounded-lg border border-[#1E293B] bg-[#020617] overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1E293B] flex items-center justify-between text-xs">
            <span className="font-semibold text-[#CBD5E1] flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-[#F59E0B]" />
              Running Trade (HAKA vs HAKI)
            </span>
            {tape && (tape.prints.length > 0 || tape.totalHakaLot + tape.totalHakiLot > 0) ? (
              <span className="font-mono text-[10px] tabular-nums text-[#94A3B8]">
                {tape.prints.length > 0
                  ? `${tape.prints.length} transaksi terbaru`
                  : `Total sesi (${fmtNum(tape.hakaFrequency + tape.hakiFrequency)}x)`}
              </span>
            ) : (
              <span className="text-[10px] text-[#64748B]">Menunggu tape</span>
            )}
          </div>

          {!tape || (tape.prints.length === 0 && tape.totalHakaLot + tape.totalHakiLot === 0) ? (
            <div className="p-3.5 text-center text-xs text-[#64748B]">
              Tape reading realtime (HAKA vs HAKI) tampil saat feed realtime aktif dan pasar bertransaksi.
            </div>
          ) : (
            <div className="p-3 space-y-2.5">
              <div className="space-y-1">
                <div className="flex justify-between gap-2 text-[11px] font-mono tabular-nums">
                  <span className="text-[#4ADE80] font-semibold">
                    HAKA {tape.hakaRatioPct}% ({fmtNum(tape.totalHakaLot)} lot
                    {tape.buyValueRaw > 0 ? ` · ${fmtCompactRp(tape.buyValueRaw)}` : ` · ${tape.hakaFrequency}x`})
                  </span>
                  <span className="text-[#FCA5A5] font-semibold text-right">
                    HAKI {100 - tape.hakaRatioPct}% ({fmtNum(tape.totalHakiLot)} lot
                    {tape.sellValueRaw > 0 ? ` · ${fmtCompactRp(tape.sellValueRaw)}` : ` · ${tape.hakiFrequency}x`})
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#EF4444]/35 overflow-hidden flex">
                  <div
                    className="h-full bg-[#22C55E] transition-all"
                    style={{
                      width: `${Math.max(4, Math.min(96, tape.hakaRatioPct))}%`,
                    }}
                  />
                </div>
              </div>

              <div className="max-h-44 overflow-y-auto overscroll-contain divide-y divide-[#1E293B]/60 font-mono text-[11px] tabular-nums">
                {tape.prints.slice(0, 20).map((p) => (
                  <div
                    key={p.id}
                    className="py-1 flex items-center justify-between gap-2"
                  >
                    <span className="text-[#64748B]">{p.time}</span>
                    <span className="font-semibold text-[#F8FAFC]">
                      {fmtNum(p.price)}
                    </span>
                    <span className="text-[#CBD5E1]">{fmtNum(p.lot)} lot</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        p.action === "HAKA"
                          ? "bg-[#22C55E]/20 text-[#4ADE80]"
                          : p.action === "HAKI"
                            ? "bg-[#EF4444]/20 text-[#FCA5A5]"
                            : "bg-[#1E293B] text-[#94A3B8]"
                      }`}
                    >
                      {p.action}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
