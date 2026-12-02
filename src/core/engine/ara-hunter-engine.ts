import type { Candle } from "@/core/models/technical";
import {
  liveBookVolumeLots,
  type LiveBook,
} from "@/core/models/orderbook";
import type { UniverseRow } from "@/core/models/screener";
import { PriceFraction } from "@/core/engine/price-fraction";
import { getWibParts } from "@/core/engine/market-session";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/AraHunterEngine.kt`. */

export type AraPhaseKey =
  | "KANDIDAT_BESOK"
  | "PRA_BUKA"
  | "SESI_1"
  | "ISTIRAHAT"
  | "SESI_2"
  | "PRA_TUTUP";

export const ARA_PHASE_META: Record<
  AraPhaseKey,
  { label: string; oddsLabel: string }
> = {
  KANDIDAT_BESOK: {
    label: "Kandidat ARA sesi berikutnya",
    oddsLabel: "peluang ARA besok",
  },
  PRA_BUKA: {
    label: "Pra-pembukaan (IEP)",
    oddsLabel: "peluang tutup ARA",
  },
  SESI_1: {
    label: "Sesi 1 berjalan",
    oddsLabel: "peluang tutup ARA",
  },
  ISTIRAHAT: {
    label: "Istirahat — menuju Sesi 2",
    oddsLabel: "peluang tutup ARA",
  },
  SESI_2: {
    label: "Sesi 2 berjalan",
    oddsLabel: "peluang tutup ARA",
  },
  PRA_TUTUP: {
    label: "Pra-penutupan (IEP)",
    oddsLabel: "peluang tutup ARA",
  },
};

export interface AraPlan {
  entry: number;
  stopLoss: number;
  target: number;
  note: string;
  riskPct: number;
  rewardPct: number;
}

function makePlan(
  entry: number,
  stopLoss: number,
  target: number,
  note: string
): AraPlan {
  return {
    entry,
    stopLoss,
    target,
    note,
    riskPct: entry > 0 ? ((entry - stopLoss) / entry) * 100 : 0,
    rewardPct: entry > 0 ? ((target - entry) / entry) * 100 : 0,
  };
}

export interface AraCandidate {
  ticker: string;
  company: string;
  price: number;
  previous: number;
  changePercent: number;
  araPrice: number;
  progress: number;
  oddsPct: number;
  oddsLabel: string;
  oddsRough: boolean;
  dropRiskPct: number | null;
  locked: boolean;
  touchedReleased: boolean;
  bidLotsAtAra: number;
  queueRatio: number;
  volRatio: number;
  valueToday: number;
  araStreak: number;
  iep: number;
  notations: string[];
  live: boolean;
  reasons: string[];
  warnings: string[];
  plan: AraPlan | null;
  backtestNote: string;
  updatedAt: number;
  rankKey: number;
}

interface Odds {
  pct: number;
  rough: boolean;
}

function sigmoid(z: number): number {
  return 1.0 / (1.0 + Math.exp(-z));
}

function nextDayOdds(
  streak: number,
  rvol: number,
  price: number,
  value: number,
  openedAtAra: boolean
): number {
  let z = -1.44;
  if (streak === 2) z += -0.121;
  if (streak >= 3) z += 0.363;
  if (rvol >= 0.01 && rvol <= 1.999) z += 0.315;
  if (rvol >= 10) z += 0.129;
  if (price <= 200) z += -0.422;
  if (price > 1000) z += 0.496;
  if (value >= 1.0 && value <= 1e9) z += 0.673;
  if (value >= 1e10) z += -0.266;
  if (openedAtAra) z += 0.613;
  return sigmoid(z);
}

function nextDayDropRisk(
  streak: number,
  rvol: number,
  price: number,
  value: number,
  openedAtAra: boolean
): number {
  let z = -0.563;
  if (streak === 2) z += 0.142;
  if (streak >= 3) z += 0.099;
  if (rvol >= 0.01 && rvol <= 1.999) z += -0.508;
  if (rvol >= 10) z += 0.255;
  if (price <= 200) z += 0.083;
  if (price > 1000) z += -0.55;
  if (value >= 1.0 && value <= 1e9) z += -0.355;
  if (value >= 1e10) z += -0.182;
  if (openedAtAra) z += -0.232;
  return sigmoid(z);
}

function intradayOdds(
  progress: number,
  minute: number,
  volRatio: number,
  locked: boolean,
  touchedReleased: boolean,
  preClose: boolean
): Odds {
  if (locked) return { pct: minute < 11 * 60 ? 86 : 93, rough: false };
  if (touchedReleased) return { pct: minute < 15 * 60 ? 19 : 10, rough: false };

  const v1 = volRatio >= 1.0;
  let row: number[];
  if (minute < 10 * 60 + 30) {
    row = [1, v1 ? 10 : 8, v1 ? 27 : 21, 40, 50];
  } else if (minute < 13 * 60 + 30) {
    row = [1, v1 ? 7 : 5, v1 ? 19 : 18, 40, 45];
  } else {
    row = [1, v1 ? 4 : 3, 11, 30, 35];
  }

  let idx: number;
  if (progress < 0.4) idx = 0;
  else if (progress < 0.6) idx = 1;
  else if (progress < 0.8) idx = 2;
  else if (progress < 0.9) idx = 3;
  else idx = 4;

  let p = row[idx];
  if (minute >= 15 * 60) p *= 0.6;
  if (preClose) p *= 0.5;

  return {
    pct: Math.max(1, Math.min(95, Math.round(p))),
    rough: idx >= 3,
  };
}

function iepOdds(progress: number): Odds {
  if (progress >= 0.99) return { pct: 66, rough: false };
  if (progress >= 0.7) return { pct: 33, rough: false };
  if (progress >= 0.5) return { pct: 14, rough: false };
  if (progress >= 0.3) return { pct: 9, rough: false };
  return { pct: 2, rough: true };
}

function fmt1(v: number): string {
  return v.toFixed(1).replace(".", ",");
}

export const AraHunterEngine = {
  minutesNow(nowMs = Date.now()): number {
    return getWibParts(nowMs).minutesOfDay;
  },

  currentPhase(nowMs = Date.now()): AraPhaseKey {
    const { dayOfWeek, minutesOfDay } = getWibParts(nowMs);
    if (dayOfWeek === 6 || dayOfWeek === 0) return "KANDIDAT_BESOK";
    const fri = dayOfWeek === 5;
    const s1End = fri ? 11 * 60 + 30 : 12 * 60;
    const s2Start = fri ? 14 * 60 : 13 * 60 + 30;
    if (minutesOfDay < 8 * 60 + 45) return "KANDIDAT_BESOK";
    if (minutesOfDay < 9 * 60) return "PRA_BUKA";
    if (minutesOfDay < s1End) return "SESI_1";
    if (minutesOfDay < s2Start) return "ISTIRAHAT";
    if (minutesOfDay < 15 * 60 + 50) return "SESI_2";
    if (minutesOfDay < 16 * 60) return "PRA_TUTUP";
    return "KANDIDAT_BESOK";
  },

  araPrice(reference: number): number {
    const ref = Math.trunc(reference);
    if (ref <= 0) return 0;
    if (ref <= 10) return ref + 1;
    const pct = ref <= 200 ? 0.35 : ref <= 5000 ? 0.25 : 0.2;
    const raw = ref * (1 + pct);
    const tick = PriceFraction.getTickSize(Math.trunc(raw));
    return Math.trunc(Math.floor(raw / tick + 1e-9) * tick);
  },

  isAraClose(prev: number, close: number): boolean {
    if (prev <= 0 || close <= 0) return false;
    const ap = this.araPrice(Math.round(prev));
    return close >= ap - 0.5 * PriceFraction.getTickSize(ap);
  },

  candleVolumeUnit(
    lastBar: number,
    avg20: number,
    bookShares: number,
    tvAvgShares: number
  ): number | null {
    if (bookShares > 0 && lastBar > 0) {
      if (Math.abs((lastBar * 100) / bookShares - 1) < 0.05) return 100.0;
      if (Math.abs(lastBar / bookShares - 1) < 0.05) return 1.0;
    }
    if (tvAvgShares > 0 && avg20 > 0) {
      const r = tvAvgShares / avg20;
      if (r >= 30.0 && r <= 300.0) return 100.0;
      if (r >= 0.3 && r <= 3.0) return 1.0;
    }
    return null;
  },

  araStreak(daily: Candle[]): number {
    let n = 0;
    let k = daily.length - 1;
    while (k >= 1 && this.isAraClose(daily[k - 1].close, daily[k].close)) {
      n++;
      k--;
    }
    return n;
  },

  evaluate(
    ticker: string,
    company: string,
    row: UniverseRow | null,
    book: LiveBook | null,
    daily: Candle[],
    phase: AraPhaseKey,
    minute: number,
    pressured: boolean,
    fallbackPrice = 0,
    fallbackChange = 0.0,
    nowMs = Date.now()
  ): AraCandidate | null {
    const live = book !== null && book.last > 0;
    let price: number;
    if (live) price = book!.last;
    else if (fallbackPrice > 0) price = fallbackPrice;
    else if (row !== null) price = Math.round(row.close);
    else return null;

    const change = live
      ? book!.changePercent
      : fallbackPrice > 0
        ? fallbackChange
        : (row?.changePercent ?? 0.0);

    const prev =
      live && book!.previous > 0
        ? book!.previous
        : change > -99
          ? Math.round(price / (1 + change / 100.0))
          : 0;
    if (prev <= 0) return null;

    const high =
      live && book!.high > 0
        ? book!.high
        : row !== null && row.high > 0
          ? Math.round(row.high)
          : price;

    const computedAra = this.araPrice(prev);
    const tickAra = PriceFraction.getTickSize(computedAra);
    const bookAra = live ? book!.ara : 0;
    const sessionAra =
      bookAra > 0 && Math.abs(bookAra - computedAra) <= 2 * tickAra
        ? bookAra
        : computedAra;
    const bookNextAra = !live
      ? 0
      : bookAra > computedAra + 2 * tickAra
        ? bookAra
        : book!.nextAra;

    const reasons: string[] = [];
    const warnings: string[] = [];
    const notations = book?.notations ?? [];

    const vols = daily.map((c) => c.volume);
    let avg20 = 0;
    if (vols.length >= 21) {
      let s = 0;
      for (let i = vols.length - 21; i < vols.length - 1; i++) s += vols[i];
      avg20 = s / 20;
    }
    const lastBar = vols[vols.length - 1] ?? 0;
    const unit = this.candleVolumeUnit(
      lastBar,
      avg20,
      book?.volumeShares ?? 0,
      row?.avgVolume30 ?? 0
    );
    const todayShares =
      book && book.volumeShares > 0 ? book.volumeShares : null;

    let volRatio: number;
    if (todayShares !== null && avg20 > 0 && unit !== null) {
      volRatio = todayShares / (avg20 * unit);
    } else if (avg20 > 0 && lastBar > 0) {
      volRatio = lastBar / avg20;
    } else if (row !== null) {
      volRatio = row.relativeVolume;
    } else {
      volRatio = 0;
    }

    const value =
      live && book!.value > 0
        ? book!.value
        : row !== null && row.valueTraded > 0
          ? row.valueTraded
          : price * (row?.volume ?? 0);

    const volLots = book ? liveBookVolumeLots(book) : 0;
    const bidAra = book
      ? book.bids
          .filter((b) => b.price >= sessionAra)
          .reduce((a, b) => a + b.lots, 0)
      : 0;
    const queueRatio = volLots > 0 ? bidAra / volLots : 0;
    const locked = book
      ? price >= sessionAra && book.offers.every((o) => o.price > sessionAra)
      : price >= sessionAra;
    const touchedReleased = !locked && high >= sessionAra && price < sessionAra;

    if (notations.length > 0) {
      warnings.push(
        `Notasi khusus ${notations.join(",")} — cek papan pemantauan khusus (batas ±10%, call auction).`
      );
    }
    if (book?.uma) warnings.push("Status UMA dari bursa.");

    const todayIsAra = this.isAraClose(prev, price) || locked;
    const streakDaily = this.araStreak(daily);
    const streak = todayIsAra ? Math.max(1, streakDaily) : 0;

    let target: number;
    let progress: number;
    let odds: Odds;
    let dropRisk: number | null = null;
    const oddsLabel = ARA_PHASE_META[phase].oddsLabel;
    let backtest: string;
    let plan: AraPlan | null = null;

    if (phase === "KANDIDAT_BESOK") {
      const nextAraBook = bookNextAra > price ? bookNextAra : 0;
      target = nextAraBook > 0 ? nextAraBook : this.araPrice(price);
      progress = (price - prev) / Math.max(1, sessionAra - prev);
      if (todayIsAra) {
        const openedAtAra = live && book!.open >= sessionAra;
        let p = nextDayOdds(streak, volRatio, price, value, openedAtAra);
        let d = nextDayDropRisk(streak, volRatio, price, value, openedAtAra);
        d = 0.3 * d + 0.7 * 0.27;
        if (pressured) {
          p *= 0.85;
          d = Math.min(0.95, d + 0.03);
        }
        odds = {
          pct: Math.max(1, Math.min(95, Math.round(p * 100))),
          rough: false,
        };
        dropRisk = Math.round(d * 100);
        reasons.push(
          streak >= 2 ? `ARA ${streak} hari beruntun` : "Ditutup ARA hari ini"
        );
        if (volRatio >= 0.01 && volRatio <= 1.999) {
          reasons.push(
            `ARA sepi transaksi (vol ${fmt1(volRatio)}x) — penjual sedikit`
          );
        }
        if (volRatio >= 10) {
          warnings.push(
            `Volume ${fmt1(volRatio)}x rata-rata — rawan distribusi (39,5% anjlok besoknya)`
          );
        }
        if (value >= 1.0 && value <= 1e9) {
          reasons.push("Nilai transaksi < Rp1 M — antrean mudah bertahan");
        }
        if (value >= 1e10) {
          warnings.push(
            "Nilai transaksi jumbo (≥ Rp10 M) — lanjut ARA hanya 16,5%"
          );
        }
        if (price <= 200) {
          warnings.push("Harga ≤ Rp200: lanjut ARA hanya 14,4%, anjlok 40,5%");
        }
        if (price > 1000) reasons.push("Harga > Rp1.000: lanjut ARA 33%");
        if (openedAtAra) reasons.push("Dibuka langsung di ARA hari ini");
        if (locked && bidAra > 0) {
          reasons.push(
            `Antrean bid ARA ${this.fmtLot(bidAra)} lot (${this.fmtQueue(queueRatio)})`
          );
        }
        backtest =
          "Model 2.192 hari ARA (2023-2026): lanjut ARA rata-rata 24%, sentuh 37%, " +
          "87% sempat naik ≥5% besoknya, 32% ditutup ≤ -6,5%.";
        const sl = PriceFraction.roundDownToValidTick(Math.round(price * 0.95));
        plan = makePlan(
          price,
          sl,
          target,
          "Pantau IEP 08:45-08:58. Masuk hanya bila IEP ≥ 70% jalan ke ARA; batal bila IEP di bawah penutupan."
        );
      } else {
        odds = { pct: progress >= 0.6 ? 3 : 1, rough: false };
        reasons.push(`Naik ${this.fmtPct(change)} tapi tidak ditutup ARA`);
        backtest =
          "Saham naik ≥15% yang gagal ARA: hanya ~3% ARA besoknya (n=968).";
      }
    } else if (phase === "PRA_BUKA") {
      target = sessionAra;
      const iep = book?.iep ?? 0;
      if (iep > 0) {
        progress = (iep - prev) / Math.max(1, sessionAra - prev);
        odds = iepOdds(progress);
        reasons.push(
          `IEP ${this.fmtRp(iep)} (${this.fmtPct(((iep - prev) * 100.0) / prev)} dari penutupan)`
        );
        if (iep >= sessionAra) {
          reasons.push("IEP sudah di ARA — kandidat ARA sesi 1");
        }
        backtest =
          "Gap pembukaan ≥70% jalan ke ARA: 56% menyentuh ARA, 33% ditutup ARA; dibuka di ARA: 66% ditutup ARA.";
        const sl = PriceFraction.roundDownToValidTick(
          Math.max(prev, Math.round(iep * 0.94))
        );
        plan = makePlan(
          iep,
          sl,
          sessionAra,
          "Order di IEP sebelum 08:58 (non-cancellation). SL bila harga kembali ke penutupan kemarin."
        );
      } else {
        progress = 0;
        odds = { pct: 1, rough: true };
        reasons.push("IEP belum terbentuk");
        backtest = "IEP muncul 08:45-08:58.";
      }
    } else {
      target = sessionAra;
      progress = (price - prev) / Math.max(1, sessionAra - prev);
      odds = intradayOdds(
        progress,
        minute,
        volRatio,
        locked,
        touchedReleased,
        phase === "PRA_TUTUP"
      );
      if (locked) {
        reasons.push(
          `🔒 Terkunci ARA${bidAra > 0 ? ` · antrean ${this.fmtLot(bidAra)} lot` : ""}`
        );
      } else if (touchedReleased) {
        warnings.push("Sempat ARA lalu lepas — hanya ~19% kembali tutup ARA");
      } else {
        reasons.push(`${Math.round(progress * 100)}% jalan menuju ARA`);
      }
      if (volRatio >= 1.0) {
        reasons.push(`Volume sudah ${fmt1(volRatio)}x rata-rata harian`);
      }
      const iep = book?.iep ?? 0;
      if (phase === "PRA_TUTUP" && iep > 0) {
        reasons.push(`IEP penutupan ${this.fmtRp(iep)}`);
      }
      backtest =
        "Tabel 60 hari bar 15 menit (45.759 emiten-hari, 478 sentuhan ARA). " +
        "Terkunci ARA sebelum 11:00 → 86% tutup ARA; setelahnya 93%.";
      if (!locked) {
        const sl = PriceFraction.roundDownToValidTick(
          Math.max(prev + 1, Math.round(price * 0.94))
        );
        plan = makePlan(
          price,
          sl,
          sessionAra,
          progress >= 0.9
            ? `Ruang tinggal ${this.fmtPct(((sessionAra - price) * 100.0) / price)} — lebih aman menunggu ARA besok.`
            : "Antre bertahap; jangan HAKA saat offer tipis. Keluar bila tembus SL."
        );
        if (progress >= 0.9) {
          warnings.push("Sudah dekat ARA: ruang kenaikan kecil dibanding risiko");
        }
      }
    }

    if (pressured) {
      warnings.push(
        "IHSG tertekan — peluang anjlok besok lebih tinggi; porsi kecil."
      );
    }

    const rankKey =
      odds.pct +
      (locked ? Math.min(8.0, queueRatio * 8.0) : 0.0) -
      (notations.length > 0 ? 30.0 : 0.0);

    return {
      ticker,
      company,
      price,
      previous: prev,
      changePercent: change,
      araPrice: target,
      progress: Math.max(-1.0, Math.min(1.2, progress)),
      oddsPct: odds.pct,
      oddsLabel,
      oddsRough: odds.rough,
      dropRiskPct: dropRisk,
      locked,
      touchedReleased,
      bidLotsAtAra: bidAra,
      queueRatio,
      volRatio,
      valueToday: value,
      araStreak: streak,
      iep: book?.iep ?? 0,
      notations,
      live,
      reasons,
      warnings,
      plan,
      backtestNote: backtest,
      updatedAt: nowMs,
      rankKey,
    };
  },

  fmtQueue(ratio: number): string {
    return ratio >= 1.0
      ? `${ratio.toFixed(1).replace(".", ",")}x volume hari ini`
      : `${Math.round(ratio * 100)}% volume hari ini`;
  },

  fmtRp(v: number): string {
    return `Rp ${Math.trunc(v).toLocaleString("en-US").replaceAll(",", ".")}`;
  },

  fmtPct(v: number): string {
    return `${v > 0 ? "+" : ""}${v.toFixed(1).replace(".", ",")}%`;
  },

  fmtLot(v: number): string {
    if (v >= 1_000_000) return `${(v / 1e6).toFixed(1).replace(".", ",")} jt`;
    if (v >= 1_000) return `${Math.round(v / 1e3)} rb`;
    return String(Math.trunc(v));
  },
} as const;
