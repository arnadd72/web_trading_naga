"use client";

import { useEffect, useState } from "react";
import { X, Radio, Sparkles, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";
import { useTerminalStore } from "@/store/terminal-store";
import { apiHeaders, fmtRp } from "@/lib/format";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onTokenChanged: () => void;
}

interface ProbeResult {
  live: boolean;
  source: string;
  expiresInMinutes: number | null;
  probe: {
    ticker: string;
    candleSource: string;
    candleCount: number;
    lastClose: number;
    diag: string;
    orderbookLive: boolean;
    lastPrice: number;
  } | null;
}

export function SettingsModal({ open, onClose, onTokenChanged }: SettingsModalProps) {
  const {
    stockbitToken,
    setStockbitToken,
    aiBaseUrl,
    aiApiKey,
    aiModel,
    setAiConfig,
  } = useTerminalStore();

  const [tokenDraft, setTokenDraft] = useState(stockbitToken);
  const [baseUrlDraft, setBaseUrlDraft] = useState(aiBaseUrl);
  const [apiKeyDraft, setApiKeyDraft] = useState(aiApiKey);
  const [modelDraft, setModelDraft] = useState(aiModel);
  const [testing, setTesting] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    if (open) {
      setTokenDraft(stockbitToken);
      setBaseUrlDraft(aiBaseUrl);
      setApiKeyDraft(aiApiKey);
      setModelDraft(aiModel);
    }
  }, [open, stockbitToken, aiBaseUrl, aiApiKey, aiModel]);

  if (!open) return null;

  function handleSave() {
    setStockbitToken(tokenDraft.trim());
    setAiConfig(baseUrlDraft.trim(), apiKeyDraft.trim(), modelDraft.trim());
    setSavedMsg(true);
    onTokenChanged();
    setTimeout(() => setSavedMsg(false), 2000);
  }

  async function handleProbeBbca() {
    setTesting(true);
    setProbeResult(null);
    try {
      const res = await fetch("/api/stockbit/status?test=BBCA", {
        headers: apiHeaders(tokenDraft),
      });
      if (res.ok) {
        setProbeResult((await res.json()) as ProbeResult);
      }
    } finally {
      setTesting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Feed Realtime & AI"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#1E293B] bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E293B] flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#F8FAFC] flex items-center gap-2">
            <Radio className="h-4 w-4 text-[#22C55E]" />
            Pengaturan Feed &amp; AI
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="h-8 w-8 rounded-lg hover:bg-[#1E293B] flex items-center justify-center text-[#94A3B8] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Realtime 0-delay token */}
          <div className="space-y-2">
            <label
              htmlFor="sb-token"
              className="block text-xs font-semibold text-[#CBD5E1]"
            >
              Token Feed Realtime (Opsional — Override Browser)
            </label>
            <textarea
              id="sb-token"
              rows={3}
              value={tokenDraft}
              onChange={(e) => setTokenDraft(e.target.value)}
              placeholder="Tempel token feed realtime pribadi di sini, atau kosongkan untuk memakai feed server..."
              className="w-full rounded-lg bg-[#020617] border border-[#334155] p-2.5 text-xs font-mono text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#22C55E]"
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-[#64748B]">
                Disimpan lokal di browser Anda. Prioritas: Browser &rarr; Server Firestore/Env &rarr; Fallback Delay.
              </p>
              <button
                type="button"
                onClick={handleProbeBbca}
                disabled={testing}
                className="shrink-0 h-8 px-3 rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 hover:bg-[#22C55E]/20 text-[#4ADE80] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testing ? "animate-spin" : ""}`} />
                Tes Candle BBCA
              </button>
            </div>

            {probeResult && (
              <div
                className={`rounded-lg p-3 text-xs font-mono border space-y-1 ${
                  probeResult.probe?.candleSource === "STOCKBIT"
                    ? "bg-[#22C55E]/10 border-[#22C55E]/35 text-[#86EFAC]"
                    : "bg-[#F59E0B]/10 border-[#F59E0B]/35 text-[#FDE68A]"
                }`}
              >
                <div className="flex items-center gap-1.5 font-sans font-semibold">
                  {probeResult.probe?.candleSource === "STOCKBIT" ? (
                    <CheckCircle2 className="h-4 w-4 text-[#22C55E]" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-[#F59E0B]" />
                  )}
                  <span>
                    Sumber Token: {probeResult.source} ·{" "}
                    {probeResult.live ? "VALID" : "NONAKTIF/EXPIRED"}
                    {probeResult.expiresInMinutes !== null
                      ? ` (sisa ${probeResult.expiresInMinutes} mnt)`
                      : ""}
                  </span>
                </div>
                {probeResult.probe && (
                  <div className="text-[11px] opacity-90">
                    BBCA: {probeResult.probe.candleSource === "STOCKBIT" ? "LIVE" : "DELAY"} ({probeResult.probe.candleCount} bar) ·
                    Orderbook: {probeResult.probe.orderbookLive ? "LIVE" : "OFF"} ·
                    Last: {fmtRp(probeResult.probe.lastPrice)}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* AI Config */}
          <div className="space-y-3 pt-4 border-t border-[#1E293B]">
            <div className="text-xs font-bold text-[#F8FAFC] flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" />
              Konfigurasi AI Scalper / Swing / Dokter Portfolio
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Base URL (OpenAI Compatible)
                </label>
                <input
                  type="text"
                  value={baseUrlDraft}
                  onChange={(e) => setBaseUrlDraft(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  API Key (TokenHarbor / Groq — opsional jika sudah di-env Vercel)
                </label>
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="thk_live_... atau gsk_..."
                  className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Model Utama
                </label>
                <input
                  type="text"
                  value={modelDraft}
                  onChange={(e) => setModelDraft(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#020617] border border-[#334155] text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#1E293B] bg-[#0B1224] flex items-center justify-between">
          <span className="text-xs text-[#4ADE80]">
            {savedMsg ? "Pengaturan disimpan." : ""}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-[#334155] text-xs font-semibold text-[#CBD5E1] hover:bg-[#1E293B] cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-9 px-4 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#020617] text-xs font-bold cursor-pointer"
            >
              Simpan Pengaturan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
