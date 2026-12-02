# Scalping AI Terminal (Web)

Versi web dari `app_scalping` yang dirancang untuk deployment di **Vercel** dengan **100% paritas engine & logic** dari aplikasi Android dan tampilan antarmuka baru berbasis **UI/UX Pro Max**.

## Tech Stack
- **Framework**: Next.js 15 (App Router) + React 19 + TypeScript strict
- **Styling & UI**: Tailwind CSS v4 + shadcn/ui + Lucide Icons + TradingView Lightweight Charts
- **State & Fetching**: Zustand + TanStack Query
- **Auth**: Firebase Firestore (`your-firebase-project-id` — koleksi `redeem_codes` & `activations`)
- **Testing**: Vitest (uji paritas 1:1 terhadap 15 engine Kotlin)

## Dokumentasi Proyek
- [PRD.md](./docs/PRD.md) — Spesifikasi produk, fitur, dan roadmap
- [ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Arsitektur proxy Vercel & Hybrid Token 3-lapis
- [ENGINE_PARITY_SPEC.md](./docs/ENGINE_PARITY_SPEC.md) — Peta porting 1:1 seluruh 15 engine Kotlin
- [UI_UX_SPEC.md](./docs/UI_UX_SPEC.md) — Desain antarmuka terminal baru (UI/UX Pro Max)
- [DEPLOYMENT_VERCEL.md](./docs/DEPLOYMENT_VERCEL.md) — Panduan env var, Firestore Rules, dan deploy Vercel
- [Design System MASTER.md](./design-system/scalping-ai-terminal/MASTER.md) — Token warna, tipografi, dan spasi

## Menjalankan Secara Lokal

```bash
cd web
cp .env.example .env.local
npm install
npm test
npm run dev
```

Buka `http://localhost:3000`.
