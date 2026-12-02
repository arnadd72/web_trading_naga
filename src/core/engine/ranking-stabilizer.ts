import type { StockAnalysis } from "@/core/models/analysis";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/RankingStabilizer.kt`. */

const TAU_SLOW_MS = 25_000.0;
const TAU_FAST_MS = 5_000.0;
const FAST_DELTA = 10.0;
const MIN_REORDER_MS = 8_000;
const URGENT_DELTA = 8.0;

interface ListState {
  smooth: Map<string, number>;
  updatedAt: Map<string, number>;
  anchor: Map<string, number>;
  order: string[];
  lastReorderAt: number;
}

function createListState(): ListState {
  return {
    smooth: new Map(),
    updatedAt: new Map(),
    anchor: new Map(),
    order: [],
    lastReorderAt: 0,
  };
}

class RankingStabilizerImpl {
  private readonly states = new Map<string, ListState>();

  arrange(
    key: string,
    items: StockAnalysis[],
    limit = Number.MAX_SAFE_INTEGER,
    now = Date.now()
  ): StockAnalysis[] {
    let st = this.states.get(key);
    if (!st) {
      st = createListState();
      this.states.set(key, st);
    }

    if (items.length === 0) {
      st.order = [];
      st.smooth.clear();
      st.updatedAt.clear();
      st.anchor.clear();
      return items;
    }

    const byTicker = new Map<string, StockAnalysis>();
    for (const item of items) byTicker.set(item.ticker, item);

    let urgent = false;
    for (const [ticker, item] of byTicker) {
      const raw = item.score;
      const prev = st.smooth.get(ticker);
      let value: number;
      if (prev === undefined) {
        value = raw;
      } else {
        const dt = Math.max(0, now - (st.updatedAt.get(ticker) ?? now));
        const tau = Math.abs(raw - prev) >= FAST_DELTA ? TAU_FAST_MS : TAU_SLOW_MS;
        const alpha = dt / (dt + tau);
        value = prev + alpha * (raw - prev);
      }
      st.smooth.set(ticker, value);
      st.updatedAt.set(ticker, now);
      const anchored = st.anchor.get(ticker);
      if (anchored !== undefined && Math.abs(value - anchored) >= URGENT_DELTA) {
        urgent = true;
      }
    }

    for (const ticker of Array.from(st.smooth.keys())) {
      if (!byTicker.has(ticker)) {
        st.smooth.delete(ticker);
        st.updatedAt.delete(ticker);
        st.anchor.delete(ticker);
      }
    }

    const smoothOf = (ticker: string): number => st!.smooth.get(ticker) ?? 0;
    const shownOf = (ticker: string): number =>
      Math.max(0, Math.min(100, Math.round(smoothOf(ticker))));

    const dueByTime = now - st.lastReorderAt >= MIN_REORDER_MS;
    let order: string[];

    if (st.order.length === 0 || urgent || dueByTime) {
      const prevRank = new Map<string, number>();
      st.order.forEach((t, i) => prevRank.set(t, i));

      order = Array.from(byTicker.keys()).sort((a, b) => {
        const scoreDiff = shownOf(b) - shownOf(a);
        if (scoreDiff !== 0) return scoreDiff;
        const rankA = prevRank.get(a) ?? Number.MAX_SAFE_INTEGER;
        const rankB = prevRank.get(b) ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) return rankA - rankB;
        return a.localeCompare(b);
      });

      st.lastReorderAt = now;
      st.anchor.clear();
      for (const ticker of order) st.anchor.set(ticker, smoothOf(ticker));
    } else {
      const known = new Set(st.order);
      const kept = st.order.filter((t) => byTicker.has(t));
      const fresh = Array.from(byTicker.keys())
        .filter((t) => !known.has(t))
        .sort((a, b) => shownOf(b) - shownOf(a));
      const merged = [...kept];
      for (const ticker of fresh) {
        const idx = merged.findIndex((t) => shownOf(t) < shownOf(ticker));
        if (idx < 0) merged.push(ticker);
        else merged.splice(idx, 0, ticker);
        st.anchor.set(ticker, smoothOf(ticker));
      }
      order = merged;
    }

    st.order = order;

    const result: StockAnalysis[] = [];
    for (const ticker of order.slice(0, limit)) {
      const item = byTicker.get(ticker);
      if (!item) continue;
      const shown = shownOf(ticker);
      result.push(shown === item.score ? item : { ...item, score: shown });
    }
    return result;
  }

  reset(): void {
    this.states.clear();
  }
}

export const RankingStabilizer = new RankingStabilizerImpl();
