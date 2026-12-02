import { NextResponse } from "next/server";
import { sanitizeTicker } from "@/lib/server/cache";
import { requireApiSession } from "@/lib/server/session";
import { fetchStockbitBandarDetector } from "@/lib/server/stockbit-client";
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
  const periodRaw = (url.searchParams.get("period") || "LATEST").toUpperCase();
  const period = periodRaw === "ONE_WEEK" ? "ONE_WEEK" : "LATEST";

  const resolved = await resolveStockbitToken(req.headers);
  if (!resolved.valid) {
    return NextResponse.json({
      ticker,
      live: false,
      bandar: null,
      reason: "Feed realtime belum aktif.",
    });
  }

  const bandar = await fetchStockbitBandarDetector(
    ticker,
    resolved.token,
    period,
    resolved.source === "USER_OVERRIDE"
  );
  return NextResponse.json({
    ticker,
    live: bandar !== null,
    bandar,
  });
}
