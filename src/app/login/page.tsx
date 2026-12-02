"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, KeyRound, Activity, AlertCircle, ArrowRight } from "lucide-react";
import { AuthRepository } from "@/lib/auth-repository";

export default function LoginPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const configured = AuthRepository.isConfigured();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await AuthRepository.redeemCode(code);
      if (res.ok) {
        router.replace("/");
      } else {
        setError(res.message);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#020617] text-[#F8FAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-[#1E293B] bg-[#0F172A] p-6 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-10 w-10 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/30 flex items-center justify-center text-[#22C55E]">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-[#F8FAFC]">
              Scalping AI Terminal
            </h1>
            <p className="text-xs text-[#94A3B8]">
              IDX Realtime Execution Desk · Aktivasi Lisensi
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="redeem-code"
              className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2"
            >
              Kode Redeem (SCLP-XXXX-XXXX)
            </label>
            <div className="relative">
              <KeyRound className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="redeem-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="SCLP-XXXX-XXXX"
                autoComplete="off"
                required
                className="w-full h-11 pl-10 pr-3 rounded-lg bg-[#020617] border border-[#334155] text-sm font-mono tracking-wider text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#22C55E] focus:ring-1 focus:ring-[#22C55E]"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#EF4444]" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !code.trim()}
            className="w-full h-11 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] disabled:opacity-50 text-[#020617] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {loading ? "Memverifikasi Lisensi..." : "Aktifkan Terminal"}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {!configured && (
          <div className="mt-5 rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3 text-xs text-[#FDE68A] space-y-2">
            <p className="font-medium">Mode Preview Lokal</p>
            <p className="text-[#FDE68A]/80">
              Variabel Firebase (`NEXT_PUBLIC_FIREBASE_*`) belum diisi. Anda dapat langsung membuka terminal untuk pengujian lokal.
            </p>
            <button
              type="button"
              onClick={() => router.replace("/")}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F59E0B] hover:underline cursor-pointer"
            >
              Masuk ke Terminal Preview
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-[#1E293B] flex items-center gap-2 text-[11px] text-[#64748B]">
          <ShieldCheck className="h-4 w-4 text-[#22C55E] shrink-0" />
          <span>
            1 kode terikat ke 1 browser device ID · Mendukung kode berbatas waktu &amp; Lifetime.
          </span>
        </div>
      </div>
    </main>
  );
}
