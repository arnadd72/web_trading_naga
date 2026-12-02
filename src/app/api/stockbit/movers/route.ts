import { NextResponse } from "next/server";
import { MarketSession, getWibParts } from "@/core/engine/market-session";
import { OrderFlowAnalyzer } from "@/core/engine/order-flow-analyzer";
import { ScoringEngine } from "@/core/engine/scoring-engine";
import { TechnicalAnalyzer } from "@/core/engine/technical-analyzer";
import { BSJPScoringEngine } from "@/core/engine/bsjp-scoring-engine";
import { BsjpIepPlan } from "@/core/engine/bsjp-iep-plan";
import type { OrderBookSnapshot } from "@/core/models/orderbook";
import type { StockAnalysis } from "@/core/models/analysis";
import { selectTopBsjpCandidates } from "@/lib/bsjp-lock";
import {
  fetchChartbitSeries,
  fetchStockbitBandarDetector,
  fetchStockbitDailyTechnicals,
  fetchStockbitLiveBook,
  fetchStockbitMarketMovers,
  liveBookToSnapshot,
  recordOrderBookSnapshot,
  type StockbitMoverType,
} from "@/lib/server/stockbit-client";
import { resolveStockbitToken } from "@/lib/server/stockbit-token";
import { fetchActiveMoversUniverse } from "@/lib/server/tradingview-client";
import { sanitizeTickerList } from "@/lib/server/cache";
import { requireApiSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";

interface TargetRow {
  ticker: string;
  companyName: string;
  close: number;
  changePercent: number;
  volume: number;
  high: number;
  low: number;
  inPrimaryFeed: boolean;
  inBsjpUniverse: boolean;
}

function syntheticSnapshotFromUniverse(row: {
  ticker: string;
  close: number;
  changePercent: number;
  volume: number;
}): OrderBookSnapshot {
  const price = Math.max(1, Math.round(row.close));
  const tick =
    price < 200 ? 1 : price < 500 ? 2 : price < 2000 ? 5 : price < 5000 ? 10 : 25;
  const baseLot = Math.max(100, Math.trunc(row.volume / 100 / 40));
  const bidBias = row.changePercent >= 0 ? 1.25 : 0.85;
  const offerBias = row.changePercent >= 0 ? 0.85 : 1.25;

  const bidLevels = Array.from({ length: 5 }, (_, i) => ({
    price: Math.max(1, price - (i + 1) * tick),
    lot: Math.max(10, Math.trunc(baseLot * bidBias * (1 - i * 0.1))),
    frequency: 15,
  }));
  const offerLevels = Array.from({ length: 5 }, (_, i) => ({
    price: price + i * tick,
    lot: Math.max(10, Math.trunc(baseLot * offerBias * (1 - i * 0.08))),
    frequency: 15,
  }));

  return {
    ticker: row.ticker,
    lastPrice: price,
    changePercent: row.changePercent,
    timestamp: Date.now(),
    bidLevels,
    offerLevels,
    totalBidLot: bidLevels.reduce((a, b) => a + b.lot, 0),
    totalOfferLot: offerLevels.reduce((a, b) => a + b.lot, 0),
    araPrice: 0,
    arbPrice: 0,
  };
}

async function mapBatched<T, R>(
  items: T[],
  batchSize: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const res = await Promise.all(chunk.map(fn));
    out.push(...res);
  }
  return out;
}

