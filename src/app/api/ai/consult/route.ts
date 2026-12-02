import { NextResponse } from "next/server";
import type { BandarDetectorStat, StockAnalysis } from "@/core/models/analysis";
import type { PortfolioTrade } from "@/core/models/screener";
import type { DailyTechnicalSummary } from "@/core/engine/bsjp-scoring-engine";
import {
  runAiConsultation,
  type AiAnalysisMode,
} from "@/lib/server/ai-client";
import { sanitizeTicker } from "@/lib/server/cache";
import { requireApiSession } from "@/lib/server/session";
import { fetchYahooDailyTechnicals } from "@/lib/server/yahoo-client";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = requireApiSession(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      mode?: AiAnalysisMode;
      item?: StockAnalysis | null;
      trade?: PortfolioTrade | null;
      bandarDetector?: BandarDetectorStat | null;
      dailyTech?: DailyTechnicalSummary | null;
      baseUrl?: string;
      apiKey?: string;
      model?: string;
    };

    const mode: AiAnalysisMode =
      body.mode === "SWING" || body.mode === "PORTFOLIO_RESCUE"
        ? body.mode
        : "SCALPING";

    let dailyTech = body.dailyTech ?? null;
    const ticker = sanitizeTicker(body.trade?.ticker ?? body.item?.ticker);
    if (!dailyTech && ticker && (mode === "SWING" || mode === "PORTFOLIO_RESCUE")) {
      dailyTech = await fetchYahooDailyTechnicals(ticker);
    }

    const res = await runAiConsultation({
      mode,
      item: body.item,
      trade: body.trade,
      bandarDetector: body.bandarDetector,
      dailyTech,
      baseUrl: body.baseUrl,
      apiKey: body.apiKey,
      model: body.model,
    });

    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: 502 });
    }
    return NextResponse.json(res);
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Bad request" },
      { status: 400 }
    );
  }
}
