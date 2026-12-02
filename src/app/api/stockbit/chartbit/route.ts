import { NextResponse } from "next/server";
import {
  CANDLE_TIMEFRAMES,
  type CandleTimeframeKey,
} from "@/core/models/technical";
import { sanitizeTicker } from "@/lib/server/cache";
import { hasValidAdminSecret, requireApiSession } from "@/lib/server/session";
import { fetchChartbitSeries } from "@/lib/server/stockbit-client";
import { resolveStockbitToken } from "@/lib/server/stockbit-token";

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

  const tfRaw = (url.searchParams.get("tf") || "INTRADAY").toUpperCase();
  const tf: CandleTimeframeKey =
    tfRaw in CANDLE_TIMEFRAMES ? (tfRaw as CandleTimeframeKey) : "INTRADAY";
  const withVolume = url.searchParams.get("withVolume") !== "0";
  const force = url.searchParams.get("force") === "1" && hasValidAdminSecret(req);

  const resolved = await resolveStockbitToken(req.headers);
  const bypassSharedCache = resolved.source === "USER_OVERRIDE";
  const series = await fetchChartbitSeries(
    ticker,
    tf,
    resolved.valid ? resolved.token : "",
    { withVolume, force, bypassSharedCache }
  );

  return NextResponse.json({
    ticker,
    timeframe: tf,
    source: series.source,
    live: series.source === "STOCKBIT",
    diag: series.diag,
    candles: series.candles,
  });
}
