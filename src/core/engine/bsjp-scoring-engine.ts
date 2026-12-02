import type { OrderBookSnapshot } from "@/core/models/orderbook";
import type { TechnicalResult } from "@/core/models/technical";
import type {
  BandarDetectorStat,
  Recommendation,
  StockAnalysis,
} from "@/core/models/analysis";
import { PriceFraction } from "@/core/engine/price-fraction";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/engine/BSJPScoringEngine.kt`. */

export interface DailyTechnicalSummary {
  lastClose: number;
  sma5: number;
  sma9: number;
  sma20: number;
  sma50: number;
  rsi14: number;
  high52w: number;
  low52w: number;
  volumeAvg5d: number;
  lastVolume: number;
  trend: string;
  maAlignment?: string;
}

export type BSJPRecommendation = "STRONG_BUY" | "BUY" | "WATCH";

export const BSJP_RECOMMENDATION_META: Record<
  BSJPRecommendation,
  { label: string; colorCode: string }
> = {
  STRONG_BUY: { label: "🌙 STRONG BUY BSJP", colorCode: "#D9A441" },
  BUY: { label: "🌙 BUY BSJP", colorCode: "#D9A441" },
  WATCH: { label: "⏳ WATCH BSJP", colorCode: "#E8913A" },
};

export interface BSJPCandidate {
  ticker: string;
  score: number;
  recommendation: BSJPRecommendation;
  lastPrice: number;
  changePercent: number;
  closingStrength: number;
  volumeRatio: number;
  isAboveVwap: boolean;
  bandarStatus: string;
  maAlignmentLabel: string;
  entryPrice: number;
  targetPrice: number;
  stopLoss: number;
  estimatedProfitPercent: number;
  reasons: string[];
  warnings: string[];
}

export const BSJPScoringEngine = {
  evaluate(
    ticker: string,
    snapshot: OrderBookSnapshot,
    technical: TechnicalResult,
    bandarDetector: BandarDetectorStat | null,
    dailyData: DailyTechnicalSummary | null,
    todayHigh = 0.0,
    todayLow = 0.0,
    prevClosePrice = 0.0
  ): BSJPCandidate | null {
    if (snapshot.lastPrice <= 0) return null;
    const currentPrice = snapshot.lastPrice;
    const reasons: string[] = [];
    const warnings: string[] = [];
    let totalScore = 0;
    let isDisqualified = false;

    const bandarStatus = bandarDetector?.accdistStatus ?? "Neutral";
    const isBandarDistributing =
      bandarStatus === "Big Dist" || bandarStatus === "Dist";
    if (isBandarDistributing) {
      warnings.push(
        `⛔ Bandar sedang distribusi (${bandarStatus}) — BERBAHAYA untuk overnight`
      );
      isDisqualified = true;
    }

    const effectiveHigh = Math.max(todayHigh, technical.todayHigh, currentPrice);
    const effectiveLow =
      todayLow > 0 ? todayLow : technical.nearestSupport * 0.98;
    const safeHigh = Math.max(effectiveHigh, currentPrice);
    const safeLow = Math.min(effectiveLow, currentPrice);

    const range = safeHigh - safeLow;
    const closingStrength =
      range > 0
        ? Math.max(0, Math.min(1, (currentPrice - safeLow) / range))
        : 0.5;

    let closingScore: number;
    if (closingStrength >= 0.9) closingScore = 25;
    else if (closingStrength >= 0.8) closingScore = 20;
    else if (closingStrength >= 0.7) closingScore = 15;
    else {
      warnings.push(
        `❌ Closing lemah (${Math.trunc(closingStrength * 100)}%) — buyer tidak dominan di akhir sesi`
      );
      isDisqualified = true;
      closingScore = 0;
    }
    totalScore += closingScore;
    if (closingScore >= 20) {
      reasons.push(
        `💪 Closing kuat (${Math.trunc(closingStrength * 100)}%) — buyer dominan`
      );
    } else if (closingScore > 0) {
      reasons.push(
        `📈 Closing cukup kuat (${Math.trunc(closingStrength * 100)}%)`
      );
    }

    const avgVolume5d = dailyData?.volumeAvg5d ?? 0;
    const todayVolume = dailyData?.lastVolume ?? 0;
    const volumeRatio = avgVolume5d > 0 ? todayVolume / avgVolume5d : 1.0;

    let volumeScore: number;
    if (volumeRatio >= 3.0) volumeScore = 20;
    else if (volumeRatio >= 2.0) volumeScore = 15;
    else if (volumeRatio >= 1.5) volumeScore = 10;
    else {
      warnings.push(
        `⚠️ Volume biasa (${volumeRatio.toFixed(1)}x avg) — tidak ada konfirmasi smart money`
      );
      isDisqualified = true;
      volumeScore = 0;
    }
    totalScore += volumeScore;
    if (volumeScore >= 15) {
      reasons.push(
        `🔥 Volume breakout ${volumeRatio.toFixed(1)}x — smart money konfirmasi`
      );
    } else if (volumeScore > 0) {
      reasons.push(
        `📊 Volume di atas rata-rata ${volumeRatio.toFixed(1)}x`
      );
    }

    const changePercent =
      snapshot.changePercent !== 0
        ? snapshot.changePercent
        : prevClosePrice > 0
          ? ((currentPrice - prevClosePrice) / prevClosePrice) * 100
          : (technical.todayHigh / currentPrice) * 2 - 2.0;

    let priceScore: number;
    if (changePercent >= 7.0) priceScore = 15;
    else if (changePercent >= 5.0) priceScore = 12;
    else if (changePercent >= 3.0) priceScore = 8;
    else {
      if (changePercent < 0) {
        warnings.push(
          `❌ Harga turun hari ini (${changePercent.toFixed(1)}%) — bukan kandidat BSJP`
        );
        isDisqualified = true;
      } else {
        warnings.push(
          `⚠️ Kenaikan kurang signifikan (${changePercent.toFixed(1)}%) — <3%`
        );
      }
      priceScore = 0;
    }
    totalScore += priceScore;
    if (priceScore > 0) {
      reasons.push(`📈 Naik +${changePercent.toFixed(1)}% hari ini`);
    }

    const vwap = technical.vwap;
    const isAboveVwap = vwap > 0 && currentPrice > vwap;
    let vwapScore: number;
    if (vwap <= 0) vwapScore = 5;
    else if (isAboveVwap) vwapScore = 10;
    else {
      warnings.push(
        "⚠️ Harga di bawah VWAP — buyer tidak dominan sepanjang hari"
      );
      vwapScore = 0;
    }
    totalScore += vwapScore;
    if (isAboveVwap) {
      reasons.push("✅ Di atas VWAP — buyer mendominasi sepanjang sesi");
    }

    let bandarScore: number;
    switch (bandarStatus) {
      case "Big Acc":
        reasons.push(
          "🟢 Big Accumulation bandar/asing — strong overnight signal"
        );
        bandarScore = 15;
        break;
      case "Acc":
        reasons.push("🟢 Akumulasi bandar/asing terdeteksi");
        bandarScore = 10;
        break;
      case "Neutral":
        reasons.push("⚪ Aliran bandar netral");
        bandarScore = 3;
        break;
      case "Big Dist":
        bandarScore = -30;
        break;
      case "Dist":
        bandarScore = -15;
        break;
      default:
        bandarScore = 3;
    }
    totalScore += bandarScore;

    const { ma5, ma9, ma20 } = technical;
    let maScore: number;
    let maAlignmentLabel: string;
    if (currentPrice > ma5 && ma5 > ma9 && ma9 > ma20) {
      maScore = 10;
      maAlignmentLabel = "🟢 Perfect Bullish Stack";
      reasons.push("📊 MA alignment sempurna (Harga>MA5>MA9>MA20)");
    } else if (ma5 > ma9 && ma9 > ma20) {
      maScore = 7;
      maAlignmentLabel = "🟢 Bullish Trend";
      reasons.push("📊 MA trend bullish (MA5>MA9>MA20)");
    } else if (ma5 > ma20) {
      maScore = 4;
      maAlignmentLabel = "🟡 Golden Cross";
      reasons.push("📊 MA5 di atas MA20");
    } else {
      maScore = 0;
      maAlignmentLabel = "🔴 Bearish MA";
      warnings.push("⚠️ MA alignment bearish — tren jangka pendek turun");
    }
    totalScore += maScore;

    if (changePercent >= 25.0) {
      warnings.push(
        `⚠️ Saham sudah ARA (${changePercent.toFixed(1)}%) — risiko gap turun besok tinggi`
      );
      totalScore -= 20;
    }

    if (currentPrice > 2000) {
      warnings.push("ℹ️ Harga > Rp 2.000 — di luar preferensi scalping");
      totalScore -= 5;
    }

    totalScore = Math.max(totalScore, 0);

    if (isDisqualified || totalScore < 45) return null;

    const recommendation: BSJPRecommendation =
      totalScore >= 75 ? "STRONG_BUY" : totalScore >= 60 ? "BUY" : "WATCH";

    const entryPrice = snapshot.offerLevels[0]?.price ?? snapshot.lastPrice;
    const targetMultiplier =
      closingStrength >= 0.9 && volumeRatio >= 3.0
        ? 0.05
        : closingStrength >= 0.8 && volumeRatio >= 2.0
          ? 0.04
          : 0.025;
    const targetPrice = PriceFraction.roundToValidTick(
      Math.trunc(entryPrice * (1 + targetMultiplier))
    );
    const stopLoss = PriceFraction.roundDownToValidTick(
      Math.trunc(entryPrice * 0.98)
    );
    const estimatedProfit = ((targetPrice - entryPrice) / entryPrice) * 100;

    return {
      ticker,
      score: totalScore,
      recommendation,
      lastPrice: snapshot.lastPrice,
      changePercent,
      closingStrength,
      volumeRatio,
      isAboveVwap,
      bandarStatus,
      maAlignmentLabel,
      entryPrice,
      targetPrice,
      stopLoss,
      estimatedProfitPercent: estimatedProfit,
      reasons,
      warnings,
    };
  },

  toStockAnalysis(
    candidate: BSJPCandidate,
    existingAnalysis: StockAnalysis,
    nowMs = Date.now()
  ): StockAnalysis {
    const rec: Recommendation = candidate.recommendation;
    const risk = candidate.entryPrice - candidate.stopLoss;
    const reward = candidate.targetPrice - candidate.entryPrice;
    const rr =
      candidate.stopLoss > 0 && risk > 0
        ? Math.round((reward / risk) * 10) / 10.0
        : 1.0;

    return {
      ...existingAnalysis,
      score: candidate.score,
      recommendation: rec,
      lastPrice: candidate.lastPrice,
      changePercent: candidate.changePercent,
      entryPrice: candidate.entryPrice,
      targetPrice: candidate.targetPrice,
      stopLoss: candidate.stopLoss,
      estimatedProfitPercent: candidate.estimatedProfitPercent,
      riskRewardRatio: rr,
      style: `BSJP_${candidate.recommendation}`,
      reasons: candidate.reasons,
      warnings: candidate.warnings,
      lastUpdated: nowMs,
    };
  },
} as const;
