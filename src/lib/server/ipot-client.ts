import type {
  BandarReading,
  BandarSignal,
  BrokerFlow,
} from "@/core/models/analysis";
import { TtlCache } from "@/lib/server/cache";

/** Port 1:1 dari `app/src/main/java/com/scalping/assistant/data/repository/IpotBrokerRepository.kt`. */

const ipotCache = new TtlCache<BandarReading | null>(300);
const CACHE_MS = 10 * 60_000;

function fmtUsDateWib(epochMs: number): string {
  const shifted = new Date(epochMs + 7 * 3600 * 1000);
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  const yyyy = shifted.getUTCFullYear();
  return `${mm}/${dd}/${yyyy}`;
}

export function parseIpotAbbrev(raw: string): number {
  const s = raw.replaceAll("&nbsp;", " ").trim().replaceAll(",", "");
  if (!s) return 0;
  const m = /^(-?[0-9.]+)\s*([KMBT]?)$/i.exec(s);
  if (!m) return 0;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return 0;
  const mult =
    m[2].toUpperCase() === "K"
      ? 1e3
      : m[2].toUpperCase() === "M"
        ? 1e6
        : m[2].toUpperCase() === "B"
          ? 1e9
          : m[2].toUpperCase() === "T"
            ? 1e12
            : 1;
  return n * mult;
}

export function parseIpotHtml(
  code: string,
  days: number,
  html: string
): BandarReading | null {
  if (/invalid stock code/i.test(html)) return null;
  const rowRe = /<tr>([\s\S]*?)<\/tr>/gi;
  const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  const tagRe = /<[^>]+>/g;

  const buyers: BrokerFlow[] = [];
  const sellers: BrokerFlow[] = [];

  for (const rowMatch of html.matchAll(rowRe)) {
    const cells = Array.from(rowMatch[1].matchAll(tdRe), (m) => m[1]);
    if (cells.length < 9) continue;
    const txt = (i: number) => cells[i].replace(tagRe, "").trim();
    const isForeign = (i: number) => cells[i].includes("text-foreign");

    const bCode = txt(0);
    if (bCode) {
      buyers.push({
        code: bCode,
        lots: parseIpotAbbrev(txt(1)),
        value: parseIpotAbbrev(txt(2)),
        avg: parseIpotAbbrev(txt(3)),
        foreign: isForeign(0),
      });
    }
    const sCode = txt(5);
    if (sCode) {
      sellers.push({
        code: sCode,
        lots: parseIpotAbbrev(txt(6)),
        value: parseIpotAbbrev(txt(7)),
        avg: parseIpotAbbrev(txt(8)),
        foreign: isForeign(5),
      });
    }
  }

  const plain = html.replace(tagRe, " ");
  const footer = (labelRegex: string): number => {
    const re = new RegExp(
      `${labelRegex}\\s*:\\s*(-?[0-9.,]+\\s*[KMBT]?)`,
      "i"
    );
    const m = re.exec(plain);
    return m ? parseIpotAbbrev(m[1]) : 0;
  };

  const totalValue = footer("T\\. ?Val");
  if (buyers.length === 0 || totalValue <= 0) return null;

  const b5 = buyers.slice(0, 5);
  const s5 = sellers.slice(0, 5);
  const net =
    b5.reduce((a, b) => a + b.value, 0) - s5.reduce((a, b) => a + b.value, 0);
  const pct = (net / totalValue) * 100.0;

  const signal: BandarSignal =
    pct >= 15.0
      ? "BIG_ACC"
      : pct >= 5.0
        ? "ACC"
        : pct <= -15.0
          ? "BIG_DIST"
          : pct <= -5.0
            ? "DIST"
            : "NEUTRAL";

  const bVal = b5.reduce((a, b) => a + b.value, 0);
  const buyAvg =
    bVal > 0 ? b5.reduce((a, b) => a + b.avg * b.value, 0) / bVal : 0;

  return {
    ticker: code,
    days,
    top5NetPct: pct,
    signal,
    top5BuyAvg: buyAvg,
    foreignNetValue: footer("F\\. ?NVal"),
    totalValue,
    topBuyers: buyers,
    topSellers: sellers,
  };
}

export async function fetchIpotBrokerReading(
  ticker: string,
  days = 30
): Promise<BandarReading | null> {
  const code = ticker.trim().toUpperCase().replace(/\.JK$/i, "");
  const key = `${code}|${days}`;

  return ipotCache.getOrLoad(
    key,
    CACHE_MS,
    async () => {
      const now = Date.now();
      const end = fmtUsDateWib(now);
      const start = fmtUsDateWib(now - days * 86_400_000);
      const url = `https://www.indopremier.com/module/saham/include/data-brokersummary.php?code=${encodeURIComponent(code)}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&fd=all&board=RG`;

      let pause = 250;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          const res = await fetch(url, {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36",
            },
            cache: "no-store",
            signal: AbortSignal.timeout(7000),
          });
          if (res.ok) {
            const html = await res.text();
            return parseIpotHtml(code, days, html);
          }
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, pause));
        pause *= 2;
      }
      return null;
    },
    { shouldCache: (v) => v !== null }
  );
}
