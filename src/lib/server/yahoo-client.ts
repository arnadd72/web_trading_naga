import {
  CANDLE_TIMEFRAMES,
  type Candle,
  type CandleTimeframeKey,
} from "@/core/models/technical";
import type { DailyTechnicalSummary } from "@/core/engine/bsjp-scoring-engine";
import { TtlCache } from "@/lib/server/cache";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/data/repository/YahooFinanceRepository.kt`. */

const candleCache = new TtlCache<Candle[]>(400);
const dailyCache = new TtlCache<DailyTechnicalSummary | null>(300);

const CANDLE_TTL_MS = 60_000;
const DAILY_TTL_MS = 300_000;

function parseYahooCandles(json: unknown): Candle[] {
  try {
    const root = json as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
    const r0 = root.chart?.result?.[0];
    const ts = r0?.timestamp;
    const q0 = r0?.indicators?.quote?.[0];
    if (!ts || !q0?.open || !q0?.high || !q0?.low || !q0?.close) return [];

    const out: Candle[] = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q0.open[i];
      const h = q0.high[i];
      const l = q0.low[i];
      const c = q0.close[i];
      if (o == null || h == null || l == null || c == null) continue;
      const v = q0.volume?.[i] ?? 0;
      out.push({
        timestamp: ts[i],
        open: o,
        high: h,
        low: l,
        close: c,
        volume: Math.trunc(v || 0),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function calculateRsi(closes: number[], period = 14): number {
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

function avg(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (const n of arr) sum += n;
  return sum / arr.length;
}

export async function fetchYahooCandles(
  ticker: string,
  timeframe: CandleTimeframeKey = "BULAN3",
  force = false
): Promise<Candle[]> {
  const clean = ticker.trim().toUpperCase().replace(/\.JK$/i, "");
  const tf = CANDLE_TIMEFRAMES[timeframe];
  const key = `${clean}|${tf.cacheKey}`;

  return candleCache.getOrLoad(
    key,
    CANDLE_TTL_MS,
    async () => {
      try {
        const symbol = `${clean}.JK`;
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${tf.interval}&range=${tf.range}`;
        const res = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) return [];
        const json = await res.json();
        return parseYahooCandles(json);
      } catch {
        return [];
      }
    },
    { force, shouldCache: (arr) => arr.length > 0 }
  );
}

export async function fetchYahooDailyTechnicals(
  ticker: string,
  force = false
): Promise<DailyTechnicalSummary | null> {
  const clean = ticker.trim().toUpperCase().replace(/\.JK$/i, "");

  return dailyCache.getOrLoad(
    clean,
    DAILY_TTL_MS,
    async () => {
      try {
        const symbol = `${clean}.JK`;
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=3mo`;
        const res = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) return null;
        const root = (await res.json()) as {
          chart?: {
            result?: Array<{
              meta?: { fiftyTwoWeekHigh?: number; fiftyTwoWeekLow?: number };
              indicators?: {
                quote?: Array<{
                  close?: Array<number | null>;
                  volume?: Array<number | null>;
                }>;
              };
            }>;
          };
        };
        const r0 = root.chart?.result?.[0];
        const q0 = r0?.indicators?.quote?.[0];
        if (!q0?.close) return null;

        const closes: number[] = [];
        const volumes: number[] = [];
        for (let i = 0; i < q0.close.length; i++) {
          const c = q0.close[i];
          if (c != null) {
            closes.push(c);
            volumes.push(Math.trunc(q0.volume?.[i] ?? 0));
          }
        }
        if (closes.length === 0) return null;

        const lastClose = closes[closes.length - 1];
        const lastVolume = volumes[volumes.length - 1] ?? 0;
        const sma5 = closes.length >= 5 ? avg(closes.slice(-5)) : avg(closes);
        const sma9 = closes.length >= 9 ? avg(closes.slice(-9)) : avg(closes);
        const sma20 = closes.length >= 20 ? avg(closes.slice(-20)) : avg(closes);
        const sma50 = closes.length >= 50 ? avg(closes.slice(-50)) : avg(closes);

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
          maAlignment =
            "🔴 BEARISH PRESSURE (MA5 di Bawah MA20: Tekanan Jual)";
        } else {
          maAlignment = "⚪ KONSOLIDASI / MIXED (Harga Menguji Area MA)";
        }

        const volumeAvg5d = Math.trunc(
          volumes.length >= 5 ? avg(volumes.slice(-5)) : avg(volumes)
        );
        const rsi14 = calculateRsi(closes, 14);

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

        const metaHi = r0?.meta?.fiftyTwoWeekHigh ?? 0;
        const metaLo = r0?.meta?.fiftyTwoWeekLow ?? 0;

        return {
          lastClose,
          sma5,
          sma9,
          sma20,
          sma50,
          rsi14,
          high52w: metaHi > 0 ? metaHi : Math.max(...closes),
          low52w: metaLo > 0 ? metaLo : Math.min(...closes),
          volumeAvg5d,
          lastVolume,
          trend,
          maAlignment,
        };
      } catch {
        return null;
      }
    },
    { force, shouldCache: (v) => v !== null }
  );
}
