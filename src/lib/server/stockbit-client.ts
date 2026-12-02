import type { BandarDetectorStat } from "@/core/models/analysis";
import type { DailyTechnicalSummary } from "@/core/engine/bsjp-scoring-engine";
import type {
  BookLevel,
  LiveBook,
  OrderBookSnapshot,
} from "@/core/models/orderbook";
import {
  CANDLE_TIMEFRAMES,
  type Candle,
  type CandleTimeframeKey,
} from "@/core/models/technical";
import { formatCurrencyShort, TtlCache } from "@/lib/server/cache";
import {
  fetchYahooCandles,
  fetchYahooDailyTechnicals,
} from "@/lib/server/yahoo-client";

/**
 * Port 1:1 Stockbit Exodus REST client:
 * - `StockbitCandleRepository.kt` (chartbit daily/intraday + 1m aggregation + orderbook/v2)
 * - `OrderBookRepository.kt` (`processBandarDetectorJson` + klasifikasi broker IDX)
 */

const BASE_URL = "https://exodus.stockbit.com";
const MAX_RAW_ROWS = 6000;
const TRADING_MINUTES_PER_DAY = 390;

const bookCache = new TtlCache<LiveBook | null>(300);
const candleCache = new TtlCache<CandleSeriesResult>(400);
const bandarCache = new TtlCache<BandarDetectorStat | null>(300);

// Rolling snapshot history (khusus server token bersama; tidak menyimpan/membaca USER_OVERRIDE)
const MAX_HISTORY_TICKERS = 250;
const MAX_SNAPSHOTS_PER_TICKER = 20;
const snapshotHistoryMap = new Map<string, OrderBookSnapshot[]>();

function wibDayMs(tsMs: number): number {
  return Math.trunc((tsMs + 7 * 3_600_000) / 86_400_000);
}

export function recordOrderBookSnapshot(
  ticker: string,
  snapshot: OrderBookSnapshot,
  bypassSharedCache = false
): OrderBookSnapshot[] {
  if (bypassSharedCache) return [snapshot];
  const key = ticker.trim().toUpperCase().replace(/\.JK$/i, "");
  const today = wibDayMs(snapshot.timestamp);
  const existing = (snapshotHistoryMap.get(key) ?? []).filter(
    (s) => wibDayMs(s.timestamp) === today
  );

  const prev = existing[existing.length - 1];
  const changed =
    !prev ||
    snapshot.timestamp - prev.timestamp >= 2_000 ||
    snapshot.lastPrice !== prev.lastPrice ||
    snapshot.bidLevels[0]?.lot !== prev.bidLevels[0]?.lot ||
    snapshot.offerLevels[0]?.lot !== prev.offerLevels[0]?.lot;

  if (changed) {
    existing.push(snapshot);
  } else {
    existing[existing.length - 1] = snapshot;
  }

  const trimmed = existing.slice(-MAX_SNAPSHOTS_PER_TICKER);
  if (!snapshotHistoryMap.has(key) && snapshotHistoryMap.size >= MAX_HISTORY_TICKERS) {
    const oldestKey = snapshotHistoryMap.keys().next().value;
    if (oldestKey) snapshotHistoryMap.delete(oldestKey);
  }
  snapshotHistoryMap.set(key, trimmed);
  return [...trimmed];
}

export interface CandleSeriesResult {
  candles: Candle[];
  source: "STOCKBIT" | "YAHOO";
  diag: string;
}

// ============================================================
// KLASIFIKASI BROKER IDX — Port 1:1 OrderBookRepository.kt
// ============================================================

const RETAIL_BROKERS = new Set([
  "YP",
  "PD",
  "XC",
  "XL",
  "KK",
  "SQ",
  "GR",
  "EP",
  "NI",
]);

const BANDAR_LOKAL_BROKERS = new Set([
  "MG",
  "AZ",
  "CP",
  "DR",
  "LG",
  "HP",
  "CC",
  "TP",
  "KI",
  "CD",
  "HD",
  "AI",
  "SF",
  "IF",
  "XA",
  "SH",
  "AN",
  "OD",
  "AT",
  "BB",
  "LH",
  "AP",
]);

const FOREIGN_BROKERS = new Set([
  "BK",
  "AK",
  "CS",
  "RX",
  "KZ",
  "ZP",
  "YU",
  "CG",
  "DB",
  "MS",
  "DP",
  "GW",
]);

function stockbitHeaders(token: string): Record<string, string> {
  return {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    Accept: "application/json, text/plain, */*",
    Origin: "https://stockbit.com",
    Referer: "https://stockbit.com/",
    "x-platform": "web",
    Authorization: `Bearer ${token}`,
  };
}

