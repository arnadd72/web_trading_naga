"use client";

import {
  LoginConfig,
  LoginFormat,
  type LoginResult,
} from "@/core/auth/login-models";
import { isFirebaseConfigured } from "@/lib/firebase";

/**
 * Client wrapper untuk autentikasi server-side (`/api/auth/redeem`, `/api/auth/session`, `/api/auth/logout`).
 * Sesi disimpan di signed HttpOnly cookie oleh server — bukan unsigned localStorage.
 */

const STORAGE_DEVICE_KEY = "scalping_web_device_id_v1";
const LEGACY_SESSION_KEY = "scalping_auth_session_v1";

export function getOrCreateWebDeviceId(): string {
  if (typeof window === "undefined") return "server";
  let id = window.localStorage.getItem(STORAGE_DEVICE_KEY);
  if (!id) {
    id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `web-${crypto.randomUUID()}`
        : `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(STORAGE_DEVICE_KEY, id);
  }
  return id;
}

export function clearStoredSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(LEGACY_SESSION_KEY);
}

export const AuthRepository = {
  isConfigured(): boolean {
    return isFirebaseConfigured();
  },

  async redeemCode(rawCode: string): Promise<LoginResult> {
    if (!isFirebaseConfigured()) {
      return {
        ok: false,
        reason: "NOT_CONFIGURED",
        message:
          "Fitur login belum diaktifkan (Firebase belum dikonfigurasi pada environment).",
      };
    }

    const code = LoginFormat.normalizeCode(rawCode);
    if (!LoginFormat.isWellFormed(code)) {
      return {
        ok: false,
        reason: "NOT_FOUND",
        message: `Format kode tidak dikenal. Kode harus diawali "${LoginConfig.CODE_PREFIX}".`,
      };
    }

    const deviceId = getOrCreateWebDeviceId();

    try {
      const res = await fetch("/api/auth/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, deviceId }),
      });
      const data = (await res.json()) as LoginResult;
      return data;
    } catch (e) {
      return {
        ok: false,
        reason: "NETWORK",
        message: `Gagal menghubungi server: ${e instanceof Error ? e.message : "jaringan bermasalah"}`,
      };
    }
  },

  async verifyStoredSession(): Promise<LoginResult | null> {
    if (!isFirebaseConfigured()) return null;

    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      const data = (await res.json()) as LoginResult;
      if (!res.ok || !data.ok) {
        clearStoredSession();
        return null;
      }
      return data;
    } catch {
      // Fail-closed: web selalu butuh verifikasi server
      return null;
    }
  },

  async logout(): Promise<void> {
    clearStoredSession();
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore network error on logout
    }
  },
} as const;
