import type { Recommendation } from "@/core/models/analysis";

export function fmtRp(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "Rp 0";
  const sign = value < 0 ? "-" : "";
  return `${sign}Rp ${Math.round(Math.abs(value))
    .toLocaleString("en-US")
    .replaceAll(",", ".")}`;
}

export function fmtNum(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return Math.round(value).toLocaleString("en-US").replaceAll(",", ".");
}

export function fmtCompactRp(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}Rp ${(abs / 1e12).toFixed(1)} T`;
  if (abs >= 1e9) return `${sign}Rp ${(abs / 1e9).toFixed(1)} M`;
  if (abs >= 1e6) return `${sign}Rp ${(abs / 1e6).toFixed(1)} Jt`;
  if (abs >= 1e3) return `${sign}Rp ${(abs / 1e3).toFixed(0)} Rb`;
  return `${sign}Rp ${Math.round(abs)}`;
}

export function fmtPct(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "0.00%";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}%`;
}

export function recBadgeClass(rec: Recommendation): string {
  switch (rec) {
    case "STRONG_BUY":
      return "bg-[#22C55E]/20 text-[#4ADE80] border border-[#22C55E]/40";
    case "BUY":
      return "bg-[#22C55E]/12 text-[#86EFAC] border border-[#22C55E]/30";
    case "WATCH":
      return "bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/35";
    case "AVOID":
      return "bg-[#EF4444]/15 text-[#FCA5A5] border border-[#EF4444]/35";
  }
}

export function recLabel(rec: Recommendation): string {
  switch (rec) {
    case "STRONG_BUY":
      return "STRONG BUY";
    case "BUY":
      return "BUY";
    case "WATCH":
      return "WATCH";
    case "AVOID":
      return "AVOID";
  }
}

export function scoreColorClass(score: number): string {
  if (score >= 80) return "text-[#4ADE80]";
  if (score >= 65) return "text-[#86EFAC]";
  if (score >= 50) return "text-[#FCD34D]";
  return "text-[#FCA5A5]";
}

export function apiHeaders(stockbitToken?: string): Record<string, string> {
  const h: Record<string, string> = {};
  const trimmed = stockbitToken?.trim();
  if (trimmed) h["x-stockbit-token"] = trimmed;
  return h;
}
