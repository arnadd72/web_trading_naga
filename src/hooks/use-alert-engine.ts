"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  describeAlert,
  evaluatePriceAlerts,
  playAlertTone,
  showBrowserNotification,
} from "@/lib/alerts";
import { apiHeaders } from "@/lib/format";
import { useTerminalStore } from "@/store/terminal-store";

export interface AlertToast {
  id: string;
  kind: "price" | "signal";
  title: string;
  body: string;
  createdAt: number;
}

export interface LiveQuote {
  price: number;
  changePercent: number;
  source: "LIVE" | "DELAY";
}

const POLL_MS = 10_000;

export function useAlertEngine(enabled: boolean) {
  const alerts = useTerminalStore((s) => s.alerts);
  const markAlertTriggered = useTerminalStore((s) => s.markAlertTriggered);
  const alertSound = useTerminalStore((s) => s.alertSound);
  const alertNotify = useTerminalStore((s) => s.alertNotify);
  const stockbitToken = useTerminalStore((s) => s.stockbitToken);

  const [toasts, setToasts] = useState<AlertToast[]>([]);
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const prefsRef = useRef({ alertSound, alertNotify });
  prefsRef.current = { alertSound, alertNotify };

  const dismissToast = useCallback((id: string) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const pushToast = useCallback(
    (kind: AlertToast["kind"], title: string, body: string) => {
      const id = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((t) =>
        [{ id, kind, title, body, createdAt: Date.now() }, ...t].slice(0, 4)
      );
      const { alertSound: snd, alertNotify: ntf } = prefsRef.current;
      if (snd) playAlertTone(kind);
      if (ntf) showBrowserNotification(title, body);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 9_000);
    },
    []
  );

  const activeTickers = Array.from(
    new Set(alerts.filter((a) => a.triggeredAt === null).map((a) => a.ticker))
  ).sort();
  const tickerKey = activeTickers.join(",");

  useEffect(() => {
    if (!enabled || !tickerKey) return;
    let cancelled = false;

    async function poll() {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(
          `/api/market/quotes?tickers=${encodeURIComponent(tickerKey)}`,
          { headers: apiHeaders(stockbitToken), cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          quotes: Record<string, LiveQuote>;
        };
        setQuotes((prev) => ({ ...prev, ...data.quotes }));

        const prices: Record<string, number> = {};
        for (const [t, q] of Object.entries(data.quotes)) prices[t] = q.price;

        const current = useTerminalStore.getState().alerts;
        for (const hit of evaluatePriceAlerts(current, prices)) {
          markAlertTriggered(hit.alert.id, hit.price);
          pushToast(
            "price",
            `Alert harga: ${hit.alert.ticker}`,
            `${describeAlert(hit.alert)} (sekarang Rp ${Math.round(hit.price)
              .toLocaleString("en-US")
              .replaceAll(",", ".")})`
          );
        }
      } catch {
        // jaringan putus: coba lagi di siklus berikutnya
      }
    }

    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [enabled, tickerKey, stockbitToken, markAlertTriggered, pushToast]);

  return { toasts, quotes, pushToast, dismissToast };
}
