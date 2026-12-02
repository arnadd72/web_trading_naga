# Spesifikasi Desain UI/UX — Scalping AI Terminal

Desain ulang total antarmuka web berbasis **UI/UX Pro Max** (`web/design-system/scalping-ai-terminal/MASTER.md`), dioptimalkan untuk kecepatan baca trader saat jam bursa aktif.

---

## 1. Arah Visual & Design Tokens

Sumber kebenaran token: `web/design-system/scalping-ai-terminal/tokens.css` dan `tokens.json`.

- **Tema**: Dark Obsidian Financial Terminal (mode gelap permanen secara default, kontras WCAG AA ≥ 4.5:1).
- **Palet Warna Semantik**:
  - Canvas Background: `#020617` (`--color-background`)
  - Surface / Panel: `#0F172A` (`--color-primary`) & `#0E1223` (`--color-card`)
  - Elevated / Hover: `#1E293B` (`--color-secondary`) & `#1A1E2F` (`--color-muted`)
  - Border / Divider: `#334155` (`--color-border`)
  - Teks Utama: `#F8FAFC` (`--color-foreground`), Teks Sekunder: `#94A3B8` (`--color-muted-foreground`)
  - Positif / Bullish / LIVE / TP: `#22C55E` (`--color-accent`)
  - Negatif / Bearish / SL / AVOID: `#EF4444` (`--color-destructive`)
  - Peringatan / WATCH / BSJP / DELAY: `#F59E0B` (`--color-warning`)
- **Tipografi**:
  - Label, navigasi, heading: **Fira Sans** (`--font-body`, `--font-heading`)
  - Harga, persentase, lot, skor, jam WIB, orderbook: **Fira Code** (`--font-mono`) dengan `font-variant-numeric: tabular-nums` wajib agar angka tidak bergeser saat berubah tiap detik.
- **Kepadatan (Density 8/10)**: Skala spasi rapat (`2px / 4px / 8px / 12px / 16px / 24px / 32px`), tanpa padding berlebihan sehingga ≥ 10 emiten langsung terlihat di layar desktop 1440×900.
- **Ikonografi**: 100% vektor SVG dari `lucide-react` (konsisten stroke 1.75px). Tidak menggunakan emoji sebagai ikon navigasi atau badge status.

---

## 2. Tata Letak Responsif (Desktop Terminal vs Mobile)

### Desktop (≥ 1024px) — Multi-Pane Trading Terminal
```text
+-----------------------------------------------------------------------------------+
| TOP BAR: [Logo] [Sesi 1: Prime Trade] [10:42:57 WIB] [● LIVE Stockbit] [Settings] |
+--------+---------------------------------------------+----------------------------+
| NAV    | MAIN WORKSPACE (Tab Aktif)                  | INSPECTOR PANEL (Sticky)   |
| RAIL   | - Filter bar / Watchlist input              | - Selected Ticker Header   |
| (64px  | - Data Table / Dense Card Grid              | - Mini Candlestick Chart   |
|  atau  |   (Ticker, Harga, %Chg, Skor, Flow,         |   (Lightweight Charts)     |
| 200px) |    Entry/TP/SL, RR, Status LIVE/DLY)        | - 10-Level Orderbook Depth |
|        | - Keyboard Nav (↑/↓ pilih, Enter buka)      | - Breakdown Skor & Bandar  |
| Manual |                                             | - Tombol Catat Posisi / AI |
| Movers |                                             |                            |
| Top/BS |                                             |                            |
| Screen |                                             |                            |
| Posisi |                                             |                            |
+--------+---------------------------------------------+----------------------------+
| ACTIVE PORTFOLIO TICKER BAR (hanya tampil bila ada posisi aktif: PnL real-time)   |
+-----------------------------------------------------------------------------------+
```

