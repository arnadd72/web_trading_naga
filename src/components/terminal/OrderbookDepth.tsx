"use client";

import type { BandarDetectorStat, OrderFlowResult } from "@/core/models/analysis";
import type { LiveBook } from "@/core/models/orderbook";
import { fmtCompactRp, fmtNum, fmtRp } from "@/lib/format";
import { Layers, ShieldAlert, TrendingUp } from "lucide-react";

interface OrderbookDepthProps {
  book: LiveBook | null;
  orderFlow: OrderFlowResult | null;
  bandar: BandarDetectorStat | null;
  lastPrice: number;
}

export function OrderbookDepth({
  book,
  orderFlow,
  bandar,
  lastPrice,
}: OrderbookDepthProps) {
  const bids = book?.bids.slice(0, 10) ?? [];
  const offers = book?.offers.slice(0, 10) ?? [];
  const maxLot = Math.max(
    1,
    ...bids.map((b) => b.lots),
    ...offers.map((o) => o.lots)
  );
  const rows = Math.max(bids.length, offers.length);

  return (
    <div className="space-y-3">
      {/* OrderFlow Telemetry Strip */}
      {orderFlow && (
        <div className="rounded-lg border border-[#1E293B] bg-[#020617] p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#CBD5E1] flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-[#38BDF8]" />
              Order Flow ({orderFlow.totalScore}/50)
            </span>
            <span className="font-mono text-[11px] text-[#94A3B8]">
              {orderFlow.pressureLabel || "Seimbang"}
            </span>
          </div>

          {/* Bid/Offer Imbalance Bar */}
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-mono tabular-nums">
              <span className="text-[#4ADE80]">
                Bid {Math.round(orderFlow.imbalanceRatio * 100)}%
              </span>
              <span className="text-[#94A3B8]">
                Spread {orderFlow.spreadTicks} tick
              </span>
              <span className="text-[#FCA5A5]">
                Offer {Math.round((1 - orderFlow.imbalanceRatio) * 100)}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#EF4444]/35 overflow-hidden flex">
              <div
                className="h-full bg-[#22C55E] transition-all"
                style={{
                  width: `${Math.max(5, Math.min(95, orderFlow.imbalanceRatio * 100))}%`,
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono tabular-nums">
            <div className="rounded bg-[#0F172A] px-2 py-1.5 border border-[#1E293B]">
              <div className="text-[#64748B] font-sans text-[10px]">
                Beli Agresif
              </div>
              <div className="text-[#4ADE80] font-semibold">
                {fmtCompactRp(orderFlow.aggressiveBuyValue)}
              </div>
            </div>
            <div className="rounded bg-[#0F172A] px-2 py-1.5 border border-[#1E293B]">
              <div className="text-[#64748B] font-sans text-[10px]">
                Jual Agresif
              </div>
              <div className="text-[#FCA5A5] font-semibold">
                {fmtCompactRp(orderFlow.aggressiveSellValue)}
              </div>
            </div>
          </div>

          {/* Microstructure flags */}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {orderFlow.hasAccumulation && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/30">
                Akumulasi
              </span>
            )}
            {orderFlow.hasAbsorption && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30">
                Absorpsi
              </span>
            )}
            {orderFlow.hasIceberg && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#38BDF8]/15 text-[#7DD3FC] border border-[#38BDF8]/30">
                Iceberg
              </span>
            )}
            {orderFlow.hasFakeWall && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#EF4444]/15 text-[#FCA5A5] border border-[#EF4444]/30">
                Fake Wall
              </span>
            )}
            {orderFlow.hasOfferSpoof && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/30">
                Offer Spoof
              </span>
            )}
          </div>
        </div>
      )}

      {/* 10-Level Orderbook Depth */}
      <div className="rounded-lg border border-[#1E293B] bg-[#020617] overflow-hidden">
        <div className="px-3 py-2 border-b border-[#1E293B] flex items-center justify-between text-xs">
          <span className="font-semibold text-[#CBD5E1] flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-[#22C55E]" />
            Orderbook Depth (10 Level)
          </span>
          {book ? (
            <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums text-[#94A3B8]">
              {book.ara > 0 && <span className="text-[#4ADE80]">ARA {fmtNum(book.ara)}</span>}
              {book.arb > 0 && <span className="text-[#FCA5A5]">ARB {fmtNum(book.arb)}</span>}
              {book.iep > 0 && <span className="text-[#FCD34D]">IEP {fmtNum(book.iep)}</span>}
            </div>
          ) : (
            <span className="text-[10px] text-[#F59E0B]">Token Live Diperlukan</span>
          )}
        </div>

        {rows === 0 ? (
          <div className="p-4 text-center text-xs text-[#64748B]">
            Antrean bid/offer 10 level realtime aktif saat feed realtime tersambung di Pengaturan.
          </div>
        ) : (
          <div className="p-2">
            <div className="grid grid-cols-4 text-[10px] uppercase tracking-wider text-[#64748B] px-1 pb-1 font-mono">
              <span>Bid Lot</span>
              <span className="text-right pr-2">Bid</span>
              <span className="pl-2">Offer</span>
              <span className="text-right">Offer Lot</span>
            </div>
            <div className="space-y-0.5 font-mono text-[11px] tabular-nums">
              {Array.from({ length: rows }).map((_, i) => {
                const b = bids[i];
                const o = offers[i];
                const bPct = b ? Math.max(4, (b.lots / maxLot) * 100) : 0;
                const oPct = o ? Math.max(4, (o.lots / maxLot) * 100) : 0;
                return (
                  <div
                    key={i}
                    className="grid grid-cols-2 gap-1 h-6 items-center"
                  >
                    {/* Bid side */}
                    <div className="relative h-full rounded-sm overflow-hidden flex items-center justify-between px-1.5 bg-[#0F172A]/60">
                      <div
                        className="absolute right-0 top-0 bottom-0 bg-[#22C55E]/20"
                        style={{ width: `${bPct}%` }}
                      />
                      <span className="relative z-10 text-[#94A3B8]">
                        {b ? fmtNum(b.lots) : "-"}
                      </span>
                      <span className="relative z-10 font-semibold text-[#4ADE80]">
                        {b ? fmtNum(b.price) : "-"}
                      </span>
                    </div>
                    {/* Offer side */}
                    <div className="relative h-full rounded-sm overflow-hidden flex items-center justify-between px-1.5 bg-[#0F172A]/60">
                      <div
                        className="absolute left-0 top-0 bottom-0 bg-[#EF4444]/20"
                        style={{ width: `${oPct}%` }}
                      />
                      <span className="relative z-10 font-semibold text-[#FCA5A5]">
                        {o ? fmtNum(o.price) : "-"}
                      </span>
                      <span className="relative z-10 text-[#94A3B8]">
                        {o ? fmtNum(o.lots) : "-"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bandar Detector Panel */}
      <div className="rounded-lg border border-[#1E293B] bg-[#020617] p-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#CBD5E1] flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5 text-[#F59E0B]" />
            Bandar Detector
          </span>
          {bandar && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold font-mono ${
                bandar.accdistStatus.toLowerCase().includes("acc")
                  ? "bg-[#22C55E]/15 text-[#4ADE80]"
                  : bandar.accdistStatus.toLowerCase().includes("dist")
                    ? "bg-[#EF4444]/15 text-[#FCA5A5]"
                    : "bg-[#334155] text-[#CBD5E1]"
              }`}
            >
              {bandar.accdistStatus}
            </span>
          )}
        </div>

        {!bandar ? (
          <p className="text-xs text-[#64748B]">
            Data broker summary &amp; avg modal bandar tersedia otomatis saat feed realtime aktif.
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="font-semibold text-[#F8FAFC]">
              {bandar.bandarProfileLabel}
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
              <div className="rounded bg-[#0F172A] px-2.5 py-1.5 border border-[#1E293B]">
                <div className="text-[10px] font-sans text-[#64748B]">
                  Avg Modal Bandar
                </div>
                <div className="text-[#F8FAFC] font-semibold">
                  {bandar.averagePrice > 0 ? fmtRp(bandar.averagePrice) : "-"}
                </div>
              </div>
              <div className="rounded bg-[#0F172A] px-2.5 py-1.5 border border-[#1E293B]">
                <div className="text-[10px] font-sans text-[#64748B]">
                  Selisih vs Harga
                </div>
                <div
                  className={`font-semibold ${
                    bandar.averagePrice > 0 && lastPrice >= bandar.averagePrice
                      ? "text-[#4ADE80]"
                      : "text-[#FCA5A5]"
                  }`}
                >
                  {bandar.averagePrice > 0
                    ? `${(((lastPrice - bandar.averagePrice) / bandar.averagePrice) * 100).toFixed(1)}%`
                    : "-"}
                </div>
              </div>
            </div>
            {bandar.foreignFlow && (
              <div className="text-[11px] text-[#38BDF8] font-mono">
                {bandar.foreignFlow}
              </div>
            )}
            {bandar.topConcentration && (
              <div className="text-[11px] text-[#94A3B8] font-mono">
                {bandar.topConcentration}
              </div>
            )}
            {bandar.retailVsBandarSummary && (
              <div className="text-[11px] text-[#CBD5E1] leading-relaxed">
                {bandar.retailVsBandarSummary}
              </div>
            )}
            {bandar.topBrokers && (
              <div className="text-[11px] text-[#94A3B8] leading-relaxed border-t border-[#1E293B] pt-1.5">
                {bandar.topBrokers}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
