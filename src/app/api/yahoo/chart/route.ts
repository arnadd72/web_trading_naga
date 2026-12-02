import { NextResponse } from "next/server";
import {
  CANDLE_TIMEFRAMES,
  type CandleTimeframeKey,
} from "@/core/models/technical";
import { sanitizeTicker } from "@/lib/server/cache";
import { requireApiSession } from "@/lib/server/session";
import {
  fetchYahooCandles,
  fetchYahooDailyTechnicals,
} from "@/lib/server/yahoo-client";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireApiSession(req);
  if (denied) return denied;
  const url = new URL(req.url);
  const ticker = sanitizeTicker(url.searchParams.get("ticker"));
  if (!ticker) {
    return NextResponse.json(
      { error: "Parameter ticker tidak valid." },
      { status: 400 }
    );
  }
  const tfRaw = (url.searchParams.get("tf") || "BULAN3").toUpperCase();
  const tf: CandleTimeframeKey =
    tfRaw in CANDLE_TIMEFRAMES ? (tfRaw as CandleTimeframeKey) : "BULAN3";
  const wantSummary = url.searchParams.get("dailySummary") === "1";

  const [candles, dailySummary] = await Promise.all([
    fetchYahooCandles(ticker, tf),
    wantSummary ? fetchYahooDailyTechnicals(ticker) : Promise.resolve(null),
  ]);

  return NextResponse.json({
    ticker,
    timeframe: tf,
    source: "YAHOO",
    candles,
    dailySummary,
  });
}
