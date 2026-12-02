import { PriceFraction } from "@/core/engine/price-fraction";

/**
 * Kalkulator Average Down & Breakeven (IDX, 1 lot = 100 lembar).
 * Mendukung fee beli/jual broker (default 0.15% beli + 0.25% jual = 0.40% round-trip).
 */

export interface AvgDownInput {
  initialPrice: number;
  initialLots: number;
  addPrice: number;
  addLots: number;
  buyFeePct?: number;
  sellFeePct?: number;
}

export interface ScenarioRow {
  label: string;
  price: number;
  pnlRupiah: number;
  pnlPct: number;
}

export interface AvgDownResult {
  mode: "AVG_DOWN" | "AVG_UP" | "FLAT";
  initialCostRp: number;
  addCostRp: number;
  totalLots: number;
  totalShares: number;
  totalCapitalRp: number;
  newAvgPrice: number;
  /** Harga jual minimum agar impas setelah fee beli + fee jual (auto-snap fraksi IDX ke atas). */
  breakevenPrice: number;
  avgChangePct: number;
  /** Jarak % dari harga tambah ke BEP (+ butuh rebound saat Avg Down, - berarti sudah punya buffer profit saat Avg Up). */
  reboundNeededPct: number;
  /** Buffer % harga tambah di atas BEP (positif saat Avg Up masih aman di atas BEP). */
  profitBufferPct: number;
  scenarios: ScenarioRow[];
}

export function calculateAverageDown(input: AvgDownInput): AvgDownResult | null {
  const { initialPrice, initialLots, addPrice, addLots } = input;
  const buyFee = (input.buyFeePct ?? 0.15) / 100;
  const sellFee = (input.sellFeePct ?? 0.25) / 100;

  if (initialPrice <= 0 || initialLots <= 0 || addPrice <= 0 || addLots < 0) {
    return null;
  }

  const initialShares = initialLots * 100;
  const addShares = addLots * 100;
  const totalLots = initialLots + addLots;
  const totalShares = initialShares + addShares;

  const initialCostRp = initialPrice * initialShares * (1 + buyFee);
  const addCostRp = addPrice * addShares * (1 + buyFee);
  const totalCapitalRp = initialCostRp + addCostRp;

  // Harga rata-rata murni sebelum fee
  const newAvgPrice =
    (initialPrice * initialShares + addPrice * addShares) / totalShares;

  // Harga jual net (1 - sellFee) >= totalCapitalRp / totalShares
  const rawBep = totalCapitalRp / (totalShares * (1 - sellFee));
  const bepRounded = PriceFraction.roundToValidTick(Math.ceil(rawBep));
  const breakevenPrice =
    bepRounded * (1 - sellFee) * totalShares < totalCapitalRp
      ? PriceFraction.getNextTickUp(bepRounded)
      : bepRounded;

  const mode: AvgDownResult["mode"] =
    addPrice < initialPrice
      ? "AVG_DOWN"
      : addPrice > initialPrice
        ? "AVG_UP"
        : "FLAT";
  const avgChangePct = ((newAvgPrice - initialPrice) / initialPrice) * 100;
  const reboundNeededPct = ((breakevenPrice - addPrice) / addPrice) * 100;
  const profitBufferPct = ((addPrice - breakevenPrice) / addPrice) * 100;

  const scenarioTargets: Array<{ label: string; price: number }> = [
    {
      label: "Turun -5% dari harga tambah",
      price: Math.max(1, PriceFraction.roundDownToValidTick(Math.round(addPrice * 0.95))),
    },
    {
      label: "Harga sekarang (tambah)",
      price: PriceFraction.roundToValidTick(Math.round(addPrice)),
    },
    {
      label: "Titik Impas (BEP + Fee)",
      price: breakevenPrice,
    },
    {
      label: "Profit +3% dari Avg Baru",
      price: PriceFraction.roundToValidTick(Math.round(newAvgPrice * 1.03)),
    },
    {
      label: "Profit +5% dari Avg Baru",
      price: PriceFraction.roundToValidTick(Math.round(newAvgPrice * 1.05)),
    },
    {
      label: "Profit +10% dari Avg Baru",
      price: PriceFraction.roundToValidTick(Math.round(newAvgPrice * 1.1)),
    },
  ];

  const scenarios: ScenarioRow[] = scenarioTargets.map((s) => {
    const netProceeds = s.price * totalShares * (1 - sellFee);
    const pnlRupiah = netProceeds - totalCapitalRp;
    const pnlPct = totalCapitalRp > 0 ? (pnlRupiah / totalCapitalRp) * 100 : 0;
    return {
      label: s.label,
      price: s.price,
      pnlRupiah,
      pnlPct,
    };
  });

  return {
    mode,
    initialCostRp,
    addCostRp,
    totalLots,
    totalShares,
    totalCapitalRp,
    newAvgPrice,
    breakevenPrice,
    avgChangePct,
    reboundNeededPct,
    profitBufferPct,
    scenarios,
  };
}

