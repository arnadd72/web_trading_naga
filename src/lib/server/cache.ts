/**
 * Utilitas server-side: TTL cache + in-flight deduplication + validasi ticker anti-SSRF.
 */

export function sanitizeTicker(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw
    .trim()
    .toUpperCase()
    .replace(/\.JK$/i, "");
  if (!/^[A-Z0-9]{3,6}$/.test(clean)) return null;
  return clean;
}

export function sanitizeTickerList(raw: string | null | undefined, max = 20): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const t = sanitizeTicker(part);
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
      if (out.length >= max) break;
    }
  }
  return out;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();

  constructor(private readonly maxEntries = 500) {}

  get(key: string, now = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, now = Date.now()): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  deletePrefix(prefix: string): void {
    for (const k of this.store.keys()) {
      if (k.startsWith(prefix)) this.store.delete(k);
    }
  }

  clear(): void {
    this.store.clear();
  }

  async getOrLoad(
    key: string,
    ttlMs: number,
    loader: () => Promise<T>,
    opts?: { force?: boolean; shouldCache?: (val: T) => boolean }
  ): Promise<T> {
    if (!opts?.force) {
      const hit = this.get(key);
      if (hit !== undefined) return hit;
    }

    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const promise = loader()
      .then((val) => {
        if (!opts?.shouldCache || opts.shouldCache(val)) {
          this.set(key, val, ttlMs);
        }
        return val;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }
}

export function formatCurrencyShort(amount: number): string {
  const absVal = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (absVal >= 1_000_000_000_000) {
    return `${sign}Rp ${(absVal / 1_000_000_000_000).toFixed(1)} T`;
  }
  if (absVal >= 1_000_000_000) {
    return `${sign}Rp ${(absVal / 1_000_000_000).toFixed(1)} M`;
  }
  if (absVal >= 1_000_000) {
    return `${sign}Rp ${(absVal / 1_000_000).toFixed(1)} Jt`;
  }
  if (absVal > 0) {
    return `${sign}Rp ${Math.trunc(absVal)}`;
  }
  return "Rp 0";
}
