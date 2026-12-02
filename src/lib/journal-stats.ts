import type { PortfolioTrade } from "@/core/models/screener";

/** Statistik Jurnal Trading dihitung dari riwayat posisi yang sudah ditutup. */

export interface TickerStat {
  ticker: string;
  trades: number;
  wins: number;
  totalPnlRp: number;
  avgPnlPct: number;
}

export interface JournalStats {
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  totalPnlRp: number;
  grossProfitRp: number;
  grossLossRp: number;
  avgWinPct: number;
  avgLossPct: number;
  /** Rata-rata PnL% per trade. */
  expectancyPct: number;
  /** gross profit / gross loss; Infinity bila tanpa rugi. */
  profitFactor: number;
  best: PortfolioTrade | null;
  worst: PortfolioTrade | null;
  maxDrawdownRp: number;
  avgHoldMinutes: number;
  tpCount: number;
  slCount: number;
  manualCount: number;
  /** Kurva ekuitas kumulatif (urut waktu tutup). */
  equityCurve: Array<{ time: number; equity: number }>;
  byTicker: TickerStat[];
}

export function computeJournalStats(trades: PortfolioTrade[]): JournalStats {
  const closed = trades
    .filter((t) => !t.isActive && t.closeTime > 0)
    .sort((a, b) => a.closeTime - b.closeTime);

  const wins = closed.filter((t) => t.pnlRupiah > 0);
  const losses = closed.filter((t) => t.pnlRupiah < 0);
  const grossProfitRp = wins.reduce((a, t) => a + t.pnlRupiah, 0);
  const grossLossRp = Math.abs(losses.reduce((a, t) => a + t.pnlRupiah, 0));
  const totalPnlRp = closed.reduce((a, t) => a + t.pnlRupiah, 0);

  const avg = (xs: number[]) =>
    xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;

  let equity = 0;
  let peak = 0;
  let maxDrawdownRp = 0;
  const equityCurve = closed.map((t) => {
    equity += t.pnlRupiah;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdownRp) maxDrawdownRp = dd;
    return { time: t.closeTime, equity };
  });

  const tickerMap = new Map<string, PortfolioTrade[]>();
  for (const t of closed) {
    const list = tickerMap.get(t.ticker) ?? [];
    list.push(t);
    tickerMap.set(t.ticker, list);
  }
  const byTicker: TickerStat[] = Array.from(tickerMap.entries())
    .map(([ticker, list]) => ({
      ticker,
      trades: list.length,
      wins: list.filter((t) => t.pnlRupiah > 0).length,
      totalPnlRp: list.reduce((a, t) => a + t.pnlRupiah, 0),
      avgPnlPct: avg(list.map((t) => t.pnlPercent)),
    }))
    .sort((a, b) => b.totalPnlRp - a.totalPnlRp);

  const byPnl = [...closed].sort((a, b) => b.pnlRupiah - a.pnlRupiah);

  return {
    totalTrades: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRatePct: closed.length > 0 ? (wins.length / closed.length) * 100 : 0,
    totalPnlRp,
    grossProfitRp,
    grossLossRp,
    avgWinPct: avg(wins.map((t) => t.pnlPercent)),
    avgLossPct: avg(losses.map((t) => t.pnlPercent)),
    expectancyPct: avg(closed.map((t) => t.pnlPercent)),
    profitFactor:
      grossLossRp > 0
        ? grossProfitRp / grossLossRp
        : grossProfitRp > 0
          ? Infinity
          : 0,
    best: byPnl[0] ?? null,
    worst: byPnl.length > 0 ? byPnl[byPnl.length - 1] : null,
    maxDrawdownRp,
    avgHoldMinutes: avg(
      closed
        .filter((t) => t.buyTime > 0 && t.closeTime >= t.buyTime)
        .map((t) => (t.closeTime - t.buyTime) / 60_000)
    ),
    tpCount: closed.filter((t) => t.status === "TP").length,
    slCount: closed.filter((t) => t.status === "SL").length,
    manualCount: closed.filter((t) => t.status === "MANUAL").length,
    equityCurve,
    byTicker,
  };
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** Ekspor riwayat transaksi ke CSV (UTF-8, siap dibuka di Excel/Sheets). */
export function tradesToCsv(trades: PortfolioTrade[]): string {
  const header = [
    "Ticker",
    "Status",
    "Lot",
    "Harga Beli",
    "Harga Jual",
    "TP",
    "SL",
    "PnL Rp",
    "PnL %",
    "Waktu Beli",
    "Waktu Tutup",
  ];
  const iso = (ms: number) => (ms > 0 ? new Date(ms).toISOString() : "");
  const rows = trades
    .filter((t) => !t.isActive)
    .map((t) =>
      [
        t.ticker,
        t.status,
        t.lot,
        t.entryPrice,
        t.closePrice,
        t.targetPrice,
        t.stopLoss,
        Math.round(t.pnlRupiah),
        t.pnlPercent.toFixed(2),
        iso(t.buyTime),
        iso(t.closeTime),
      ]
        .map(csvCell)
        .join(",")
    );
  return [header.join(","), ...rows].join("\n");
}
