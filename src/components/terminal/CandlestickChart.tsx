"use client";

import { useEffect, useRef } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  ColorType,
  LineStyle,
  type IChartApi,
  type Time,
} from "lightweight-charts";
import type { Candle } from "@/core/models/technical";
import type {
  FibLevels,
  MarketStructure,
  OrderBlock,
} from "@/core/engine/smart-money-analyzer";

export interface ChartOverlayFlags {
  ema9?: boolean;
  ema21?: boolean;
  ema50?: boolean;
  bb?: boolean;
  vwapLine?: boolean;
  fib?: boolean;
  smc?: boolean;
}

interface CandlestickChartProps {
  candles: Candle[];
  entryPrice?: number;
  targetPrice?: number;
  stopLoss?: number;
  vwap?: number;
  height?: number;
  overlays?: ChartOverlayFlags;
  fibonacci?: FibLevels | null;
  orderBlocks?: OrderBlock[];
  structure?: MarketStructure | null;
}

function calcEmaSeries(closes: number[], period: number): Array<number | null> {
  if (closes.length < period) return closes.map(() => null);
  const k = 2 / (period + 1);
  const out: Array<number | null> = Array(closes.length).fill(null);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += closes[i];
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < closes.length; i++) {
    prev = closes[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function calcBollingerSeries(
  closes: number[],
  period = 20,
  mult = 2
): {
  upper: Array<number | null>;
  middle: Array<number | null>;
  lower: Array<number | null>;
} {
  const upper: Array<number | null> = Array(closes.length).fill(null);
  const middle: Array<number | null> = Array(closes.length).fill(null);
  const lower: Array<number | null> = Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += closes[j];
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = closes[j] - mean;
      sq += d * d;
    }
    const std = Math.sqrt(sq / period);
    middle[i] = mean;
    upper[i] = mean + mult * std;
    lower[i] = mean - mult * std;
  }
  return { upper, middle, lower };
}

function calcVwapSeries(candles: Candle[]): Array<number | null> {
  const out: Array<number | null> = [];
  let cumPv = 0;
  let cumVol = 0;
  let lastDay = -1;
  for (const c of candles) {
    const day = Math.trunc((c.timestamp + 7 * 3600) / 86400);
    if (day !== lastDay) {
      cumPv = 0;
      cumVol = 0;
      lastDay = day;
    }
    const tp = (c.high + c.low + c.close) / 3;
    cumPv += tp * c.volume;
    cumVol += c.volume;
    out.push(cumVol > 0 ? cumPv / cumVol : null);
  }
  return out;
}

