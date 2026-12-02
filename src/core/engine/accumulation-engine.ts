import type { Candle } from "@/core/models/technical";
import {
  BANDAR_SIGNAL_META,
  type BandarReading,
} from "@/core/models/analysis";
import { PriceFraction } from "@/core/engine/price-fraction";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/AccumulationEngine.kt`. */

export interface AccumulationPlan {
  entryLow: number;
  entryHigh: number;
  stopLoss: number;
  target2R: number;
  confirmAbove: number;
}

export interface AccumulationResult {
  ticker: string;
  company: string;
  price: number;
  changePercent: number;
  score: number;
  grade: string;
  phase: string;
  markdownPct: number;
  baseRangePct: number;
  baseDays: number;
  obvSlope: number;
  upDownRatio: number;
  dryUp: number;
  positionInBase: number;
  riskPct: number;
  bandar: BandarReading | null;
  plan: AccumulationPlan;
  reasons: string[];
  warnings: string[];
  backtestNote: string;
  live: boolean;
  components: Array<[string, string]>;
  updatedAt: number;
}

const BASE = 20;
const PEAK_LOOKBACK = 120;
const MAX_POINTS = 76;

function pct(v: number): string {
  return `${v > 0 ? "+" : ""}${(v * 100).toFixed(1).replace(".", ",")}%`;
}

function f2(v: number): string {
  return v.toFixed(2).replace(".", ",");
}

function f0(v: number): string {
  return Math.round(v).toLocaleString("en-US").replaceAll(",", ".");
}

function rp(v: number): string {
  const a = Math.abs(v);
  let raw: string;
  if (a >= 1e12) raw = `Rp${(v / 1e12).toFixed(1)} T`;
  else if (a >= 1e9) raw = `Rp${(v / 1e9).toFixed(1)} M`;
  else if (a >= 1e6) raw = `Rp${(v / 1e6).toFixed(0)} jt`;
  else raw = `Rp${v.toFixed(0)}`;
  return raw.replace(".", ",");
}

export const AccumulationEngine = {
  evaluate(
    ticker: string,
    company: string,
    daily: Candle[],
    livePrice: number,
    liveChange: number | null,
    bandar: BandarReading | null,
    pressured: boolean,
    live: boolean,
    ihsgPerf1M: number | null = null,
    nowMs = Date.now()
  ): AccumulationResult | null {
    const n = daily.length;
    if (n < PEAK_LOOKBACK + 2) return null;
    const i = n - 1;
    const c = livePrice > 0 ? livePrice : daily[i].close;
    if (c <= 0) return null;

    const closes = daily.map((d) => d.close);
    const vols = daily.map((d) => d.volume);

    let vol60Sum = 0;
    for (let k = i - 60; k < i; k++) vol60Sum += vols[k];
    if (vol60Sum <= 0) return null;

    let hi = -Infinity;
    let lo = Infinity;
    let baseVolSum = 0;
    for (let k = i - BASE; k < i; k++) {
      if (daily[k].high > hi) hi = daily[k].high;
      if (daily[k].low < lo) lo = daily[k].low;
      baseVolSum += vols[k];
    }
    if (lo <= 0) return null;

    const range = hi / lo - 1;
    const r20 = closes[i - 1] / closes[i - 1 - BASE] - 1;

    let peak = -Infinity;
    for (let k = i - PEAK_LOOKBACK; k < i - BASE; k++) {
      if (closes[k] > peak) peak = closes[k];
    }
    const r80 = peak > 0 ? closes[i - 1] / peak - 1 : 0;

    if (c < lo * 0.98 || c > hi * 1.02) return null;
    if (range > 0.2 || Math.abs(r20) > 0.06) return null;

    const av20 = baseVolSum / BASE;
    const av60 = vol60Sum / 60;

    let obv = 0;
    let obvAtStart = 0;
    for (let k = i - 1 - BASE; k <= i - 1; k++) {
      if (k === i - 1 - BASE) {
        obvAtStart = obv;
        continue;
      }
      if (closes[k] > closes[k - 1]) obv += vols[k];
      else if (closes[k] < closes[k - 1]) obv -= vols[k];
    }
    const obvSlope = av20 > 0 ? (obv - obvAtStart) / (av20 * BASE) : 0;

    let upV = 0;
    let dnV = 0;
    for (let k = i - BASE; k < i; k++) {
      if (closes[k] > closes[k - 1]) upV += vols[k];
      else if (closes[k] < closes[k - 1]) dnV += vols[k];
    }
    const udr = dnV > 0 ? upV / dnV : 9.0;

    let vol5Sum = 0;
    for (let k = i - 5; k < i; k++) vol5Sum += vols[k];
    const dry = av60 > 0 ? vol5Sum / 5 / av60 : 1.0;

    const pos =
      hi > lo ? Math.max(0, Math.min(1, (c - lo) / (hi - lo))) : 0.5;

    const loI = Math.round(lo);
    const stop = PriceFraction.getNextTickDown(
      PriceFraction.roundDownToValidTick(loI)
    );
    const risk = c - stop;
    const riskPct = c > 0 ? risk / c : 1.0;
    const target = PriceFraction.roundToValidTick(
      Math.round(c + 2 * Math.max(risk, 0))
    );
    const entryHighRaw = PriceFraction.roundToValidTick(
      Math.round(lo + (hi - lo) * 0.5)
    );
    const entryLow = PriceFraction.roundUpToValidTick(loI);
    const plan: AccumulationPlan = {
      entryLow,
      entryHigh: Math.max(entryHighRaw, entryLow),
      stopLoss: stop,
      target2R: target,
      confirmAbove: PriceFraction.getNextTickUp(
        PriceFraction.roundToValidTick(Math.round(hi))
      ),
    };

    const comps: Array<[string, string]> = [];
    const reasons: string[] = [];
    const warnings: string[] = [];
    let score = 0;

    const mdPts =
      r80 <= -0.45
        ? 25
        : r80 <= -0.35
          ? 21
          : r80 <= -0.25
            ? 16
            : r80 <= -0.15
              ? 9
              : 0;
    score += mdPts;
    comps.push([
      "Markdown sebelumnya",
      `${mdPts}/25 · ${pct(r80)} dari puncak ~6 bulan sebelum base`,
    ]);
    if (mdPts >= 16) {
      reasons.push(`Sudah turun ${pct(r80)} dari puncak lalu berhenti turun`);
    }

    const obvPts = obvSlope > 0.15 ? 15 : obvSlope > 0.05 ? 8 : 0;
    score += obvPts;
    comps.push(["OBV (jejak volume)", `${obvPts}/15 · kemiringan ${f2(obvSlope)}`]);
    if (obvPts >= 15) {
      reasons.push("OBV naik saat harga datar (barang diserap)");
    }

    const udPts = udr >= 1.6 ? 10 : udr >= 1.3 ? 7 : udr >= 1.0 ? 3 : 0;
    score += udPts;
    comps.push(["Volume naik vs turun", `${udPts}/10 · rasio ${f2(udr)}`]);
    if (udr >= 1.3) {
      reasons.push(`Volume hari naik ${f2(udr)}x volume hari turun`);
    }

    const dryPts = dry < 0.6 ? 10 : dry < 0.8 ? 7 : dry < 1.0 ? 3 : 0;
    score += dryPts;
    comps.push([
      "Volume mengering",
      `${dryPts}/10 · vol 5 hari ${f2(dry)}x rata-rata 60 hari`,
    ]);
    if (dry < 0.8) {
      reasons.push(`Volume mengering (${f2(dry)}x) — penjual habis`);
    }

    comps.push([
      `Broker (top 5, ${bandar?.days ?? 30} hari)`,
      bandar
        ? `info · ${BANDAR_SIGNAL_META[bandar.signal].label} ${pct(bandar.top5NetPct / 100)} dari nilai transaksi (tidak dinilai: tidak prediktif di uji historis)`
        : "info · broker summary tidak tersedia",
    ]);

    if (bandar) {
      const sigLabel = BANDAR_SIGNAL_META[bandar.signal].label.toLowerCase();
      if (bandar.signal === "BIG_ACC" || bandar.signal === "ACC") {
        reasons.push(
          `Broker top-5 ${sigLabel} (${pct(bandar.top5NetPct / 100)} nilai) — info, bukan sinyal teruji`
        );
      } else if (bandar.signal === "DIST" || bandar.signal === "BIG_DIST") {
        reasons.push(
          `Broker top-5 ${sigLabel} (${pct(bandar.top5NetPct / 100)}) — info, bukan sinyal teruji`
        );
      }
      if (bandar.top5BuyAvg > 0 && c < bandar.top5BuyAvg) {
        reasons.push(
          `Harga di bawah rata-rata beli bandar (${f0(bandar.top5BuyAvg)})`
        );
      }
      if (bandar.foreignNetValue > 0) {
        reasons.push(`Asing net beli ${rp(bandar.foreignNetValue)}`);
      }
    }

    const pricePts = 4;
    score += pricePts;
    comps.push([
      "Kelas harga",
      `${pricePts}/8 · netral (keunggulan harga murah hilang setelah biaya fraksi)`,
    ]);
    const tickPct = (PriceFraction.getTickSize(Math.round(c)) * 100.0) / c;
    if (tickPct >= 1.0) {
      warnings.push(
        `1 fraksi = ${tickPct.toFixed(1).replace(".", ",")}% harga — spread memakan sebagian besar target`
      );
    }

    const riskPts = riskPct <= 0.1 ? 7 : riskPct <= 0.15 ? 4 : 0;
    score += riskPts;
    comps.push(["Jarak stop", `${riskPts}/7 · ${pct(-riskPct)} ke stop`]);
    if (riskPct > 0.15) {
      warnings.push(`Stop jauh (${pct(-riskPct)}) — kecilkan porsi`);
    }

    const posPts = pos <= 0.5 ? 5 : 2;
    score += posPts;
    comps.push([
      "Posisi di base",
      `${posPts}/5 · ${Math.round(pos * 100)}% dari dasar ke atap base`,
    ]);

    if (pressured && pos > 0.8) {
      warnings.push(
        "Dekat atap base saat IHSG tertekan — jangan kejar breakout, tunggu turun ke area beli"
      );
    }
    if (r80 > -0.15) {
      warnings.push("Belum ada markdown dalam — pola ini lemah di backtest");
    }
    if (ihsgPerf1M !== null && ihsgPerf1M <= -8.0) {
      warnings.unshift(
        `IHSG masih jatuh (${pct(ihsgPerf1M / 100)} sebulan): di fase ini base sering jebol ` +
          "(backtest Sep 2026 -0,38R). Tunggu IHSG berhenti turun atau pakai porsi kecil."
      );
    }

    const accOk = obvSlope > 0.15 && udr >= 1.3;
    let phase: string;
    if (accOk && dry < 0.8 && pos <= 0.4) {
      phase = "Wyckoff C · uji dasar, volume kering";
    } else if (accOk) {
      phase = "Akumulasi aktif (Wyckoff B)";
    } else if (dry < 0.8) {
      phase = "Base sepi (menunggu jejak)";
    } else {
      phase = "Konsolidasi";
    }

    let note: string;
    if (r80 <= -0.45 && accOk) {
      note =
        "Pola serupa (turun ≥45% + akumulasi): 51% kena target 2R lebih dulu, E[R] bersih +0,18 (n=70 independen) — sampel kecil.";
    } else if (r80 <= -0.35 && accOk) {
      note =
        "Pola serupa (turun ≥35% + akumulasi): 46% kena target 2R lebih dulu, E[R] bersih +0,16 (n=134 independen) — sampel kecil.";
    } else if (r80 <= -0.25 && accOk) {
      note =
        "Pola serupa (turun ≥25% + akumulasi): 38% target 2R lebih dulu, E[R] bersih -0,28 (n=237). Rata-rata RUGI setelah biaya.";
    } else if (r80 <= -0.15 && accOk) {
      note =
        "Pola serupa (turun ≥15% + akumulasi): 38% target 2R lebih dulu, E[R] bersih -0,23 (n=399). Rata-rata RUGI setelah biaya.";
    } else if (r80 <= -0.35) {
      note =
        "Turun ≥35% tanpa jejak akumulasi: 43%, E[R] bersih -0,26 (n=590). Rata-rata RUGI setelah biaya.";
    } else if (r80 <= -0.25) {
      note =
        "Turun ≥25% tanpa jejak akumulasi: 38%, E[R] bersih -0,36 (n=839). Rata-rata RUGI setelah biaya.";
    } else {
      note =
        "Base tanpa markdown dalam: 33%, E[R] bersih -0,41 (n=4.909). Rata-rata RUGI setelah biaya.";
    }

    const total = Math.max(
      0,
      Math.min(100, Math.round((score * 100.0) / MAX_POINTS))
    );
    const grade =
      total >= 75
        ? "SANGAT KUAT"
        : total >= 60
          ? "KUAT"
          : total >= 45
            ? "SEDANG"
            : "LEMAH";

    return {
      ticker,
      company,
      price: Math.round(c),
      changePercent: liveChange ?? (c / closes[i - 1] - 1) * 100,
      score: total,
      grade,
      phase,
      markdownPct: r80 * 100,
      baseRangePct: range * 100,
      baseDays: BASE,
      obvSlope,
      upDownRatio: udr,
      dryUp: dry,
      positionInBase: pos,
      riskPct: riskPct * 100,
      bandar,
      plan,
      reasons,
      warnings,
      backtestNote: note,
      live,
      components: comps,
      updatedAt: nowMs,
    };
  },
} as const;
