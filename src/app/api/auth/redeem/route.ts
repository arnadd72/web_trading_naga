import { NextResponse } from "next/server";
import { LoginConfig, LoginFormat } from "@/core/auth/login-models";
import {
  attachSessionCookie,
  isAuthEnforcedServer,
} from "@/lib/server/session";
import { getFirebaseAdminAccessToken } from "@/lib/server/stockbit-token";

export const dynamic = "force-dynamic";

interface FirestoreDocResponse {
  fields?: Record<
    string,
    {
      booleanValue?: boolean;
      stringValue?: string;
      integerValue?: string;
      doubleValue?: number;
      timestampValue?: string;
    }
  >;
}

export async function fetchRedeemCodeDoc(
  code: string
): Promise<{ found: boolean; data?: FirestoreDocResponse["fields"]; error?: string }> {
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "";
  const apiKey =
    process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";
  if (!projectId) return { found: false, error: "Firebase belum dikonfigurasi." };

  const adminBearer = await getFirebaseAdminAccessToken();
  const qs = !adminBearer && apiKey ? `?key=${encodeURIComponent(apiKey)}` : "";
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${LoginConfig.COLLECTION_REDEEM_CODES}/${encodeURIComponent(code)}${qs}`;

  const headers: Record<string, string> = {};
  if (adminBearer) headers.Authorization = `Bearer ${adminBearer}`;

  const res = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  });

  if (res.status === 404) return { found: false };
  if (!res.ok) return { found: false, error: `Firestore HTTP ${res.status}` };
  const json = (await res.json()) as FirestoreDocResponse;
  return { found: true, data: json.fields ?? {} };
}

export function extractDocValues(fields: NonNullable<FirestoreDocResponse["fields"]>) {
  const active =
    fields.active?.booleanValue !== false && fields.revoked?.booleanValue !== true;
  const lifetime = fields.lifetime?.booleanValue === true;
  const multiDevice = fields.multiDevice?.booleanValue === true;
  const boundDevice = (fields.deviceId?.stringValue ?? "").trim();

  let expiresAtRaw: number | null = null;
  const hasExpiresAtField = "expiresAt" in fields;
  if (fields.expiresAt?.integerValue) {
    expiresAtRaw = Number(fields.expiresAt.integerValue);
  } else if (typeof fields.expiresAt?.doubleValue === "number") {
    expiresAtRaw = fields.expiresAt.doubleValue;
  } else if (fields.expiresAt?.timestampValue) {
    expiresAtRaw = Date.parse(fields.expiresAt.timestampValue);
  }

  const expiresAtMillis = LoginFormat.resolveExpiry({
    lifetime,
    expiresAt: expiresAtRaw,
    hasExpiresAtField,
  });

  return { active, lifetime, multiDevice, boundDevice, expiresAtMillis };
}

async function bestEffortBindDevice(
  code: string,
  deviceId: string,
  isMultiDevice: boolean,
  now: number
): Promise<void> {
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "";
  const apiKey =
    process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";
  if (!projectId) return;

  const adminBearer = await getFirebaseAdminAccessToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (adminBearer) headers.Authorization = `Bearer ${adminBearer}`;
  const keyParam = !adminBearer && apiKey ? `key=${encodeURIComponent(apiKey)}&` : "";

  try {
    const maskParams = isMultiDevice
      ? "updateMask.fieldPaths=activatedAt"
      : "updateMask.fieldPaths=deviceId&updateMask.fieldPaths=activatedAt";
    const fields: Record<string, unknown> = {
      activatedAt: { integerValue: String(now) },
    };
    if (!isMultiDevice) fields.deviceId = { stringValue: deviceId };

    await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${LoginConfig.COLLECTION_REDEEM_CODES}/${encodeURIComponent(code)}?${keyParam}${maskParams}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({ fields }),
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      }
    );

    await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${LoginConfig.COLLECTION_ACTIVATIONS}/${encodeURIComponent(deviceId)}?${keyParam}updateMask.fieldPaths=code&updateMask.fieldPaths=activatedAt&updateMask.fieldPaths=platform`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          fields: {
            code: { stringValue: code },
            activatedAt: { integerValue: String(now) },
            platform: { stringValue: "web" },
          },
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      }
    );
  } catch {
    // Best-effort administratif — jangan blokir login sah
  }
}

export async function POST(req: Request) {
  if (!isAuthEnforcedServer()) {
    return NextResponse.json(
      { ok: false, reason: "NOT_CONFIGURED", message: "Firebase belum dikonfigurasi." },
      { status: 400 }
    );
  }

  try {
    const body = (await req.json()) as { code?: string; deviceId?: string };
    const code = LoginFormat.normalizeCode(body.code ?? "");
    const deviceId = String(body.deviceId ?? "").trim().slice(0, 80);

    if (!LoginFormat.isWellFormed(code)) {
      return NextResponse.json(
        {
          ok: false,
          reason: "NOT_FOUND",
          message: `Format kode tidak dikenal. Kode harus diawali "${LoginConfig.CODE_PREFIX}".`,
        },
        { status: 400 }
      );
    }
    if (!deviceId) {
      return NextResponse.json(
        { ok: false, reason: "UNKNOWN", message: "Device ID tidak valid." },
        { status: 400 }
      );
    }

    const docRes = await fetchRedeemCodeDoc(code);
    if (docRes.error) {
      return NextResponse.json(
        { ok: false, reason: "NETWORK", message: `Gagal verifikasi server: ${docRes.error}` },
        { status: 502 }
      );
    }
    if (!docRes.found || !docRes.data) {
      return NextResponse.json(
        { ok: false, reason: "NOT_FOUND", message: "Kode redeem tidak ditemukan." },
        { status: 404 }
      );
    }

    const now = Date.now();
    const { active, multiDevice, boundDevice, expiresAtMillis } =
      extractDocValues(docRes.data);

    if (!active) {
      return NextResponse.json(
        { ok: false, reason: "REVOKED", message: "Kode redeem ini sudah dinonaktifkan." },
        { status: 403 }
      );
    }
    if (expiresAtMillis <= 0) {
      return NextResponse.json(
        { ok: false, reason: "UNKNOWN", message: "Kode belum memiliki tanggal kadaluarsa." },
        { status: 403 }
      );
    }
    if (!LoginFormat.isLifetime(expiresAtMillis) && now >= expiresAtMillis) {
      return NextResponse.json(
        {
          ok: false,
          reason: "EXPIRED",
          message: `Kode redeem sudah kadaluarsa pada ${LoginFormat.formatExpiry(expiresAtMillis)}.`,
        },
        { status: 403 }
      );
    }
    if (!multiDevice && boundDevice && boundDevice !== deviceId) {
      return NextResponse.json(
        {
          ok: false,
          reason: "DEVICE_MISMATCH",
          message: "Kode ini sudah diaktifkan di perangkat lain. Satu kode hanya untuk satu perangkat.",
        },
        { status: 403 }
      );
    }

    await bestEffortBindDevice(code, deviceId, multiDevice, now);

    const res = NextResponse.json({
      ok: true,
      code,
      expiresAtMillis,
      verifiedOnline: true,
      expiringSoon:
        !LoginFormat.isLifetime(expiresAtMillis) &&
        LoginFormat.daysUntil(expiresAtMillis, now) <= 7,
    });

    return attachSessionCookie(res, {
      code,
      deviceId,
      expiresAtMillis,
      multiDevice,
      issuedAt: now,
    });
  } catch {
    return NextResponse.json(
      { ok: false, reason: "UNKNOWN", message: "Payload request tidak valid." },
      { status: 400 }
    );
  }
}
