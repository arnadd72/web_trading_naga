/**
 * Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/MarketSession.kt`.
 * Seluruh kalkulasi jam & hari menggunakan WIB (UTC+7) secara eksplisit.
 */

export type MarketPhaseKey =
  | "PRE_OPEN"
  | "SESSION_1_OPEN"
  | "SESSION_1_PRIME"
  | "SESSION_1_LATE"
  | "BREAK"
  | "SESSION_2_PRIME"
  | "SESSION_2_LATE"
  | "PRE_CLOSE"
  | "CLOSED";

export interface MarketPhaseInfo {
  key: MarketPhaseKey;
  label: string;
  scoreBonus: number;
  isTradeable: boolean;
  colorHex: string;
}

export const MARKET_PHASES: Record<MarketPhaseKey, MarketPhaseInfo> = {
  PRE_OPEN: {
    key: "PRE_OPEN",
    label: "Pre-Opening (08:45-09:00)",
    scoreBonus: 2,
    isTradeable: false,
    colorHex: "#E8913A",
  },
  SESSION_1_OPEN: {
    key: "SESSION_1_OPEN",
    label: "Sesi 1: Open Volatile (09:00-09:30)",
    scoreBonus: 5,
    isTradeable: true,
    colorHex: "#E3B75B",
  },
  SESSION_1_PRIME: {
    key: "SESSION_1_PRIME",
    label: "Sesi 1: Prime Trade (09:30-11:15)",
    scoreBonus: 8,
    isTradeable: true,
    colorHex: "#4CC38A",
  },
  SESSION_1_LATE: {
    key: "SESSION_1_LATE",
    label: "Sesi 1: Menjelang Istirahat",
    scoreBonus: 3,
    isTradeable: true,
    colorHex: "#E8913A",
  },
  BREAK: {
    key: "BREAK",
    label: "Istirahat Siang",
    scoreBonus: 0,
    isTradeable: false,
    colorHex: "#948E84",
  },
  SESSION_2_PRIME: {
    key: "SESSION_2_PRIME",
    label: "Sesi 2: Momentum (13:30-14:45)",
    scoreBonus: 6,
    isTradeable: true,
    colorHex: "#4CC38A",
  },
  SESSION_2_LATE: {
    key: "SESSION_2_LATE",
    label: "Sesi 2: Menjelang Tutup (14:45-15:45)",
    scoreBonus: 1,
    isTradeable: false,
    colorHex: "#E5604F",
  },
  PRE_CLOSE: {
    key: "PRE_CLOSE",
    label: "Pre-Closing Auction",
    scoreBonus: -10,
    isTradeable: false,
    colorHex: "#E5604F",
  },
  CLOSED: {
    key: "CLOSED",
    label: "Market Tutup",
    scoreBonus: 0,
    isTradeable: false,
    colorHex: "#948E84",
  },
};

export interface SessionInfo {
  phase: MarketPhaseInfo;
  timeDisplay: string;
  note: string;
}

export type BsjpStage = "NONE" | "PROVISIONAL" | "FINAL";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getWibParts(nowMs = Date.now()): {
  /** 0 = Minggu, 1 = Senin, ..., 5 = Jumat, 6 = Sabtu */
  dayOfWeek: number;
  hour: number;
  minute: number;
  second: number;
  minutesOfDay: number;
  dayIndex: number;
} {
  const shifted = new Date(nowMs + WIB_OFFSET_MS);
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  return {
    dayOfWeek: shifted.getUTCDay(),
    hour,
    minute,
    second,
    minutesOfDay: hour * 60 + minute,
    dayIndex: Math.floor((nowMs + WIB_OFFSET_MS) / 86_400_000),
  };
}

export const MarketSession = {
  getBsjpStage(nowMs = Date.now()): BsjpStage {
    const { dayOfWeek, minutesOfDay } = getWibParts(nowMs);
    if (dayOfWeek === 6 || dayOfWeek === 0) return "FINAL";
    if (minutesOfDay < 8 * 60) return "FINAL";
    if (minutesOfDay < 15 * 60 + 10) return "NONE";
    if (minutesOfDay < 15 * 60 + 50) return "PROVISIONAL";
    return "FINAL";
  },

  getCurrentSession(nowMs = Date.now()): SessionInfo {
    const { dayOfWeek, hour, minute, minutesOfDay } = getWibParts(nowMs);

    if (dayOfWeek === 6 || dayOfWeek === 0) {
      return {
        phase: MARKET_PHASES.CLOSED,
        timeDisplay: "Sabtu/Minggu - Libur",
        note: "Pasar saham tutup di akhir pekan.",
      };
    }

    const isFriday = dayOfWeek === 5;
    const session1Start = 9 * 60;
    const session1End = isFriday ? 11 * 60 + 30 : 12 * 60;
    const session2Start = isFriday ? 14 * 60 : 13 * 60 + 30;
    const session2End = 15 * 60 + 49;
    const preCloseEnd = 16 * 60;

    const timeStr = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} WIB`;

    let phaseKey: MarketPhaseKey;
    if (minutesOfDay < 8 * 60 + 45) {
      phaseKey = "CLOSED";
    } else if (minutesOfDay < session1Start) {
      phaseKey = "PRE_OPEN";
    } else if (minutesOfDay < session1Start + 30) {
      phaseKey = "SESSION_1_OPEN";
    } else if (minutesOfDay < session1End - 30) {
      phaseKey = "SESSION_1_PRIME";
    } else if (minutesOfDay < session1End) {
      phaseKey = "SESSION_1_LATE";
    } else if (minutesOfDay < session2Start) {
      phaseKey = "BREAK";
    } else if (minutesOfDay < session2End - 30) {
      phaseKey = "SESSION_2_PRIME";
    } else if (minutesOfDay < session2End) {
      phaseKey = "SESSION_2_LATE";
    } else if (minutesOfDay < preCloseEnd) {
      phaseKey = "PRE_CLOSE";
    } else {
      phaseKey = "CLOSED";
    }

    const notes: Record<MarketPhaseKey, string> = {
      SESSION_1_PRIME:
        "Waktu terbaik untuk day trade! Likuiditas & tren terbentuk.",
      SESSION_1_OPEN:
        "Volatilitas tinggi open market. Hati-hati bid/offer loncat.",
      SESSION_2_PRIME:
        "Momentum sesi siang berjalan. Perhatikan hajar kanan.",
      SESSION_1_LATE: "Menjelang jeda. Waspadai aksi profit taking.",
      SESSION_2_LATE:
        "BSJP sementara aktif 🌙 Cek Top Picks; daftar final dikunci 15:50.",
      PRE_CLOSE:
        "Pre-Closing Auction 🌙 Daftar BSJP FINAL sudah dikunci. Eksekusi jika ada kandidat kuat.",
      BREAK: "Market istirahat. Analisis sinyal untuk persiapan sesi 2.",
      CLOSED: "Market tutup. Gunakan mode review & simulasi.",
      PRE_OPEN: "Pra-pembukaan bursa. Orderbook mulai terisi.",
    };

    return {
      phase: MARKET_PHASES[phaseKey],
      timeDisplay: timeStr,
      note: notes[phaseKey],
    };
  },
} as const;
