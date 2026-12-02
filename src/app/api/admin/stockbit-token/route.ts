import { NextResponse } from "next/server";
import { hasValidAdminSecret } from "@/lib/server/session";
import {
  cleanToken,
  parseJwtExpMs,
  persistTokenToFirestore,
  setRuntimeStockbitToken,
} from "@/lib/server/stockbit-token";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!hasValidAdminSecret(req)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized admin secret." },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json()) as { token?: string };
    const cleaned = cleanToken(body.token);
    if (!cleaned || cleaned.length < 20) {
      return NextResponse.json(
        { ok: false, error: "Token Stockbit tidak valid." },
        { status: 400 }
      );
    }
    setRuntimeStockbitToken(cleaned);
    const savedFirestore = await persistTokenToFirestore(cleaned);
    const expMs = parseJwtExpMs(cleaned);
    return NextResponse.json({
      ok: true,
      savedFirestore,
      expMs,
      expiresInMinutes:
        expMs !== null ? Math.round((expMs - Date.now()) / 60_000) : null,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Payload JSON tidak valid." },
      { status: 400 }
    );
  }
}