function fmtDateWib(epochSec: number): string {
  const shifted = new Date((epochSec + 7 * 3600) * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function barMinutes(tf: CandleTimeframeKey): number {
  const interval = CANDLE_TIMEFRAMES[tf].interval;
  if (interval === "15m") return 15;
  if (interval === "60m") return 60;
  return 1440;
}

function aggregateCandles(candlesAsc: Candle[], bucketMinutes: number): Candle[] {
  if (bucketMinutes <= 1 || candlesAsc.length === 0) return candlesAsc;
  const bucketSec = bucketMinutes * 60;
  const out: Candle[] = [];

  let bucketStart = Number.MIN_SAFE_INTEGER;
  let open = 0;
  let high = 0;
  let low = 0;
  let close = 0;
  let volume = 0;

  for (const c of candlesAsc) {
    const key = Math.trunc(c.timestamp / bucketSec) * bucketSec;
    if (key !== bucketStart) {
      if (bucketStart !== Number.MIN_SAFE_INTEGER) {
        out.push({ timestamp: bucketStart, open, high, low, close, volume });
      }
      bucketStart = key;
      open = c.open;
      high = c.high;
      low = c.low;
      close = c.close;
      volume = c.volume;
    } else {
      if (c.high > high) high = c.high;
      if (c.low < low) low = c.low;
      close = c.close;
      volume += c.volume;
    }
  }
  if (bucketStart !== Number.MIN_SAFE_INTEGER) {
    out.push({ timestamp: bucketStart, open, high, low, close, volume });
  }
  return out;
}

function parseChartbitArray(items: unknown[]): Candle[] {
  const out: Candle[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const unixDate = Number(o.unixdate ?? 0);
    const unixTs = Number(o.unix_timestamp ?? 0);
    const ts = unixDate > 0 ? Math.trunc(unixDate) : unixTs > 0 ? Math.trunc(unixTs) : 0;
    if (ts <= 0) continue;

    const open = Number(o.open);
    const high = Number(o.high);
    const low = Number(o.low);
    const close = Number(o.close);
    if (
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      continue;
    }
    const vol = Number(o.volume ?? 0);
    out.push({
      timestamp: ts,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(vol) ? Math.trunc(vol) : 0,
    });
  }
  return out;
}

// ============================================================
// 1. CHARTBIT CANDLES (0-delay Stockbit -> Fallback Yahoo)
// ============================================================

export async function fetchChartbitSeries(
  ticker: string,
  timeframe: CandleTimeframeKey,
  token: string,
  opts?: { withVolume?: boolean; force?: boolean; bypassSharedCache?: boolean }
): Promise<CandleSeriesResult> {
  const clean = ticker.trim().toUpperCase().replace(/\.JK$/i, "");
  const withVolume = opts?.withVolume ?? true;
  const key = `${clean}|${timeframe}|${withVolume ? "v" : "p"}|${token ? "auth" : "anon"}`;

  const loader = async (): Promise<CandleSeriesResult> => {
      if (token) {
        const bm = barMinutes(timeframe);
        const nowSec = Math.floor(Date.now() / 1000);
        const isDaily = bm >= 1440;
        let url: string;
        let kind: string;

        if (isDaily) {
          const days =
            timeframe === "BULAN3" ? 110 : timeframe === "BULAN6" ? 200 : 400;
          const from = fmtDateWib(nowSec + 2 * 86400);
          const to = fmtDateWib(nowSec - days * 86400);
          url = `${BASE_URL}/chartbit/${encodeURIComponent(clean)}/price/daily?from=${from}&to=${to}&limit=0`;
          kind = "daily";
        } else {
          const tfInfo = CANDLE_TIMEFRAMES[timeframe];
          const rawLimit = Math.min(
            MAX_RAW_ROWS,
            Math.max(300, Math.trunc(tfInfo.analysisWindow * bm * 1.2))
          );
          const calendarDays = Math.trunc(rawLimit / TRADING_MINUTES_PER_DAY) + 5;
          const from = nowSec;
          const to = nowSec - calendarDays * 86400;
          url = `${BASE_URL}/chartbit/${encodeURIComponent(clean)}/price/intraday?from=${from}&to=${to}&limit=${rawLimit}`;
          kind = `intraday(${rawLimit})`;
        }

        try {
          const res = await fetch(url, {
            headers: stockbitHeaders(token),
            cache: "no-store",
            signal: AbortSignal.timeout(9000),
          });
          if (res.ok) {
            const root = (await res.json()) as {
              data?: { chartbit?: unknown[] };
            };
            const items = root.data?.chartbit;
            if (Array.isArray(items) && items.length > 0) {
              const parsed = parseChartbitArray(items);
              if (parsed.length > 0) {
                parsed.sort((a, b) => a.timestamp - b.timestamp);
                const agg = aggregateCandles(parsed, bm);
                const finalCandles = withVolume
                  ? agg
                  : agg.map((c) => ({ ...c, volume: 0 }));
                return {
                  candles: finalCandles,
                  source: "STOCKBIT",
                  diag: `sb:${kind} 200 raw=${parsed.length}->${finalCandles.length}`,
                };
              }
            }
          } else {
            const diag = `sb:${kind}=${res.status}`;
            const yh = await fetchYahooCandles(clean, timeframe, opts?.force);
            return { candles: yh, source: "YAHOO", diag };
          }
        } catch {
          // fall through to Yahoo
        }
      }

      const yh = await fetchYahooCandles(clean, timeframe, opts?.force);
      return {
        candles: yh,
        source: "YAHOO",
        diag: token ? "sb:ERR->yahoo" : "no-token->yahoo",
      };
  };

  if (opts?.bypassSharedCache) {
    return loader();
  }

  return candleCache.getOrLoad(key, 45_000, loader, {
    force: opts?.force,
    // Jangan pernah cache fallback YAHOO di bawah kunci `auth` agar tidak meracuni cache user lain
    shouldCache: (v) =>
      v.candles.length > 0 && (!token || v.source === "STOCKBIT"),
  });
}

// ============================================================
// 2. ORDERBOOK V2 (0-delay quote + 10-level depth + ARA/IEP)
// ============================================================

function parseNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const n = Number(v.trim().replaceAll(",", ""));
    return Number.isFinite(n) ? n : 0;
  }
  if (v && typeof v === "object") {
    const obj = v as Record<string, unknown>;
    return parseNum(obj.raw ?? obj.value);
  }
  return 0;
}

export function parseLiveBook(clean: string, rawJson: unknown): LiveBook | null {
  const root = rawJson as { data?: Record<string, unknown> };
  const d = root?.data;
  if (!d || typeof d !== "object") return null;

  const g = (k: string) => parseNum(d[k]);
  const limit = (k: string): number => {
    const o = d[k] as { visible?: boolean; value?: unknown } | undefined;
    if (!o || typeof o !== "object") return 0;
    if (o.visible === false) return 0;
    return Math.trunc(parseNum(o.value));
  };

  const levels = (k: string): BookLevel[] => {
    const arr = d[k];
    if (!Array.isArray(arr)) return [];
    const out: BookLevel[] = [];
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const price = Math.trunc(parseNum(r.price));
      if (price <= 0) continue;
      out.push({
        price,
        lots: Math.trunc(parseNum(r.volume) / 100),
        orders: Math.trunc(parseNum(r.que_num)),
      });
    }
    return out;
  };

  const notes: string[] = [];
  if (Array.isArray(d.notation)) {
    for (const n of d.notation) {
      if (typeof n === "string" && n.trim()) notes.push(n.trim());
      else if (n && typeof n === "object") {
        const obj = n as Record<string, unknown>;
        const code = ["notation", "code", "name", "label", "value"]
          .map((k) => String(obj[k] ?? "").trim())
          .find((s) => s.length > 0);
        if (code) notes.push(code);
      }
    }
  }

  const iepObj = d.iepiev as Record<string, unknown> | undefined;
  const lastRaw = g("lastprice");
  const last = Math.trunc(lastRaw > 0 ? lastRaw : g("close"));

  return {
    ticker: clean,
    last,
    previous: Math.trunc(g("previous")),
    open: Math.trunc(g("open")),
    high: Math.trunc(g("high")),
    low: Math.trunc(g("low")),
    changePercent: g("percentage_change"),
    volumeShares: Math.trunc(g("volume")),
    value: g("value"),
    ara: limit("ara"),
    nextAra: limit("next_ara"),
    arb: limit("arb"),
    bids: levels("bid"),
    offers: levels("offer"),
    iep: Math.trunc(parseNum(iepObj?.iep)),
    iev: Math.trunc(parseNum(iepObj?.iev)),
    notations: notes,
    uma: Boolean(d.uma),
    foreignNet: g("fnet"),
    fetchedAt: Date.now(),
  };
}

