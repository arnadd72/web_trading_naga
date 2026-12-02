import type { StockAnalysis } from "@/core/models/analysis";
import type { BsjpStage } from "@/core/engine/market-session";

/**
 * Port 1:1 orkestrasi BSJP dari `OrderBookRepository.kt`:
 * - Maksimal 3 kandidat terkuat (`BSJP_CANDIDATE_COUNT = 3`)
 * - Fallback ke Top 3 scalping sore (`BSJP_FALLBACK`: score >= 60, RR >= 1.2, != AVOID)
 * - Simpan `bsjpLastGood` harian WIB sebagai cadangan saat FINAL 15:50
 * - Kunci daftar FINAL mulai 15:50 WIB hingga 08:00 WIB hari berikutnya
 */

export const BSJP_CANDIDATE_COUNT = 3;
export const BSJP_LOCK_STORAGE_KEY = "scalping_bsjp_final_locked_v2";
export const BSJP_LAST_GOOD_STORAGE_KEY = "scalping_bsjp_last_good_v2";

const WIB_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

export interface BsjpLockedPayload {
  validUntil: number;
  lockedAt: number;
  wibDay: number;
  items: StockAnalysis[];
}

export interface BsjpLastGoodPayload {
  wibDay: number;
  savedAt: number;
  items: StockAnalysis[];
}

/** Indeks hari kalender WIB (identik `wibDayNow()` di OrderBookRepository.kt). */
export function wibDayIndex(nowMs = Date.now()): number {
  return Math.floor((nowMs + WIB_OFFSET_MS) / DAY_MS);
}

/**
 * Hitung timestamp 08:00 WIB berikutnya setelah `nowMs`.
 * - Jika sekarang >= 08:00 WIB -> 08:00 WIB besok.
 * - Jika sekarang < 08:00 WIB (mis. 06:30 pagi) -> 08:00 WIB hari ini.
 */
export function nextBsjpLockExpiryMs(nowMs = Date.now()): number {
  const shifted = new Date(nowMs + WIB_OFFSET_MS);
  const h = shifted.getUTCHours();
  const target = new Date(shifted.getTime());
  target.setUTCHours(8, 0, 0, 0);
  if (h >= 8) {
    target.setUTCDate(target.getUTCDate() + 1);
  }
  return target.getTime() - WIB_OFFSET_MS;
}

/**
 * Pilih Top 3 kandidat BSJP persis aturan `OrderBookRepository.refreshBSJPCandidates`:
 * 1. Jika ada kandidat BSJP murni -> ambil Top 3 berdasarkan skor.
 * 2. Jika kosong -> fallback ke Top 3 scalping sore (score >= 60, RR >= 1.2, != AVOID)
 *    dengan style `BSJP_FALLBACK` dan prefix alasan `🌙 Alternatif BSJP: Scalping Sore`.
 */
export function selectTopBsjpCandidates(
  pureBsjp: StockAnalysis[],
  allScalping: StockAnalysis[],
  limit = BSJP_CANDIDATE_COUNT
): { items: StockAnalysis[]; isFallback: boolean } {
  const sortedPure = [...pureBsjp]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  if (sortedPure.length > 0) {
    return { items: sortedPure, isFallback: false };
  }

  const seen = new Set<string>();
  const uniqueAll: StockAnalysis[] = [];
  for (const item of [...allScalping].sort((a, b) => b.score - a.score)) {
    if (seen.has(item.ticker)) continue;
    seen.add(item.ticker);
    uniqueAll.push(item);
  }

  const fallback = uniqueAll
    .filter(
      (it) =>
        it.score >= 60 &&
        it.riskRewardRatio >= 1.2 &&
        it.recommendation !== "AVOID"
    )
    .slice(0, limit)
    .map((it) => ({
      ...it,
      style: "BSJP_FALLBACK",
      reasons: it.reasons[0]?.startsWith("🌙 Alternatif BSJP")
        ? it.reasons
        : ["🌙 Alternatif BSJP: Scalping Sore", ...it.reasons],
    }));

  return { items: fallback, isFallback: fallback.length > 0 };
}

export function loadBsjpFinalLock(nowMs = Date.now()): BsjpLockedPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BSJP_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BsjpLockedPayload>;
    if (
      !parsed ||
      typeof parsed.validUntil !== "number" ||
      !Array.isArray(parsed.items) ||
      parsed.items.length === 0
    ) {
      return null;
    }
    if (nowMs >= parsed.validUntil) {
      window.localStorage.removeItem(BSJP_LOCK_STORAGE_KEY);
      return null;
    }
    return {
      validUntil: parsed.validUntil,
      lockedAt: typeof parsed.lockedAt === "number" ? parsed.lockedAt : nowMs,
      wibDay: typeof parsed.wibDay === "number" ? parsed.wibDay : wibDayIndex(nowMs),
      items: parsed.items,
    };
  } catch {
    return null;
  }
}

