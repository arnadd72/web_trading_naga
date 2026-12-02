"use client";

import { Sparkles, X, RefreshCw, AlertCircle } from "lucide-react";

interface AiConsultModalProps {
  open: boolean;
  title: string;
  loading: boolean;
  content: string | null;
  model: string | null;
  error: string | null;
  onClose: () => void;
}

export function AiConsultModal({
  open,
  title,
  loading,
  content,
  model,
  error,
  onClose,
}: AiConsultModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-lg rounded-xl border border-[#1E293B] bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E293B] flex items-center justify-between bg-[#0B1224]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#38BDF8]" />
            <h3 className="text-sm font-bold text-[#F8FAFC]">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="h-8 w-8 rounded-lg hover:bg-[#1E293B] flex items-center justify-center text-[#94A3B8] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 min-h-[160px] max-h-[70vh] overflow-y-auto">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-8 gap-2.5 text-xs text-[#94A3B8]">
              <RefreshCw className="h-5 w-5 animate-spin text-[#38BDF8]" />
              <span>Menganalisis orderflow, bandar, dan struktur teknikal...</span>
            </div>
          ) : error ? (
            <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3.5 text-xs text-[#FCA5A5] flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#EF4444]" />
              <div>
                <p className="font-semibold">Konsultasi AI gagal</p>
                <p className="mt-1 opacity-90 whitespace-pre-wrap">{error}</p>
                <p className="mt-2 text-[#94A3B8]">
                  Pastikan API Key TokenHarbor/Groq telah diisi di Pengaturan Feed &amp; AI.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-sm text-[#E2E8F0] leading-relaxed whitespace-pre-wrap">
                {content}
              </div>
              {model && (
                <div className="pt-2 border-t border-[#1E293B] text-[10px] font-mono text-[#64748B]">
                  Model: {model} · Opini heuristik, bukan nasihat investasi.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
