import { NextResponse } from "next/server";
import { sanitizeTicker } from "@/lib/server/cache";
import { requireApiSession } from "@/lib/server/session";
import {
  fetchChartbitSeries,
  fetchStockbitLiveBook,
} from "@/lib/server/stockbit-client";
import { resolveStockbitToken } from "@/lib/server/stockbit-token";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireApiSession(req);
  if (denied) return denied;

  const resolved = await resolveStockbitToken(req.headers);
  const bypass = resolved.source === "USER_OVERRIDE";
  const url = new URL(req.url);
  const testTicker = sanitizeTicker(url.searchParams.get("test"));

  let probe: {
    ticker: string;
    candleSource: "STOCKBIT" | "YAHOO";
    candleCount: number;
    lastClose: number;
    diag: string;
    orderbookLive: boolean;
    lastPrice: number;
  } | null = null;

  if (testTicker) {
    const [series, book] = await Promise.all([
      fetchChartbitSeries(testTicker, "INTRADAY", resolved.valid ? resolved.token : "", {
        withVolume: true,
        force: bypass,
        bypassSharedCache: bypass,
      }),
      resolved.valid
        ? fetchStockbitLiveBook(testTicker, resolved.token, 8_000, bypass)
        : Promise.resolve(null),
    ]);
    const lastCandle = series.candles[series.candles.length - 1];
    probe = {
      ticker: testTicker,
      candleSource: series.source,
      candleCount: series.candles.length,
      lastClose: lastCandle?.close ?? 0,
      diag: series.diag,
      orderbookLive: book !== null,
      lastPrice: book?.last ?? lastCandle?.close ?? 0,
    };
  }

  return NextResponse.json({
    live: resolved.valid,
    source: resolved.source,
    expMs: resolved.expMs,
    expiresInMinutes: resolved.expiresInMinutes,
    probe,
  });
}
