import { NextResponse } from "next/server";
import { sanitizeTicker } from "@/lib/server/cache";
import { fetchIpotBrokerReading } from "@/lib/server/ipot-client";
import { requireApiSession } from "@/lib/server/session";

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
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get("days") || 30)));
  const reading = await fetchIpotBrokerReading(ticker, days);
  return NextResponse.json({
    ticker,
    days,
    found: reading !== null,
    reading,
  });
}
