# Spesifikasi Paritas Engine 1:1 (Kotlin → TypeScript)

Dokumen ini menjadi kontrak wajib saat memindahkan logika inti dari Android (`app/src/main/java/com/scalping/assistant/`) ke Web (`web/src/core/`).

> **Aturan Mutlak**: Tidak ada satu pun konstanta, bobot skor, ambang batas, pembulatan fraksi harga, atau urutan kondisi yang boleh diubah selama proses konversi.

---

## 1. Inventaris Modul Core yang Di-Port

### A. Data Models (`app/src/main/java/com/scalping/assistant/data/models/` → `web/src/core/models/`)

| File Kotlin | File TypeScript | Isi Utama |
|---|---|---|
| `OrderBookSnapshot.kt` | `orderbook.ts` | `PriceLevel`, `OrderBookSnapshot` |
| `StockAnalysis.kt` | `analysis.ts` | `Recommendation`, `OrderFlowResult`, `TapeReadingStat`, `BandarDetectorStat`, `StockAnalysis` |
| `TechnicalData.kt` | `technical.ts` | `Candle`, `TechnicalResult` |

### B. 15 Engine Inti (`app/src/main/java/com/scalping/assistant/engine/` → `web/src/core/engine/`)

| # | File Kotlin | Baris | File TypeScript | Tanggung Jawab Inti (Wajib Identik) |
|---|---|---:|---|---|
| 1 | `PriceFraction.kt` | 51 | `price-fraction.ts` | Fraksi harga BEI (`<200: 1`, `<500: 2`, `<2000: 5`, `<5000: 10`, `>=5000: 25`), `roundToValidTick`, `roundUpToValidTick`, `roundDownToValidTick`, `getNextTickUp/Down`. |
| 2 | `MarketSession.kt` | 104 | `market-session.ts` | Fase bursa WIB (Senin–Jumat, jeda Jumat berbeda), `BsjpStage`, `getCurrentSession()`, batas kunci BSJP 08:00 WIB melewati akhir pekan. |
| 3 | `MarketRegime.kt` | 77 | `market-regime.ts` | Evaluasi kondisi IHSG (normal / waspada / tertekan), jarak dari puncak 52 minggu, saran untuk ARA Hunter & Akumulasi. |
| 4 | `TradingStyle.kt` | 77 | `trading-style.ts` | Gaya `DAYTRADE` & `SWING` beserta bobot (`wVolume`, `wBandar`, `wMa`, `wFib`) dan `defaultTimeframe`. |
| 5 | `SwingRiskPlan.kt` | 91 | `swing-risk-plan.ts` | Rencana entry/SL/TP1/TP2 berbasis ATR, `HIST_TP1_PCT = 48`, `HIST_TP2_PCT = 30`, `FEE_ROUND_TRIP_PCT = 0.4`, sizing lot dari modal & % risiko. |
| 6 | `BsjpIepPlan.kt` | 107 | `bsjp-iep-plan.ts` | Penyesuaian entry/TP/SL BSJP mengikuti harga IEP (15:50–15:59) dan harga closing resmi (`NOTE_IEP`, `NOTE_CLOSING`, `isClosingApplied`). |
| 7 | `RankingStabilizer.kt` | 208 | `ranking-stabilizer.ts` | Smoothing skor tampil (time constant 25 dtk; 5 dtk untuk lonjakan ≥10 poin), jeda tata-ulang 8 dtk (override bila geser ≥8 poin), tie-breaker peringkat lama. |
| 8 | `AccumulationEngine.kt` | 277 | `accumulation-engine.ts` | Deteksi pola akumulasi pasca-markdown Wyckoff (turun dalam + base sideways 20 hari + OBV naik + rasio volume naik/turun + info broker IPOT). |
| 9 | `BSJPScoringEngine.kt` | 349 | `bsjp-scoring-engine.ts` | Penilaian kandidat Beli Sore Jual Pagi (closing kuat, volume relatif, VWAP, bandar, MA alignment) + `toStockAnalysis`. |
| 10 | `TechnicalAnalyzer.kt` | 373 | `technical-analyzer.ts` | EMA 9/21, MA5/20/50, RSI, MACD, Supertrend, Bollinger Bands, VWAP reset harian, ATR, opening range 30m, `withPrice()`. |
| 11 | `ScreenerScoringEngine.kt` | 446 | `screener-scoring-engine.ts` | Skor kandidat Screener Naga per komponen (`ScoreComponent`), ambang `OVERHEATED_SCORE = 80`, integrasi SMC + Fibonacci + gaya trading. |
| 12 | `AraHunterEngine.kt` | 461 | `ara-hunter-engine.ts` | Perhitungan harga batas ARA BEI (`araPrice`), fase `AraPhase`, probabilitas tutup ARA terkalibrasi backtest 60 hari bar 15m, antrean lot di harga ARA, `candleVolumeUnit`. |
| 13 | `OrderFlowAnalyzer.kt` | 666 | `order-flow-analyzer.ts` | Inferensi aliran beli/jual agresif per level harga dalam Rupiah (bukti kuat & lemah), imbalance 5-level & level-1, spread tick, microprice, tembok bid/offer, iceberg, spoof dua sisi, filter lintas hari (`sessionHistory`). |
| 14 | `SmartMoneyAnalyzer.kt` | 731 | `smart-money-analyzer.ts` | `findSwings`, `analyzeStructure` (HH/HL/LH/LL, BOS, CHoCH), `findOrderBlocks`, `findZigZagPivots`, `computeFibonacci` (dua tarikan premier & sekunder). |
| 15 | `ScoringEngine.kt` | 839 | `scoring-engine.ts` | Mesin skor utama scalping (0–100) menggabungkan orderflow, tape reading (lantai sampel 150 lot), teknikal intraday (`isProvisional` dibatasi skor 55), bandar detector, fase pasar, serta kalkulasi Entry/TP/SL & rekomendasi. |

