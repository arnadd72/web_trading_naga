import { NextResponse } from "next/server";
import { sanitizeTickerList } from "@/lib/server/cache";
import { requireApiSession } from "@/lib/server/session";
import { fetchStockbitLiveBook } from "@/lib/server/stockbit-client";
import { resolveStockbitToken } from "@/lib/server/stockbit-token";
import { fetchTvQuotes } from "@/lib/server/tradingview-client";

export const dynamic = "force-dynamic";

/**
 * Kuotasi ringan untuk Alert Harga.
 * Prioritas: orderbook realtime (jika feed aktif) -> fallback TradingView delayed.
 */
export async function GET(req: Request) {
  const denied = requireApiSession(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const tickers = sanitizeTickerList(url.searchParams.get("tickers"), 20);
  if (tickers.length === 0) {
    return NextResponse.json({ quotes: {}, live: false });
  }

  const resolved = await resolveStockbitToken(req.headers);
  const bypass = resolved.source === "USER_OVERRIDE";

  const quotes: Record<
    string,
    { price: number; changePercent: number; source: "LIVE" | "DELAY" }
  > = {};

  if (resolved.valid) {
    const books = await Promise.all(
      tickers.map((t) => fetchStockbitLiveBook(t, resolved.token, 5_000, bypass))
    );
    tickers.forEach((t, i) => {
      const b = books[i];
      if (b && b.last > 0) {
        quotes[t] = {
          price: b.last,
          changePercent: b.changePercent,
          source: "LIVE",
        };
      }
    });
  }

  const missing = tickers.filter((t) => !quotes[t]);
  if (missing.length > 0) {
    const tv = await fetchTvQuotes(missing);
    for (const t of missing) {
      const q = tv[t];
      if (q) {
        quotes[t] = {
          price: q.price,
          changePercent: q.changePercent,
          source: "DELAY",
        };
      }
    }
  }

  const live = Object.values(quotes).some((q) => q.source === "LIVE");
  return NextResponse.json({ quotes, live, updatedAt: Date.now() });
}