export async function GET(req: Request) {
  const denied = requireApiSession(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const sortParam = url.searchParams.get("sort") || "frequency";
  const sbMoverType: StockbitMoverType =
    sortParam === "frequency"
      ? "TOP_FREQUENCY"
      : sortParam === "value"
        ? "TOP_VALUE"
        : sortParam === "volume"
          ? "TOP_VOLUME"
          : "TOP_GAINER";
  const tvSortBy =
    sortParam === "value" || sortParam === "frequency"
      ? "Value.Traded"
      : sortParam === "volume"
        ? "volume"
        : "change";
  const limit = Math.min(20, Math.max(5, Number(url.searchParams.get("limit") || 15)));
  const manualTickers = sanitizeTickerList(url.searchParams.get("tickers"), 15);
  const extraTickers = sanitizeTickerList(url.searchParams.get("extraTickers"), 15);
  const lockedTickers = sanitizeTickerList(url.searchParams.get("lockedTickers"), 5);
  const includeBsjp = url.searchParams.get("bsjp") === "1";
  const bsjpUniverse = url.searchParams.get("bsjpUniverse") === "1";

  const resolved = await resolveStockbitToken(req.headers);
  const token = resolved.valid ? resolved.token : "";
  const bypassSharedCache = resolved.source === "USER_OVERRIDE";
  const session = MarketSession.getCurrentSession();
  const bsjpStage = MarketSession.getBsjpStage();
  const wib = getWibParts();

  // 1. Bangun daftar target utama + gabungan universe BSJP (identik Android: Manual + Stockbit Top Frequency + Top Value)
  const targetMap = new Map<string, TargetRow>();

  const upsertTarget = (row: TargetRow) => {
    const existing = targetMap.get(row.ticker);
    if (existing) {
      existing.inPrimaryFeed = existing.inPrimaryFeed || row.inPrimaryFeed;
      existing.inBsjpUniverse = existing.inBsjpUniverse || row.inBsjpUniverse;
      if (!existing.companyName && row.companyName) existing.companyName = row.companyName;
      if (existing.close <= 0 && row.close > 0) existing.close = row.close;
      if (existing.volume <= 0 && row.volume > 0) existing.volume = row.volume;
    } else {
      targetMap.set(row.ticker, row);
    }
  };

  if (manualTickers.length > 0) {
    for (const t of manualTickers) {
      upsertTarget({
        ticker: t,
        companyName: "",
        close: 0,
        changePercent: 0,
        volume: 0,
        high: 0,
        low: 0,
        inPrimaryFeed: true,
        inBsjpUniverse: includeBsjp,
      });
    }
  } else {
    const sbPrimary = token
      ? await fetchStockbitMarketMovers(sbMoverType, token, bypassSharedCache)
      : [];
    if (sbPrimary.length > 0) {
      for (const item of sbPrimary.slice(0, limit)) {
        upsertTarget({
          ticker: item.ticker,
          companyName: item.companyName,
          close: item.price,
          changePercent: item.changePercent,
          volume: item.volume,
          high: 0,
          low: 0,
          inPrimaryFeed: true,
          inBsjpUniverse: includeBsjp && !bsjpUniverse,
        });
      }
    } else {
      const moversUniverse = await fetchActiveMoversUniverse(tvSortBy, limit);
      for (const row of moversUniverse.slice(0, limit)) {
        upsertTarget({
          ticker: row.ticker,
          companyName: row.companyName,
          close: row.close,
          changePercent: row.changePercent,
          volume: row.volume,
          high: row.high,
          low: row.low,
          inPrimaryFeed: true,
          // Jangan masukkan Top Gainer TradingView ke BSJP bila bsjpUniverse=1 aktif
          inBsjpUniverse: includeBsjp && !bsjpUniverse,
        });
      }
    }
  }

  // Untuk BSJP: gunakan persis universe Android (`movers_injector.js`: Top Frequency 30 + Top Value 30 -> maks 45 unik)
  // digabung dengan Manual Watchlist (`extraTickers`), TANPA Top Gainer / Top Volume TradingView.
  if (includeBsjp) {
    for (const t of extraTickers) {
      upsertTarget({
        ticker: t,
        companyName: "",
        close: 0,
        changePercent: 0,
        volume: 0,
        high: 0,
        low: 0,
        inPrimaryFeed: false,
        inBsjpUniverse: true,
      });
    }

    if (bsjpUniverse) {
      const [sbFreq, sbVal] = token
        ? await Promise.all([
            fetchStockbitMarketMovers("TOP_FREQUENCY", token, bypassSharedCache),
            fetchStockbitMarketMovers("TOP_VALUE", token, bypassSharedCache),
          ])
        : [[], []];

      if (sbFreq.length > 0 || sbVal.length > 0) {
        // Prioritas 1: Top Frequency (30 teratas), Prioritas 2: Top Value (30 teratas) -> maks 45 unik (1:1 movers_injector.js)
        const mergedSb = [...sbFreq.slice(0, 30), ...sbVal.slice(0, 30)];
        let added = 0;
        const seenSb = new Set<string>();
        for (const item of mergedSb) {
          if (added >= 45) break;
          if (seenSb.has(item.ticker)) continue;
          seenSb.add(item.ticker);
          added++;
          upsertTarget({
            ticker: item.ticker,
            companyName: item.companyName,
            close: item.price,
            changePercent: item.changePercent,
            volume: item.volume,
            high: 0,
            low: 0,
            inPrimaryFeed: false,
            inBsjpUniverse: true,
          });
        }
      } else {
        // Fallback mode DELAY (tanpa token): pakai TradingView Top Value + Volume
        const [topValue, topVolume] = await Promise.all([
          fetchActiveMoversUniverse("Value.Traded", 20),
          fetchActiveMoversUniverse("volume", 15),
        ]);
        for (const row of [...topValue, ...topVolume]) {
          upsertTarget({
            ticker: row.ticker,
            companyName: row.companyName,
            close: row.close,
            changePercent: row.changePercent,
            volume: row.volume,
            high: row.high,
            low: row.low,
            inPrimaryFeed: false,
            inBsjpUniverse: true,
          });
        }
      }
    }

    // Pastikan ticker yang sedang terkunci FINAL tetap ikut diambil live book-nya untuk update IEP +1 tick
    for (const t of lockedTickers) {
      upsertTarget({
        ticker: t,
        companyName: "",
        close: 0,
        changePercent: 0,
        volume: 0,
        high: 0,
        low: 0,
        inPrimaryFeed: false,
        inBsjpUniverse: false,
      });
    }
  }

  const targets = Array.from(targetMap.values());

  let liveBookHits = 0;
  let liveCandleHits = 0;

  const analyzed = await mapBatched(targets, 10, async (row) => {
    const [book, series, bandar, daily] = await Promise.all([
      token
        ? fetchStockbitLiveBook(row.ticker, token, 8_000, bypassSharedCache)
        : Promise.resolve(null),
      fetchChartbitSeries(row.ticker, "INTRADAY", token, {
        withVolume: true,
        bypassSharedCache,
      }),
      token
        ? fetchStockbitBandarDetector(
            row.ticker,
            token,
            "LATEST",
            bypassSharedCache
          )
        : Promise.resolve(null),
      row.inBsjpUniverse
        ? fetchStockbitDailyTechnicals(row.ticker, token, bypassSharedCache)
        : Promise.resolve(null),
    ]);

    if (book) liveBookHits++;
    if (series.source === "STOCKBIT") liveCandleHits++;

    const lastCandle = series.candles[series.candles.length - 1];
    const fallbackClose =
      row.close > 0 ? row.close : lastCandle?.close ?? 0;

    const snapshot: OrderBookSnapshot | null = book
      ? liveBookToSnapshot(book)
      : fallbackClose > 0
        ? syntheticSnapshotFromUniverse({
            ticker: row.ticker,
            close: fallbackClose,
            changePercent: row.changePercent,
            volume: row.volume || lastCandle?.volume || 1_000_000,
          })
        : null;

    if (!snapshot) return null;

    const tech = TechnicalAnalyzer.analyze(
      row.ticker,
      series.candles,
      snapshot.lastPrice
    );
    const snapHistory = recordOrderBookSnapshot(
      row.ticker,
      snapshot,
      bypassSharedCache
    );
    const of = OrderFlowAnalyzer.analyze(row.ticker, snapHistory);
    const effectiveSnapshots = book ? 6 : series.candles.length >= 26 ? 5 : 1;

    const analysis: StockAnalysis = ScoringEngine.generateAnalysis(
      snapshot,
      of,
      tech,
      session,
      null,
      effectiveSnapshots,
      null,
      bandar
    );

    let bsjpAnalysis: StockAnalysis | null = null;
    if (row.inBsjpUniverse) {
      // Port 1:1 OrderBookRepository.kt (line 2220-2223):
      // Prioritaskan todayHigh & todayLow dari candle intraday sesi hari ini, bukan TradingView delayed.
      const todayHigh =
        tech.todayHigh > 0 ? tech.todayHigh : book?.high || row.high || 0;
      const todayLow =
        tech.todayLow > 0 ? tech.todayLow : book?.low || row.low || 0;
      const prevClose = book?.previous ?? 0;

      const cand = BSJPScoringEngine.evaluate(
        row.ticker,
        snapshot,
        tech,
        bandar,
        daily,
        todayHigh,
        todayLow,
        prevClose
      );
      if (cand) {
        let mapped = BSJPScoringEngine.toStockAnalysis(cand, analysis);
        if (book && (book.iep > 0 || book.last > 0)) {
          mapped = BsjpIepPlan.apply(
            mapped,
            book.iep > 0 ? book.iep : null,
            book.last > 0 ? book.last : null,
            wib.minutesOfDay,
            true
          );
        }
        bsjpAnalysis = mapped;
      }
    }

    return {
      ticker: row.ticker,
      companyName: row.companyName,
      liveBook: book !== null,
      candleSource: series.source,
      book,
      analysis,
      bsjpAnalysis,
      inPrimaryFeed: row.inPrimaryFeed,
      inBsjpUniverse: row.inBsjpUniverse,
    };
  });

  const valid = analyzed.filter((x): x is NonNullable<typeof x> => x !== null);
  const primaryItems = valid
    .filter((x) => x.inPrimaryFeed)
    .map(({ inPrimaryFeed: _drop, inBsjpUniverse: _drop2, ...rest }) => rest)
    .sort((a, b) => b.analysis.score - a.analysis.score);

  // Terapkan aturan BSJP 1:1 Android: Top 3 kandidat murni, atau fallback Top 3 scalping sore (`BSJP_FALLBACK`)
  // Hanya dari universe BSJP (Manual + Top Frequency + Top Value), tidak tercampur Top Gainer TradingView.
  const bsjpPool = valid.filter((x) => x.inBsjpUniverse);
  const pureBsjp = bsjpPool
    .map((x) => x.bsjpAnalysis)
    .filter((x): x is StockAnalysis => x !== null);
  const allScalping = bsjpPool.map((x) => x.analysis);
  const bsjpSelection = selectTopBsjpCandidates(pureBsjp, allScalping, 3);

  // Jika fallback ke scalping sore pada jam pre-closing, tetap terapkan BsjpIepPlan.apply bila ada live book
  const byTickerBook = new Map(valid.map((x) => [x.ticker, x.book]));
  const bsjpList = bsjpSelection.items.map((item) => {
    const book = byTickerBook.get(item.ticker);
    if (book && (book.iep > 0 || book.last > 0)) {
      return BsjpIepPlan.apply(
        item,
        book.iep > 0 ? book.iep : null,
        book.last > 0 ? book.last : null,
        wib.minutesOfDay,
        true
      );
    }
    return item;
  });

  // Update IEP khusus untuk ticker yang sedang terkunci FINAL di client (identik `applyBsjpIepPlan(locked)`)
  const lockedBooks: Record<string, { iep: number; last: number; minutesOfDay: number }> = {};
  for (const t of lockedTickers) {
    const b = byTickerBook.get(t);
    if (b && (b.iep > 0 || b.last > 0)) {
      lockedBooks[t] = { iep: b.iep, last: b.last, minutesOfDay: wib.minutesOfDay };
    }
  }

  return NextResponse.json({
    session,
    bsjpStage,
    bsjpIsFallback: bsjpSelection.isFallback,
    bsjpScannedCount: valid.length,
    feedMode: liveBookHits > 0 || liveCandleHits > 0 ? "LIVE" : "DELAY",
    tokenSource: resolved.source,
    liveBookHits,
    liveCandleHits,
    updatedAt: Date.now(),
    items: primaryItems,
    bsjp: bsjpList,
    lockedBooks,
  });
}