### Mobile (< 1024px) — Ergonomis 1 Tangan
- **Top Bar Ringkas**: Fase pasar + jam WIB + status `LIVE`/`DELAY` + tombol Pengaturan.
- **Konten Utama**: Kartu padat 1 kolom dengan grid level harga 2×2 (`Entry`, `Target`, `SL`, `RR`), semua angka `tabular-nums`, tanpa horizontal scroll.
- **Detail Emiten**: Slide-over Sheet dari bawah / layar penuh dengan tab internal (*Chart*, *Orderbook*, *Skor & Bandar*, *Aksi*).
- **Bottom Navigation Bar**: Maksimal 5 item (`Manual`, `Movers`, `Top Picks`, `Screener`, `Posisi`), tinggi area sentuh ≥ 48px, safe-area inset terjaga.

---

## 3. Spesifikasi Komponen Kunci (`shadcn/ui` + Custom)

1. **Session & Feed Status Pill**:
   - Menampilkan fase pasar (`MarketPhase.label`), jam berdetik WIB, dan indikator feed (`LIVE Stockbit` hijau dengan pulse halus, atau `DELAY` amber dengan tombol cepat menuju pengaturan token).
2. **Dense Ranking Table (Desktop) / Signal Card (Mobile)**:
   - Kolom: `#Rank`, `Ticker + Feed Badge`, `Harga + %Chg`, `Skor (0–100 + Progress Bar)`, `Rekomendasi`, `Order Flow (Rp + Bid%)`, `Entry / TP / SL`, `RR`, `Chip Teknikal`.
   - Perubahan harga naik/turun memicu flash latar halus (150ms, `prefers-reduced-motion` dihormati) tanpa mengubah lebar kolom.
3. **10-Level Orderbook Depth Visualizer**:
   - Tabel 6 kolom (`Freq`, `Lot`, `Bid` | `Offer`, `Lot`, `Freq`) dengan horizontal bar proporsional di belakang sel lot untuk melihat tembok bid/offer secara instan.
   - Penanda khusus bila harga menyentuh/terkunci di batas **ARA** atau **ARB** serta baris **IEP/IEV** saat pra-buka/pra-tutup.
4. **Interactive Candlestick Chart (TradingView Lightweight Charts)**:
   - Mendukung TF `1M` (raw intraday), `15M`, `1D` (3B/6B).
   - Overlay horizontal price lines untuk `Entry`, `Target (TP)`, `Stop Loss (SL)`, `VWAP`, dan zona `Fibonacci` / `Order Block` saat membuka dari Screener.
5. **Screener Hub (3 Segmented Modes)**:
   - Switcher `Screener Naga` | `ARA Hunter` | `Akumulasi Bandar`.
   - Panel filter collapsible untuk Gaya Trading (`Daytrade` / `Swing`), Preset, Timeframe, serta pencarian instan 844 emiten (`Ctrl+K` / `/`).
   - Banner **Market Regime IHSG** di bagian atas ARA Hunter & Akumulasi.
6. **Portfolio & AI Rescue Drawer**:
   - Ringkasan Equity/PnL aktif & Track Record (win rate, rata-rata R:R).
   - Modal Entry/Exit yang otomatis memvalidasi pembulatan fraksi harga (`PriceFraction`).
   - Panel **AI Rescue** dengan tampilan markdown rapi dan tombol salin rencana aksi.

---

## 4. Checklist Kualitas UI/UX Pro Max (Wajib Sebelum Rilis)

- [ ] Kontras teks ≥ 4.5:1 di seluruh permukaan (`#020617`, `#0E1223`, `#1A1E2F`).
- [ ] Seluruh harga, persentase, lot, dan skor memakai `font-mono tabular-nums`.
- [ ] Tidak ada emoji dipakai sebagai ikon UI (semua pakai `lucide-react` + `aria-hidden` pada ikon dekoratif).
- [ ] Semua tombol ikon punya `aria-label`, focus ring terlihat jelas, navigasi keyboard berfungsi di tabel & modal.
- [ ] Semua target sentuh mobile ≥ 44×44px; tidak ada overflow horizontal pada lebar 360px–1920px.
- [ ] Mematuhi `prefers-reduced-motion` pada seluruh animasi transisi dan flash harga.
- [ ] Status sumber data (`● LIVE`, `● DELAY 10-15m`, `● Data penutupan`) selalu jujur dan jelas di setiap kartu/tabel.
