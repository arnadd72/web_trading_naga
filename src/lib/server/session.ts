import crypto from "crypto";
import { NextResponse } from "next/server";
import { LoginFormat } from "@/core/auth/login-models";

/**
 * Signed HttpOnly session cookie (HMAC-SHA256) untuk melindungi seluruh `/api/*`.
 * Tidak pernah percaya `localStorage` client.
 */

export const SESSION_COOKIE_NAME = "sclp_session";

export interface ServerSessionPayload {
  code: string;
  deviceId: string;
  expiresAtMillis: number;
  multiDevice: boolean;
  issuedAt: number;
}

function getSigningKey(): Buffer {
  const secret =
    process.env.SESSION_SECRET ||
    process.env.ADMIN_SECRET ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    "dev-only-local-fallback-key";
  return crypto.createHash("sha256").update(`sclp-session-v1:${secret}`).digest();
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function isAuthEnforcedServer(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID
  );
}

export function signSessionToken(payload: ServerSessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningKey())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(
  rawToken: string | null | undefined,
  nowMs = Date.now()
): ServerSessionPayload | null {
  if (!rawToken) return null;
  const parts = rawToken.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSigningKey())
    .update(body)
    .digest("base64url");

  if (!timingSafeEqualStr(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8")
    ) as ServerSessionPayload;
    if (!parsed.code || !parsed.deviceId || !parsed.expiresAtMillis) return null;
    if (
      !LoginFormat.isLifetime(parsed.expiresAtMillis) &&
      nowMs >= parsed.expiresAtMillis
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function readCookieFromRequest(
  req: Request,
  name = SESSION_COOKIE_NAME
): string | null {
  const cookieHeader = req.headers.get("cookie") || "";
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function attachSessionCookie(
  res: NextResponse,
  payload: ServerSessionPayload
): NextResponse {
  const token = signSessionToken(payload);
  const maxAgeSec = LoginFormat.isLifetime(payload.expiresAtMillis)
    ? 60 * 60 * 24 * 30 // 30 hari rolling cookie (di-reverify online)
    : Math.max(
        60,
        Math.min(
          60 * 60 * 24 * 30,
          Math.floor((payload.expiresAtMillis - Date.now()) / 1000)
        )
      );

  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSec,
  });
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}

/**
 * Guard untuk seluruh `/api/*` market & AI.
 * Mengembalikan `null` bila valid (atau mode preview lokal tanpa Firebase),
 * atau `NextResponse` HTTP 401 bila tidak punya sesi sah.
 */
export function requireApiSession(req: Request): NextResponse | null {
  if (!isAuthEnforcedServer()) return null;
  const raw = readCookieFromRequest(req, SESSION_COOKIE_NAME);
  const session = verifySessionToken(raw);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sesi tidak valid atau telah berakhir. Silakan login." },
      { status: 401 }
    );
  }
  return null;
}

export function hasValidAdminSecret(req: Request): boolean {
  const secret = (process.env.ADMIN_SECRET || "").trim();
  const provided = (req.headers.get("x-admin-secret") || "").trim();
  if (!secret || !provided) return false;
  return timingSafeEqualStr(provided, secret);
}
