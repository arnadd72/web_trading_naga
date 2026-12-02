import { NextResponse } from "next/server";
import { AccumulationEngine } from "@/core/engine/accumulation-engine";
import { AraHunterEngine } from "@/core/engine/ara-hunter-engine";
import { getWibParts } from "@/core/engine/market-session";
import { MarketRegime } from "@/core/engine/market-regime";
import {
  ScreenerScoringEngine,
  type ScreenerScore,
} from "@/core/engine/screener-scoring-engine";
import { SwingRiskPlanner } from "@/core/engine/swing-risk-plan";
import { TRADING_STYLES, type TradingStyleKey } from "@/core/engine/trading-style";
import {
  SCREENER_PRESETS,
  ScreenerLivePrice,
  type CandleSource,
  type ScreenerPresetKey,
  type ScreenerStock,
} from "@/core/models/screener";
import { hasValidAdminSecret, requireApiSession } from "@/lib/server/session";
import {
  CANDLE_TIMEFRAMES,
  type CandleTimeframeKey,
} from "@/core/models/technical";
import { fetchIpotBrokerReading } from "@/lib/server/ipot-client";
import {
  fetchChartbitSeries,
  fetchStockbitLiveBook,
  fetchStockbitMarketMovers,
  type StockbitMoverItem,
} from "@/lib/server/stockbit-client";
import { resolveStockbitToken } from "@/lib/server/stockbit-token";
import {
  fetchAccumulationUniverse,
  fetchAraUniverse,
  fetchIhsgSnapshot,
  fetchScreenerPreset,
  searchIdxStocks,
} from "@/lib/server/tradingview-client";

export const dynamic = "force-dynamic";

export interface ScoredScreenerItem {
  stock: ScreenerStock;
  score: ScreenerScore;
  deepAnalyzed: boolean;
  candleSource: CandleSource;
  livePrice: number;
  liveChangePercent: number;
  swingPlan: ReturnType<typeof SwingRiskPlanner.build>;
}

const VALID_PRESET_KEYS = new Set<string>(SCREENER_PRESETS.map((p) => p.key));

async function resolveLiveRegime(token: string, bypassSharedCache: boolean) {
  const [ihsgSnap, liveIhsg] = await Promise.all([
    fetchIhsgSnapshot(),
    token
      ? fetchStockbitLiveBook("IHSG", token, 15_000, bypassSharedCache)
      : Promise.resolve(null),
  ]);
  const hasLive = liveIhsg !== null && liveIhsg.last > 0;
  const regime = MarketRegime.evaluate(
    ihsgSnap,
    hasLive ? liveIhsg.last : 0,
    hasLive ? liveIhsg.changePercent : null
  );
  const ihsg =
    ihsgSnap && hasLive
      ? {
          ...ihsgSnap,
          close: liveIhsg.last,
          changePercent: liveIhsg.changePercent,
        }
      : ihsgSnap;
  return { ihsg, regime };
}

