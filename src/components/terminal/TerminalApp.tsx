"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  BarChart2,
  BellRing,
  BookOpen,
  Briefcase,
  Calculator,
  CandlestickChart as CandlestickIcon,
  Clock,
  Flame,
  Globe2,
  Lock,
  LogOut,
  MoreHorizontal,
  Moon,
  Plus,
  Radar,
  Radio,
  RefreshCw,
  Settings,
  Star,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  MarketSession,
  getWibParts,
  type BsjpStage,
  type SessionInfo,
} from "@/core/engine/market-session";
import { RankingStabilizer } from "@/core/engine/ranking-stabilizer";
import { BsjpIepPlan } from "@/core/engine/bsjp-iep-plan";
import {
  clearBsjpFinalLock,
  loadBsjpFinalLock,
  loadBsjpLastGood,
  resolveBsjpDisplayList,
  saveBsjpFinalLock,
  saveBsjpLastGood,
} from "@/lib/bsjp-lock";
import type { MarketRegimeInfo } from "@/core/engine/market-regime";
import type { StockAnalysis } from "@/core/models/analysis";
import type { LiveBook } from "@/core/models/orderbook";
import type { PortfolioTrade } from "@/core/models/screener";
import { LoginFormat } from "@/core/auth/login-models";
import { AuthRepository } from "@/lib/auth-repository";
import { detectNewSignals } from "@/lib/alerts";
import { useAlertEngine } from "@/hooks/use-alert-engine";
import {
  apiHeaders,
  fmtNum,
  fmtPct,
  fmtRp,
  recBadgeClass,
  recLabel,
  scoreColorClass,
} from "@/lib/format";
import {
  useTerminalStore,
  type MainTab,
  type MoverSort,
} from "@/store/terminal-store";
import { StockInspector } from "@/components/terminal/StockInspector";
import { ScreenerHub } from "@/components/terminal/ScreenerHub";
import { PortfolioView } from "@/components/terminal/PortfolioView";
import { MarketOverview } from "@/components/terminal/MarketOverview";
import { AlertsView } from "@/components/terminal/AlertsView";
import { JournalView } from "@/components/terminal/JournalView";
import { ChartStudioView } from "@/components/terminal/ChartStudioView";
import { AvgDownCalculatorView } from "@/components/terminal/AvgDownCalculatorView";
import { SettingsModal } from "@/components/terminal/SettingsModal";
import { AiConsultModal } from "@/components/terminal/AiConsultModal";

interface MoversRow {
  ticker: string;
  companyName: string;
  liveBook: boolean;
  candleSource: "STOCKBIT" | "YAHOO";
  book: LiveBook | null;
  analysis: StockAnalysis;
  bsjpAnalysis: StockAnalysis | null;
}

const NAV_ITEMS: Array<{
  key: MainTab;
  label: string;
  icon: typeof Activity;
}> = [
  { key: "manual", label: "Manual", icon: Activity },
  { key: "movers", label: "Movers", icon: Flame },
  { key: "market", label: "Pasar", icon: Globe2 },
  { key: "top_picks", label: "Top Picks", icon: Star },
  { key: "screener", label: "Screener", icon: Radar },
  { key: "chart", label: "Chart Pro", icon: CandlestickIcon },
  { key: "alerts", label: "Alert", icon: BellRing },
  { key: "portfolio", label: "Posisi", icon: Briefcase },
  { key: "calculator", label: "Kalkulator Avg", icon: Calculator },
  { key: "journal", label: "Jurnal", icon: BookOpen },
];

/** 4 slot utama di bottom-nav HP; sisanya masuk menu "Lainnya". */
const MOBILE_PRIMARY: MainTab[] = ["manual", "movers", "chart", "portfolio"];
/** Tab yang tidak butuh polling feed Manual/Movers. */
const NO_FEED_TABS: MainTab[] = ["screener", "market", "chart", "alerts", "calculator", "journal"];

