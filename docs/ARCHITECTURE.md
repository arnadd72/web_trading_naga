# Arsitektur Sistem — Scalping AI Terminal (Web / Vercel)

Dokumen ini menjelaskan arsitektur teknis aplikasi web di folder `web/` agar mampu berjalan optimal di **Vercel** sambil mempertahankan **100% paritas engine** dari aplikasi Android `app_scalping`.

---

## 1. Gambaran Umum Arsitektur

```mermaid
flowchart TB
    subgraph Client["Browser (Next.js 15 Client — Desktop & Mobile)"]
        UI["UI Terminal (Tailwind v4 + shadcn/ui + Lightweight Charts)"]
        Engine["Core Engine 1:1 TypeScript (src/core/engine/*)"]
        Store["Client State & Polling Scheduler (Zustand + TanStack Query)"]
        AuthClient["Firebase Auth Gate (Firestore SDK — redeem_codes)"]
        LocalDB["localStorage / IndexedDB (Watchlist, Portfolio, BSJP Lock, User Token Override)"]
    end

    subgraph Vercel["Vercel Serverless (Next.js App Router Route Handlers)"]
        TokenMgr["Token Resolver (3-Layer Hybrid)"]
        ProxySB["/api/stockbit/* (orderbook, chartbit, bandar, movers, running-trade, status)"]
        ProxyTV["/api/screener/scan (TradingView IDX Scanner)"]
        ProxyYH["/api/yahoo/chart (Yahoo Finance Fallback)"]
        ProxyIPOT["/api/ipot/broker (IndoPremier Broker Summary)"]
        ProxyAI["/api/ai/consult (Groq / TokenHarbor AI Rescue)"]
    end

    subgraph External["Layanan Eksternal"]
        FS[("Firebase Firestore\nredeem_codes / activations / app_config")]
        SB["exodus.stockbit.com"]
        TV["scanner.tradingview.com"]
        YH["query1.finance.yahoo.com"]
        IPOT["www.indopremier.com"]
        AI["api.groq.com / tokenharbor.ai"]
    end

    UI <--> Store
    Store <--> Engine
    Store <--> LocalDB
    AuthClient <--> FS
    Store --> ProxySB & ProxyTV & ProxyYH & ProxyIPOT & ProxyAI
    ProxySB --> TokenMgr
    TokenMgr -.-> FS
    ProxySB --> SB
    ProxyTV --> TV
    ProxyYH --> YH
    ProxyIPOT --> IPOT
    ProxyAI --> AI
```

---

## 2. Mengapa Engine Berjalan di TypeScript Shared Module (`src/core/`)

Seluruh 15 file engine di Android (`ScoringEngine`, `OrderFlowAnalyzer`, `TechnicalAnalyzer`, `SmartMoneyAnalyzer`, `BSJPScoringEngine`, `AraHunterEngine`, `AccumulationEngine`, `ScreenerScoringEngine`, `RankingStabilizer`, dll.) bersifat **pure computation** (input berupa snapshot/candle → output berupa skor & trading plan).

Dengan menempatkannya di `web/src/core/`:
- **Dapat dipanggil dari Client maupun Server**: Analisis orderbook realtime dan stabilisasi peringkat jalan dengan latensi < 5 ms di browser (tidak menghabiskan durasi eksekusi Vercel Serverless Function), sedangkan batch screening berat (misalnya top-12 deep scan atau ARA Hunter) bisa dijalankan di server atau secara bertahap di klien.
- **Mudah diuji paritas**: Vitest langsung menjalankan seluruh fungsi engine tanpa perlu browser atau network mock.

---

## 3. Strategi Token Stockbit Hybrid 3-Lapis

Stockbit memakai JWT `sb_social_access_token` (masa berlaku 24 jam) yang disimpan sebagai HttpOnly cookie di `.api.stockbit.com`. Karena browser web tidak bisa membaca cookie lintas domain, Route Handler `/api/stockbit/*` menerapkan resolusi token berjenjang:

| Prioritas | Sumber Token | Cara Konfigurasi | Perilaku |
|---|---|---|---|
| **1 (Tertinggi)** | **Header `x-stockbit-token` dari Browser User** | User memasukkan token miliknya sendiri di modal *Pengaturan Feed* (tersimpan hanya di `localStorage` browser user). | Memungkinkan user memakai akun Stockbit pribadinya bila ingin independen dari server. |
| **2 (Default)** | **Server Token di Firestore (`app_config/stockbit_session`)** → fallback ke env `STOCKBIT_ACCESS_TOKEN` | Admin memperbarui token 1×/hari melalui endpoint admin terproteksi (`POST /api/admin/stockbit-token` dengan `ADMIN_SECRET`) atau langsung di Firestore Console. **Tanpa redeploy Vercel.** | Semua pembeli kode redeem langsung menikmati data **LIVE 0-delay** otomatis. |
| **3 (Fallback)** | **Tanpa Token / Token Expired (401)** | Otomatis aktif bila lapisan 1 & 2 kosong atau mengembalikan HTTP 401. | API mengembalikan `source: "DELAYED"` dan UI beralih ke TradingView / Yahoo Finance / IPOT dengan badge jujur `● DELAY` / `● Tertunda`. |

> **Keamanan Token**: Dokumen Firestore `app_config/stockbit_session` wajib dikunci `allow read, write: if false;` di Firestore Security Rules sehingga **hanya** backend Vercel (via Firebase Admin SDK) yang dapat membacanya — browser tidak pernah melihat token server.

