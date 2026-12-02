import {
  RECOMMENDATION_META,
  type BandarDetectorStat,
  type StockAnalysis,
} from "@/core/models/analysis";
import type { PortfolioTrade } from "@/core/models/screener";
import type { DailyTechnicalSummary } from "@/core/engine/bsjp-scoring-engine";
import { formatCurrencyShort } from "@/lib/server/cache";

/** Port 1:1 dari `AiConfig.kt` + `AiRepository.kt`. */

export type AiAnalysisMode = "SCALPING" | "SWING" | "PORTFOLIO_RESCUE";

export const AI_DEFAULTS = {
  BASE_URL: "https://tokenharbor.ai/v1",
  GROQ_BASE_URL: "https://api.groq.com/openai/v1",
  MODEL: "tokenharbor/deepseek-v4.1-flash:free",
  FALLBACK_MODELS: [
    "tokenharbor/deepseek-v4.1-flash:free",
    "deepseek-v4.1-flash:free",
    "deepseek-v4.1-flash",
    "kr/claude-haiku-4.5",
  ],
} as const;

export const ALLOWED_AI_HOSTS = new Set([
  "tokenharbor.ai",
  "api.groq.com",
]);

function getServerAiApiKey(host: string): string {
  if (host === "api.groq.com") {
    return (process.env.GROQ_API_KEY || process.env.AI_API_KEY || "").trim();
  }
  return (
    process.env.TOKENHARBOR_API_KEY ||
    process.env.AI_API_KEY ||
    ""
  ).trim();
}

export function normalizeChatEndpoint(baseUrl?: string): string {
  const defaultBase = (process.env.AI_BASE_URL || AI_DEFAULTS.BASE_URL).trim();
  let raw = (baseUrl || defaultBase).trim().replace(/\/+$/, "");
  if (!raw) raw = AI_DEFAULTS.BASE_URL;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Base URL AI tidak valid.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Base URL AI wajib menggunakan HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Base URL AI tidak boleh mengandung kredensial.");
  }

  const allowedHosts = new Set(ALLOWED_AI_HOSTS);
  try {
    const envHost = new URL(defaultBase).hostname.toLowerCase();
    if (envHost) allowedHosts.add(envHost);
  } catch {
    // ignore malformed env
  }

  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.has(host)) {
    throw new Error(
      `Host AI "${host}" tidak diizinkan. Gunakan tokenharbor.ai atau api.groq.com.`
    );
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  const finalPath = cleanPath.endsWith("/chat/completions")
    ? cleanPath
    : cleanPath.endsWith("/v1")
      ? `${cleanPath}/chat/completions`
      : `${cleanPath}/v1/chat/completions`;

  return `https://${host}${parsed.port ? `:${parsed.port}` : ""}${finalPath}`;
}

function buildBandarBlock(
  bandar: BandarDetectorStat | null | undefined,
  refPrice: number
): string {
  if (!bandar) return "Bandar Detector: Menunggu data bursa";
  const brokerText = bandar.topBrokers
    ? `\n- Broker Summary: ${bandar.topBrokers}`
    : "";
  const concText = bandar.topConcentration
    ? `\n- Konsentrasi Broker: ${bandar.topConcentration}`
    : "";
  let foreignText = "";
  if (bandar.foreignFlow)
    foreignText += `\n- Arus Investor Asing (Hari Ini): ${bandar.foreignFlow}`;
  if (bandar.foreignFlowMultiDay)
    foreignText += `\n- Akumulasi Asing (1 Pekan Terakhir): ${bandar.foreignFlowMultiDay}`;
  if (bandar.smartMoneySummary)
    foreignText += `\n- Smart Money Flow: ${bandar.smartMoneySummary}`;

  const diff =
    bandar.averagePrice > 0
      ? ((refPrice - bandar.averagePrice) / bandar.averagePrice) * 100
      : 0;
  const diffStr = `${diff >= 0 ? "+" : ""}${diff.toFixed(1)}%`;

  return [
    "Akumulasi & Broker Flow (Stockbit Data):",
    `- Status: ${bandar.accdistStatus} (Total Nilai: ${formatCurrencyShort(bandar.amountRupiah)})`,
    `- Avg Price Bandar: Rp ${Math.trunc(bandar.averagePrice)} (Harga saat ini ${diffStr} vs modal bandar)${concText}${foreignText}${brokerText}`,
  ].join("\n");
}

