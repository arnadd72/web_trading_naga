# Product Requirements Document (PRD) — Scalping AI Terminal (Web)

**Versi:** 1.0.0  
**Tanggal:** 2 Desember 2026  
**Platform Target:** Web Application (Desktop Terminal & Mobile Responsive PWA)  
**Hosting:** Vercel (Next.js 15 App Router + Serverless Route Handlers)  
**Sumber Referensi Core:** Android `app_scalping` (v2.13, commit `bab1099` + patch lifetime redeem & Stockbit `.api.stockbit.com` cookie)

---

## 1. Ringkasan Eksekutif

**Scalping AI Terminal** adalah konversi resmi aplikasi Android *Scalping AI Assistant* menjadi aplikasi web modern yang di-hosting di Vercel.

Dua prinsip non-negosiable proyek ini:
1. **100% Engine & Core Parity**: Seluruh logika penilaian, rumus indikator teknikal, analisis aliran orderbook, deteksi bandar, stabilisasi peringkat, logika BSJP (Beli Sore Jual Pagi), ARA Hunter, Akumulasi Wyckoff, Screener Naga, manajemen risiko ATR, dan sistem autentikasi kode redeem Firebase **wajib identik 1:1** dengan aplikasi Android. Tidak ada bobot, ambang batas, maupun rumus yang diubah.
2. **Total UI/UX Redesign**: Seluruh tampilan antarmuka dirancang ulang dari awal menggunakan prinsip **UI/UX Pro Max** (tema terminal finansial gelap berdensitas tinggi, tipografi tabular `Fira Sans` + `Fira Code`, komponen aksesibel `shadcn/ui`, grafik interaktif TradingView Lightweight Charts, dan tata letak adaptif desktop multi-pane serta mobile-first).

---

## 2. Tujuan & Non-Goals

### Tujuan Utama
- Menyediakan akses lintas perangkat (desktop, laptop, tablet, ponsel) melalui browser tanpa instalasi APK.
- Mempertahankan feed data **realtime 0-delay dari Stockbit** melalui Vercel Backend API Proxy dengan strategi **Token Hybrid 3-lapis** (Override token user → Token server di Firestore/Env → Fallback TradingView/Yahoo/IPOT dengan badge status jujur).
- Menjamin hasil perhitungan skor, rekomendasi (`STRONG BUY`, `BUY`, `WATCH`, `AVOID`), Entry/TP/SL, serta urutan kandidat identik dengan aplikasi Android melalui pengujian paritas otomatis (Vitest).
- Meningkatkan keterbacaan data trading padat melalui hierarki visual baru (tanpa clutter emoji, kontras WCAG AA ≥ 4.5:1, angka rata kolom dengan `tabular-nums`, dan interaksi cepat via keyboard/mouse/touch).

### Non-Goals (Di Luar Ruang Lingkup v1.0)
- Tidak menambahkan fitur eksekusi order langsung (auto-buy/auto-sell ke sekuritas).
- Tidak mengubah bobot skor, formula backtest, jadwal sesi BEI, atau skema dokumen Firebase Firestore `redeem_codes` / `activations`.
- Tidak mengubah atau merusak kode Android di folder `app/`.

---

## 3. Profil Pengguna

1. **Trader Scalping & Daytrade IDX**: Membuka terminal selama jam bursa (08:45–16:00 WIB) di layar desktop atau HP untuk memantau watchlist Manual, Movers/Top Frequency, aliran dana orderbook (OrderFlow), dan sinyal Top Picks.
2. **Trader BSJP & ARA Hunter**: Memantau kandidat ARA sejak Pra-Buka (08:45 IEP), Sesi 1–2 berjalan, hingga fase BSJP (15:10–15:50 WIB) dan daftar terkunci hingga 08:00 hari bursa berikutnya.
3. **Trader Swing (3–10 hari)**: Menggunakan tab Screener Naga dan Akumulasi Bandar (Wyckoff) beserta kalkulator trading plan berbasis ATR & modal/risiko.
4. **Admin / Pemilik Layanan**: Mengelola kode redeem (berbatas waktu & lifetime) di Firebase Console serta memperbarui sesi token Stockbit server tanpa perlu redeploy Vercel.

---

## 4. Fitur Inti & Matriks Paritas Fungsional

