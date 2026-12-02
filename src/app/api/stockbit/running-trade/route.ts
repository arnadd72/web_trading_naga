import { NextResponse } from "next/server";
import { sanitizeTicker } from "@/lib/server/cache";
import { requireApiSession } from "@/lib/server/session";
import { fetchStockbitRunningTrade } from "@/lib/server/stockbit-client";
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

  const resolved = await resolveStockbitToken(req.headers);
  if (!resolved.valid) {
    return NextResponse.json({ ticker, live: false, tape: null });
  }

  const bypass = resolved.source === "USER_OVERRIDE";
  const tape = await fetchStockbitRunningTrade(ticker, resolved.token, bypass);

  return NextResponse.json({
    ticker,
    live: tape !== null,
    tape,
  });
}