export function liveBookToSnapshot(book: LiveBook): OrderBookSnapshot {
  const bidLevels = book.bids.slice(0, 10).map((b) => ({
    price: b.price,
    lot: b.lots,
    frequency: b.orders,
  }));
  const offerLevels = book.offers.slice(0, 10).map((o) => ({
    price: o.price,
    lot: o.lots,
    frequency: o.orders,
  }));
  return {
    ticker: book.ticker,
    lastPrice: book.last,
    changePercent: book.changePercent,
    timestamp: book.fetchedAt,
    bidLevels,
    offerLevels,
    totalBidLot: bidLevels.reduce((acc, l) => acc + l.lot, 0),
    totalOfferLot: offerLevels.reduce((acc, l) => acc + l.lot, 0),
    araPrice: book.ara,
    arbPrice: book.arb,
  };
}

export async function fetchStockbitLiveBook(
  ticker: string,
  token: string,
  maxAgeMs = 8_000,
  bypassSharedCache = false
): Promise<LiveBook | null> {
  if (!token) return null;
  const clean = ticker.trim().toUpperCase().replace(/\.JK$/i, "");
  const loader = async (): Promise<LiveBook | null> => {
    try {
      const url = `${BASE_URL}/company-price-feed/v2/orderbook/companies/${encodeURIComponent(clean)}`;
      const res = await fetch(url, {
        headers: stockbitHeaders(token),
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return null;
      const json = await res.json();
      return parseLiveBook(clean, json);
    } catch {
      return null;
    }
  };

  if (bypassSharedCache) return loader();
  return bookCache.getOrLoad(clean, maxAgeMs, loader, {
    shouldCache: (v) => v !== null,
  });
}

// ============================================================
// 3. BANDAR DETECTOR (`marketdetectors/{SYM}`)
// ============================================================

function parseBrokerCode(obj: Record<string, unknown>): string {
  const keys = [
    "netbs_broker_code",
    "broker_code",
    "code",
    "broker",
    "brokerCode",
    "net_buy_broker",
    "net_sell_broker",
    "buy_broker",
    "sell_broker",
    "broker_id",
    "broker_name",
    "type",
    "symbol",
  ];
  for (const k of keys) {
    const opt = obj[k];
    if (opt && typeof opt === "object") {
      const sub = opt as Record<string, unknown>;
      const subCode = String(
        sub.code ?? sub.broker_code ?? sub.netbs_broker_code ?? ""
      )
        .trim()
        .toUpperCase();
      if (subCode.length >= 2 && subCode.length <= 4) return subCode;
    }
    const s = String(opt ?? "")
      .trim()
      .toUpperCase();
    if (s.length >= 2 && s.length <= 4 && !/^\d+$/.test(s)) return s;
  }
  return "";
}

function firstNum(obj: Record<string, unknown>, keys: string[]): number {
  for (const k of keys) {
    if (k in obj && obj[k] != null) {
      const n = parseNum(obj[k]);
      if (n !== 0 || obj[k] === 0 || obj[k] === "0") return n;
    }
  }
  return 0;
}

export function parseBandarDetectorJson(
  ticker: string,
  rawJson: unknown,
  isMultiDay = false
): BandarDetectorStat | null {
  const root = rawJson as Record<string, unknown>;
  const data = root?.data as Record<string, unknown> | undefined;
  if (!data) return null;
  const bd = data.bandar_detector as Record<string, unknown> | undefined;
  if (!bd) return null;

  const avgObj = bd.avg as Record<string, unknown> | undefined;
  const stockbitAvg =
    "average" in bd
      ? parseNum(bd.average)
      : avgObj && "average_buy" in avgObj
        ? parseNum(avgObj.average_buy)
        : avgObj && "average" in avgObj
          ? parseNum(avgObj.average)
          : 0;
  const accdistStatus = String(avgObj?.accdist ?? "Neutral");
  const amount = Math.trunc(parseNum(avgObj?.amount));
  const vol = Math.trunc(parseNum(avgObj?.vol));

  const fmtConc = (o: unknown, label: string): string => {
    if (!o || typeof o !== "object") return "";
    const obj = o as Record<string, unknown>;
    const acc = String(obj.accdist ?? "");
    const pct = parseNum(obj.percent);
    if (!acc && pct === 0) return "";
    const pctStr = pct > 0 ? ` (${pct.toFixed(1)}%)` : "";
    return `${label}: ${acc}${pctStr}`;
  };
  const topConcentration = [
    fmtConc(bd.top1, "Top 1"),
    fmtConc(bd.top3, "Top 3"),
    fmtConc(bd.top5, "Top 5"),
  ]
    .filter(Boolean)
    .join(" | ");

  interface BrokerItem {
    code: string;
    netVal: number;
    buyVal: number;
    buyLot: number;
    buyAvg: number;
    isBuyer: boolean;
  }

  const parsedBrokers: BrokerItem[] = [];
  let foreignBuySum = 0;
  let foreignSellSum = 0;
  let retailBuySum = 0;
  let retailSellSum = 0;
  let bandarBuySum = 0;
  let bandarSellSum = 0;

  const bsObj =
    (data.broker_summary as Record<string, unknown> | undefined) ??
    (bd.broker_summary as Record<string, unknown> | undefined) ??
    (root.broker_summary as Record<string, unknown> | undefined);

  const pickArr = (
    sources: Array<Record<string, unknown> | undefined>,
    keys: string[]
  ): unknown[] | null => {
    for (const s of sources) {
      if (!s) continue;
      for (const k of keys) {
        if (Array.isArray(s[k])) return s[k] as unknown[];
      }
    }
    return null;
  };

  const buyersArr = pickArr(
    [bsObj, data, bd],
    ["brokers_buy", "buyer", "buyers", "buy"]
  );
  const sellersArr = pickArr(
    [bsObj, data, bd],
    ["brokers_sell", "seller", "sellers", "sell"]
  );

  const buyersStrList: string[] = [];
  const sellersStrList: string[] = [];

  if (buyersArr) {
    buyersArr.forEach((raw, i) => {
      if (!raw || typeof raw !== "object") return;
      const b = raw as Record<string, unknown>;
      const code = parseBrokerCode(b);
      if (!code) return;
      const buyVal = firstNum(b, [
        "bval",
        "bvalv",
        "b_val",
        "buy_value",
        "buy_val",
        "val",
        "value",
        "net_val",
        "net_value",
      ]);
      const buyLot = Math.trunc(
        firstNum(b, [
          "blot",
          "blotv",
          "b_lot",
          "buy_lot",
          "buy_volume",
          "lot",
          "vol",
          "volume",
          "net_lot",
          "net_volume",
        ])
      );
      const rawAvg = firstNum(b, [
        "netbs_buy_avg_price",
        "b_avg",
        "buy_avg",
        "buy_average",
        "avg_buy_price",
        "avg_price",
        "avg",
        "average",
        "price",
      ]);
      const buyAvg =
        rawAvg > 0 ? rawAvg : buyLot > 0 ? buyVal / (buyLot * 100) : 0;
      const netVal = Math.trunc(buyVal);
      parsedBrokers.push({
        code,
        netVal,
        buyVal,
        buyLot,
        buyAvg,
        isBuyer: true,
      });

      const isRetail = RETAIL_BROKERS.has(code);
      const isForeign = FOREIGN_BROKERS.has(code);
      const isBandarLokal = BANDAR_LOKAL_BROKERS.has(code);

      if (isForeign) {
        foreignBuySum += netVal;
        bandarBuySum += netVal;
      } else if (isBandarLokal) {
        bandarBuySum += netVal;
      } else if (isRetail) {
        retailBuySum += netVal;
      }

      if (i < 5) {
        const tag = isForeign
          ? "(Asing)"
          : isBandarLokal
            ? "(Bandar)"
            : isRetail
              ? "(Ritel)"
              : "";
        buyersStrList.push(`${code}${tag} (+${formatCurrencyShort(netVal)})`);
      }
    });
  }

  if (sellersArr) {
    sellersArr.forEach((raw, i) => {
      if (!raw || typeof raw !== "object") return;
      const b = raw as Record<string, unknown>;
      const code = parseBrokerCode(b);
      if (!code) return;
      const sellVal = firstNum(b, [
        "sval",
        "svalv",
        "s_val",
        "sell_value",
        "sell_val",
        "val",
        "value",
        "net_val",
        "net_value",
      ]);
      const sellLot = Math.trunc(
        firstNum(b, [
          "slot",
          "slotv",
          "s_lot",
          "sell_lot",
          "sell_volume",
          "lot",
          "vol",
          "volume",
          "net_lot",
          "net_volume",
        ])
      );
      const rawAvg = firstNum(b, [
        "netbs_sell_avg_price",
        "s_avg",
        "sell_avg",
        "sell_average",
        "avg_sell_price",
        "avg_price",
        "avg",
        "average",
        "price",
      ]);
      const sellAvg =
        rawAvg > 0 ? rawAvg : sellLot > 0 ? sellVal / (sellLot * 100) : 0;
      const sInt = Math.trunc(sellVal);
      parsedBrokers.push({
        code,
        netVal: -sInt,
        buyVal: sellVal,
        buyLot: sellLot,
        buyAvg: sellAvg,
        isBuyer: false,
      });

      const isRetail = RETAIL_BROKERS.has(code);
      const isForeign = FOREIGN_BROKERS.has(code);
      const isBandarLokal = BANDAR_LOKAL_BROKERS.has(code);

      if (isForeign) {
        foreignSellSum += sInt;
        bandarSellSum += sInt;
      } else if (isBandarLokal) {
        bandarSellSum += sInt;
      } else if (isRetail) {
        retailSellSum += sInt;
      }

      if (i < 5) {
        const tag = isForeign
          ? "(Asing)"
          : isBandarLokal
            ? "(Bandar)"
            : isRetail
              ? "(Ritel)"
              : "";
        sellersStrList.push(`${code}${tag} (-${formatCurrencyShort(sInt)})`);
      }
    });
  }

  const buyStr =
    buyersStrList.length > 0
      ? `Top Buyer: ${buyersStrList.slice(0, 5).join(", ")}`
      : "";
  const sellStr =
    sellersStrList.length > 0
      ? `Top Seller: ${sellersStrList.slice(0, 5).join(", ")}`
      : "";
  const topBrokers = [buyStr, sellStr].filter(Boolean).join(" | ");

  const netBuyers = parsedBrokers
    .filter((b) => b.netVal > 0)
    .sort((a, b) => b.netVal - a.netVal);
  const netSellers = parsedBrokers
    .filter((b) => b.netVal < 0)
    .sort((a, b) => a.netVal - b.netVal);

  const top3Buyers = netBuyers.slice(0, 3);
  const totalTop3BuyVal = top3Buyers.reduce((a, b) => a + b.buyVal, 0);
  const totalTop3BuyLot = top3Buyers.reduce((a, b) => a + b.buyLot, 0);
  const calcAvg =
    totalTop3BuyLot > 0 ? totalTop3BuyVal / (totalTop3BuyLot * 100) : 0;
  const effectiveAvgPrice = stockbitAvg > 0 ? stockbitAvg : calcAvg;

  const avgCalculationSource =
    top3Buyers.length > 0
      ? "Dihitung dari Top Net Buyer: " +
        top3Buyers
          .map((b) => {
            const tag = FOREIGN_BROKERS.has(b.code)
              ? "Asing"
              : BANDAR_LOKAL_BROKERS.has(b.code)
                ? "Bandar"
                : RETAIL_BROKERS.has(b.code)
                  ? "Ritel"
                  : "Lokal";
            return `${b.code} (${tag} @ Rp ${Math.trunc(b.buyAvg)})`;
          })
          .join(", ")
      : "";

  const topBuyerCodes = netBuyers.slice(0, 5).map((b) => b.code);
  const topSellerCodes = netSellers.slice(0, 5).map((b) => b.code);

  const topBuyerIsRetail =
    topBuyerCodes.length > 0 &&
    topBuyerCodes.slice(0, 2).every((c) => RETAIL_BROKERS.has(c));
  const topBuyerHasBandar =
    topBuyerCodes.length > 0 &&
    topBuyerCodes.some(
      (c) => BANDAR_LOKAL_BROKERS.has(c) || FOREIGN_BROKERS.has(c)
    );
  const topSellerIsRetail =
    topSellerCodes.length > 0 &&
    topSellerCodes.some((c) => RETAIL_BROKERS.has(c));

  const isRealBandarDumping =
    (bandarSellSum > bandarBuySum * 1.5 && bandarSellSum > 400_000_000) ||
    accdistStatus.toLowerCase().includes("dist");

  let bandarProfile: string;
  let bandarProfileLabel: string;
  let smartMoneySummary: string;

  if (parsedBrokers.length === 0) {
    bandarProfile = "NEUTRAL";
    bandarProfileLabel = accdistStatus.toLowerCase().includes("acc")
      ? "AKUMULASI (RINGKASAN)"
      : accdistStatus.toLowerCase().includes("dist")
        ? "DISTRIBUSI (RINGKASAN)"
        : "ALIRAN SEIMBANG";
    smartMoneySummary = `Status akumulasi: ${accdistStatus}. Menunggu data detail transaksi broker dari bursa.`;
  } else if (isRealBandarDumping && !topBuyerHasBandar) {
    const sList = (
      topSellerCodes.filter(
        (c) => BANDAR_LOKAL_BROKERS.has(c) || FOREIGN_BROKERS.has(c)
      ).length > 0
        ? topSellerCodes.filter(
            (c) => BANDAR_LOKAL_BROKERS.has(c) || FOREIGN_BROKERS.has(c)
          )
        : topSellerCodes.slice(0, 2)
    ).join("/");
    const bList = (
      topBuyerCodes.filter((c) => RETAIL_BROKERS.has(c)).length > 0
        ? topBuyerCodes.filter((c) => RETAIL_BROKERS.has(c))
        : topBuyerCodes.slice(0, 2)
    ).join("/");
    if (topBuyerIsRetail) {
      bandarProfile = "RETAIL_TRAP";
      bandarProfileLabel = `PERANGKAP CUCI GUDANG (${bList})`;
      smartMoneySummary = `Waspada Guyuran! Bandar/institusi (${sList}) distribusi masif buang barang ke ritel (${bList}) yang menampung. Dilarang FOMO!`;
    } else {
      bandarProfile = "DISTRIBUTION";
      bandarProfileLabel = `DISTRIBUSI BANDAR${sList ? ` (${sList})` : ""}`;
      smartMoneySummary = `Broker bandar/institusi${sList ? ` (${sList})` : ""} distribusi masif buang barang ke pasar. Dilarang beli!`;
    }
  } else if (
    topBuyerCodes
      .slice(0, 2)
      .some((c) => c === "MG" || c === "CP" || c === "AZ")
  ) {
    const scalper = topBuyerCodes
      .slice(0, 2)
      .find((c) => c === "MG" || c === "CP" || c === "AZ")!;
    bandarProfile = "SCALPER_ACTIVE";
    bandarProfileLabel = `BANDAR SCALPER AKTIF (${scalper})`;
    smartMoneySummary = `Terdeteksi broker bandar scalper/gorengan (${scalper}). Gerakan harga cepat, prioritaskan TP kilat!`;
  } else if (
    topBuyerHasBandar &&
    bandarBuySum > retailBuySum * 1.2 &&
    topSellerIsRetail
  ) {
    const bandarList = topBuyerCodes
      .filter((c) => BANDAR_LOKAL_BROKERS.has(c) || FOREIGN_BROKERS.has(c))
      .slice(0, 3)
      .join("/");
    const ritelList = topSellerCodes
      .filter((c) => RETAIL_BROKERS.has(c))
      .slice(0, 3)
      .join("/");
    bandarProfile = "PURE_ACCUMULATION";
    bandarProfileLabel = `AKUMULASI BANDAR MURNI (${bandarList})`;
    smartMoneySummary = `Akumulasi Murni: Broker bandar (${bandarList}) agresif menyerok barang dari ritel (${ritelList})!`;
  } else if (
    topBuyerIsRetail ||
    (retailBuySum > bandarBuySum * 1.3 && retailBuySum > 300_000_000)
  ) {
    const ritelList = (
      topBuyerCodes.filter((c) => RETAIL_BROKERS.has(c)).length > 0
        ? topBuyerCodes.filter((c) => RETAIL_BROKERS.has(c))
        : topBuyerCodes.slice(0, 2)
    ).join("/");
    bandarProfile = "RETAIL_MOMENTUM";
    bandarProfileLabel = `MOMENTUM RITEL RAMAI (${ritelList})`;
    smartMoneySummary = `Saham ramai didorong broker ritel (${ritelList}). Likuid untuk scalping kilat 1-3 tick, disiplin pasang trailing stop!`;
  } else {
    bandarProfile = "NEUTRAL";
    bandarProfileLabel = "ALIRAN SEIMBANG";
    smartMoneySummary =
      "Aliran transaksi ritel dan institusi/bandar relatif seimbang.";
  }

  const retailVsBandarSummary =
    parsedBrokers.length > 0
      ? `Ritel: Beli ${formatCurrencyShort(retailBuySum)} / Jual ${formatCurrencyShort(retailSellSum)} • Bandar: Beli ${formatCurrencyShort(bandarBuySum)} / Jual ${formatCurrencyShort(bandarSellSum)}`
      : "";

  const foreignObj =
    (bd.foreign as Record<string, unknown> | undefined) ??
    (data.foreign as Record<string, unknown> | undefined);
  const foreignNet =
    foreignObj && "net_amount" in foreignObj
      ? Math.trunc(parseNum(foreignObj.net_amount))
      : foreignObj && "amount" in foreignObj
        ? Math.trunc(parseNum(foreignObj.amount))
        : foreignBuySum - foreignSellSum;
  const foreignAcc = String(foreignObj?.accdist ?? "");
  const fmtFNet =
    (foreignNet > 0 ? "+" : "") + formatCurrencyShort(foreignNet);
  const periodLabel = isMultiDay ? "Asing 1 Pekan" : "Asing Hari Ini";
  const foreignFlow =
    foreignNet !== 0 || foreignAcc
      ? foreignAcc
        ? `${periodLabel}: ${foreignAcc} (${fmtFNet})`
        : `${periodLabel}: ${fmtFNet}`
      : "";

  return {
    ticker,
    accdistStatus,
    averagePrice: effectiveAvgPrice,
    avgCalculationSource,
    bandarProfile,
    bandarProfileLabel,
    amountRupiah: amount,
    volumeLot: vol,
    topBrokers,
    topConcentration,
    foreignFlow,
    foreignFlowMultiDay: isMultiDay ? foreignFlow : "",
    smartMoneySummary,
    retailVsBandarSummary,
    lastUpdated: Date.now(),
  };
}

export async function fetchStockbitBandarDetector(
  ticker: string,
  token: string,
  period: "LATEST" | "ONE_WEEK" = "LATEST",
  bypassSharedCache = false
): Promise<BandarDetectorStat | null> {
  if (!token) return null;
  const clean = ticker.trim().toUpperCase().replace(/\.JK$/i, "");
  const key = `${clean}|${period}`;
  const periodParam =
    period === "ONE_WEEK"
      ? "BROKER_SUMMARY_PERIOD_ONE_WEEK"
      : "BROKER_SUMMARY_PERIOD_LATEST";

  const loader = async (): Promise<BandarDetectorStat | null> => {
    try {
      const url = `${BASE_URL}/marketdetectors/${encodeURIComponent(clean)}?transaction_type=TRANSACTION_TYPE_NET&market_board=MARKET_BOARD_REGULER&investor_type=INVESTOR_TYPE_ALL&limit=25&period=${periodParam}`;
      const res = await fetch(url, {
        headers: stockbitHeaders(token),
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const json = await res.json();
      return parseBandarDetectorJson(clean, json, period === "ONE_WEEK");
    } catch {
      return null;
    }
  };

  if (bypassSharedCache) return loader();
  return bandarCache.getOrLoad(key, 30_000, loader, {
    shouldCache: (v) => v !== null,
  });
}

// ============================================================
// 4. RUNNING TRADE / TRADE BOOK (HAKA vs HAKI)
// ============================================================

export interface RunningTradePrint {
  id: string;
  time: string;
  price: number;
  lot: number;
  action: "HAKA" | "HAKI" | "MATCH" | "NEUTRAL";
  change: string;
}

export interface RunningTradeSummary {
  ticker: string;
  totalHakaLot: number;
  totalHakiLot: number;
  hakaFrequency: number;
  hakiFrequency: number;
  buyValueRaw: number;
  sellValueRaw: number;
  hakaRatioPct: number;
  prints: RunningTradePrint[];
  fetchedAt: number;
}

export interface TradeBookTotals {
  buyValueRaw: number;
  sellValueRaw: number;
  buyLot: number;
  sellLot: number;
  buyFrequency: number;
  sellFrequency: number;
}

const runningTradeCache = new TtlCache<RunningTradeSummary | null>(200);
const tradeBookCache = new TtlCache<TradeBookTotals | null>(200);

function parseIntLoose(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.trunc(raw);
  const digits = String(raw ?? "").replace(/[^0-9]/g, "");
  return digits ? parseInt(digits, 10) || 0 : 0;
}

export function parseTradeBookTotalsJson(rawJson: unknown): TradeBookTotals | null {
  const root = rawJson as { data?: { book_total?: Record<string, unknown> } } | null;
  const bt = root?.data?.book_total;
  if (!bt || typeof bt !== "object") return null;

  const buyValueRaw = Math.max(0, Number(bt.buy_value_raw ?? 0));
  const sellValueRaw = Math.max(0, Number(bt.sell_value_raw ?? 0));
  const buyLot = parseIntLoose(bt.buy_lot);
  const sellLot = parseIntLoose(bt.sell_lot);
  const buyFrequency = parseIntLoose(bt.buy_frequency);
  const sellFrequency = parseIntLoose(bt.sell_frequency);

  if (buyValueRaw <= 0 && sellValueRaw <= 0 && buyLot <= 0 && sellLot <= 0) {
    return null;
  }

  return {
    buyValueRaw,
    sellValueRaw,
    buyLot,
    sellLot,
    buyFrequency,
    sellFrequency,
  };
}

export async function fetchStockbitTradeBookTotals(
  ticker: string,
  token: string,
  bypassSharedCache = false
): Promise<TradeBookTotals | null> {
  if (!token) return null;
  const clean = ticker.trim().toUpperCase().replace(/\.JK$/i, "");
  const loader = async (): Promise<TradeBookTotals | null> => {
    try {
      const url = `${BASE_URL}/order-trade/trade-book?symbol=${encodeURIComponent(clean)}&group_by=GROUP_BY_PRICE`;
      const res = await fetch(url, {
        headers: stockbitHeaders(token),
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const json = await res.json();
      return parseTradeBookTotalsJson(json);
    } catch {
      return null;
    }
  };

  if (bypassSharedCache) return loader();
  return tradeBookCache.getOrLoad(clean, 8_000, loader, {
    shouldCache: (v) => v !== null,
  });
}

export function parseRunningTradeJson(
  ticker: string,
  rawJson: unknown
): RunningTradeSummary | null {
  const root = rawJson as {
    data?: {
      running_trade?: unknown[];
      trades?: unknown[];
    } | unknown[];
  };
  const list = Array.isArray(root?.data)
    ? root.data
    : Array.isArray(root?.data?.running_trade)
      ? root.data.running_trade
      : Array.isArray(root?.data?.trades)
        ? root.data.trades
        : null;

  if (!list) return null;

  let totalHakaLot = 0;
  let totalHakiLot = 0;
  let hakaFrequency = 0;
  let hakiFrequency = 0;
  let buyValueRaw = 0;
  let sellValueRaw = 0;
  const prints: RunningTradePrint[] = [];

  list.slice(0, 40).forEach((raw, idx) => {
    if (!raw || typeof raw !== "object") return;
    const r = raw as Record<string, unknown>;
    const price = Math.trunc(parseNum(r.price));
    const lotRaw = Math.trunc(parseNum(r.lot ?? r.volume));
    if (price <= 0 || lotRaw <= 0) return;

    const actStr = String(r.action ?? r.type ?? r.side ?? "")
      .trim()
      .toUpperCase();
    const action: RunningTradePrint["action"] =
      actStr.includes("BUY") || actStr === "HAKA" || actStr === "B"
        ? "HAKA"
        : actStr.includes("SELL") || actStr === "HAKI" || actStr === "S"
          ? "HAKI"
          : actStr === ""
            ? "MATCH"
            : "NEUTRAL";

    if (action === "HAKA") {
      totalHakaLot += lotRaw;
      buyValueRaw += price * lotRaw * 100;
      hakaFrequency++;
    } else if (action === "HAKI") {
      totalHakiLot += lotRaw;
      sellValueRaw += price * lotRaw * 100;
      hakiFrequency++;
    }

    prints.push({
      id: String(r.trade_number ?? r.id ?? `${idx}-${price}-${lotRaw}`),
      time: String(r.time ?? r.trade_time ?? "").slice(0, 8) || "--:--:--",
      price,
      lot: lotRaw,
      action,
      change: String(r.change ?? ""),
    });
  });

  const total = totalHakaLot + totalHakiLot;
  const hakaRatioPct = total > 0 ? Math.round((totalHakaLot / total) * 100) : 50;

  return {
    ticker,
    totalHakaLot,
    totalHakiLot,
    hakaFrequency,
    hakiFrequency,
    buyValueRaw,
    sellValueRaw,
    hakaRatioPct,
    prints,
    fetchedAt: Date.now(),
  };
}

export async function fetchStockbitRunningTrade(
  ticker: string,
  token: string,
  bypassSharedCache = false
): Promise<RunningTradeSummary | null> {
  if (!token) return null;
  const clean = ticker.trim().toUpperCase().replace(/\.JK$/i, "");
  const loader = async (): Promise<RunningTradeSummary | null> => {
    try {
      const url = `${BASE_URL}/order-trade/running-trade?symbols=${encodeURIComponent(clean)}&sort=DESC&limit=40&order_by=RUNNING_TRADE_ORDER_BY_TIME`;
      const [rtJson, tbTotals] = await Promise.all([
        fetch(url, {
          headers: stockbitHeaders(token),
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetchStockbitTradeBookTotals(clean, token, bypassSharedCache),
      ]);

      const parsed = rtJson ? parseRunningTradeJson(clean, rtJson) : null;
      if (!parsed && !tbTotals) return null;

      if (tbTotals && (tbTotals.buyValueRaw + tbTotals.sellValueRaw > 0 || tbTotals.buyLot + tbTotals.sellLot > 0)) {
        const valSum = tbTotals.buyValueRaw + tbTotals.sellValueRaw;
        const lotSum = tbTotals.buyLot + tbTotals.sellLot;
        const hakaRatioPct =
          valSum > 0
            ? Math.round((tbTotals.buyValueRaw / valSum) * 100)
            : lotSum > 0
              ? Math.round((tbTotals.buyLot / lotSum) * 100)
              : 50;

        return {
          ticker: clean,
          totalHakaLot: tbTotals.buyLot,
          totalHakiLot: tbTotals.sellLot,
          hakaFrequency: tbTotals.buyFrequency,
          hakiFrequency: tbTotals.sellFrequency,
          buyValueRaw: tbTotals.buyValueRaw,
          sellValueRaw: tbTotals.sellValueRaw,
          hakaRatioPct,
          prints: parsed?.prints ?? [],
          fetchedAt: Date.now(),
        };
      }

      return parsed;
    } catch {
      return null;
    }
  };

  if (bypassSharedCache) return loader();
  return runningTradeCache.getOrLoad(clean, 5_000, loader, {
    shouldCache: (v) => v !== null,
  });
}

// ============================================================
// MARKET MOVER (Top Frequency, Value, Gainer, Loser, Volume)
// ============================================================

export type StockbitMoverType =
  | "TOP_FREQUENCY"
  | "TOP_VALUE"
  | "TOP_GAINER"
  | "TOP_LOSER"
  | "TOP_VOLUME";

export const STOCKBIT_MOVER_QUERY_MAP: Record<StockbitMoverType, string> = {
  TOP_FREQUENCY: "MOVER_TYPE_TOP_FREQUENCY",
  TOP_VALUE: "MOVER_TYPE_TOP_VALUE",
  TOP_GAINER: "MOVER_TYPE_TOP_GAINER",
  TOP_LOSER: "MOVER_TYPE_TOP_LOSER",
  TOP_VOLUME: "MOVER_TYPE_TOP_VOLUME",
};

export interface StockbitMoverItem {
  ticker: string;
  companyName: string;
  price: number;
  changePercent: number;
  volume: number;
  value: number;
  frequency: number;
  iep: number;
}

const moverListCache = new TtlCache<StockbitMoverItem[]>(20);

const MOVER_BOARDS_QS =
  "filter_stocks=FILTER_STOCKS_TYPE_MAIN_BOARD" +
  "&filter_stocks=FILTER_STOCKS_TYPE_DEVELOPMENT_BOARD" +
  "&filter_stocks=FILTER_STOCKS_TYPE_ACCELERATION_BOARD" +
  "&filter_stocks=FILTER_STOCKS_TYPE_NEW_ECONOMY_BOARD";

export async function fetchStockbitMarketMovers(
  moverType: StockbitMoverType,
  token: string,
  bypassSharedCache = false
): Promise<StockbitMoverItem[]> {
  if (!token) return [];
  const apiType = STOCKBIT_MOVER_QUERY_MAP[moverType];

  const loader = async (): Promise<StockbitMoverItem[]> => {
    try {
      const url = `${BASE_URL}/order-trade/market-mover?mover_type=${apiType}&${MOVER_BOARDS_QS}`;
      const res = await fetch(url, {
        headers: stockbitHeaders(token),
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        data?: {
          mover_list?: Array<{
            stock_detail?: { code?: string; name?: string };
            price?: number;
            change?: { percentage?: number };
            volume?: { raw?: number };
            value?: { raw?: number };
            frequency?: { raw?: number };
            iepiev_detail?: { iep?: { raw?: number } };
          }>;
        };
      };
      const rows = json?.data?.mover_list;
      if (!Array.isArray(rows)) return [];
      const out: StockbitMoverItem[] = [];
      for (const item of rows) {
        const code = String(item?.stock_detail?.code ?? "")
          .trim()
          .toUpperCase();
        if (!code || !/^[A-Z0-9]{2,6}$/.test(code)) continue;
        const price = Number(item?.price ?? 0);
        if (price <= 0) continue;
        out.push({
          ticker: code,
          companyName: String(item?.stock_detail?.name ?? ""),
          price,
          changePercent: Number(item?.change?.percentage ?? 0),
          volume: Math.trunc(Number(item?.volume?.raw ?? 0)),
          value: Number(item?.value?.raw ?? 0),
          frequency: Math.trunc(Number(item?.frequency?.raw ?? 0)),
          iep: Math.trunc(Number(item?.iepiev_detail?.iep?.raw ?? 0)),
        });
      }
      return out;
    } catch {
      return [];
    }
  };

  if (bypassSharedCache) return loader();
  return moverListCache.getOrLoad(apiType, 15_000, loader, {
    shouldCache: (v) => v.length > 0,
  });
}

// ============================================================
// DAILY TECHNICAL SUMMARY DARI CHARTBIT (0-DELAY)
// ============================================================

function avgNumbers(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (const n of arr) sum += n;
  return sum / arr.length;
}

function wilderRsi(closes: number[], period = 14): number {
  if (closes.length <= period) return 50.0;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const currentGain = diff >= 0 ? diff : 0;
    const currentLoss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + currentGain) / period;
    avgLoss = (avgLoss * (period - 1) + currentLoss) / period;
  }
  if (avgLoss === 0) return 100.0;
  const rs = avgGain / avgLoss;
  return Math.max(0, Math.min(100, 100 - 100 / (1 + rs)));
}

/** Hitung DailyTechnicalSummary dari deret candle harian ascending (identik YahooFinanceRepository.kt). */
export function computeDailyTechnicalSummary(
  candles: Candle[]
): DailyTechnicalSummary | null {
  if (candles.length === 0) return null;
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => Math.trunc(c.volume || 0));

  const lastClose = closes[closes.length - 1];
  const lastVolume = volumes[volumes.length - 1] ?? 0;
  const sma5 = closes.length >= 5 ? avgNumbers(closes.slice(-5)) : avgNumbers(closes);
  const sma9 = closes.length >= 9 ? avgNumbers(closes.slice(-9)) : avgNumbers(closes);
  const sma20 = closes.length >= 20 ? avgNumbers(closes.slice(-20)) : avgNumbers(closes);
  const sma50 = closes.length >= 50 ? avgNumbers(closes.slice(-50)) : avgNumbers(closes);

  let maAlignment: string;
  if (lastClose > sma5 && sma5 > sma9 && sma9 > sma20) {
    maAlignment =
      "🟢 PERFECT BULLISH STACK (Harga > MA5 > MA9 > MA20: Super Momentum)";
  } else if (sma5 > sma9 && sma9 > sma20) {
    maAlignment = "🟢 BULLISH TREND (MA5 > MA9 > MA20: Tren Naik Kuat)";
  } else if (sma5 > sma20 && sma9 <= sma20) {
    maAlignment =
      "🟡 GOLDEN CROSS MOMENTUM (MA5 Memotong MA20 ke Atas)";
  } else if (lastClose < sma5 && sma5 < sma9 && sma9 < sma20) {
    maAlignment =
      "🔴 PERFECT BEARISH STACK (Harga < MA5 < MA9 < MA20: Downtrend Kuat)";
  } else if (sma5 < sma20) {
    maAlignment = "🔴 BEARISH PRESSURE (MA5 di Bawah MA20: Tekanan Jual)";
  } else {
    maAlignment = "⚪ KONSOLIDASI / MIXED (Harga Menguji Area MA)";
  }

  const volumeAvg5d = Math.trunc(
    volumes.length >= 5 ? avgNumbers(volumes.slice(-5)) : avgNumbers(volumes)
  );
  const rsi14 = wilderRsi(closes, 14);

  let trend: string;
  if (lastClose > sma20 && lastClose > sma50) {
    trend = "BULLISH UPTREND (Harga di atas MA20 & MA50)";
  } else if (lastClose > sma20 && lastClose <= sma50) {
    trend = "POTENSI REBOUND (Di atas MA20 menguji MA50)";
  } else if (lastClose <= sma20 && lastClose > sma50) {
    trend = "KONSOLIDASI (Di bawah MA20 di atas MA50)";
  } else {
    trend = "BEARISH DOWNTREND (Di bawah MA20 & MA50)";
  }

  const highs = candles.map((c) => c.high).filter((h) => h > 0);
  const lows = candles.map((c) => c.low).filter((l) => l > 0);

  return {
    lastClose,
    sma5,
    sma9,
    sma20,
    sma50,
    rsi14,
    high52w: highs.length > 0 ? Math.max(...highs) : Math.max(...closes),
    low52w: lows.length > 0 ? Math.min(...lows) : Math.min(...closes),
    volumeAvg5d,
    lastVolume,
    trend,
    maAlignment,
  };
}

/**
 * Ambil DailyTechnicalSummary dari candle harian Chartbit 0-delay bila token aktif,
 * dengan fallback otomatis ke Yahoo Finance jika token kosong atau candle tidak tersedia.
 */
export async function fetchStockbitDailyTechnicals(
  ticker: string,
  token: string,
  bypassSharedCache = false
): Promise<DailyTechnicalSummary | null> {
  if (token) {
    const series = await fetchChartbitSeries(ticker, "BULAN6", token, {
      withVolume: true,
      bypassSharedCache,
    });
    if (series.source === "STOCKBIT" && series.candles.length >= 5) {
      const summary = computeDailyTechnicalSummary(series.candles);
      if (summary) return summary;
    }
  }
  return fetchYahooDailyTechnicals(ticker);
}
