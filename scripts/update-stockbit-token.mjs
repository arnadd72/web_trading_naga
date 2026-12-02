#!/usr/bin/env node
/**
 * Helper 1-perintah untuk verifikasi & update Stockbit JWT global (Cara 2):
 *   npm run token:set -- "eyJ..."
 *   npm run token:set -- "eyJ..." --url https://domain-vercel.vercel.app
 *
 * Yang dikerjakan otomatis:
 * 1. Tes live token ke exodus.stockbit.com (Orderbook BBCA) -> tolak kalau 401/gagal.
 * 2. Update `STOCKBIT_ACCESS_TOKEN=...` di `web/.env.local` (untuk lokal).
 * 3. Jika `FIREBASE_ADMIN_CLIENT_EMAIL` & `FIREBASE_ADMIN_PRIVATE_KEY` ada di `.env.local`,
 *    otomatis push ke Firestore `app_config/stockbit_session` (zero-redeploy Vercel!).
 * 4. Jika `--url` + `ADMIN_SECRET` tersedia, langsung trigger `POST /api/admin/stockbit-token`.
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const ENV_LOCAL_PATH = path.join(WEB_DIR, ".env.local");

function cleanToken(raw) {
  return String(raw || "")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

function parseEnvFile(filePath) {
  const map = new Map();
  if (!fs.existsSync(filePath)) return map;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) map.set(m[1], m[2].replace(/^["']|["']$/g, ""));
  }
  return map;
}

function upsertEnvKey(filePath, key, value) {
  const exists = fs.existsSync(filePath);
  const raw = exists ? fs.readFileSync(filePath, "utf8") : "";
  const lines = raw ? raw.split(/\r?\n/) : [];
  let updated = false;
  const out = lines.map((line) => {
    if (line.startsWith(`${key}=`)) {
      updated = true;
      return `${key}=${value}`;
    }
    return line;
  });
  if (!updated) out.push(`${key}=${value}`);
  fs.writeFileSync(filePath, out.join("\n").replace(/\n*$/, "\n"), "utf8");
}

function base64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

async function getAdminToken(email, privateKeyRaw) {
  const privateKey = privateKeyRaw.replace(/\\n/g, "\n");
  const iat = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: email,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat,
      exp: iat + 3600,
    })
  );
  const sig = crypto
    .createSign("RSA-SHA256")
    .update(`${header}.${claim}`)
    .sign(privateKey);
  const assertion = `${header}.${claim}.${base64Url(sig)}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`OAuth2 gagal HTTP ${res.status}`);
  const data = await res.json();
  return data.access_token;
}

async function main() {
  const args = process.argv.slice(2);
  let rawToken = "";
  let targetUrl = "";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--url") targetUrl = args[++i] || "";
    else if (!args[i].startsWith("--") && !rawToken) rawToken = args[i];
  }

  const token = cleanToken(rawToken);
  if (!token || token.length < 20) {
    console.error('Pemakaian: npm run token:set -- "eyJ..." [--url https://app.vercel.app]');
    process.exit(1);
  }

  console.log("1. Menguji token live ke Stockbit (orderbook BBCA)...");
  const probe = await fetch(
    "https://exodus.stockbit.com/company-price-feed/v2/orderbook/companies/BBCA",
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: "https://stockbit.com",
        Referer: "https://stockbit.com/",
        "x-platform": "web",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      },
    }
  );
  if (!probe.ok) {
    console.error(`GAGAL: Stockbit menolak token (HTTP ${probe.status}). Pastikan salin value cookie sb_social_access_token yang masih aktif.`);
    process.exit(1);
  }
  const probeJson = await probe.json();
  const lastPrice = probeJson?.data?.lastprice ?? probeJson?.data?.close ?? "-";
  console.log(`   OK LIVE! BBCA last=${lastPrice}`);

  console.log("2. Menyimpan STOCKBIT_ACCESS_TOKEN ke web/.env.local...");
  upsertEnvKey(ENV_LOCAL_PATH, "STOCKBIT_ACCESS_TOKEN", token);
  console.log("   Tersimpan (restart npm run dev agar aktif lokal).");

  const env = parseEnvFile(ENV_LOCAL_PATH);
  const projectId = env.get("NEXT_PUBLIC_FIREBASE_PROJECT_ID") || "";
  const adminEmail = env.get("FIREBASE_ADMIN_CLIENT_EMAIL") || "";
  const adminKey = env.get("FIREBASE_ADMIN_PRIVATE_KEY") || "";

  if (adminEmail && adminKey) {
    if (!projectId) {
      throw new Error("NEXT_PUBLIC_FIREBASE_PROJECT_ID wajib diisi di web/.env.local.");
    }
    console.log(`3. Push ke Firestore ${projectId}/app_config/stockbit_session via Admin Service Account...`);
    const accessToken = await getAdminToken(adminEmail, adminKey);
    const fsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/app_config/stockbit_session`;
    const fsRes = await fetch(fsUrl, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        fields: {
          accessToken: { stringValue: token },
          updatedAt: { integerValue: String(Date.now()) },
        },
      }),
    });
    if (fsRes.ok) {
      console.log("   OK! Firestore app_config/stockbit_session diperbarui (Vercel otomatis baca dalam <=60 dtk).");
    } else {
      console.warn(`   Firestore PATCH gagal HTTP ${fsRes.status}: ${await fsRes.text()}`);
    }
  } else {
    console.log("3. Skip Firestore push (FIREBASE_ADMIN_CLIENT_EMAIL / PRIVATE_KEY belum diisi di web/.env.local).");
  }

  const adminSecret = env.get("ADMIN_SECRET") || "";
  if (targetUrl && adminSecret) {
    console.log(`4. Notifikasi endpoint ${targetUrl}/api/admin/stockbit-token...`);
    const r = await fetch(`${targetUrl.replace(/\/+$/, "")}/api/admin/stockbit-token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-admin-secret": adminSecret,
      },
      body: JSON.stringify({ token }),
    });
    console.log(`   HTTP ${r.status}: ${await r.text()}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