export function saveBsjpFinalLock(
  items: StockAnalysis[],
  nowMs = Date.now()
): BsjpLockedPayload | null {
  if (typeof window === "undefined" || items.length === 0) return null;
  const payload: BsjpLockedPayload = {
    validUntil: nextBsjpLockExpiryMs(nowMs),
    lockedAt: nowMs,
    wibDay: wibDayIndex(nowMs),
    items: items.slice(0, BSJP_CANDIDATE_COUNT),
  };
  try {
    window.localStorage.setItem(BSJP_LOCK_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
  return payload;
}

export function clearBsjpFinalLock(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(BSJP_LOCK_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function loadBsjpLastGood(nowMs = Date.now()): StockAnalysis[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BSJP_LAST_GOOD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BsjpLastGoodPayload>;
    if (
      !parsed ||
      parsed.wibDay !== wibDayIndex(nowMs) ||
      !Array.isArray(parsed.items) ||
      parsed.items.length === 0
    ) {
      return null;
    }
    return parsed.items;
  } catch {
    return null;
  }
}

export function saveBsjpLastGood(
  items: StockAnalysis[],
  nowMs = Date.now()
): void {
  if (typeof window === "undefined" || items.length === 0) return;
  const payload: BsjpLastGoodPayload = {
    wibDay: wibDayIndex(nowMs),
    savedAt: nowMs,
    items: items.slice(0, BSJP_CANDIDATE_COUNT),
  };
  try {
    window.localStorage.setItem(
      BSJP_LAST_GOOD_STORAGE_KEY,
      JSON.stringify(payload)
    );
  } catch {
    // ignore
  }
}

/**
 * Orkestrasi stage BSJP di sisi client (identik `OrderBookRepository.refreshTopPicks` &
 * `refreshBSJPCandidates`):
 * - `NONE`: bersihkan lock, tampilkan kandidat segar (untuk preview manual).
 * - `PROVISIONAL` (15:10–15:49): perbarui `lastGood`, jangan kunci dulu.
 * - `FINAL` (15:50–07:59): jika sudah ada lock valid -> pakai daftar terkunci (dengan
 *   IEP update dari server bila tersedia); jika belum -> kunci hasil baru atau `lastGood`.
 */
export function resolveBsjpDisplayList(params: {
  stage: BsjpStage;
  freshBsjp: StockAnalysis[];
  existingLock: BsjpLockedPayload | null;
  lastGoodToday: StockAnalysis[] | null;
  nowMs?: number;
}): {
  items: StockAnalysis[];
  isLocked: boolean;
  shouldPersistLock: boolean;
  shouldSaveLastGood: boolean;
  statusText: string;
} {
  const { stage, freshBsjp, existingLock, lastGoodToday } = params;

  if (stage === "NONE") {
    return {
      items: freshBsjp,
      isLocked: false,
      shouldPersistLock: false,
      shouldSaveLastGood: false,
      statusText:
        freshBsjp.length > 0
          ? `Preview BSJP • ${freshBsjp.length} kandidat (aktif 15:10 WIB)`
          : "Di luar jam BSJP (aktif mulai 15:10 WIB)",
    };
  }

  if (stage === "FINAL") {
    if (existingLock && existingLock.items.length > 0) {
      // Gabungkan update IEP terbaru dari server untuk ticker yang terkunci
      const freshByTicker = new Map(freshBsjp.map((x) => [x.ticker, x]));
      const merged = existingLock.items.map(
        (lockedItem) => freshByTicker.get(lockedItem.ticker) ?? lockedItem
      );
      return {
        items: merged,
        isLocked: true,
        shouldPersistLock: false,
        shouldSaveLastGood: false,
        statusText: `BSJP FINAL 15:50 • ${merged.length} kandidat dikunci s/d 08:00 WIB`,
      };
    }

    const toLock =
      freshBsjp.length > 0
        ? freshBsjp.slice(0, BSJP_CANDIDATE_COUNT)
        : lastGoodToday?.slice(0, BSJP_CANDIDATE_COUNT) ?? [];

    if (toLock.length > 0) {
      return {
        items: toLock,
        isLocked: true,
        shouldPersistLock: true,
        shouldSaveLastGood: freshBsjp.length > 0,
        statusText: `BSJP FINAL 15:50 • ${toLock.length} kandidat dikunci s/d 08:00 WIB`,
      };
    }

    return {
      items: [],
      isLocked: false,
      shouldPersistLock: false,
      shouldSaveLastGood: false,
      statusText: "BSJP FINAL 15:50 • belum ada kandidat memenuhi syarat",
    };
  }

  // PROVISIONAL (15:10 - 15:49 WIB)
  if (freshBsjp.length > 0) {
    return {
      items: freshBsjp.slice(0, BSJP_CANDIDATE_COUNT),
      isLocked: false,
      shouldPersistLock: false,
      shouldSaveLastGood: true,
      statusText: `BSJP sementara • ${Math.min(freshBsjp.length, BSJP_CANDIDATE_COUNT)} kandidat (final 15:50 WIB)`,
    };
  }

  return {
    items: lastGoodToday?.slice(0, BSJP_CANDIDATE_COUNT) ?? [],
    isLocked: false,
    shouldPersistLock: false,
    shouldSaveLastGood: false,
    statusText: lastGoodToday?.length
      ? `BSJP sementara • memakai ${lastGoodToday.length} kandidat terakhir (final 15:50 WIB)`
      : "BSJP sementara • belum ada kandidat lolos filter",
  };
}