export function TerminalApp() {
  const router = useRouter();
  const {
    activeTab,
    setActiveTab,
    watchlist,
    addTicker,
    removeTicker,
    moverSort,
    setMoverSort,
    selected,
    setSelected,
    stockbitToken,
    aiBaseUrl,
    aiApiKey,
    aiModel,
    updateTradePrices,
    clearSecrets,
  } = useTerminalStore();

  // Auth gate state
  const [authChecked, setAuthChecked] = useState(false);
  const [licenseLabel, setLicenseLabel] = useState<string>("Preview Lokal");

  // Live clock + session
  const [clockText, setClockText] = useState("--:--:-- WIB");
  const [session, setSession] = useState<SessionInfo>(() =>
    MarketSession.getCurrentSession()
  );
  const [bsjpStage, setBsjpStage] = useState<BsjpStage>(() =>
    MarketSession.getBsjpStage()
  );

  // Feed & market data
  const [feedMode, setFeedMode] = useState<"LIVE" | "DELAY">("DELAY");
  const [ihsgRegime, setIhsgRegime] = useState<MarketRegimeInfo | null>(null);
  const [manualRows, setManualRows] = useState<MoversRow[]>([]);
  const [moverRows, setMoverRows] = useState<MoversRow[]>([]);
  const [bsjpRows, setBsjpRows] = useState<StockAnalysis[]>([]);
  const [bsjpLocked, setBsjpLocked] = useState(false);
  const [bsjpStatusText, setBsjpStatusText] = useState("");
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [newTickerInput, setNewTickerInput] = useState("");
  const [showBsjpInTopPicks, setShowBsjpInTopPicks] = useState(
    () => MarketSession.getBsjpStage() !== "NONE"
  );
  const userToggledBsjpRef = useRef(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState<number>(560);
  const [resizingInspector, setResizingInspector] = useState(false);

  const handleStartResize = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      setResizingInspector(true);
      const startX = e.clientX;
      const startWidth = inspectorWidth;

      const onMove = (ev: MouseEvent) => {
        const delta = startX - ev.clientX;
        const maxAllowed = Math.min(860, Math.floor(window.innerWidth * 0.62));
        const next = Math.max(420, Math.min(maxAllowed, startWidth + delta));
        setInspectorWidth(next);
      };
      const onUp = () => {
        setResizingInspector(false);
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [inspectorWidth]
  );

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // Alert engine: polling harga untuk alert aktif + toast + suara/notifikasi
  const { toasts, quotes: alertQuotes, pushToast, dismissToast } =
    useAlertEngine(authChecked);
  const prevRecsRef = useRef<Record<string, string>>({});
  const [portfolioPrefill, setPortfolioPrefill] = useState<{
    ticker: string;
    entryPrice: number;
    targetPrice: number;
    stopLoss: number;
    lot?: number;
  } | null>(null);
  const [aiModal, setAiModal] = useState<{
    open: boolean;
    title: string;
    loading: boolean;
    content: string | null;
    model: string | null;
    error: string | null;
  }>({
    open: false,
    title: "",
    loading: false,
    content: null,
    model: null,
    error: null,
  });

  // 1. Firebase Auth Gate Verification
  useEffect(() => {
    let active = true;
    async function verify() {
      if (!AuthRepository.isConfigured()) {
        if (active) {
          setLicenseLabel("Preview Mode");
          setAuthChecked(true);
        }
        return;
      }
      const res = await AuthRepository.verifyStoredSession();
      if (!active) return;
      if (!res || !res.ok) {
        router.replace("/login");
        return;
      }
      setLicenseLabel(
        LoginFormat.isLifetime(res.expiresAtMillis)
          ? "Masa Aktif: Selamanya"
          : `Masa Aktif: ${LoginFormat.formatExpiry(res.expiresAtMillis)}`
      );
      setAuthChecked(true);
    }
    verify();
    return () => {
      active = false;
    };
  }, [router]);

  // 2. Live WIB Clock (ticks every second)
  useEffect(() => {
    const tick = () => {
      const w = getWibParts();
      setClockText(
        `${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(
          2,
          "0"
        )}:${String(w.second).padStart(2, "0")} WIB`
      );
      const nextStage = MarketSession.getBsjpStage();
      setSession(MarketSession.getCurrentSession());
      setBsjpStage(nextStage);
      if (nextStage === "NONE") {
        clearBsjpFinalLock();
        setBsjpLocked(false);
      } else if (!userToggledBsjpRef.current) {
        setShowBsjpInTopPicks(true);
      }
    };
    tick();
    // Pulihkan daftar BSJP terkunci saat buka web pada tahap FINAL (identik restoreBsjpLock Android)
    const initialStage = MarketSession.getBsjpStage();
    if (initialStage === "FINAL") {
      const restored = loadBsjpFinalLock();
      if (restored && restored.items.length > 0) {
        setBsjpRows(restored.items);
        setBsjpLocked(true);
        setBsjpStatusText(
          `BSJP FINAL 15:50 • ${restored.items.length} kandidat dikunci s/d 08:00 WIB`
        );
      }
    }
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // 3. Fetch IHSG Regime (hanya setelah sesi terverifikasi)
  useEffect(() => {
    if (!authChecked) return;
    fetch("/api/screener/scan?mode=ihsg", {
      headers: apiHeaders(stockbitToken),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.regime) setIhsgRegime(d.regime);
      })
      .catch(() => {});
  }, [authChecked, stockbitToken]);

  // 4. Fetch Market Feed (Manual Watchlist or Movers + BSJP)
  const fetchMarketFeed = useCallback(async () => {
    if (!authChecked) return;
    setLoadingFeed(true);
    try {
      const headers = apiHeaders(stockbitToken);
      const wantManual = activeTab === "manual" || activeTab === "portfolio";
      const stageNow = MarketSession.getBsjpStage();
      const existingLock = stageNow === "FINAL" ? loadBsjpFinalLock() : null;
      const needFullBsjp = activeTab === "top_picks" || stageNow !== "NONE";
      const extraQs =
        !wantManual && watchlist.length > 0
          ? `&extraTickers=${encodeURIComponent(watchlist.join(","))}`
          : "";
      const bsjpUniQs = needFullBsjp ? "&bsjpUniverse=1" : "";
      const lockedQs =
        existingLock && existingLock.items.length > 0
          ? `&lockedTickers=${encodeURIComponent(
              existingLock.items.map((x) => x.ticker).join(",")
            )}`
          : "";
      const qs = wantManual
        ? `tickers=${encodeURIComponent(watchlist.join(","))}&bsjp=1${bsjpUniQs}${lockedQs}`
        : `sort=${moverSort}&limit=18&bsjp=1${extraQs}${bsjpUniQs}${lockedQs}`;

      const res = await fetch(`/api/stockbit/movers?${qs}`, { headers });
      if (!res.ok) return;
      const data = (await res.json()) as {
        feedMode: "LIVE" | "DELAY";
        items: MoversRow[];
        bsjp: StockAnalysis[];
        lockedBooks?: Record<
          string,
          { iep: number; last: number; minutesOfDay: number }
        >;
      };

      setFeedMode(data.feedMode);
      const stabilized = RankingStabilizer.arrange(
        wantManual ? "manual" : `movers_${moverSort}`,
        data.items.map((x) => x.analysis)
      );
      const byTicker = new Map(data.items.map((x) => [x.ticker, x]));
      const orderedRows: MoversRow[] = stabilized
        .map((a) => {
          const orig = byTicker.get(a.ticker);
          return orig ? { ...orig, analysis: a } : null;
        })
        .filter((x): x is MoversRow => x !== null);

      if (wantManual) setManualRows(orderedRows);
      else setMoverRows(orderedRows);

      // Alert sinyal: hanya dari watchlist Manual agar tidak berisik
      if (wantManual && useTerminalStore.getState().signalAlert) {
        const fired = detectNewSignals(
          prevRecsRef.current,
          orderedRows.map((r) => ({
            ticker: r.ticker,
            recommendation: r.analysis.recommendation,
            score: r.analysis.score,
          }))
        );
        for (const f of fired) {
          pushToast(
            "signal",
            `Sinyal ${f.recommendation === "STRONG_BUY" ? "STRONG BUY" : "BUY"}: ${f.ticker}`,
            `Skor ${f.score}/100. Buka panel detail untuk entry, TP, dan SL.`
          );
        }
      }
      if (wantManual) {
        const snap: Record<string, string> = {};
        for (const r of orderedRows) snap[r.ticker] = r.analysis.recommendation;
        prevRecsRef.current = snap;
      }

      if (data.bsjp) {
        // Jika daftar FINAL sudah terkunci, terapkan update IEP +1 tick dari live orderbook (identik applyBsjpIepPlan Android)
        const lockWithIep =
          existingLock && data.lockedBooks
            ? {
                ...existingLock,
                items: existingLock.items.map((item) => {
                  const lb = data.lockedBooks?.[item.ticker];
                  if (!lb || (lb.iep <= 0 && lb.last <= 0)) return item;
                  return BsjpIepPlan.apply(
                    item,
                    lb.iep > 0 ? lb.iep : null,
                    lb.last > 0 ? lb.last : null,
                    lb.minutesOfDay,
                    true
                  );
                }),
              }
            : existingLock;

        const resolvedBsjp = resolveBsjpDisplayList({
          stage: stageNow,
          freshBsjp: data.bsjp,
          existingLock: lockWithIep,
          lastGoodToday: loadBsjpLastGood(),
        });

        if (resolvedBsjp.shouldSaveLastGood) {
          saveBsjpLastGood(resolvedBsjp.items);
        }
        if (resolvedBsjp.shouldPersistLock) {
          saveBsjpFinalLock(resolvedBsjp.items);
        }
        setBsjpRows(resolvedBsjp.items);
        setBsjpLocked(resolvedBsjp.isLocked);
        setBsjpStatusText(resolvedBsjp.statusText);
      }

      // Update live portfolio prices
      const priceMap: Record<string, number> = {};
      for (const row of orderedRows) {
        if (row.analysis.lastPrice > 0) {
          priceMap[row.ticker] = row.analysis.lastPrice;
        }
      }
      if (Object.keys(priceMap).length > 0) updateTradePrices(priceMap);

      // Keep selected inspector synced with fresh analysis
      if (selected) {
        const fresh = byTicker.get(selected.ticker);
        if (fresh) {
          setSelected({
            ticker: fresh.ticker,
            companyName: fresh.companyName || selected.companyName,
            analysis: fresh.analysis,
            book: fresh.book,
            liveBook: fresh.liveBook,
            candleSource: fresh.candleSource,
          });
        }
      }
    } finally {
      setLoadingFeed(false);
    }
  }, [
    authChecked,
    activeTab,
    watchlist,
    moverSort,
    stockbitToken,
    updateTradePrices,
    selected,
    setSelected,
    pushToast,
  ]);

  useEffect(() => {
    if (NO_FEED_TABS.includes(activeTab)) return;
    fetchMarketFeed();
    const intervalMs = session.phase.isTradeable ? 12_000 : 45_000;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") fetchMarketFeed();
    }, intervalMs);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authChecked, activeTab, watchlist, moverSort, stockbitToken, session.phase.isTradeable]);

  function handleAddWatchlist(e: FormEvent) {
    e.preventDefault();
    if (!newTickerInput.trim()) return;
    addTicker(newTickerInput);
    setNewTickerInput("");
  }

  function openRowInspector(row: MoversRow) {
    setSelected({
      ticker: row.ticker,
      companyName: row.companyName,
      analysis: row.analysis,
      book: row.book,
      liveBook: row.liveBook,
      candleSource: row.candleSource,
    });
    setMobileInspectorOpen(true);
  }

  async function handleConsultAi(
    mode: "SCALPING" | "SWING",
    item: StockAnalysis
  ) {
    setAiModal({
      open: true,
      title: `${mode === "SCALPING" ? "AI Scalper" : "AI Swing"} · ${item.ticker}`,
      loading: true,
      content: null,
      model: null,
      error: null,
    });
    try {
      const res = await fetch("/api/ai/consult", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          item,
          bandarDetector: item.bandarDetector,
          baseUrl: aiBaseUrl,
          apiKey: aiApiKey,
          model: aiModel,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setAiModal((s) => ({
          ...s,
          loading: false,
          content: data.content,
          model: data.model,
        }));
      } else {
        setAiModal((s) => ({
          ...s,
          loading: false,
          error: data.error || "Gagal menghubungi AI",
        }));
      }
    } catch (e) {
      setAiModal((s) => ({
        ...s,
        loading: false,
        error: e instanceof Error ? e.message : "Network error",
      }));
    }
  }

  async function handleRescueAi(trade: PortfolioTrade) {
    setAiModal({
      open: true,
      title: `Dokter Portfolio AI · ${trade.ticker}`,
      loading: true,
      content: null,
      model: null,
      error: null,
    });
    const matched =
      manualRows.find((r) => r.ticker === trade.ticker) ??
      moverRows.find((r) => r.ticker === trade.ticker);
    try {
      const res = await fetch("/api/ai/consult", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "PORTFOLIO_RESCUE",
          trade,
          item: matched?.analysis ?? null,
          bandarDetector: matched?.analysis.bandarDetector ?? null,
          baseUrl: aiBaseUrl,
          apiKey: aiApiKey,
          model: aiModel,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setAiModal((s) => ({
          ...s,
          loading: false,
          content: data.content,
          model: data.model,
        }));
      } else {
        setAiModal((s) => ({
          ...s,
          loading: false,
          error: data.error || "Gagal menghubungi Dokter Portfolio AI",
        }));
      }
    } catch (e) {
      setAiModal((s) => ({
        ...s,
        loading: false,
        error: e instanceof Error ? e.message : "Network error",
      }));
    }
  }

  async function confirmLogout() {
    setLogoutConfirmOpen(false);
    clearSecrets();
    await AuthRepository.logout();
    router.replace("/login");
  }

  if (!authChecked) {
    return (
      <div className="min-h-[100dvh] bg-[#020617] text-[#94A3B8] flex items-center justify-center text-xs font-mono">
        Memverifikasi lisensi terminal...
      </div>
    );
  }

  const allRows = [...manualRows, ...moverRows];
  const uniqueRows = Array.from(
    new Map(allRows.map((r) => [r.ticker, r])).values()
  );
  const topPickRows = uniqueRows
    .filter(
      (r) =>
        r.analysis.recommendation === "STRONG_BUY" ||
        r.analysis.recommendation === "BUY" ||
        r.analysis.score >= 65
    )
    .sort((a, b) => b.analysis.score - a.analysis.score);

  const displayedTableRows =
    activeTab === "manual"
      ? manualRows
      : activeTab === "movers"
        ? moverRows
        : topPickRows;

  return (
    <div className="min-h-[100dvh] bg-[#020617] text-[#F8FAFC] flex flex-col">
      {/* TOP STICKY SESSION & FEED STATUS BAR */}
      <header className="sticky top-0 z-30 border-b border-[#1E293B] bg-[#0B1224]/95 backdrop-blur-md">
        <div className="h-13 px-2.5 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <div className="h-8 w-8 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/35 flex items-center justify-center text-[#22C55E]">
                <BarChart2 className="h-4 w-4" />
              </div>
              <div className="hidden sm:block">
                <div className="text-sm font-bold tracking-tight leading-none">
                  Scalping AI
                </div>
                <div className="text-[10px] text-[#64748B] font-mono">
                  IDX EXECUTION TERMINAL
                </div>
              </div>
            </div>

            <div className="h-5 w-px bg-[#1E293B] hidden sm:block" />

            {/* Live WIB Clock + Session Phase */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[11px] sm:text-xs font-semibold tabular-nums text-[#E2E8F0] flex items-center gap-1 shrink-0">
                <Clock className="h-3.5 w-3.5 text-[#38BDF8]" />
                {clockText}
              </span>
              <span
                className="hidden md:inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium truncate border"
                style={{
                  borderColor: `${session.phase.colorHex}55`,
                  backgroundColor: `${session.phase.colorHex}18`,
                  color: session.phase.colorHex,
                }}
              >
                {session.phase.label}
              </span>
              {ihsgRegime && (
                <span className="hidden xl:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F172A] border border-[#1E293B] text-[11px] font-mono tabular-nums text-[#CBD5E1]">
                  IHSG {fmtNum(ihsgRegime.ihsgClose)}{" "}
                  <span
                    className={
                      ihsgRegime.ihsgChange >= 0
                        ? "text-[#4ADE80]"
                        : "text-[#FCA5A5]"
                    }
                  >
                    {fmtPct(ihsgRegime.ihsgChange, 2)}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`h-8 px-2.5 rounded-lg border text-[11px] font-mono font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors active:scale-95 ${
                feedMode === "LIVE"
                  ? "border-[#22C55E]/40 bg-[#22C55E]/15 text-[#4ADE80]"
                  : "border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FCD34D]"
              }`}
            >
              <Radio
                className={`h-3.5 w-3.5 ${
                  feedMode === "LIVE" ? "animate-pulse" : ""
                }`}
              />
              {feedMode === "LIVE" ? "LIVE" : "DELAY"}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Pengaturan Feed dan AI"
              className="h-8 w-8 rounded-lg border border-[#1E293B] bg-[#0F172A] hover:bg-[#1E293B] active:scale-95 flex items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>

            {AuthRepository.isConfigured() && (
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(true)}
                title={licenseLabel}
                aria-label="Keluar dari terminal"
                className="h-8 px-2 rounded-lg border border-[#1E293B] bg-[#0F172A] hover:bg-[#EF4444]/15 hover:text-[#FCA5A5] active:scale-95 text-[11px] text-[#94A3B8] inline-flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden lg:inline font-mono">{licenseLabel}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Compact Session + IHSG Strip */}
        <div className="md:hidden px-2.5 pb-2 flex items-center justify-between gap-2 text-[10px] border-t border-[#1E293B]/60 pt-1.5">
          <span
            className="inline-flex items-center px-1.5 py-0.5 rounded font-medium truncate border max-w-[58%]"
            style={{
              borderColor: `${session.phase.colorHex}55`,
              backgroundColor: `${session.phase.colorHex}18`,
              color: session.phase.colorHex,
            }}
          >
            {session.phase.label}
          </span>
          {ihsgRegime ? (
            <span className="font-mono tabular-nums text-[#CBD5E1] shrink-0">
              IHSG {fmtNum(ihsgRegime.ihsgClose)}{" "}
              <span
                className={
                  ihsgRegime.ihsgChange >= 0
                    ? "text-[#4ADE80]"
                    : "text-[#FCA5A5]"
                }
              >
                {fmtPct(ihsgRegime.ihsgChange, 2)}
              </span>
            </span>
          ) : (
            <span className="font-mono text-[#64748B] truncate">{licenseLabel}</span>
          )}
        </div>
      </header>

      {/* MAIN WORKSPACE BODY */}
      <div className="flex-1 flex min-h-0">
        {/* Desktop Left Navigation Rail */}
        <aside className="hidden lg:flex w-48 shrink-0 flex-col border-r border-[#1E293B] bg-[#0B1224] p-2.5 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`h-10 px-3 rounded-lg text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                  active
                    ? "bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/35"
                    : "text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B]/60 border border-transparent"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="mt-auto pt-3 border-t border-[#1E293B] px-2 space-y-1.5 text-[11px] text-[#64748B]">
            <div className="font-semibold text-[#94A3B8]">Status Sesi</div>
            <p className="leading-snug">{session.note}</p>
            <div className="font-mono text-[10px] text-[#475569] pt-1">
              BSJP: {bsjpStage}
            </div>
          </div>
        </aside>

        {/* Center Content + Right Inspector Split */}
        <main className="flex-1 min-w-0 p-2.5 sm:p-4 pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-4 flex flex-col lg:flex-row gap-4 items-start">
          {/* Primary Feed / Screener / Market / Chart Pro / Alerts / Portfolio / Journal Column */}
          <section className="flex-1 min-w-0 w-full space-y-3.5">
            {activeTab === "market" ? (
              <MarketOverview
                onSelectTicker={(ticker, companyName) => {
                  const found = uniqueRows.find((r) => r.ticker === ticker);
                  setSelected({
                    ticker,
                    companyName,
                    analysis: found?.analysis ?? null,
                    book: found?.book ?? null,
                    liveBook: found?.liveBook,
                    candleSource: found?.candleSource,
                  });
                  setMobileInspectorOpen(true);
                }}
              />
            ) : activeTab === "chart" ? (
              <ChartStudioView
                initialTicker={selected?.ticker || watchlist[0] || "BBCA"}
                onQuickBuy={(plan) => {
                  setPortfolioPrefill(plan);
                  setActiveTab("portfolio");
                }}
              />
            ) : activeTab === "alerts" ? (
              <AlertsView
                quotes={alertQuotes}
                onSelectTicker={(ticker) => {
                  const found = uniqueRows.find((r) => r.ticker === ticker);
                  setSelected({
                    ticker,
                    analysis: found?.analysis ?? null,
                    book: found?.book ?? null,
                  });
                  setMobileInspectorOpen(true);
                }}
              />
            ) : activeTab === "calculator" ? (
              <AvgDownCalculatorView />
            ) : activeTab === "journal" ? (
              <JournalView />
            ) : activeTab === "screener" ? (
              <ScreenerHub
                onSelectTicker={(ticker, companyName) => {
                  const found = uniqueRows.find((r) => r.ticker === ticker);
                  setSelected({
                    ticker,
                    companyName,
                    analysis: found?.analysis ?? null,
                    book: found?.book ?? null,
                    liveBook: found?.liveBook,
                    candleSource: found?.candleSource,
                  });
                  setMobileInspectorOpen(true);
                }}
              />
            ) : activeTab === "portfolio" ? (
              <PortfolioView
                prefill={portfolioPrefill}
                onClearPrefill={() => setPortfolioPrefill(null)}
                onRescueAi={handleRescueAi}
                onSelectTicker={(ticker) => {
                  const found = uniqueRows.find((r) => r.ticker === ticker);
                  setSelected({
                    ticker,
                    analysis: found?.analysis ?? null,
                    book: found?.book ?? null,
                  });
                  setMobileInspectorOpen(true);
                }}
              />
            ) : (
              <>
                {/* Tab Toolbar */}
                <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-3 flex flex-wrap items-center justify-between gap-2.5">
                  {activeTab === "manual" && (
                    <form
                      onSubmit={handleAddWatchlist}
                      className="flex items-center gap-2 flex-1 min-w-[220px]"
                    >
                      <input
                        type="text"
                        value={newTickerInput}
                        onChange={(e) =>
                          setNewTickerInput(e.target.value.toUpperCase())
                        }
                        placeholder="Tambah kode saham (mis. BBNI, PANI)..."
                        className="h-9 flex-1 max-w-xs px-3 rounded-lg bg-[#020617] border border-[#334155] text-xs font-mono text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#22C55E]"
                      />
                      <button
                        type="submit"
                        className="h-9 px-3 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#020617] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Pantau
                      </button>
                    </form>
                  )}

                  {activeTab === "movers" && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { key: "frequency", label: "Top Frequency" },
                          { key: "value", label: "Top Value" },
                          { key: "change", label: "Top Gainer" },
                          { key: "volume", label: "Top Volume" },
                        ] as Array<{ key: MoverSort; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setMoverSort(opt.key)}
                          className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                            moverSort === opt.key
                              ? "bg-[#22C55E] text-[#020617]"
                              : "bg-[#020617] text-[#94A3B8] border border-[#1E293B] hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {activeTab === "top_picks" && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          userToggledBsjpRef.current = true;
                          setShowBsjpInTopPicks(false);
                        }}
                        className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          !showBsjpInTopPicks
                            ? "bg-[#22C55E] text-[#020617]"
                            : "bg-[#020617] text-[#94A3B8] border border-[#1E293B]"
                        }`}
                      >
                        <Star className="h-3.5 w-3.5" />
                        Radar Scalping ({topPickRows.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          userToggledBsjpRef.current = true;
                          setShowBsjpInTopPicks(true);
                        }}
                        className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          showBsjpInTopPicks
                            ? "bg-[#F59E0B] text-[#020617]"
                            : "bg-[#020617] text-[#94A3B8] border border-[#1E293B]"
                        }`}
                      >
                        {bsjpLocked ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <Moon className="h-3.5 w-3.5" />
                        )}
                        BSJP Top {bsjpRows.length} · {bsjpStage}
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={fetchMarketFeed}
                    disabled={loadingFeed}
                    className="h-8 px-3 rounded-lg border border-[#334155] bg-[#020617] hover:bg-[#1E293B] text-xs font-semibold text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        loadingFeed ? "animate-spin" : ""
                      }`}
                    />
                    Scan Ulang
                  </button>
                </div>

                {/* BSJP List View */}
                {activeTab === "top_picks" && showBsjpInTopPicks ? (
                  <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-[#1E293B] bg-[#0B1224] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#FCD34D] inline-flex items-center gap-1.5">
                        {bsjpLocked ? <Lock className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                        {bsjpStatusText ||
                          "Kandidat BSJP Top 3 (Beli Sore Jual Pagi · IEP +1 Tick Plan)"}
                      </span>
                      <span className="font-mono text-[11px] text-[#94A3B8]">
                        Stage: {bsjpStage} · Manual + Top Frequency + Top Value
                      </span>
                    </div>
                    {bsjpRows.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[#64748B]">
                        Belum ada kandidat BSJP yang lolos filter (minimal skor &amp; tanpa distribusi bandar).
                      </div>
                    ) : (
                      <div className="divide-y divide-[#1E293B]">
                        {bsjpRows.map((b) => (
                          <div
                            key={b.ticker}
                            onClick={() => {
                              const found = uniqueRows.find(
                                (r) => r.ticker === b.ticker
                              );
                              setSelected({
                                ticker: b.ticker,
                                analysis: b,
                                book: found?.book ?? null,
                                liveBook: found?.liveBook,
                              });
                              setMobileInspectorOpen(true);
                            }}
                            className="p-3.5 hover:bg-[#1E293B]/45 cursor-pointer flex items-center justify-between gap-3"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-sm text-[#F8FAFC]">
                                  {b.ticker}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/35 text-[10px] font-mono font-semibold">
                                  {b.style}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#94A3B8] mt-1 line-clamp-1">
                                {b.reasons[0] || "Closing kuat di atas VWAP"}
                              </div>
                            </div>
                            <div className="text-right font-mono tabular-nums text-xs">
                              <div className="font-bold text-[#FCD34D]">
                                Skor {b.score}
                              </div>
                              <div className="text-[11px] text-[#CBD5E1]">
                                E {fmtNum(b.entryPrice)} · TP{" "}
                                {fmtNum(b.targetPrice)} · SL{" "}
                                {fmtNum(b.stopLoss)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  /* Dense Ranking Table (Desktop) + Native Signal Cards (Mobile) */
                  <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] overflow-hidden">
                    {/* Mobile Signal Cards (< 640px) */}
                    <div className="sm:hidden divide-y divide-[#1E293B]">
                      {displayedTableRows.length === 0 ? (
                        <div className="py-10 px-4 text-center text-xs text-[#64748B]">
                          {loadingFeed
                            ? "Mengambil data orderbook, chart, dan menghitung 15 engine..."
                            : "Belum ada emiten pada daftar ini."}
                        </div>
                      ) : (
                        displayedTableRows.map((row) => {
                          const a = row.analysis;
                          const isSel = selected?.ticker === row.ticker;
                          return (
                            <div
                              key={row.ticker}
                              onClick={() => openRowInspector(row)}
                              className={`p-3 space-y-2 cursor-pointer transition-colors active:bg-[#1E293B]/60 ${
                                isSel ? "bg-[#22C55E]/10" : ""
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono font-bold text-sm text-[#F8FAFC]">
                                      {row.ticker}
                                    </span>
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                        row.liveBook
                                          ? "bg-[#22C55E]"
                                          : "bg-[#F59E0B]"
                                      }`}
                                    />
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${recBadgeClass(
                                        a.recommendation
                                      )}`}
                                    >
                                      {recLabel(a.recommendation)}
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-[#64748B] truncate mt-0.5">
                                    {a.style}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2.5 shrink-0">
                                  <div className="text-right font-mono tabular-nums">
                                    <div className="text-sm font-bold text-[#F8FAFC]">
                                      {fmtRp(a.lastPrice)}
                                    </div>
                                    <div
                                      className={`text-[11px] font-semibold ${
                                        a.changePercent > 0
                                          ? "text-[#4ADE80]"
                                          : a.changePercent < 0
                                            ? "text-[#FCA5A5]"
                                            : "text-[#94A3B8]"
                                      }`}
                                    >
                                      {fmtPct(a.changePercent)}
                                    </div>
                                  </div>
                                  <div className="h-9 w-9 rounded-lg bg-[#020617] border border-[#1E293B] flex flex-col items-center justify-center font-mono tabular-nums">
                                    <span
                                      className={`text-xs font-bold leading-none ${scoreColorClass(
                                        a.score
                                      )}`}
                                    >
                                      {a.score}
                                    </span>
                                    <span className="text-[8px] text-[#64748B]">
                                      SKOR
                                    </span>
                                  </div>
                                  {activeTab === "manual" && (
                                    <button
                                      type="button"
                                      aria-label={`Hapus ${row.ticker}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        removeTicker(row.ticker);
                                      }}
                                      className="h-9 w-8 rounded-lg hover:bg-[#EF4444]/15 text-[#64748B] hover:text-[#FCA5A5] inline-flex items-center justify-center cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums bg-[#020617] rounded-lg px-2.5 py-1.5 border border-[#1E293B]">
                                <span className="text-[#38BDF8]">
                                  E {fmtNum(a.entryPrice)}
                                </span>
                                <span className="text-[#4ADE80]">
                                  TP {fmtNum(a.targetPrice)}
                                </span>
                                <span className="text-[#FCA5A5]">
                                  SL {fmtNum(a.stopLoss)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 text-[10px] text-[#94A3B8]">
                                <span className="font-mono shrink-0">
                                  OF {a.orderFlow.totalScore}/50 · T {a.technical.totalScore}/30
                                </span>
                                <span className="truncate text-right">
                                  {a.bandarDetector?.bandarProfileLabel ||
                                    a.orderFlow.pressureLabel ||
                                    a.reasons[0] ||
                                    "-"}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Desktop Dense Table (>= 640px) */}
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#1E293B] bg-[#0B1224] text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
                            <th className="py-2.5 px-3">Emiten</th>
                            <th className="py-2.5 px-2 text-right">Last / %</th>
                            <th className="py-2.5 px-2 text-center">Skor</th>
                            <th className="py-2.5 px-2">Sinyal</th>
                            <th className="py-2.5 px-2 text-right hidden sm:table-cell">
                              Entry / TP / SL
                            </th>
                            <th className="py-2.5 px-2 hidden md:table-cell">
                              Orderflow &amp; Bandar
                            </th>
                            {activeTab === "manual" && (
                              <th className="py-2.5 px-2 w-8" />
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E293B] text-xs">
                          {displayedTableRows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={7}
                                className="py-12 text-center text-[#64748B]"
                              >
                                {loadingFeed
                                  ? "Mengambil data orderbook, chart, dan menghitung 15 engine..."
                                  : "Belum ada emiten pada daftar ini."}
                              </td>
                            </tr>
                          ) : (
                            displayedTableRows.map((row) => {
                              const a = row.analysis;
                              const isSel = selected?.ticker === row.ticker;
                              return (
                                <tr
                                  key={row.ticker}
                                  onClick={() => openRowInspector(row)}
                                  className={`cursor-pointer transition-colors ${
                                    isSel
                                      ? "bg-[#22C55E]/10"
                                      : "hover:bg-[#1E293B]/45"
                                  }`}
                                >
                                  <td className="py-2.5 px-3">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono font-bold text-sm text-[#F8FAFC]">
                                        {row.ticker}
                                      </span>
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full ${
                                          row.liveBook
                                            ? "bg-[#22C55E]"
                                            : "bg-[#F59E0B]"
                                        }`}
                                        title={
                                          row.liveBook
                                            ? "Realtime 0-delay"
                                            : "Delayed Fallback"
                                        }
                                      />
                                    </div>
                                    <div className="text-[10px] text-[#64748B]">
                                      {a.style}
                                    </div>
                                  </td>

                                  <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                                    <div className="font-bold text-[#F8FAFC]">
                                      {fmtRp(a.lastPrice)}
                                    </div>
                                    <div
                                      className={`text-[11px] font-semibold ${
                                        a.changePercent > 0
                                          ? "text-[#4ADE80]"
                                          : a.changePercent < 0
                                            ? "text-[#FCA5A5]"
                                            : "text-[#94A3B8]"
                                      }`}
                                    >
                                      {fmtPct(a.changePercent)}
                                    </div>
                                  </td>

                                  <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                                    <span
                                      className={`text-sm font-bold ${scoreColorClass(
                                        a.score
                                      )}`}
                                    >
                                      {a.score}
                                    </span>
                                  </td>

                                  <td className="py-2.5 px-2">
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${recBadgeClass(
                                        a.recommendation
                                      )}`}
                                    >
                                      {recLabel(a.recommendation)}
                                    </span>
                                  </td>

                                  <td className="py-2.5 px-2 text-right font-mono text-[11px] tabular-nums hidden sm:table-cell">
                                    <div className="text-[#38BDF8]">
                                      E {fmtNum(a.entryPrice)}
                                    </div>
                                    <div className="text-[10px]">
                                      <span className="text-[#4ADE80]">
                                        TP {fmtNum(a.targetPrice)}
                                      </span>{" "}
                                      ·{" "}
                                      <span className="text-[#FCA5A5]">
                                        SL {fmtNum(a.stopLoss)}
                                      </span>
                                    </div>
                                  </td>

                                  <td className="py-2.5 px-2 hidden md:table-cell">
                                    <div className="text-[11px] font-mono text-[#CBD5E1] tabular-nums">
                                      OF {a.orderFlow.totalScore}/50 · Tech{" "}
                                      {a.technical.totalScore}/30
                                    </div>
                                    <div className="text-[10px] text-[#94A3B8] truncate max-w-[200px]">
                                      {a.bandarDetector?.bandarProfileLabel ||
                                        a.orderFlow.pressureLabel ||
                                        a.reasons[0] ||
                                        "-"}
                                    </div>
                                  </td>

                                  {activeTab === "manual" && (
                                    <td className="py-2.5 px-2 text-right">
                                      <button
                                        type="button"
                                        aria-label={`Hapus ${row.ticker}`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          removeTicker(row.ticker);
                                        }}
                                        className="h-7 w-7 rounded hover:bg-[#EF4444]/15 text-[#64748B] hover:text-[#FCA5A5] inline-flex items-center justify-center cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Sticky Right Inspector (Desktop — disembunyikan di Chart Pro agar chart layar penuh) */}
          {activeTab !== "chart" && (
            <aside
              style={{ width: `${inspectorWidth}px` }}
              className="hidden lg:flex shrink-0 sticky top-16 items-stretch max-w-[62vw]"
            >
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Geser untuk ubah lebar panel detail"
                title="Geser kiri/kanan untuk ubah lebar · Klik ganda untuk reset"
                onMouseDown={handleStartResize}
                onDoubleClick={() => setInspectorWidth(560)}
                className={`w-2 -ml-2 mr-1 cursor-col-resize rounded-full transition-colors flex items-center justify-center group ${
                  resizingInspector ? "bg-[#22C55E]/40" : "hover:bg-[#22C55E]/25"
                }`}
              >
                <div
                  className={`w-0.5 h-12 rounded-full transition-colors ${
                    resizingInspector
                      ? "bg-[#22C55E]"
                      : "bg-[#334155] group-hover:bg-[#22C55E]"
                  }`}
                />
              </div>
              <div className="flex-1 min-w-0">
                <StockInspector
                  selected={selected}
                  expanded={inspectorWidth >= 680}
                  onToggleExpand={() =>
                    setInspectorWidth((w) => (w >= 680 ? 560 : 740))
                  }
                  onConsultAi={handleConsultAi}
                  onQuickBuy={(plan) => {
                    setPortfolioPrefill(plan);
                    setActiveTab("portfolio");
                  }}
                />
              </div>
            </aside>
          )}
        </main>
      </div>

      {/* Mobile Slide-Over Inspector Sheet */}
      {mobileInspectorOpen && selected && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/75 flex flex-col justify-end"
          onClick={() => setMobileInspectorOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92dvh] overflow-hidden rounded-t-2xl bg-[#0F172A] pb-safe flex flex-col"
          >
            <div className="py-2 flex justify-center bg-[#0B1224] border-b border-[#1E293B]/60">
              <div className="w-10 h-1 rounded-full bg-[#334155]" />
            </div>
            <StockInspector
              selected={selected}
              onCloseMobile={() => setMobileInspectorOpen(false)}
              onConsultAi={handleConsultAi}
              onQuickBuy={(plan) => {
                setMobileInspectorOpen(false);
                setPortfolioPrefill(plan);
                setActiveTab("portfolio");
              }}
            />
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation (4 utama + Lainnya, >= 48px touch targets + safe-area) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#1E293B] bg-[#0B1224]/95 backdrop-blur-md pb-safe">
        <div className="grid grid-cols-5 h-14">
          {MOBILE_PRIMARY.map((key) => {
            const item = NAV_ITEMS.find((n) => n.key === key)!;
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setActiveTab(item.key);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer active:bg-[#1E293B]/60 transition-colors ${
                  active ? "text-[#22C55E]" : "text-[#94A3B8]"
                }`}
              >
                <Icon className="h-4.5 w-4.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer active:bg-[#1E293B]/60 transition-colors ${
              moreMenuOpen || !MOBILE_PRIMARY.includes(activeTab)
                ? "text-[#22C55E]"
                : "text-[#94A3B8]"
            }`}
          >
            <MoreHorizontal className="h-4.5 w-4.5" />
            <span>Lainnya</span>
          </button>
        </div>
      </nav>

      {/* Mobile "Lainnya" Sheet (Pasar, Top Picks, Screener, Alert, Jurnal) */}
      {moreMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/65 flex flex-col justify-end"
          onClick={() => setMoreMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-t-2xl border-t border-[#1E293B] bg-[#0F172A] p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#94A3B8]">
                Menu Terminal
              </span>
              <button
                type="button"
                onClick={() => setMoreMenuOpen(false)}
                aria-label="Tutup menu"
                className="h-8 w-8 rounded-lg bg-[#020617] border border-[#334155] flex items-center justify-center text-[#94A3B8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {NAV_ITEMS.filter((n) => !MOBILE_PRIMARY.includes(n.key)).map(
                (item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.key);
                        setMoreMenuOpen(false);
                      }}
                      className={`h-16 rounded-xl border flex flex-col items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-95 transition-all ${
                        active
                          ? "border-[#22C55E]/50 bg-[#22C55E]/15 text-[#4ADE80]"
                          : "border-[#1E293B] bg-[#020617] text-[#CBD5E1]"
                      }`}
                    >
                      <Icon className="h-4.5 w-4.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </div>
      )}

      {/* Live Alert Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed top-16 right-3 z-50 w-[min(340px,calc(100vw-1.5rem))] space-y-2 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-xl border p-3 shadow-2xl backdrop-blur-md flex items-start gap-2.5 ${
                t.kind === "signal"
                  ? "border-[#22C55E]/50 bg-[#0B1224]/95 text-[#DCFCE7]"
                  : "border-[#F59E0B]/50 bg-[#0B1224]/95 text-[#FEF3C7]"
              }`}
            >
              {t.kind === "signal" ? (
                <Zap className="h-4 w-4 text-[#22C55E] shrink-0 mt-0.5" />
              ) : (
                <BellRing className="h-4 w-4 text-[#F59E0B] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold">{t.title}</div>
                <div className="text-[11px] opacity-85 leading-snug mt-0.5">
                  {t.body}
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Tutup notifikasi"
                className="text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Logout Confirmation Modal */}
      {logoutConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Keluar"
          onClick={() => setLogoutConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#1E293B] bg-[#0F172A] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/35 flex items-center justify-center text-[#EF4444] shrink-0">
                <LogOut className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#F8FAFC]">
                  Keluar dari Terminal?
                </h3>
                <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                  Sesi aktif ({licenseLabel}) di browser ini akan diakhiri dan Anda perlu memasukkan kode akses lagi untuk masuk.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(false)}
                className="h-9 px-3.5 rounded-lg border border-[#334155] bg-[#020617] hover:bg-[#1E293B] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmLogout}
                className="h-9 px-4 rounded-lg bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
              >
                Ya, Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings & AI Modals */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onTokenChanged={fetchMarketFeed}
      />
      <AiConsultModal
        open={aiModal.open}
        title={aiModal.title}
        loading={aiModal.loading}
        content={aiModal.content}
        model={aiModal.model}
        error={aiModal.error}
        onClose={() => setAiModal((s) => ({ ...s, open: false }))}
      />
    </div>
  );
}
