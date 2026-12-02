# Panduan Deployment & Operasional Vercel — Scalping AI Terminal

---

## 1. Prasyarat

- Node.js 20+ (disarankan v22 LTS) dan npm 10+
- Akun **Vercel** (Hobby atau Pro; disarankan wilayah fungsi **Singapore `sin1`** agar latensi ke Stockbit Jakarta & Firestore `asia-southeast2` minimal)
- Project Firebase **`your-firebase-project-id`** yang sudah aktif (sama dengan aplikasi Android)

---

## 2. Environment Variables (Lokal & Vercel)

Buat file `web/.env.local` untuk pengembangan lokal (jangan di-commit ke Git) dan tambahkan variabel yang sama di **Vercel Dashboard → Project Settings → Environment Variables**:

```env
# --- Firebase Client SDK (Public, aman untuk browser — dilindungi Security Rules) ---
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-firebase-project-id
NEXT_PUBLIC_FIREBASE_APP_ID=1:000000000000:android:0000000000000000000000
NEXT_PUBLIC_FIREBASE_API_KEY=your-firebase-api-key

# --- Server-Side Stockbit Token Fallback (Private, JANGAN pakai prefix NEXT_PUBLIC_) ---
STOCKBIT_ACCESS_TOKEN=

# --- Firebase Admin SDK (Opsional, untuk membaca app_config/stockbit_session tanpa redeploy) ---
FIREBASE_ADMIN_CLIENT_EMAIL=
FIREBASE_ADMIN_PRIVATE_KEY=

# --- Admin Secret untuk endpoint POST /api/admin/stockbit-token ---
ADMIN_SECRET=ganti-dengan-string-acak-panjang

# --- AI Rescue (Private, server-side default — user tetap bisa override bila diizinkan) ---
GROQ_API_KEY=
TOKENHARBOR_API_KEY=
```

---

## 3. Konfigurasi Wilayah Vercel (`web/vercel.json`)

Agar respons proxy ke `exodus.stockbit.com` dan `www.indopremier.com` cepat dan stabil:
- Set `"regions": ["sin1"]` (Singapore — terdekat dengan Jakarta).
- Hindari polling berlebihan dari server; pertahankan caching pendek di Route Handlers (`s-maxage` / in-memory TTL) agar tetap masuk batas kuota Vercel.

---

## 4. Firestore Security Rules (Update untuk Web)

Pastikan Rules di Firebase Console (`your-firebase-project-id` → Firestore → Rules) melindungi koleksi `app_config` dari akses browser, sekaligus tetap kompatibel penuh dengan aplikasi Android & `bulk-push.js --lifetime`:

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Kode redeem (dipakai bersama Android & Web)
    match /redeem_codes/{code} {
      allow read: if true;
      allow create: if request.resource.data.keys().hasAll(['active','note','createdAt'])
        && request.resource.data.keys().hasAny(['expiresAt','lifetime']);
      allow update: if request.resource.data.diff(resource.data).affectedKeys().hasOnly(['deviceId','activatedAt','activationCount']);
    }

    match /activations/{deviceId} {
      allow read, write: if true;
    }

    // Konfigurasi rahasia server (mis. token Stockbit server) — HANYA Firebase Admin SDK (Vercel Server)
    match /app_config/{docId} {
      allow read, write: if false;
    }
  }
}
```

---

## 5. Cara Deploy ke Vercel

### Opsi A: Via GitHub + Vercel Dashboard (Disarankan)
1. Push repository `app_scalping` ke GitHub.
2. Buka [vercel.com/new](https://vercel.com/new) → pilih repository `app_scalping`.
3. Pada **Root Directory**, klik *Edit* dan pilih **`web`**.
4. Framework Preset otomatis terdeteksi sebagai **Next.js**.
5. Masukkan Environment Variables pada Bagian 2.
6. Klik **Deploy**.

### Opsi B: Via Vercel CLI
```bash
cd "d:\WEB SAYA\trading-view\app_scalping\web"
npx vercel
# Untuk produksi:
npx vercel --prod
```

---

## 6. Operasional Harian: Refresh Token Stockbit Server

Karena `sb_social_access_token` berlaku 24 jam:
1. Login di `https://stockbit.com` melalui Chrome/Edge.
2. Ambil nilai cookie `sb_social_access_token` (DevTools → Application → Cookies → `https://api.stockbit.com`).
3. Kirim ke endpoint admin (tanpa perlu redeploy Vercel):
   ```bash
   curl -X POST https://<domain-vercel-kamu>/api/admin/stockbit-token \
     -H "Content-Type: application/json" \
     -H "x-admin-secret: <ADMIN_SECRET>" \
     -d '{"token":"eyJ..."}'
   ```
4. Verifikasi status LIVE di `GET https://<domain-vercel-kamu>/api/stockbit/status`.

---

## 7. Checklist Pra-Deploy

- [ ] `npm test` (seluruh parity test engine Vitest) lulus 100%.
- [ ] `npm run build` dan `npm run lint` lulus tanpa error TypeScript.
- [ ] `GET /api/stockbit/status` tidak pernah mengembalikan isi token mentah (hanya status boolean + waktu `exp`).
- [ ] Login dengan kode redeem aktif, kadaluarsa, dan lifetime diuji di preview deployment Vercel.
- [ ] Tampilan diuji pada desktop (1440px) dan mobile (390px) tanpa overflow horizontal.
