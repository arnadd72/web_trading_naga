import type { TechnicalResult } from "@/core/models/technical";

/** Port 1:1 dari `StockAnalysis.kt` + `IpotBrokerRepository` models. */

export type Recommendation = "STRONG_BUY" | "BUY" | "WATCH" | "AVOID";

export const RECOMMENDATION_META: Record<
  Recommendation,
  { label: string; colorCode: string }
> = {
  STRONG_BUY: { label: "STRONG BUY", colorCode: "#4CC38A" },
  BUY: { label: "BUY", colorCode: "#6FD1A0" },
  WATCH: { label: "WATCH", colorCode: "#E8913A" },
  AVOID: { label: "AVOID", colorCode: "#E5604F" },
};

export interface OrderFlowResult {
  ticker: string;
  deltaVolumeScore: number; // 0 - 25
  stabilityScore: number; // 0 - 15
  fakeWallPenalty: number; // 0 or -10
  absorptionBonus: number; // 0 or +10
  breakoutBonus: number; // 0 or +10
  totalScore: number; // 0 - 50
  hasFakeWall: boolean;
  hasAbsorption: boolean;
  hasAccumulation: boolean;
  hasBreakoutSignal: boolean;
  hasBearTrap: boolean;
  cumulativeDelta: number;
  details: string[];

  aggressiveBuyValue: number;
  aggressiveSellValue: number;
  netFlowValue: number;
  flowConfidence: number;
  imbalanceRatio: number;
  level1Ratio: number;
  spreadTicks: number;
  microPricePressure: number;
  bidWallValue: number;
  offerWallValue: number;
  bidWallPrice: number;
  offerWallPrice: number;
  hasIceberg: boolean;
  hasOfferSpoof: boolean;
  isOneSided: boolean;
  pressureLabel: string;
}

export function createOrderFlowResult(
  partial: Partial<OrderFlowResult> & { ticker: string }
): OrderFlowResult {
  return {
    deltaVolumeScore: 0,
    stabilityScore: 0,
    fakeWallPenalty: 0,
    absorptionBonus: 0,
    breakoutBonus: 0,
    totalScore: 0,
    hasFakeWall: false,
    hasAbsorption: false,
    hasAccumulation: false,
    hasBreakoutSignal: false,
    hasBearTrap: false,
    cumulativeDelta: 0,
    details: [],
    aggressiveBuyValue: 0,
    aggressiveSellValue: 0,
    netFlowValue: 0,
    flowConfidence: 0,
    imbalanceRatio: 0.5,
    level1Ratio: 0,
    spreadTicks: 0,
    microPricePressure: 0,
    bidWallValue: 0,
    offerWallValue: 0,
    bidWallPrice: 0,
    offerWallPrice: 0,
    hasIceberg: false,
    hasOfferSpoof: false,
    isOneSided: false,
    pressureLabel: "",
    ...partial,
  };
}

export interface TapeReadingStat {
  ticker: string;
  totalHakaLot: number;
  totalHakiLot: number;
  hakaFrequency: number;
  hakiFrequency: number;
  lastUpdated: number;
  sessionDay: number;
  bucketStart: number;
  currentHakaLot: number;
  currentHakiLot: number;
  previousHakaLot: number;
  previousHakiLot: number;
}

export function recentHakaLot(stat: TapeReadingStat): number {
  return stat.currentHakaLot + stat.previousHakaLot;
}

export function recentHakiLot(stat: TapeReadingStat): number {
  return stat.currentHakiLot + stat.previousHakiLot;
}

export function hasRecentTapeData(stat: TapeReadingStat): boolean {
  return recentHakaLot(stat) + recentHakiLot(stat) > 0;
}

export interface BandarDetectorStat {
  ticker: string;
  accdistStatus: string;
  averagePrice: number;
  avgCalculationSource: string;
  bandarProfile: string;
  bandarProfileLabel: string;
  amountRupiah: number;
  volumeLot: number;
  topBrokers: string;
  topConcentration: string;
  foreignFlow: string;
  foreignFlowMultiDay: string;
  smartMoneySummary: string;
  retailVsBandarSummary: string;
  lastUpdated: number;
}

export interface StockAnalysis {
  ticker: string;
  score: number; // 0 - 100
  recommendation: Recommendation;
  lastPrice: number;
  changePercent: number;
  entryPrice: number;
  targetPrice: number;
  stopLoss: number;
  riskRewardRatio: number;
  style: string;
  estimatedProfitPercent: number;
  reasons: string[];
  warnings: string[];
  technical: TechnicalResult;
  orderFlow: OrderFlowResult;
  tapeReading?: TapeReadingStat | null;
  bandarDetector?: BandarDetectorStat | null;
  snapshotCount: number;
  lastUpdated: number;
}

export interface BrokerFlow {
  code: string;
  lots: number;
  value: number;
  avg: number;
  foreign: boolean;
}

export type BandarSignal = "BIG_ACC" | "ACC" | "NEUTRAL" | "DIST" | "BIG_DIST";

export const BANDAR_SIGNAL_META: Record<
  BandarSignal,
  { label: string; emoji: string }
> = {
  BIG_ACC: { label: "Big Akumulasi", emoji: "🟢" },
  ACC: { label: "Akumulasi", emoji: "🟢" },
  NEUTRAL: { label: "Netral", emoji: "⚪" },
  DIST: { label: "Distribusi", emoji: "🔴" },
  BIG_DIST: { label: "Big Distribusi", emoji: "🔴" },
};

export interface BandarReading {
  ticker: string;
  days: number;
  top5NetPct: number;
  signal: BandarSignal;
  top5BuyAvg: number;
  foreignNetValue: number;
  totalValue: number;
  topBuyers: BrokerFlow[];
  topSellers: BrokerFlow[];
}