| Modul | Fitur Wajib (1:1 dengan Android) | Sumber Data Web |
|---|---|---|
| **Autentikasi Kode Redeem** | Login dengan kode berawalan `SCLP`, validasi Firestore (`active`, `expiresAt`, `lifetime: true`, `deviceId` 1 kode = 1 perangkat), verifikasi berkala ke server, deteksi jam mundur, logout otomatis saat dicabut/kadaluarsa. | Firebase Firestore (`your-firebase-project-id`) |
| **Bilah Sesi & Jam Bursa** | Jam WIB berdetik tiap detik, fase pasar akurat (`PRE_OPEN`, `OPENING_VOLATILE`, `PRIME_TRADE`, `MIDDAY_LULL`, `BREAK`, `SESSION_2`, `SESSION_2_LATE`, `PRE_CLOSE`, `CLOSED`), status koneksi feed (`LIVE Stockbit` vs `DELAY`). | `MarketSession` (client + server clock sync) |
| **Tab 1: Manual (Watchlist Live)** | Kelola daftar emiten pilihan user; polling orderbook 10 level (bid/offer, ARA/ARB, IEP/IEV, volume, value), analisis `OrderFlowAnalyzer`, `TechnicalAnalyzer`, `ScoringEngine`, `RankingStabilizer`, Bandar Detector, badge `● LIVE` / `● Tertunda` / `● Data penutupan`. | `/api/stockbit/orderbook`, `/api/stockbit/chartbit`, `/api/stockbit/bandar` |
| **Tab 2: Movers (Top Value & Freq)** | Daftar emiten teraktif (Top Value + Top Frequency) dengan harga, % perubahan, skor real-time, stabilisasi peringkat (`RankingStabilizer`), serta detail orderbook & teknikal saat diklik. | `/api/stockbit/movers` (fallback TradingView) + enrich Stockbit |
| **Tab 3: Top Picks & BSJP** | Menyaring kandidat terbaik untuk scalping saat jam aktif, dan beralih otomatis ke pipeline **BSJP** pada jam 15:10–15:50 WIB lengkap dengan penguncian daftar 15:50 hingga 08:00 hari bursa berikutnya (`BsjpIepPlan` + `BSJPScoringEngine`). | Pipeline `OrderBookRepository` port |
| **Tab 4: Screener (3 Sub-Mode)** | **1) Screener Naga**: 844+ emiten IDX, filter Gaya Trading (`Daytrade` / `Swing`), preset per gaya, pemilihan timeframe (`15M`, `1D 3B`, `1D 6B`), pencarian cepat di klien, analisis SMC (Order Block, BOS/CHoCH, Fibonacci 2 tarikan) untuk top 12, harga live Stockbit, kalkulator ATR (`SwingRiskPlanner`).<br>**2) ARA Hunter**: Fase otomatis (`KANDIDAT_BESOK`, `PRA_BUKA` IEP, `SESI` berjalan), peluang tutup ARA terkalibrasi backtest 60 hari, refresh tiap 20 detik, banner Market Regime IHSG.<br>**3) Akumulasi Bandar**: Deteksi markdown ≥35% + base Wyckoff + OBV/volume + broker top-5 IPOT, refresh tiap 60 detik. | `/api/screener/scan`, `/api/stockbit/*`, `/api/yahoo/*`, `/api/ipot/broker` |
| **Tab 5: Posisi (Portofolio & AI Rescue)** | Catat posisi beli (ticker, harga entry, lot, auto/custom TP & SL valid tick), pantau PnL live (Rp & %), alert TP/SL non-intrusif, tutup posisi (TP/SL/Manual) ke riwayat Track Record, dan **AI Portfolio Rescue** (konsultasi strategi via Groq / TokenHarbor). | Local persistence + `/api/ai/consult` |
| **Detail Emiten (Drawer / Split Pane)** | Grafik Candlestick interaktif (Lightweight Charts) dengan garis Entry/TP/SL/Support/Resistance/Fibonacci, tangga Orderbook 10 level visual depth bar, rincian komponen skor transparan, ringkasan Bandar Detector, dan tombol catat posisi. | Data live terpadu |
| **Pengaturan Feed & Diagnostik** | Status token Stockbit (LIVE / expired / kosong), input override token Stockbit user, toggle mode server/pribadi, uji koneksi candle BBCA (`Tes Candle`), dan konfigurasi API Key AI (opsional override). | `/api/stockbit/status`, `/api/stockbit/test` |

---

## 5. Persyaratan Non-Fungsional

1. **Akurasi Engine**: Selisih skor, harga tick (`PriceFraction`), dan rencana TP/SL terhadap engine Kotlin harus **0** untuk seluruh kasus uji paritas.
2. **Keamanan**:
   - Token Stockbit server dan API Key AI tidak pernah diekspos ke bundle browser atau Network response klien.
   - Semua panggilan eksternal melalui Vercel Route Handlers dengan validasi parameter ticker (`^[A-Z0-9]{4,5}$`) untuk mencegah SSRF.
   - Sesi kode redeem diverifikasi ke Firestore setiap load aplikasi dan saat window kembali fokus.
3. **Performa**:
   - First Contentful Paint < 1.5 detik pada koneksi 4G.
   - Daftar 60–100 emiten tetap halus (60 fps) tanpa layout shift (`CLS < 0.1`), membatasi request paralel via concurrency gate/semaphore.
4. **Aksesibilitas & UX**:
   - Kontras warna teks minimal 4.5:1 di tema gelap `#020617`.
   - Tidak mengandalkan warna saja untuk makna positif/negatif (selalu sertakan tanda `+`/`-`, ikon panah SVG, atau label teks).
   - Ukuran target klik/sentuh minimal 44×44px pada perangkat mobile.

---

## 6. Roadmap Implementasi Bertahap

- **Fase 0 — Fondasi & Dokumentasi (Saat ini)**: Design System `ui-ux-pro-max`, PRD, Arsitektur, Spesifikasi Paritas Engine, Panduan Vercel, dan scaffold Next.js 15 + Vitest di `web/`.
- **Fase 1 — Core Engine Porting & Parity Tests**: Porting 1:1 seluruh 15 engine Kotlin ke `web/src/core/engine/` + model data + 100% test paritas lulus di Vitest.
- **Fase 2 — Backend API Proxy & Auth**: Route Handlers Next.js (`/api/stockbit/*`, `/api/screener/*`, `/api/yahoo/*`, `/api/ipot/*`, `/api/ai/*`), Token Hybrid 3-lapis, dan Gerbang Login Firebase Redeem Code.
- **Fase 3 — UI/UX Terminal Baru**: Implementasi layout Desktop Terminal + Mobile App shell, seluruh 5 tab, 3 mode Screener, Orderbook Depth Visualizer, Candlestick Chart, Portfolio & AI Rescue drawer sesuai `MASTER.md`.
- **Fase 4 — Verifikasi End-to-End & Deploy Vercel**: Uji live pada jam bursa, audit responsif + aksesibilitas + performa, lalu deploy produksi ke Vercel.
