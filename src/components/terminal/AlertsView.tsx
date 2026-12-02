"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellRing,
  CheckCircle2,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { PriceFraction } from "@/core/engine/price-fraction";
import type { PriceAlertDirection } from "@/lib/alerts";
import { fmtNum, fmtPct, fmtRp } from "@/lib/format";
import { playAlertTone } from "@/lib/alerts";
import type { LiveQuote } from "@/hooks/use-alert-engine";
import { useTerminalStore } from "@/store/terminal-store";

interface AlertsViewProps {
  quotes: Record<string, LiveQuote>;
  onSelectTicker: (ticker: string) => void;
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
  icon,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors cursor-pointer active:scale-[0.99] ${
        checked
          ? "border-[#22C55E]/40 bg-[#22C55E]/10"
          : "border-[#1E293B] bg-[#020617] hover:bg-[#0F172A]"
      }`}
    >
      <span
        className={`mt-0.5 shrink-0 ${checked ? "text-[#4ADE80]" : "text-[#64748B]"}`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-[#F8FAFC]">{label}</span>
        <span className="block text-[11px] text-[#94A3B8] leading-snug mt-0.5">
          {hint}
        </span>
      </span>
      <span
        className={`mt-0.5 shrink-0 h-5 w-9 rounded-full p-0.5 transition-colors ${
          checked ? "bg-[#22C55E]" : "bg-[#334155]"
        }`}
      >
        <span
          className={`block h-4 w-4 rounded-full bg-white transition-transform ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </span>
    </button>
  );
}

