/** Port 1:1 dari `LoginConfig.kt` + `LoginModels.kt` (termasuk dukungan lifetime). */

export const LoginConfig = {
  COLLECTION_REDEEM_CODES: "redeem_codes",
  COLLECTION_ACTIVATIONS: "activations",
  CODE_PREFIX: "SCLP",
  VERIFY_TIMEOUT_MS: 8000,
} as const;

export type LoginFailReason =
  | "NOT_FOUND"
  | "EXPIRED"
  | "REVOKED"
  | "DEVICE_MISMATCH"
  | "USED"
  | "CLOCK_ROLLBACK"
  | "NETWORK"
  | "NOT_CONFIGURED"
  | "UNKNOWN";

export type LoginResult =
  | {
      ok: true;
      code: string;
      expiresAtMillis: number;
      verifiedOnline: boolean;
      expiringSoon: boolean;
    }
  | {
      ok: false;
      reason: LoginFailReason;
      message: string;
    };

export interface LoginSession {
  code: string;
  deviceId: string;
  expiresAtMillis: number;
  activatedAtMillis: number;
  lastVerifiedMillis: number;
}

export const LoginFormat = {
  /** Penanda kode aktif selamanya — 31 Des 9999 23:59:59.000 UTC. */
  LIFETIME_MILLIS: 253402300799000,

  isLifetime(millis: number): boolean {
    return millis >= this.LIFETIME_MILLIS;
  },

  isSessionExpired(session: LoginSession, nowMs = Date.now()): boolean {
    return !this.isLifetime(session.expiresAtMillis) && nowMs >= session.expiresAtMillis;
  },

  formatExpiry(millis: number): string {
    if (this.isLifetime(millis)) return "Selamanya";
    const d = new Date(millis);
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    });
  },

  daysUntil(millis: number, nowMs = Date.now()): number {
    if (this.isLifetime(millis)) return Number.MAX_SAFE_INTEGER;
    const diff = millis - nowMs;
    return diff <= 0 ? 0 : Math.trunc(diff / (24 * 60 * 60 * 1000));
  },

  normalizeCode(raw: string): string {
    let s = raw
      .trim()
      .toUpperCase()
      .replace(/[\s-]/g, "")
      .replace(/[^A-Z0-9]/g, "");
    if (s.length > 0 && !s.startsWith(LoginConfig.CODE_PREFIX)) {
      s = LoginConfig.CODE_PREFIX + s;
    }
    return s;
  },

  isWellFormed(code: string): boolean {
    return (
      code.length >= LoginConfig.CODE_PREFIX.length + 6 &&
      code.startsWith(LoginConfig.CODE_PREFIX)
    );
  },

  /**
   * Port 1:1 `LoginRepository.resolveExpiry(doc)` atas payload dokumen Firestore.
   * Mendukung `lifetime: true`, `expiresAt` number/timestamp, atau field `expiresAt` absen.
   */
  resolveExpiry(doc: {
    lifetime?: boolean | null;
    expiresAt?: number | { toMillis?: () => number; seconds?: number } | null;
    hasExpiresAtField?: boolean;
  }): number {
    if (doc.lifetime === true) return this.LIFETIME_MILLIS;

    if (typeof doc.expiresAt === "number" && doc.expiresAt > 0) {
      return doc.expiresAt >= this.LIFETIME_MILLIS
        ? this.LIFETIME_MILLIS
        : doc.expiresAt;
    }

    if (doc.expiresAt && typeof doc.expiresAt === "object") {
      const millis =
        typeof doc.expiresAt.toMillis === "function"
          ? doc.expiresAt.toMillis()
          : typeof doc.expiresAt.seconds === "number"
            ? doc.expiresAt.seconds * 1000
            : 0;
      if (millis > 0) return millis;
    }

    const hasField =
      doc.hasExpiresAtField ?? Object.prototype.hasOwnProperty.call(doc, "expiresAt");
    if (!hasField) return this.LIFETIME_MILLIS;

    return 0;
  },
} as const;