function buildDailyTechBlock(
  dailyTech: DailyTechnicalSummary | null | undefined,
  fallbackS1: number,
  fallbackR1: number
): string {
  if (!dailyTech) {
    return `Teknikal Daily Chart: Menggunakan pivot dinamis (Support Rp ${Math.trunc(fallbackS1)} | Resisten Rp ${Math.trunc(fallbackR1)})`;
  }
  const rsiLabel =
    dailyTech.rsi14 < 35
      ? "Oversold/Area Akumulasi Murah"
      : dailyTech.rsi14 > 70
        ? "Overbought/Area Rawan Profit Taking"
        : "Netral";
  return [
    "Teknikal Daily Chart (Multi-Day):",
    `- Trend: ${dailyTech.trend}`,
    `- MA Alignment: ${dailyTech.maAlignment ?? ""}`,
    `- Susunan MA: MA5 Rp ${Math.trunc(dailyTech.sma5)} | MA9 Rp ${Math.trunc(dailyTech.sma9)} | MA20 Rp ${Math.trunc(dailyTech.sma20)} | MA50 Rp ${Math.trunc(dailyTech.sma50)}`,
    `- RSI(14) Harian: ${dailyTech.rsi14.toFixed(1)} (${rsiLabel})`,
    `- Volume Terakhir: ${formatCurrencyShort(dailyTech.lastVolume)} (Rata-rata 5 Hari: ${formatCurrencyShort(dailyTech.volumeAvg5d)})`,
    `- Range 52 Minggu: High Rp ${Math.trunc(dailyTech.high52w)} | Low Rp ${Math.trunc(dailyTech.low52w)}`,
  ].join("\n");
}