### C. Auth & Pipeline Pendukung

| File Kotlin | File TypeScript | Catatan Porting |
|---|---|---|
| `LoginConfig.kt`, `LoginModels.kt` | `web/src/core/auth/login-models.ts` | Prefix `SCLP`, `LIFETIME_MILLIS = 253402300799000`, `isLifetime()`, `formatExpiry()`, `daysUntil()`, `normalizeCode()`, `isWellFormed()`. |
| `LoginRepository.kt` | `web/src/lib/auth-repository.ts` | Resolusi `lifetime: true` / `expiresAt` kosong / number / timestamp, binding `deviceId`, anti clock rollback 2 menit. |
| `OrderBookRepository.kt` (logika non-Android) | `web/src/core/pipeline/market-pipeline.ts` | Manajemen snapshot 40 terakhir per emiten, merge movers/manual (umur orderbook maks 90 dtk), kunci BSJP 15:50 hingga 08:00, sinkronisasi portofolio aktif. |

---

## 2. Perbedaan Teknis Kotlin vs JavaScript yang Harus Dijaga

Agar hasil numerik 100% identik, konversi wajib memperhatikan jebakan berikut:
1. **Pembagian Integer (`Int / Int` di Kotlin)**: Di TypeScript semua angka adalah `number` (IEEE 754 float64). Setiap operasi pembagian integer di Kotlin **wajib** memakai `Math.trunc(a / b)` (bukan `a / b` dan hati-hati `Math.floor` untuk bilangan negatif).
2. **Pembulatan (`roundToInt()` di Kotlin)**: `Math.round()` di JS identik untuk bilangan positif, namun untuk negatif `-0.5` perlu hati-hati bila ada; gunakan helper `roundHalfUp` jika diperlukan.
3. **Zona Waktu WIB (`Asia/Jakarta`, UTC+7)**: Browser pengguna bisa berada di zona waktu mana saja (WITA, WIT, atau server Vercel di UTC). Seluruh fungsi waktu (`MarketSession`, `AraHunterEngine`, `OrderFlowAnalyzer.sessionHistory`, `BsjpIepPlan`) **wajib** menghitung jam/menit/hari secara eksplisit di `Asia/Jakarta` (`UTC+7`, tanpa bergantung pada `new Date().getHours()` lokal).
4. **Epoch Detik vs Milidetik**: `Candle.timestamp` menggunakan **unix seconds** (detik), sedangkan `OrderBookSnapshot.timestamp` & `expiresAt` menggunakan **epoch millis** — pertahankan konvensi yang sama persis.

---

## 3. Rencana Verifikasi Paritas Otomatis (Vitest)

Seluruh unit test Android yang sudah ada wajib di-port ke `web/tests/engine/` dan dijalankan di CI/build:

| Suite Test Android | Jumlah Test | Target Suite Vitest |
|---|---:|---|
| `BsjpIepPlanTest.kt` | 13 | `tests/engine/bsjp-iep-plan.test.ts` |
| `SpecialPresetEngineTest.kt` | 11 | `tests/engine/special-preset-engine.test.ts` |
| `SwingRiskPlanTest.kt` | 5 | `tests/engine/swing-risk-plan.test.ts` |
| *Tambahan Wajib Web* | ≥ 20 | `tests/engine/price-fraction.test.ts`, `tests/engine/market-session.test.ts`, `tests/engine/order-flow-and-scoring.test.ts`, `tests/auth/login-format.test.ts` |

Kriteria lolos Fase 1: **100% test lulus (`vitest run`) tanpa toleransi deviasi pada nilai skor bulat, fraksi harga, dan status rekomendasi.**