export async function GET(req: Request) {
  const denied = requireApiSession(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const mode = (url.searchParams.get("mode") || "naga").toLowerCase();
  const force = url.searchParams.get("force") === "1" && hasValidAdminSecret(req);
  const resolved = await resolveStockbitToken(req.headers);
  const token = resolved.valid ? resolved.token : "";
  const bypassSharedCache = resolved.source === "USER_OVERRIDE";

  if (mode === "ihsg") {
    const { ihsg, regime } = await resolveLiveRegime(token, bypassSharedCache);
    return NextResponse.json({ ihsg, regime, updatedAt: Date.now() });
  }

  if (mode === "ara") {
    const phase = AraHunterEngine.currentPhase();
    const minChange = phase === "KANDIDAT_BESOK" ? 12.0 : 5.0;
    const [{ ihsg, regime }, tvRows, sbGainers, sbFreq] = await Promise.all([
      resolveLiveRegime(token, bypassSharedCache),
      fetchAraUniverse(minChange, 60),
      token
        ? fetchStockbitMarketMovers("TOP_GAINER", token, bypassSharedCache)
        : Promise.resolve([]),
      token
        ? fetchStockbitMarketMovers("TOP_FREQUENCY", token, bypassSharedCache)
        : Promise.resolve([]),
    ]);
    const pressured = regime?.isPressured ?? false;

    const tvByTicker = new Map(tvRows.map((r) => [r.ticker, r]));
    const moverByTicker = new Map<string, StockbitMoverItem>();
    for (const m of [...sbGainers, ...sbFreq]) {
      if (m.changePercent >= minChange && !moverByTicker.has(m.ticker)) {
        moverByTicker.set(m.ticker, m);
      }
    }

    const allTickers = Array.from(
      new Set([...moverByTicker.keys(), ...tvByTicker.keys()])
    )
      .sort((a, b) => {
        const chgA =
          moverByTicker.get(a)?.changePercent ??
          tvByTicker.get(a)?.changePercent ??
          0;
        const chgB =
          moverByTicker.get(b)?.changePercent ??
          tvByTicker.get(b)?.changePercent ??
          0;
        return chgB - chgA;
      })
      .slice(0, 24);

    const candidates = (
      await Promise.all(
        allTickers.map(async (ticker) => {
          const tvRow = tvByTicker.get(ticker) ?? null;
          const mover = moverByTicker.get(ticker);
          const [book, dailySeries] = await Promise.all([
            token
              ? fetchStockbitLiveBook(ticker, token, 8_000, bypassSharedCache)
              : Promise.resolve(null),
            fetchChartbitSeries(ticker, "BULAN3", token, {
              withVolume: true,
              bypassSharedCache,
            }),
          ]);
          return AraHunterEngine.evaluate(
            ticker,
            mover?.companyName || tvRow?.companyName || "",
            tvRow,
            book,
            dailySeries.candles,
            phase,
            getWibParts().minutesOfDay,
            pressured,
            mover ? Math.round(mover.price) : 0,
            mover ? mover.changePercent : 0
          );
        })
      )
    )
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.oddsPct - a.oddsPct);

    return NextResponse.json({
      mode: "ara",
      phase,
      ihsg,
      regime,
      live: token.length > 0,
      updatedAt: Date.now(),
      candidates,
    });
  }

  if (mode === "accumulation") {
    const [{ ihsg, regime }, universe] = await Promise.all([
      resolveLiveRegime(token, bypassSharedCache),
      fetchAccumulationUniverse(),
    ]);
    const pressured = regime?.isPressured ?? false;
    const topRows = universe.slice(0, 16);

    const results = (
      await Promise.all(
        topRows.map(async (row) => {
          const [dailySeries, book, bandar] = await Promise.all([
            fetchChartbitSeries(row.ticker, "BULAN6", token, {
              withVolume: true,
              bypassSharedCache,
            }),
            token
              ? fetchStockbitLiveBook(row.ticker, token, 8_000, bypassSharedCache)
              : Promise.resolve(null),
            fetchIpotBrokerReading(row.ticker, 30),
          ]);
          const livePrice = book?.last ?? Math.round(row.close);
          const liveChange = book ? book.changePercent : row.changePercent;
          return AccumulationEngine.evaluate(
            row.ticker,
            row.companyName,
            dailySeries.candles,
            livePrice,
            liveChange,
            bandar,
            pressured,
            book !== null,
            ihsg?.perf1M ?? null
          );
        })
      )
    )
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score);

    return NextResponse.json({
      mode: "accumulation",
      ihsg,
      regime,
      live: token.length > 0,
      updatedAt: Date.now(),
      candidates: results,
    });
  }

  // Mode: "naga" or "search"
  const styleRaw = (url.searchParams.get("style") || "DAYTRADE").toUpperCase();
  const style: TradingStyleKey =
    styleRaw in TRADING_STYLES ? (styleRaw as TradingStyleKey) : "DAYTRADE";

  const tfRaw = (
    url.searchParams.get("tf") || TRADING_STYLES[style].defaultTimeframe
  ).toUpperCase();
  const tf: CandleTimeframeKey =
    tfRaw in CANDLE_TIMEFRAMES
      ? (tfRaw as CandleTimeframeKey)
      : TRADING_STYLES[style].defaultTimeframe;

  const capital = Math.max(100_000, Number(url.searchParams.get("capital") || 10_000_000));
  const riskPct = Math.min(10, Math.max(0.25, Number(url.searchParams.get("riskPct") || 1.0)));

  let stocks: ScreenerStock[];
  if (mode === "search") {
    const q = url.searchParams.get("q") || "";
    stocks = await searchIdxStocks(q, 25);
  } else {
    const rawPreset = (url.searchParams.get("preset") || "").toUpperCase();
    const preset: ScreenerPresetKey = VALID_PRESET_KEYS.has(rawPreset)
      ? (rawPreset as ScreenerPresetKey)
      : style === "DAYTRADE"
        ? "DAY_LIKUID"
        : "SWING_TREN";
    stocks = await fetchScreenerPreset(preset, 50, force);
  }

  const stage1: ScoredScreenerItem[] = stocks
    .map((st) => ({
      stock: st,
      score: ScreenerScoringEngine.score(st, [], st.moneyFlow, tf, style),
      deepAnalyzed: false,
      candleSource: "NONE" as CandleSource,
      livePrice: 0,
      liveChangePercent: 0,
      swingPlan: SwingRiskPlanner.build(st.close, st.atr, capital, riskPct),
    }))
    .sort((a, b) => b.score.total - a.score.total);

  const deepLimit = mode === "search" ? 6 : 10;
  const deepTargets = stage1.slice(0, deepLimit);
  const rest = stage1.slice(deepLimit);

  const enriched = await Promise.all(
    deepTargets.map(async (item) => {
      const [series, intraday, book] = await Promise.all([
        fetchChartbitSeries(item.stock.ticker, tf, token, {
          withVolume: true,
          bypassSharedCache,
        }),
        token
          ? fetchChartbitSeries(item.stock.ticker, "INTRADAY", token, {
              withVolume: false,
              bypassSharedCache,
            })
          : Promise.resolve(null),
        token
          ? fetchStockbitLiveBook(
              item.stock.ticker,
              token,
              8_000,
              bypassSharedCache
            )
          : Promise.resolve(null),
      ]);

      if (series.candles.length < 10) return item;

      const intradayLive =
        intraday && intraday.source === "STOCKBIT"
          ? ScreenerLivePrice.fromIntraday(intraday.candles)
          : { price: 0, changePercent: 0 };

      const livePrice =
        book && book.last > 0 ? book.last : intradayLive.price;
      const liveChangePercent =
        book && book.last > 0
          ? book.changePercent
          : intradayLive.changePercent;

      const entryRef = livePrice > 0 ? livePrice : item.stock.close;
      return {
        stock: item.stock,
        score: ScreenerScoringEngine.score(
          item.stock,
          series.candles,
          item.stock.moneyFlow,
          tf,
          style
        ),
        deepAnalyzed: true,
        candleSource: series.source as CandleSource,
        livePrice,
        liveChangePercent,
        swingPlan: SwingRiskPlanner.build(entryRef, item.stock.atr, capital, riskPct),
      };
    })
  );

  const combined = [...enriched, ...rest].sort(
    (a, b) => b.score.total - a.score.total
  );

  return NextResponse.json({
    mode,
    style,
    timeframe: tf,
    live: token.length > 0,
    updatedAt: Date.now(),
    total: combined.length,
    items: combined,
  });
}