export async function runAiConsultation(params: {
  mode: AiAnalysisMode;
  item?: StockAnalysis | null;
  trade?: PortfolioTrade | null;
  bandarDetector?: BandarDetectorStat | null;
  dailyTech?: DailyTechnicalSummary | null;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}): Promise<{ ok: true; content: string; model: string } | { ok: false; error: string }> {
  const { mode, item, trade, bandarDetector, dailyTech } = params;
  let endpoint: string;
  try {
    endpoint = normalizeChatEndpoint(params.baseUrl);
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Base URL AI tidak valid.",
    };
  }
  const endpointHost = new URL(endpoint).hostname.toLowerCase();
  const defaultHost = (() => {
    try {
      return new URL(process.env.AI_BASE_URL || AI_DEFAULTS.BASE_URL).hostname.toLowerCase();
    } catch {
      return "tokenharbor.ai";
    }
  })();

  // Jangan pernah kirim server API key bila caller mengganti ke host lain
  const callerKey = (params.apiKey || "").trim();
  const apiKey =
    callerKey ||
    (endpointHost === defaultHost ? getServerAiApiKey(endpointHost) : "");

  const preferredModel = (
    params.model ||
    process.env.AI_MODEL ||
    AI_DEFAULTS.MODEL
  ).trim();
  const models = Array.from(
    new Set([preferredModel, ...AI_DEFAULTS.FALLBACK_MODELS])
  );

  let systemPrompt = "";
  let userContent = "";
  let maxTokens = 220;

  if (mode === "PORTFOLIO_RESCUE" && trade) {
    maxTokens = 400;
    systemPrompt = [
      "Kamu adalah Chief Portfolio Doctor & Senior Risk Manager di Bursa Efek Indonesia (IDX).",
      "Tugasmu: Mendiagnosis posisi saham trader yang sedang floating loss / nyangkut dan memberikan keputusan penyelamatan (Rescue Plan) yang objektif, tegas, dan rasional.",
      "",
      "PILIH SALAH SATU DARI 3 KEPUTUSAN UTAMA:",
      "1. [CUT LOSS SEKARANG] -> Jika terdeteksi bandar jualan/distribusi masif, support kunci jebol, atau saham gorengan liar berisiko ke gocap/suspensi.",
      "2. [AVERAGING DOWN] -> HANYA JIKA: emiten fundamental sehat/laba bertumbuh, bandar masih Akumulasi Masif (modal bandar di bawah/dekat harga sekarang), dan harga sudah di support kuat dengan RSI oversold. Tentukan level harga averaging dan batas lot tambahan.",
      "3. [HOLD MENUNGGU REBOUND] -> Jika penurunan hanya koreksi sehat volume sepi, modal bandar masih di atas harga saat ini (bandar belum jualan), dan ada peluang pantulan teknikal.",
      "",
      "Format output WAJIB dalam 3 poin terstruktur (maksimal 3-4 kalimat padat):",
      "• KEPUTUSAN RESCUE: [CUT LOSS SEKARANG] / [AVERAGING DOWN] / [HOLD MENUNGGU REBOUND]",
      "• Diagnosa Data: (Jelaskan status modal bandar vs harga beli Anda, support terdekat, dan volume buangan)",
      "• Action Plan Konkret: (Langkah spesifik: titik harga averaging, target harga keluar modal saat rebound, atau batas stop loss mutlak).",
      "",
      "Gunakan bahasa trader profesional Indonesia yang tegas, tanpa basa-basi formal, dan mengutamakan keselamatan modal.",
    ].join("\n");

    const s1 =
      item?.technical.nearestSupport && item.technical.nearestSupport > 0
        ? Math.trunc(item.technical.nearestSupport)
        : Math.trunc(trade.entryPrice * 0.95);
    const r1 =
      item?.technical.nearestResistance && item.technical.nearestResistance > 0
        ? Math.trunc(item.technical.nearestResistance)
        : Math.trunc(trade.entryPrice * 1.05);

    userContent = [
      "DIAGNOSA POSISI PORTOFOLIO TRADER:",
      `- Saham: ${trade.ticker}`,
      `- Harga Beli Rata-rata (Entry): Rp ${trade.entryPrice}`,
      `- Harga Pasar Saat Ini: Rp ${trade.currentPrice}`,
      `- Floating P&L: ${trade.pnlPercent >= 0 ? "+" : ""}${trade.pnlPercent.toFixed(2)}% (${formatCurrencyShort(trade.pnlRupiah)})`,
      `- Jumlah Lot Terpasang: ${trade.lot} lot (Total Modal: ${formatCurrencyShort(trade.lot * 100 * trade.entryPrice)})`,
      `- Target TP Awal: Rp ${trade.targetPrice} | Stop Loss Awal: Rp ${trade.stopLoss}`,
      "",
      buildBandarBlock(bandarDetector ?? item?.bandarDetector, trade.currentPrice),
      buildDailyTechBlock(dailyTech, s1, r1),
      `Support Kuat Terdekat: Rp ${s1} | Resisten Kuat: Rp ${r1}`,
      "",
      "Berikan evaluasi objektif dan keputusan penyelamatan posisi nyangkut ini: Cut Loss, Averaging Down, atau Hold?",
    ].join("\n");
  } else if (item && mode === "SWING") {
    maxTokens = 400;
    systemPrompt = [
      "Kamu adalah Senior Swing Trader & Pakar Bandarmologi di Bursa Efek Indonesia (IDX).",
      "Fokus: Analisis Pasca Penutupan Pasar (End-of-Day) untuk Strategi Swing Pendek / Hold 2-7 Hari.",
      "Berikan analisis yang menyeluruh, komprehensif, namun tetap padat & ringkas (dalam 3 poin terstruktur dengan bullet):",
      "• Bandarmologi & Arus Asing (Multi-Day): Evaluasi peran broker asing vs broker ritel & perbandingan harga closing vs modal bandar.",
      "• Struktur Teknikal & Moving Average (MA 5, MA 9, MA 20, MA 50): Evaluasi susunan MA, RSI 14, dan konfirmasi volume.",
      "• Keputusan & Plan Swing: [BUY SWING] / [WAIT ON DIP] / [AVOID], Buy Range, Target (+4% s/d +12%), Stop Loss.",
      "Gunakan gaya bahasa trader profesional Indonesia yang objektif, tajam, dan realistis tanpa salam pembuka atau penutup formal.",
    ].join("\n");

    userContent = [
      "Analisis Swing Pendek Pasca Penutupan Pasar",
      `Saham: ${item.ticker}`,
      `Harga Penutupan: Rp ${item.lastPrice} (${item.changePercent > 0 ? "+" : ""}${item.changePercent.toFixed(2)}%)`,
      buildBandarBlock(bandarDetector ?? item.bandarDetector, item.lastPrice),
      buildDailyTechBlock(
        dailyTech,
        item.technical.nearestSupport,
        item.technical.nearestResistance
      ),
      `Support Kuat: Rp ${Math.trunc(item.technical.nearestSupport)} | Resisten Kuat: Rp ${Math.trunc(item.technical.nearestResistance)}`,
      `Trading Plan Referensi Algoritma: Entry Rp ${item.entryPrice}, Target Rp ${item.targetPrice}, Stop Loss Rp ${item.stopLoss}`,
    ].join("\n");
  } else if (item) {
    maxTokens = 220;
    systemPrompt = [
      "Kamu adalah Chief Scalper & Spesialis Bandarmologi di Bursa Efek Indonesia (IDX).",
      "Fokus: Intraday Scalping & Tape Reading saat market aktif.",
      "Perhatikan khusus:",
      "- Arus Broker Asing (BK, AK, ZP) vs Broker Ritel (XC, YP, PD) dan Smart Money Flow.",
      "- Moving Average Intraday (MA 5, MA 9, MA 20) sebagai konfirmasi momentum cepat.",
      "Berikan opini trading scalping yang sangat singkat, padat, dan langsung to-the-point (maksimal 2-3 kalimat):",
      "1. Aksi bandar/asing & letak modal rata-rata bandar.",
      "2. Saran tindakan scalping konkret (HAKA, tunggu pullback ke support/MA, atau AVOID).",
      "Gunakan gaya bahasa trader profesional Indonesia yang lugas tanpa basa-basi formal.",
    ].join("\n");

    const tapeInfo = item.tapeReading
      ? `Tape Reading: HAKA ${item.tapeReading.totalHakaLot} lot vs HAKI ${item.tapeReading.totalHakiLot} lot`
      : "Tape Reading: Normal";
    const maText =
      item.technical.ma5 > 0
        ? `Moving Average: MA5 Rp ${Math.trunc(item.technical.ma5)} | MA9 Rp ${Math.trunc(item.technical.ma9)} | MA20 Rp ${Math.trunc(item.technical.ma20)}`
        : "";

    userContent = [
      `Data Saham: ${item.ticker}`,
      `Harga Saat Ini: Rp ${item.lastPrice} (${item.changePercent > 0 ? "+" : ""}${item.changePercent.toFixed(2)}%)`,
      `Rekomendasi Algoritma: ${RECOMMENDATION_META[item.recommendation].label} (Skor: ${item.score}/100, Gaya: ${item.style})`,
      buildBandarBlock(bandarDetector ?? item.bandarDetector, item.lastPrice),
      tapeInfo,
      maText,
      `Orderflow (${item.orderFlow.pressureLabel}): beli agresif Rp ${Math.trunc(item.orderFlow.aggressiveBuyValue / 1_000_000)} jt vs jual agresif Rp ${Math.trunc(item.orderFlow.aggressiveSellValue / 1_000_000)} jt`,
      `Struktur Antrean: imbalance ${Math.trunc(item.orderFlow.imbalanceRatio * 100)}% bid, spread ${item.orderFlow.spreadTicks} tick, keyakinan data ${Math.trunc(item.orderFlow.flowConfidence * 100)}%`,
      `Pola Orderbook: Fake Wall=${item.orderFlow.hasFakeWall}, Akumulasi=${item.orderFlow.hasAccumulation}, Iceberg=${item.orderFlow.hasIceberg}, Satu Sisi=${item.orderFlow.isOneSided}`,
      `Support: Rp ${Math.trunc(item.technical.nearestSupport)} | Resisten: Rp ${Math.trunc(item.technical.nearestResistance)}`,
      `Trading Plan Scalping: Entry Rp ${item.entryPrice}, Target Rp ${item.targetPrice}, Stop Loss Rp ${item.stopLoss}`,
    ]
      .filter(Boolean)
      .join("\n");
  } else {
    return { ok: false, error: "Payload saham atau posisi tidak lengkap." };
  }

  let lastError = `Gagal menghubungi AI di ${endpoint}.`;
  for (const model of models) {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        redirect: "error",
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent },
          ],
          temperature: 0.3,
          max_tokens: maxTokens,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });

      if (res.ok) {
        const root = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = root.choices?.[0]?.message?.content?.trim();
        if (content) return { ok: true, content, model };
      } else {
        const errText = await res.text();
        let detail = errText.slice(0, 180);
        try {
          const parsed = JSON.parse(errText) as { error?: { message?: string } };
          if (parsed.error?.message) detail = parsed.error.message.slice(0, 180);
        } catch {
          // keep slice
        }
        const wrongModel =
          res.status === 404 || detail.toLowerCase().includes("model");
        if (wrongModel) {
          lastError = `Model ${model} ditolak: ${detail}`;
          continue;
        }
        return {
          ok: false,
          error: `HTTP ${res.status} dari ${endpoint}: ${detail}`,
        };
      }
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }

  return { ok: false, error: lastError };
}