export function AlertsView({ quotes, onSelectTicker }: AlertsViewProps) {
  const {
    alerts,
    addAlert,
    removeAlert,
    clearTriggeredAlerts,
    alertSound,
    alertNotify,
    signalAlert,
    setAlertPrefs,
  } = useTerminalStore();

  const [ticker, setTicker] = useState("");
  const [direction, setDirection] = useState<PriceAlertDirection>("ABOVE");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">(
    "default"
  );

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifPerm("unsupported");
    } else {
      setNotifPerm(Notification.permission);
    }
  }, []);

  const active = alerts.filter((a) => a.triggeredAt === null);
  const done = alerts.filter((a) => a.triggeredAt !== null);

  function handleAdd(e: FormEvent) {
    e.preventDefault();
    const raw = Number(price);
    if (!ticker.trim() || !(raw > 0)) return;
    const snapped = PriceFraction.roundToValidTick(Math.round(raw));
    addAlert({ ticker, direction, price: snapped, note });
    setTicker("");
    setPrice("");
    setNote("");
  }

  async function enableNotifications(v: boolean) {
    setAlertPrefs({ notify: v });
    if (v && typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        const p = await Notification.requestPermission();
        setNotifPerm(p);
      } else {
        setNotifPerm(Notification.permission);
      }
    }
  }

  return (
    <div className="space-y-3.5">
      <div>
        <h2 className="text-sm font-bold text-[#F8FAFC] flex items-center gap-2">
          <BellRing className="h-4 w-4 text-[#F59E0B]" />
          Alert Harga &amp; Sinyal
        </h2>
        <p className="text-[11px] text-[#64748B] mt-0.5">
          Dicek tiap 10 detik selama tab ini terbuka. Alert sekali pakai: setelah terpicu tidak berulang.
        </p>
      </div>

      {/* Preferensi */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        <Toggle
          checked={alertSound}
          onChange={(v) => setAlertPrefs({ sound: v })}
          label="Bunyi alert"
          hint="Nada ding saat alert terpicu."
          icon={alertSound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        />
        <Toggle
          checked={alertNotify}
          onChange={enableNotifications}
          label="Notifikasi browser"
          hint={
            notifPerm === "unsupported"
              ? "Browser ini tidak mendukung notifikasi."
              : notifPerm === "denied"
                ? "Diblokir di pengaturan browser. Izinkan manual lewat ikon gembok."
                : "Pop-up sistem walau tab di latar belakang."
          }
          icon={<Bell className="h-4 w-4" />}
        />
        <Toggle
          checked={signalAlert}
          onChange={(v) => setAlertPrefs({ signal: v })}
          label="Alert sinyal BUY"
          hint="Beri tahu saat saham di Manual/Movers baru berubah jadi BUY atau STRONG BUY."
          icon={<Zap className="h-4 w-4" />}
        />
      </div>

      <button
        type="button"
        onClick={() => playAlertTone("price")}
        className="text-[11px] font-semibold text-[#38BDF8] hover:underline cursor-pointer"
      >
        Tes bunyi alert
      </button>

      {/* Form tambah */}
      <form
        onSubmit={handleAdd}
        className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3.5 space-y-3"
      >
        <div className="text-xs font-bold uppercase tracking-wider text-[#CBD5E1]">
          Buat Alert Harga Baru
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
            placeholder="Kode (BBCA)"
            maxLength={6}
            required
            autoCapitalize="characters"
            autoCorrect="off"
            className="sm:col-span-3 h-10 px-3 rounded-lg bg-[#020617] border border-[#334155] text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#F59E0B]"
          />
          <div className="sm:col-span-4 flex rounded-lg bg-[#020617] p-1 border border-[#334155]">
            {(["ABOVE", "BELOW"] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirection(d)}
                className={`flex-1 rounded-md text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  direction === d
                    ? d === "ABOVE"
                      ? "bg-[#22C55E]/25 text-[#4ADE80]"
                      : "bg-[#EF4444]/25 text-[#FCA5A5]"
                    : "text-[#64748B]"
                }`}
              >
                {d === "ABOVE" ? (
                  <ArrowUp className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDown className="h-3.5 w-3.5" />
                )}
                {d === "ABOVE" ? "Naik ≥" : "Turun ≤"}
              </button>
            ))}
          </div>
          <input
            type="number"
            inputMode="numeric"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="Harga target"
            required
            min={1}
            className="col-span-1 sm:col-span-3 h-10 px-3 rounded-lg bg-[#020617] border border-[#334155] text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#F59E0B]"
          />
          <button
            type="submit"
            className="col-span-1 sm:col-span-2 h-10 rounded-lg bg-[#F59E0B] hover:bg-[#D97706] active:scale-95 text-[#020617] text-xs font-bold cursor-pointer transition-all"
          >
            Pasang
          </button>
        </div>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Catatan (opsional, mis. area breakout)"
          maxLength={80}
          className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#F59E0B]"
        />
      </form>

      {/* Alert aktif */}
      <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#1E293B] bg-[#0B1224] text-xs font-bold text-[#CBD5E1] flex items-center justify-between">
          <span>Alert Aktif ({active.length}/30)</span>
        </div>
        {active.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Belum ada alert aktif. Buat di atas, atau pasang cepat dari panel detail emiten.
          </div>
        ) : (
          <div className="divide-y divide-[#1E293B]">
            {active.map((a) => {
              const q = quotes[a.ticker];
              const distPct = q ? ((a.price - q.price) / q.price) * 100 : null;
              return (
                <div
                  key={a.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onSelectTicker(a.ticker)}
                    className="min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[#F8FAFC]">
                        {a.ticker}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono inline-flex items-center gap-0.5 ${
                          a.direction === "ABOVE"
                            ? "bg-[#22C55E]/20 text-[#4ADE80]"
                            : "bg-[#EF4444]/20 text-[#FCA5A5]"
                        }`}
                      >
                        {a.direction === "ABOVE" ? (
                          <ArrowUp className="h-3 w-3" />
                        ) : (
                          <ArrowDown className="h-3 w-3" />
                        )}
                        {fmtNum(a.price)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5 truncate">
                      {a.note || "Tanpa catatan"}
                    </div>
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right font-mono tabular-nums">
                      {q ? (
                        <>
                          <div className="text-xs font-semibold text-[#F8FAFC] flex items-center justify-end gap-1">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                q.source === "LIVE" ? "bg-[#22C55E]" : "bg-[#F59E0B]"
                              }`}
                            />
                            {fmtRp(q.price)}
                          </div>
                          <div className="text-[10px] text-[#64748B]">
                            {distPct !== null && `${fmtPct(distPct, 1)} ke target`}
                          </div>
                        </>
                      ) : (
                        <div className="text-[10px] text-[#64748B]">menunggu harga…</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAlert(a.id)}
                      aria-label={`Hapus alert ${a.ticker}`}
                      className="h-9 w-9 rounded-lg text-[#64748B] hover:text-[#FCA5A5] hover:bg-[#EF4444]/15 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Riwayat terpicu */}
      {done.length > 0 && (
        <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#1E293B] bg-[#0B1224] flex items-center justify-between text-xs">
            <span className="font-bold text-[#CBD5E1]">
              Sudah Terpicu ({done.length})
            </span>
            <button
              type="button"
              onClick={clearTriggeredAlerts}
              className="text-[11px] font-semibold text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
            >
              Bersihkan
            </button>
          </div>
          <div className="divide-y divide-[#1E293B]">
            {done.map((a) => (
              <div
                key={a.id}
                className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="h-4 w-4 text-[#22C55E] shrink-0" />
                  <span className="font-mono font-bold text-[#F8FAFC]">{a.ticker}</span>
                  <span className="text-[#94A3B8] truncate">
                    {a.direction === "ABOVE" ? "≥" : "≤"} {fmtNum(a.price)}
                  </span>
                </span>
                <span className="font-mono tabular-nums text-[#CBD5E1] shrink-0">
                  {a.triggeredPrice ? fmtRp(a.triggeredPrice) : "-"} ·{" "}
                  {a.triggeredAt
                    ? new Date(a.triggeredAt).toLocaleTimeString("id-ID", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Asia/Jakarta",
                      })
                    : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
