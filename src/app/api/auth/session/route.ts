import { NextResponse } from "next/server";
import { LoginFormat } from "@/core/auth/login-models";
import {
  attachSessionCookie,
  clearSessionCookie,
  isAuthEnforcedServer,
  readCookieFromRequest,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/server/session";
import {
  extractDocValues,
  fetchRedeemCodeDoc,
} from "@/app/api/auth/redeem/route";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!isAuthEnforcedServer()) {
    return NextResponse.json({
      ok: true,
      previewMode: true,
      code: "",
      expiresAtMillis: LoginFormat.LIFETIME_MILLIS,
      verifiedOnline: false,
      expiringSoon: false,
    });
  }

  const raw = readCookieFromRequest(req, SESSION_COOKIE_NAME);
  const session = verifySessionToken(raw);
  if (!session) {
    const res = NextResponse.json(
      { ok: false, reason: "NOT_FOUND", message: "Belum ada sesi aktif." },
      { status: 401 }
    );
    return clearSessionCookie(res);
  }

  // Re-verifikasi online ke Firestore (fail-closed bila dicabut/expired/dipindah)
  const docRes = await fetchRedeemCodeDoc(session.code);
  if (docRes.error) {
    return NextResponse.json(
      { ok: false, reason: "NETWORK", message: "Gagal memverifikasi lisensi ke server." },
      { status: 503 }
    );
  }
  if (!docRes.found || !docRes.data) {
    const res = NextResponse.json(
      { ok: false, reason: "REVOKED", message: "Kode redeem tidak lagi terdaftar." },
      { status: 401 }
    );
    return clearSessionCookie(res);
  }

  const now = Date.now();
  const { active, multiDevice, boundDevice, expiresAtMillis } =
    extractDocValues(docRes.data);

  if (!active) {
    const res = NextResponse.json(
      { ok: false, reason: "REVOKED", message: "Kode redeem sudah dinonaktifkan." },
      { status: 401 }
    );
    return clearSessionCookie(res);
  }
  if (!LoginFormat.isLifetime(expiresAtMillis) && now >= expiresAtMillis) {
    const res = NextResponse.json(
      {
        ok: false,
        reason: "EXPIRED",
        message: `Masa berlaku kode berakhir pada ${LoginFormat.formatExpiry(expiresAtMillis)}.`,
      },
      { status: 401 }
    );
    return clearSessionCookie(res);
  }
  if (!multiDevice && boundDevice && boundDevice !== session.deviceId) {
    const res = NextResponse.json(
      {
        ok: false,
        reason: "DEVICE_MISMATCH",
        message: "Kode ini dipakai di perangkat lain.",
      },
      { status: 401 }
    );
    return clearSessionCookie(res);
  }

  const res = NextResponse.json({
    ok: true,
    code: session.code,
    expiresAtMillis,
    verifiedOnline: true,
    expiringSoon:
      !LoginFormat.isLifetime(expiresAtMillis) &&
      LoginFormat.daysUntil(expiresAtMillis, now) <= 7,
  });

  // Refresh cookie bila expiry/multiDevice berubah
  if (
    expiresAtMillis !== session.expiresAtMillis ||
    multiDevice !== session.multiDevice
  ) {
    attachSessionCookie(res, {
      ...session,
      expiresAtMillis,
      multiDevice,
      issuedAt: now,
    });
  }
  return res;
}
