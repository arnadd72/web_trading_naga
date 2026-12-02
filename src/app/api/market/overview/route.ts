import { NextResponse } from "next/server";
import { MarketRegime } from "@/core/engine/market-regime";
import { requireApiSession } from "@/lib/server/session";
import {
  fetchStockbitLiveBook,
  fetchStockbitMarketMovers,
  type StockbitMoverItem,
} from "@/lib/server/stockbit-client";
import { resolveStockbitToken } from "@/lib/server/stockbit-token";
import {
  fetchIdxUniverse,
  fetchIhsgSnapshot,
} from "@/lib/server/tradingview-client";

export const dynamic = "force-dynamic";

const MIN_LIQUID_VALUE = 5e8; // Rp 500 jt nilai transaksi agar gainer/loser tidak didominasi saham tidur

export interface MarketMover {
  ticker: string;
  name: string;
  close: number;
  changePercent: number;
  value: number;
  relativeVolume: number;
}

export interface SectorStat {
  sector: string;
  count: number;
  avgChange: number;
  advancers: number;
  decliners: number;
  totalValue: number;
}

function sbToMarketMover(s: StockbitMoverItem): MarketMover {
  return {
    ticker: s.ticker,
    name: s.companyName || s.ticker,
    close: s.price,
    changePercent: s.changePercent,
    value: s.value,
    relativeVolume: 0,
  };
}

export async function GET(req: Request) {
  const denied = requireApiSession(req);
  if (denied) return denied;

  const resolved = await resolveStockbitToken(req.headers);
  const token = resolved.valid ? resolved.token : "";
  const bypassSharedCache = resolved.source === "USER_OVERRIDE";

  const [
    ihsgSnap,
    universe,
    liveIhsg,
    sbGainers,
    sbLosers,
    sbValue,
    sbFreq,
  ] = await Promise.all([
    fetchIhsgSnapshot(),
    fetchIdxUniverse(),
    token
      ? fetchStockbitLiveBook("IHSG", token, 15_000, bypassSharedCache)
      : Promise.resolve(null),
    token
      ? fetchStockbitMarketMovers("TOP_GAINER", token, bypassSharedCache)
      : Promise.resolve([]),
    token
      ? fetchStockbitMarketMovers("TOP_LOSER", token, bypassSharedCache)
      : Promise.resolve([]),
    token
      ? fetchStockbitMarketMovers("TOP_VALUE", token, bypassSharedCache)
      : Promise.resolve([]),
    token
      ? fetchStockbitMarketMovers("TOP_FREQUENCY", token, bypassSharedCache)
      : Promise.resolve([]),
  ]);

  const hasLiveIhsg = liveIhsg !== null && liveIhsg.last > 0;
  const regime = MarketRegime.evaluate(
    ihsgSnap,
    hasLiveIhsg ? liveIhsg.last : 0,
    hasLiveIhsg ? liveIhsg.changePercent : null
  );

  const ihsg =
    hasLiveIhsg && ihsgSnap
      ? {
          ...ihsgSnap,
          close: liveIhsg.last,
          changePercent: liveIhsg.changePercent,
        }
      : hasLiveIhsg
        ? {
            close: liveIhsg.last,
            changePercent: liveIhsg.changePercent,
            perfW: 0,
            perf1M: 0,
            perf3M: 0,
            ema20: 0,
            ema50: 0,
            ema200: 0,
            rsi: 50,
            high52w: 0,
          }
        : ihsgSnap;

  const active = universe.filter((s) => s.close > 0 && s.volume > 0);
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  let totalValue = 0;
  for (const s of active) {
    if (s.changePercent > 0) advancers++;
    else if (s.changePercent < 0) decliners++;
    else unchanged++;
    totalValue += s.close * s.volume;
  }

  const sectorMap = new Map<
    string,
    { sum: number; count: number; adv: number; dec: number; value: number }
  >();
  for (const s of active) {
    const key = s.sector?.trim() || "Lainnya";
    const e = sectorMap.get(key) ?? { sum: 0, count: 0, adv: 0, dec: 0, value: 0 };
    e.sum += s.changePercent;
    e.count++;
    if (s.changePercent > 0) e.adv++;
    else if (s.changePercent < 0) e.dec++;
    e.value += s.close * s.volume;
    sectorMap.set(key, e);
  }
  const sectors: SectorStat[] = Array.from(sectorMap.entries())
    .map(([sector, e]) => ({
      sector,
      count: e.count,
      avgChange: e.count > 0 ? e.sum / e.count : 0,
      advancers: e.adv,
      decliners: e.dec,
      totalValue: e.value,
    }))
    .filter((s) => s.count >= 3)
    .sort((a, b) => b.avgChange - a.avgChange);

  const toMover = (s: (typeof active)[number]): MarketMover => ({
    ticker: s.ticker,
    name: s.companyName || s.name,
    close: s.close,
    changePercent: s.changePercent,
    value: s.close * s.volume,
    relativeVolume: s.relativeVolume,
  });

  const liquid = active.filter((s) => s.close * s.volume >= MIN_LIQUID_VALUE);

  const gainers =
    sbGainers.length > 0
      ? sbGainers
          .filter((s) => s.value >= MIN_LIQUID_VALUE)
          .slice(0, 8)
          .map(sbToMarketMover)
      : [...liquid]
          .sort((a, b) => b.changePercent - a.changePercent)
          .slice(0, 8)
          .map(toMover);

  const losers =
    sbLosers.length > 0
      ? sbLosers
          .filter((s) => s.value >= MIN_LIQUID_VALUE)
          .slice(0, 8)
          .map(sbToMarketMover)
      : [...liquid]
          .sort((a, b) => a.changePercent - b.changePercent)
          .slice(0, 8)
          .map(toMover);

  const mostActiveSource = sbValue.length > 0 ? sbValue : sbFreq;
  const mostActive =
    mostActiveSource.length > 0
      ? mostActiveSource.slice(0, 8).map(sbToMarketMover)
      : [...active]
          .sort((a, b) => b.close * b.volume - a.close * a.volume)
          .slice(0, 8)
          .map(toMover);

  const volumeSpikes = [...liquid]
    .filter((s) => s.relativeVolume >= 3 && s.relativeVolume < 50)
    .sort((a, b) => b.relativeVolume - a.relativeVolume)
    .slice(0, 8)
    .map(toMover);

  const live = hasLiveIhsg || sbGainers.length > 0;

  return NextResponse.json({
    ihsg,
    regime,
    live,
    breadth: { advancers, decliners, unchanged, total: active.length, totalValue },
    sectors,
    gainers,
    losers,
    mostActive,
    volumeSpikes,
    updatedAt: Date.now(),
  });
}