---

## 4. Kontrak Backend API Proxy (`src/app/api/`)

Semua route handler memakai validasi input ketat dan header cache yang sesuai agar hemat kuota Vercel:

| Endpoint | Method | Upstream | Cache / Concurrency |
|---|---|---|---|
| `/api/stockbit/orderbook` | `GET ?tickers=BBCA,BBRI` | `exodus.stockbit.com/company-price-feed/v2/orderbook/companies/{SYM}` | Batch max 15 ticker, in-memory/edge cache 2–5 dtk |
| `/api/stockbit/chartbit` | `GET ?ticker=BBCA&tf=15m\|1d&withVolume=1` | `exodus.stockbit.com/chartbit/{SYM}/price/{intraday\|daily}` | Cache 60 dtk per `(ticker, tf, withVolume)` |
| `/api/stockbit/bandar` | `GET ?ticker=BBCA&multiDay=0\|1` | `exodus.stockbit.com/marketdetectors/{SYM}` | Cache 30 dtk (latest) / 120 dtk (7 hari) |
| `/api/stockbit/movers` | `GET ?category=value\|freq` | Stockbit Market Mover REST (fallback TradingView top value/aktif) | Cache 5 dtk |
| `/api/stockbit/running-trade` | `GET ?ticker=BBCA` | Stockbit Running Trade REST | Cache 2 dtk |
| `/api/stockbit/status` | `GET` | Cek validitas klaim `exp` JWT (tanpa membocorkan token) | No-store |
| `/api/screener/scan` | `GET` | `scanner.tradingview.com/indonesia/scan` | Cache 120 dtk (844+ emiten IDX) |
| `/api/yahoo/chart` | `GET ?ticker=BBCA&interval=15m\|1d&range=...` | `query1.finance.yahoo.com/v8/finance/chart/{SYM}.JK` | Cache 60 dtk |
| `/api/ipot/broker` | `GET ?ticker=BBCA&days=5` | `www.indopremier.com/module/saham/include/data-brokersummary.php` | Cache 300 dtk |
| `/api/ai/consult` | `POST` | `api.groq.com/openai/v1` atau `tokenharbor.ai/v1` | Server-side API key + rate limit per sesi |
| `/api/admin/stockbit-token` | `POST` | Tulis token server baru ke Firestore `app_config/stockbit_session` | Wajib header `x-admin-secret` |

---

## 5. Autentikasi Kode Redeem & Device Binding di Web

Menggunakan project Firebase yang **sama persis** (`your-firebase-project-id`) dan koleksi yang sama (`redeem_codes`, `activations`):
- **Normalisasi & Validasi Kode**: Identik dengan `LoginFormat.normalizeCode` dan `LoginFormat.isWellFormed` (prefix `SCLP`, panjang ≥ 10 karakter).
- **Masa Berlaku & Lifetime**: Identik dengan `LoginRepository.resolveExpiry` (`lifetime: true`, field `expiresAt` kosong, atau `expiresAt >= 253402300799000` dianggap **Selamanya**).
- **Device ID di Web**: Karena browser tidak memiliki `ANDROID_ID`, dibuat `web_device_id` stabil (UUID v4 + hash SHA-256 16 karakter hex) yang disimpan di `localStorage` + `IndexedDB` agar tetap konsisten antar reload browser.
- **Anti Clock Rollback**: Sama seperti Android (`max_wall_clock` dengan toleransi 2 menit) plus verifikasi terhadap timestamp server Vercel saat online.

---

## 6. Struktur Folder `web/`

```text
web/
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── ENGINE_PARITY_SPEC.md
│   ├── UI_UX_SPEC.md
│   └── DEPLOYMENT_VERCEL.md
├── design-system/
│   └── scalping-ai-terminal/
│       ├── MASTER.md
│       ├── tokens.css
│       └── tokens.json
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   ├── globals.css
│   │   ├── login/page.tsx
│   │   └── api/
│   │       ├── stockbit/
│   │       ├── screener/
│   │       ├── yahoo/
│   │       ├── ipot/
│   │       ├── ai/
│   │       └── admin/
│   ├── core/
│   │   ├── models/          # Port 1:1 data/models/*.kt
│   │   ├── engine/          # Port 1:1 seluruh 15 file engine/*.kt
│   │   └── auth/            # Port 1:1 LoginConfig, LoginModels, LoginFormat
│   ├── lib/
│   │   ├── server/          # Token resolver, upstream HTTP clients, cache
│   │   ├── firebase.ts      # Firebase Client SDK (redeem_codes)
│   │   └── utils.ts         # cn(), formatter Rp / lot / WIB
│   ├── store/               # Zustand stores (market, portfolio, settings, auth)
│   └── components/
│       ├── ui/              # Komponen shadcn/ui
│       ├── layout/          # TerminalShell, TopSessionBar, MobileBottomNav
│       ├── terminal/        # StockTable, OrderbookDepth, CandleChart, DetailDrawer
│       ├── screener/        # NagaView, AraHunterView, AccumulationView
│       └── portfolio/       # PortfolioView, TradeModal, AiRescueSheet
├── tests/
│   └── engine/              # Unit test paritas Vitest 1:1 dengan app/src/test/
├── next.config.ts
├── vitest.config.ts
├── vercel.json
└── package.json
```
