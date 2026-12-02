import crypto from "crypto";

/**
 * 3-Layer Stockbit JWT Token Resolver (Option 1 Hybrid):
 * 1. User override header `x-stockbit-token` (opsional dari browser localStorage)
 * 2. Runtime rotated token (/api/admin/stockbit-token) -> Firestore `app_config/stockbit_session`
 *    (mendukung Firebase Admin Service Account OAuth2 privat ATAU fallback REST API Key)
 * 3. Environment variable `process.env.STOCKBIT_ACCESS_TOKEN`
 *
 * Raw JWT TIDAK pernah dikirim kembali ke client.
 */

export type TokenSource = "USER_OVERRIDE" | "RUNTIME" | "FIRESTORE" | "ENV" | "NONE";

export interface ResolvedToken {
  token: string;
  source: TokenSource;
  valid: boolean;
  expMs: number | null;
  expiresInMinutes: number | null;
}

let runtimeToken = "";
let firestoreCache: { token: string; fetchedAt: number } | null = null;
let googleOAuthCache: { accessToken: string; expiresAt: number } | null = null;
const FIRESTORE_CACHE_TTL_MS = 60_000;

export function setRuntimeStockbitToken(raw: string): void {
  runtimeToken = cleanToken(raw);
  firestoreCache = null;
}

export function clearStockbitTokenCache(): void {
  firestoreCache = null;
}

export function cleanToken(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^Bearer\s+/i, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

export function parseJwtExpMs(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = Buffer.from(padded, "base64").toString("utf8");
    const payload = JSON.parse(json) as { exp?: number };
    if (typeof payload.exp === "number" && payload.exp > 0) {
      return payload.exp * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

function evaluateToken(token: string, source: TokenSource): ResolvedToken {
  if (!token) {
    return {
      token: "",
      source: "NONE",
      valid: false,
      expMs: null,
      expiresInMinutes: null,
    };
  }
  const expMs = parseJwtExpMs(token);
  const now = Date.now();
  // Jangan tolak token secara lokal hanya dari selisih jam perangkat (clock skew);
  // biarkan HTTP 200 vs 401 dari exodus.stockbit.com yang menjadi penentu validitas (parity Android).
  const valid = token.length > 20;
  const expiresInMinutes =
    expMs !== null ? Math.round((expMs - now) / 60_000) : null;
  return { token, source, valid, expMs, expiresInMinutes };
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/** Zero-dependency Google OAuth2 access token dari Firebase Service Account (RS256). */
export async function getFirebaseAdminAccessToken(): Promise<string | null> {
  const clientEmail = (process.env.FIREBASE_ADMIN_CLIENT_EMAIL || "").trim();
  const privateKeyRaw = (process.env.FIREBASE_ADMIN_PRIVATE_KEY || "").trim();
  if (!clientEmail || !privateKeyRaw) return null;

  const now = Date.now();
  if (googleOAuthCache && now < googleOAuthCache.expiresAt - 60_000) {
    return googleOAuthCache.accessToken;
  }

  try {
    const privateKey = privateKeyRaw.replace(/\\n/g, "\n");
    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claim = base64Url(
      JSON.stringify({
        iss: clientEmail,
        scope: "https://www.googleapis.com/auth/datastore",
        aud: "https://oauth2.googleapis.com/token",
        iat,
        exp,
      })
    );
    const signingInput = `${header}.${claim}`;
    const signature = crypto
      .createSign("RSA-SHA256")
      .update(signingInput)
      .sign(privateKey);
    const assertion = `${signingInput}.${base64Url(signature)}`;

    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    googleOAuthCache = {
      accessToken: data.access_token,
      expiresAt: now + (data.expires_in ?? 3600) * 1000,
    };
    return data.access_token;
  } catch {
    return null;
  }
}

export async function persistTokenToFirestore(token: string): Promise<boolean> {
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "";
  if (!projectId) return false;

  const adminBearer = await getFirebaseAdminAccessToken();
  const apiKey =
    process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";
  const qs = !adminBearer && apiKey ? `?key=${encodeURIComponent(apiKey)}` : "";
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/app_config/stockbit_session${qs}`;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (adminBearer) headers.Authorization = `Bearer ${adminBearer}`;

  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        fields: {
          accessToken: { stringValue: token },
          updatedAt: { integerValue: String(Date.now()) },
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      firestoreCache = { token, fetchedAt: Date.now() };
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function fetchFirestoreServerToken(): Promise<string> {
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "";
  const apiKey =
    process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";
  if (!projectId) return "";

  const now = Date.now();
  if (firestoreCache && now - firestoreCache.fetchedAt < FIRESTORE_CACHE_TTL_MS) {
    return firestoreCache.token;
  }

  try {
    const adminBearer = await getFirebaseAdminAccessToken();
    const qs = !adminBearer && apiKey ? `?key=${encodeURIComponent(apiKey)}` : "";
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/app_config/stockbit_session${qs}`;
    const headers: Record<string, string> = {};
    if (adminBearer) headers.Authorization = `Bearer ${adminBearer}`;

    const res = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      firestoreCache = { token: "", fetchedAt: now };
      return "";
    }
    const data = (await res.json()) as {
      fields?: {
        accessToken?: { stringValue?: string };
        token?: { stringValue?: string };
      };
    };
    const raw =
      data.fields?.accessToken?.stringValue ??
      data.fields?.token?.stringValue ??
      "";
    const cleaned = cleanToken(raw);
    firestoreCache = { token: cleaned, fetchedAt: now };
    return cleaned;
  } catch {
    firestoreCache = { token: "", fetchedAt: now };
    return "";
  }
}

export async function resolveStockbitToken(
  reqHeaders?: Headers | null
): Promise<ResolvedToken> {
  // Layer 1: Optional per-user override header from browser Settings
  const userHeader = cleanToken(reqHeaders?.get("x-stockbit-token"));
  if (userHeader) {
    const evaluated = evaluateToken(userHeader, "USER_OVERRIDE");
    if (evaluated.valid) return evaluated;
  }

  // Layer 2a: Runtime rotated token (via /api/admin/stockbit-token)
  if (runtimeToken) {
    const evaluated = evaluateToken(runtimeToken, "RUNTIME");
    if (evaluated.valid) return evaluated;
  }

  // Layer 2b: Firestore `app_config/stockbit_session`
  const fsToken = await fetchFirestoreServerToken();
  if (fsToken) {
    const evaluated = evaluateToken(fsToken, "FIRESTORE");
    if (evaluated.valid) return evaluated;
  }

  // Layer 3: Vercel environment variable
  const envToken = cleanToken(process.env.STOCKBIT_ACCESS_TOKEN);
  if (envToken) {
    return evaluateToken(envToken, "ENV");
  }

  return evaluateToken("", "NONE");
}
