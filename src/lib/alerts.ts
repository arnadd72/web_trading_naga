/** Logika murni Alert Harga & Sinyal (tanpa efek samping, mudah dites). */

export type PriceAlertDirection = "ABOVE" | "BELOW";

export interface PriceAlert {
  id: string;
  ticker: string;
  direction: PriceAlertDirection;
  price: number;
  note: string;
  createdAt: number;
  /** Epoch ms saat alert terpicu; null = masih aktif. */
  triggeredAt: number | null;
  /** Harga saat terpicu. */
  triggeredPrice: number | null;
}

export interface AlertTrigger {
  alert: PriceAlert;
  price: number;
}

/**
 * ABOVE terpicu bila harga >= target; BELOW terpicu bila harga <= target.
 * Alert yang sudah terpicu tidak dievaluasi lagi (one-shot).
 */
export function evaluatePriceAlerts(
  alerts: PriceAlert[],
  prices: Record<string, number>
): AlertTrigger[] {
  const out: AlertTrigger[] = [];
  for (const alert of alerts) {
    if (alert.triggeredAt !== null) continue;
    const px = prices[alert.ticker];
    if (!px || px <= 0) continue;
    const hit =
      alert.direction === "ABOVE" ? px >= alert.price : px <= alert.price;
    if (hit) out.push({ alert, price: px });
  }
  return out;
}

export function describeAlert(a: Pick<PriceAlert, "ticker" | "direction" | "price">): string {
  return `${a.ticker} ${a.direction === "ABOVE" ? "naik ke atas" : "turun ke bawah"} Rp ${Math.round(a.price)
    .toLocaleString("en-US")
    .replaceAll(",", ".")}`;
}

/**
 * Deteksi transisi sinyal: ticker yang BARU menjadi STRONG_BUY (atau naik dari
 * bukan-BUY menjadi BUY/STRONG_BUY) dibanding snapshot sebelumnya.
 * Snapshot pertama (prev kosong) tidak memicu apa pun supaya tidak spam saat load.
 */
export function detectNewSignals(
  prev: Record<string, string>,
  next: Array<{ ticker: string; recommendation: string; score: number }>
): Array<{ ticker: string; recommendation: string; score: number }> {
  if (Object.keys(prev).length === 0) return [];
  const fired: Array<{ ticker: string; recommendation: string; score: number }> = [];
  for (const row of next) {
    const before = prev[row.ticker];
    if (before === undefined) continue;
    const isStrong = row.recommendation === "STRONG_BUY";
    const wasStrong = before === "STRONG_BUY";
    const isBuy = row.recommendation === "BUY";
    const wasBuyish = before === "BUY" || before === "STRONG_BUY";
    if ((isStrong && !wasStrong) || (isBuy && !wasBuyish)) fired.push(row);
  }
  return fired;
}

/** Bunyi ding pendek via WebAudio (tanpa file audio). */
export function playAlertTone(kind: "price" | "signal" = "price"): void {
  if (typeof window === "undefined") return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes = kind === "signal" ? [880, 1175, 1568] : [988, 740];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t0 = ctx.currentTime + i * 0.16;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.16);
    });
    setTimeout(() => ctx.close().catch(() => {}), 900);
  } catch {
    // Autoplay policy / perangkat tanpa audio: abaikan
  }
}

export function showBrowserNotification(title: string, body: string): void {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, icon: "/icons/icon.svg", tag: title });
  } catch {
    // iOS Safari non-PWA melempar error: abaikan
  }
}