export interface TargetAvgResult {
  feasible: boolean;
  mode: "AVG_DOWN" | "AVG_UP" | "NONE";
  reason?: string;
  requiredLots: number;
  requiredCapitalRp: number;
  resultingAvg: number;
}

/**
 * Reverse calculator:
 * - Average Down (`marketPrice < targetAvg < initialPrice`): minimal lot tambahan untuk menurunkan avg ke `targetAvg`.
 * - Average Up (`initialPrice < targetAvg < marketPrice`): maksimal lot tambahan agar avg baru tidak melewati `targetAvg`.
 */
export function calculateLotsForTargetAvg(params: {
  initialPrice: number;
  initialLots: number;
  marketPrice: number;
  targetAvg: number;
  buyFeePct?: number;
}): TargetAvgResult {
  const { initialPrice, initialLots, marketPrice, targetAvg } = params;
  const buyFee = (params.buyFeePct ?? 0.15) / 100;

  if (initialPrice <= 0 || initialLots <= 0 || marketPrice <= 0 || targetAvg <= 0) {
    return {
      feasible: false,
      mode: "NONE",
      reason: "Isi semua nilai harga & lot di atas 0.",
      requiredLots: 0,
      requiredCapitalRp: 0,
      resultingAvg: 0,
    };
  }
  if (marketPrice === initialPrice) {
    return {
      feasible: false,
      mode: "NONE",
      reason: "Harga pasar sama dengan harga beli awal — rata-rata tidak berubah.",
      requiredLots: 0,
      requiredCapitalRp: 0,
      resultingAvg: initialPrice,
    };
  }

  const isAvgDown = marketPrice < initialPrice;
  const lo = Math.min(initialPrice, marketPrice);
  const hi = Math.max(initialPrice, marketPrice);

  if (targetAvg <= lo || targetAvg >= hi) {
    return {
      feasible: false,
      mode: isAvgDown ? "AVG_DOWN" : "AVG_UP",
      reason: `Target avg harus berada di antara Rp ${Math.round(lo)} dan Rp ${Math.round(hi)}.`,
      requiredLots: 0,
      requiredCapitalRp: 0,
      resultingAvg: initialPrice,
    };
  }

  // (P0*L0 + Pm*Ladd) / (L0 + Ladd) = Ptarget -> Ladd = L0 * (P0 - Ptarget) / (Ptarget - Pm)
  const rawLots = (initialLots * (initialPrice - targetAvg)) / (targetAvg - marketPrice);
  // Avg Down -> ceil agar avg <= target; Avg Up -> floor agar avg <= batas maksimal target
  const requiredLots = isAvgDown
    ? Math.max(1, Math.ceil(rawLots))
    : Math.max(1, Math.floor(rawLots));
  const requiredCapitalRp = requiredLots * 100 * marketPrice * (1 + buyFee);
  const resultingAvg =
    (initialPrice * initialLots + marketPrice * requiredLots) /
    (initialLots + requiredLots);

  return {
    feasible: true,
    mode: isAvgDown ? "AVG_DOWN" : "AVG_UP",
    requiredLots,
    requiredCapitalRp,
    resultingAvg,
  };
}
