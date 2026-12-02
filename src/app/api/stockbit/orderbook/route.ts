import { NextResponse } from "next/server";
import { OrderFlowAnalyzer } from "@/core/engine/order-flow-analyzer";
import { sanitizeTicker, sanitizeTickerList } from "@/lib/server/cache";
import { requireApiSession } from "@/lib/server/session";
import {
  fetchStockbitLiveBook,
  fetchStockbitTradeBookTotals,
  liveBookToSnapshot,
  recordOrderBookSnapshot,
} from "@/lib/server/stockbit-client";
import { resolveStockbitToken } from "@/lib/server/stockbit-token";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireApiSession(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const single = sanitizeTicker(url.searchParams.get("ticker"));
  const batch = sanitizeTickerList(url.searchParams.get("tickers"), 15);
  const resolved = await resolveStockbitToken(req.headers);
  const bypass = resolved.source === "USER_OVERRIDE";

  if (single) {
    const [book, tbTotals] = resolved.valid
      ? await Promise.all([
          fetchStockbitLiveBook(single, resolved.token, 8_000, bypass),
          fetchStockbitTradeBookTotals(single, resolved.token, bypass),
        ])
      : [null, null];

    const snapshot = book ? liveBookToSnapshot(book) : null;
    const orderFlow = snapshot
      ? (() => {
          const hist = recordOrderBookSnapshot(single, snapshot, bypass);
          const base = OrderFlowAnalyzer.analyze(single, hist);
          return tbTotals
            ? OrderFlowAnalyzer.enrichWithTradeBook(
                base,
                tbTotals.buyValueRaw,
                tbTotals.sellValueRaw,
                tbTotals.buyLot,
                tbTotals.sellLot
              )
            : base;
        })()
      : null;

    return NextResponse.json({
      live: book !== null,
      source: book ? "STOCKBIT" : "NONE",
      book,
      snapshot,
      orderFlow,
    });
  }

  if (batch.length > 0) {
    const books = resolved.valid
      ? await Promise.all(
          batch.map((t) => fetchStockbitLiveBook(t, resolved.token, 8_000, bypass))
        )
      : batch.map(() => null);
    const items: Record<
      string,
      {
        book: Awaited<ReturnType<typeof fetchStockbitLiveBook>>;
        snapshot: ReturnType<typeof liveBookToSnapshot> | null;
      }
    > = {};
    let liveCount = 0;
    batch.forEach((t, i) => {
      const b = books[i];
      if (b) liveCount++;
      items[t] = { book: b, snapshot: b ? liveBookToSnapshot(b) : null };
    });
    return NextResponse.json({
      live: liveCount > 0,
      liveCount,
      items,
    });
  }

  return NextResponse.json(
    { error: "Parameter ticker atau tickers wajib valid (3-6 alfanumerik)." },
    { status: 400 }
  );
}
