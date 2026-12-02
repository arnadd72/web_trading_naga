import type {
  IhsgSnapshot,
  ScreenerPresetKey,
  ScreenerStock,
  UniverseRow,
} from "@/core/models/screener";
import { TtlCache } from "@/lib/server/cache";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/data/repository/TradingViewScreenerRepository.kt`. */

const SCANNER_URL = "https://scanner.tradingview.com/indonesia/scan";

const COLUMNS = [
  "name",
  "description",
  "close",
  "change",
  "volume",
  "relative_volume_10d_calc",
  "RSI",
  "ATR",
  "Recommend.All",
  "sector",
  "Supertrend.Direction",
  "EMA9",
  "EMA21",
  "EMA20",
  "EMA50",
  "EMA200",
  "MACD.macd",
  "MACD.signal",
  "MoneyFlow",
  "high",
  "low",
  "VWAP",
];

const LIGHT_COLUMNS = [
  "name",
  "description",
  "close",
  "change",
  "volume",
  "relative_volume_10d_calc",
  "average_volume_30d_calc",
  "High.1M",
  "Low.1M",
  "Perf.1M",
  "Perf.3M",
  "Perf.6M",
  "Value.Traded",
  "sector",
  "high",
  "low",
  "open",
];

const presetCache = new TtlCache<ScreenerStock[]>(100);
const universeCache = new TtlCache<ScreenerStock[]>(5);
const lightCache = new TtlCache<UniverseRow[]>(20);
const ihsgCache = new TtlCache<IhsgSnapshot | null>(2);

interface TvFilter {
  left: string;
  operation: string;
  right: unknown;
}

function tvFilter(left: string, operation: string, right: unknown): TvFilter {
  return { left, operation, right };
}

function filtersForPreset(preset: ScreenerPresetKey): TvFilter[] {
  const list: TvFilter[] = [tvFilter("type", "equal", "stock")];
  switch (preset) {
    case "DAY_LIKUID":
      list.push(tvFilter("volume", "greater", 5_000_000));
      list.push(tvFilter("change", "in_range", [-3.0, 6.0]));
      break;
    case "DAY_MOMENTUM":
      list.push(tvFilter("change", "in_range", [1.0, 7.0]));
      list.push(tvFilter("relative_volume_10d_calc", "in_range", [2.0, 50.0]));
      list.push(tvFilter("volume", "greater", 3_000_000));
      break;
    case "DAY_REVERSAL":
      list.push(tvFilter("change", "less", -1.0));
      list.push(tvFilter("relative_volume_10d_calc", "greater", 1.5));
      list.push(tvFilter("volume", "greater", 2_000_000));
      break;
    case "DAY_SEMUA":
      list.push(tvFilter("volume", "greater", 1_000_000));
      break;
    case "SWING_TREN":
      list.push(tvFilter("Recommend.All", "greater", 0.2));
      list.push(tvFilter("RSI", "in_range", [45.0, 70.0]));
      list.push(tvFilter("volume", "greater", 500_000));
      break;
    case "SWING_PULLBACK":
      list.push(tvFilter("RSI", "in_range", [35.0, 50.0]));
      list.push(tvFilter("Recommend.All", "greater", 0.0));
      list.push(tvFilter("volume", "greater", 500_000));
      break;
    case "SWING_AKUMULASI":
      list.push(tvFilter("MoneyFlow", "greater", 60.0));
      list.push(tvFilter("RSI", "in_range", [40.0, 65.0]));
      list.push(tvFilter("volume", "greater", 500_000));
      break;
    case "SWING_SEMUA":
      list.push(tvFilter("volume", "greater", 500_000));
      break;
  }
  return list;
}

async function postScanner(body: Record<string, unknown>): Promise<unknown | null> {
  try {
    const res = await fetch(SCANNER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://www.tradingview.com",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function parseScreenerStocks(json: unknown): ScreenerStock[] {
  const root = json as { data?: Array<{ s?: string; d?: unknown[] }> } | null;
  const rows = root?.data;
  if (!Array.isArray(rows)) return [];
  const out: ScreenerStock[] = [];

  for (const row of rows) {
    const v = row?.d;
    if (!Array.isArray(v)) continue;
    const ticker = String(row.s ?? "")
      .split(":")
      .pop()
      ?.trim()
      .toUpperCase();
    if (!ticker) continue;

    const num = (i: number) =>
      i < v.length && typeof v[i] === "number" ? (v[i] as number) : 0;
    const txt = (i: number) =>
      i < v.length && v[i] != null ? String(v[i]) : "";

    out.push({
      ticker,
      name: txt(0),
      companyName: txt(1),
      close: num(2),
      changePercent: num(3),
      volume: Math.trunc(num(4)),
      relativeVolume: num(5),
      rsi: num(6),
      atr: num(7),
      recommendAll: num(8),
      sector: txt(9),
      supertrendDir: num(10),
      ema9: num(11),
      ema21: num(12),
      ema20: num(13),
      ema50: num(14),
      ema200: num(15),
      macdMacd: num(16),
      macdSignal: num(17),
      moneyFlow: num(18),
      high: num(19),
      low: num(20),
      vwap: num(21),
    });
  }
  return out;
}

function parseUniverseRows(json: unknown): UniverseRow[] {
  const root = json as { data?: Array<{ s?: string; d?: unknown[] }> } | null;
  const rows = root?.data;
  if (!Array.isArray(rows)) return [];
  const out: UniverseRow[] = [];

  for (const row of rows) {
    const v = row?.d;
    if (!Array.isArray(v)) continue;
    const ticker = String(row.s ?? "")
      .split(":")
      .pop()
      ?.trim()
      .toUpperCase();
    if (!ticker) continue;

    const num = (i: number) =>
      i < v.length && typeof v[i] === "number" ? (v[i] as number) : 0;
    const txt = (i: number) =>
      i < v.length && v[i] != null ? String(v[i]) : "";

    out.push({
      ticker,
      companyName: txt(1),
      close: num(2),
      changePercent: num(3),
      volume: Math.trunc(num(4)),
      relativeVolume: num(5),
      avgVolume30: num(6),
      high1M: num(7),
      low1M: num(8),
      perf1M: num(9),
      perf3M: num(10),
      perf6M: num(11),
      valueTraded: num(12),
      sector: txt(13),
      high: num(14),
      low: num(15),
      open: num(16),
    });
  }
  return out;
}

export async function fetchScreenerPreset(
  preset: ScreenerPresetKey,
  limit = 60,
  force = false
): Promise<ScreenerStock[]> {
  return presetCache.getOrLoad(
    `${preset}|${limit}`,
    3 * 60_000,
    async () => {
      const json = await postScanner({
        columns: COLUMNS,
        range: [0, limit],
        filter: filtersForPreset(preset),
        sort: { sortBy: "relative_volume_10d_calc", sortOrder: "desc" },
      });
      return parseScreenerStocks(json);
    },
    { force, shouldCache: (v) => v.length > 0 }
  );
}

export async function fetchIdxUniverse(force = false): Promise<ScreenerStock[]> {
  return universeCache.getOrLoad(
    "IDX_ALL",
    10 * 60_000,
    async () => {
      const json = await postScanner({
        columns: COLUMNS,
        range: [0, 900],
        filter: [tvFilter("type", "equal", "stock")],
      });
      return parseScreenerStocks(json);
    },
    { force, shouldCache: (v) => v.length > 0 }
  );
}

export async function searchIdxStocks(
  query: string,
  limit = 30
): Promise<ScreenerStock[]> {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const universe = await fetchIdxUniverse();
  return universe
    .filter(
      (s) => s.ticker.includes(q) || s.companyName.toUpperCase().includes(q)
    )
    .sort((a, b) => {
      const aExact = a.ticker === q ? 1 : 0;
      const bExact = b.ticker === q ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aStart = a.ticker.startsWith(q) ? 1 : 0;
      const bStart = b.ticker.startsWith(q) ? 1 : 0;
      if (aStart !== bStart) return bStart - aStart;
      return a.ticker.localeCompare(b.ticker);
    })
    .slice(0, limit);
}

export async function fetchAraUniverse(
  minChange = 8.0,
  limit = 60
): Promise<UniverseRow[]> {
  return lightCache.getOrLoad(
    `ARA|${minChange}|${limit}`,
    20_000,
    async () => {
      const json = await postScanner({
        columns: LIGHT_COLUMNS,
        range: [0, limit],
        filter: [
          tvFilter("type", "equal", "stock"),
          tvFilter("change", "greater", minChange),
        ],
        sort: { sortBy: "change", sortOrder: "desc" },
      });
      return parseUniverseRows(json);
    },
    { shouldCache: (v) => v.length > 0 }
  );
}

export async function fetchAccumulationUniverse(): Promise<UniverseRow[]> {
  return lightCache.getOrLoad(
    "ACCUM_UNIVERSE",
    60_000,
    async () => {
      const json = await postScanner({
        columns: LIGHT_COLUMNS,
        range: [0, 600],
        filter: [
          tvFilter("type", "equal", "stock"),
          tvFilter("Perf.1M", "in_range", [-10.0, 10.0]),
          tvFilter("average_volume_30d_calc", "greater", 200_000),
        ],
        sort: { sortBy: "Perf.6M", sortOrder: "asc" },
      });
      const rows = parseUniverseRows(json);
      return rows.filter((r) => {
        const avgValue = r.close * r.avgVolume30;
        const base = r.low1M > 0 ? r.high1M / r.low1M - 1.0 : 9.0;
        return (
          avgValue >= 5e8 &&
          r.close >= 50 &&
          base <= 0.3 &&
          (r.perf3M <= -12.0 || r.perf6M <= -15.0)
        );
      });
    },
    { shouldCache: (v) => v.length > 0 }
  );
}

export async function fetchActiveMoversUniverse(
  sortBy: "change" | "Value.Traded" | "volume" = "change",
  limit = 25
): Promise<UniverseRow[]> {
  return lightCache.getOrLoad(
    `MOVERS|${sortBy}|${limit}`,
    15_000,
    async () => {
      const json = await postScanner({
        columns: LIGHT_COLUMNS,
        range: [0, limit],
        filter: [
          tvFilter("type", "equal", "stock"),
          tvFilter("volume", "greater", 1_000_000),
          tvFilter("close", "greater", 50),
        ],
        sort: { sortBy, sortOrder: "desc" },
      });
      return parseUniverseRows(json);
    },
    { shouldCache: (v) => v.length > 0 }
  );
}

export async function fetchIhsgSnapshot(): Promise<IhsgSnapshot | null> {
  return ihsgCache.getOrLoad(
    "IHSG",
    60_000,
    async () => {
      const json = (await postScanner({
        symbols: { tickers: ["IDX:COMPOSITE"] },
        columns: [
          "close",
          "change",
          "Perf.W",
          "Perf.1M",
          "Perf.3M",
          "EMA20",
          "EMA50",
          "EMA200",
          "RSI",
          "price_52_week_high",
        ],
      })) as { data?: Array<{ d?: unknown[] }> } | null;
      const v = json?.data?.[0]?.d;
      if (!Array.isArray(v)) return null;
      const n = (k: number) => (typeof v[k] === "number" ? (v[k] as number) : 0);
      return {
        close: n(0),
        changePercent: n(1),
        perfW: n(2),
        perf1M: n(3),
        perf3M: n(4),
        ema20: n(5),
        ema50: n(6),
        ema200: n(7),
        rsi: n(8),
        high52w: n(9),
      };
    },
    { shouldCache: (v) => v !== null }
  );
}

// ============================================================
// KUOTASI RINGAN PER TICKER (untuk Alert Harga)
// ============================================================

export interface TvQuote {
  price: number;
  changePercent: number;
}

const quoteCache = new TtlCache<Record<string, TvQuote>>(100);

/** Kuotasi delayed TradingView untuk daftar ticker (fallback bila feed realtime tidak aktif). */
export async function fetchTvQuotes(
  tickers: string[]
): Promise<Record<string, TvQuote>> {
  const list = Array.from(new Set(tickers)).slice(0, 30).sort();
  if (list.length === 0) return {};
  return quoteCache.getOrLoad(
    list.join(","),
    8_000,
    async () => {
      const json = (await postScanner({
        symbols: { tickers: list.map((t) => `IDX:${t}`) },
        columns: ["close", "change"],
      })) as { data?: Array<{ s?: string; d?: unknown[] }> } | null;
      const out: Record<string, TvQuote> = {};
      for (const row of json?.data ?? []) {
        const t = String(row.s ?? "").split(":").pop()?.toUpperCase();
        const d = row.d;
        if (!t || !Array.isArray(d)) continue;
        const price = typeof d[0] === "number" ? d[0] : 0;
        const changePercent = typeof d[1] === "number" ? d[1] : 0;
        if (price > 0) out[t] = { price, changePercent };
      }
      return out;
    },
    { shouldCache: (v) => Object.keys(v).length > 0 }
  );
}
