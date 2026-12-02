import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "scalping-ai-terminal-web",
    timestamp: new Date().toISOString(),
  });
}