export function CandlestickChart({
  candles,
  entryPrice = 0,
  targetPrice = 0,
  stopLoss = 0,
  vwap = 0,
  height = 240,
  overlays,
  fibonacci,
  orderBlocks,
  structure,
}: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      height,
      layout: {
        background: { type: ColorType.Solid, color: "#020617" },
        textColor: "#94A3B8",
        fontFamily: "var(--font-fira-code), monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "#0F172A" },
        horzLines: { color: "#1E293B" },
      },
      crosshair: {
        vertLine: { color: "#475569", labelBackgroundColor: "#1E293B" },
        horzLine: { color: "#475569", labelBackgroundColor: "#1E293B" },
      },
      rightPriceScale: {
        borderColor: "#1E293B",
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: "#1E293B",
        timeVisible: true,
        secondsVisible: false,
      },
      // Biarkan scroll mouse wheel & swipe vertikal menggulir halaman (tidak terkunci di chart)
      handleScroll: {
        mouseWheel: false,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        mouseWheel: false,
        pinch: true,
        axisPressedMouseMove: true,
      },
    });
    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#22C55E",
      downColor: "#EF4444",
      borderUpColor: "#22C55E",
      borderDownColor: "#EF4444",
      wickUpColor: "#22C55E",
      wickDownColor: "#EF4444",
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    const seen = new Set<number>();
    const sorted = [...candles]
      .filter((c) => c.timestamp > 0 && c.close > 0)
      .sort((a, b) => a.timestamp - b.timestamp)
      .filter((c) => {
        if (seen.has(c.timestamp)) return false;
        seen.add(c.timestamp);
        return true;
      });

    const wibOffset = 7 * 3600;
    const times = sorted.map((c) => (c.timestamp + wibOffset) as Time);
    const closes = sorted.map((c) => c.close);

    candleSeries.setData(
      sorted.map((c, i) => ({
        time: times[i],
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    volumeSeries.setData(
      sorted.map((c, i) => ({
        time: times[i],
        value: c.volume,
        color:
          c.close >= c.open
            ? "rgba(34, 197, 94, 0.25)"
            : "rgba(239, 68, 68, 0.25)",
      }))
    );

    const addLine = (
      values: Array<number | null>,
      color: string,
      lineWidth: 1 | 2 = 1,
      lineStyle: LineStyle = LineStyle.Solid
    ) => {
      const pts = values
        .map((v, i) => (v !== null && Number.isFinite(v) ? { time: times[i], value: v } : null))
        .filter((x): x is { time: Time; value: number } => x !== null);
      if (pts.length === 0) return;
      const s = chart.addSeries(LineSeries, {
        color,
        lineWidth,
        lineStyle,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      s.setData(pts);
    };

    if (overlays?.ema9) addLine(calcEmaSeries(closes, 9), "#38BDF8", 1);
    if (overlays?.ema21) addLine(calcEmaSeries(closes, 21), "#F59E0B", 2);
    if (overlays?.ema50) addLine(calcEmaSeries(closes, 50), "#A855F7", 2);

    if (overlays?.bb) {
      const bb = calcBollingerSeries(closes, 20, 2);
      addLine(bb.upper, "rgba(148, 163, 184, 0.55)", 1, LineStyle.Dashed);
      addLine(bb.middle, "rgba(148, 163, 184, 0.35)", 1, LineStyle.Dotted);
      addLine(bb.lower, "rgba(148, 163, 184, 0.55)", 1, LineStyle.Dashed);
    }

    if (overlays?.vwapLine) {
      addLine(calcVwapSeries(sorted), "#FACC15", 1, LineStyle.LargeDashed);
    }

    // Fibonacci Retracement & Extension Overlay
    if (overlays?.fib && fibonacci) {
      const fibLines: Array<{ price: number; color: string; title: string; style: LineStyle }> = [
        { price: fibonacci.legHigh, color: "#64748B", title: "FIB 0%", style: LineStyle.Dotted },
        { price: fibonacci.retrace05, color: "#38BDF8", title: "FIB 0.50", style: LineStyle.Dashed },
        { price: fibonacci.retrace0618, color: "#22C55E", title: "FIB 0.618", style: LineStyle.Solid },
        { price: fibonacci.retrace085, color: "#F59E0B", title: "FIB 0.85", style: LineStyle.Dotted },
        { price: fibonacci.legLow, color: "#64748B", title: "FIB 100%", style: LineStyle.Dotted },
        { price: fibonacci.extension1618, color: "#A855F7", title: "EXT 1.618", style: LineStyle.Dashed },
      ];
      for (const fl of fibLines) {
        if (fl.price > 0) {
          candleSeries.createPriceLine({
            price: Math.round(fl.price),
            color: fl.color,
            lineWidth: 1,
            lineStyle: fl.style,
            axisLabelVisible: true,
            title: fl.title,
          });
        }
      }
    }

    // Smart Money Concepts: Active Order Blocks & BOS/CHoCH Swing Levels
    if (overlays?.smc) {
      const activeBullOb = [...(orderBlocks ?? [])]
        .reverse()
        .find((ob) => ob.bullish && !ob.mitigated);
      const activeBearOb = [...(orderBlocks ?? [])]
        .reverse()
        .find((ob) => !ob.bullish && !ob.mitigated);

      if (activeBullOb) {
        candleSeries.createPriceLine({
          price: Math.round(activeBullOb.high),
          color: "#22C55E",
          lineWidth: 1,
          lineStyle: LineStyle.LargeDashed,
          axisLabelVisible: true,
          title: "BULL OB HI",
        });
        candleSeries.createPriceLine({
          price: Math.round(activeBullOb.low),
          color: "#16A34A",
          lineWidth: 1,
          lineStyle: LineStyle.LargeDashed,
          axisLabelVisible: true,
          title: "BULL OB LO",
        });
      }
      if (activeBearOb) {
        candleSeries.createPriceLine({
          price: Math.round(activeBearOb.high),
          color: "#EF4444",
          lineWidth: 1,
          lineStyle: LineStyle.LargeDashed,
          axisLabelVisible: true,
          title: "BEAR OB HI",
        });
        candleSeries.createPriceLine({
          price: Math.round(activeBearOb.low),
          color: "#DC2626",
          lineWidth: 1,
          lineStyle: LineStyle.LargeDashed,
          axisLabelVisible: true,
          title: "BEAR OB LO",
        });
      }
      if (structure && structure.lastSwingHigh > 0) {
        candleSeries.createPriceLine({
          price: Math.round(structure.lastSwingHigh),
          color: "#38BDF8",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: structure.bosBullish ? "BOS HI" : "SWING HI",
        });
      }
      if (structure && structure.lastSwingLow > 0) {
        candleSeries.createPriceLine({
          price: Math.round(structure.lastSwingLow),
          color: "#F97316",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: structure.bosBearish ? "BOS LO" : "SWING LO",
        });
      }
    }

    if (entryPrice > 0) {
      candleSeries.createPriceLine({
        price: entryPrice,
        color: "#38BDF8",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "ENTRY",
      });
    }
    if (targetPrice > 0) {
      candleSeries.createPriceLine({
        price: targetPrice,
        color: "#22C55E",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: "TP",
      });
    }
    if (stopLoss > 0) {
      candleSeries.createPriceLine({
        price: stopLoss,
        color: "#EF4444",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: "SL",
      });
    }
    if (vwap > 0 && !overlays?.vwapLine) {
      candleSeries.createPriceLine({
        price: Math.round(vwap),
        color: "#F59E0B",
        lineWidth: 1,
        lineStyle: LineStyle.LargeDashed,
        axisLabelVisible: true,
        title: "VWAP",
      });
    }

    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [
    candles,
    entryPrice,
    targetPrice,
    stopLoss,
    vwap,
    height,
    overlays,
    fibonacci,
    orderBlocks,
    structure,
  ]);

  if (candles.length === 0) {
    return (
      <div
        style={{ height }}
        className="w-full rounded-lg border border-[#1E293B] bg-[#020617] flex items-center justify-center text-xs text-[#64748B]"
      >
        Memuat data candlestick...
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="w-full rounded-lg overflow-hidden border border-[#1E293B]"
    />
  );
}
