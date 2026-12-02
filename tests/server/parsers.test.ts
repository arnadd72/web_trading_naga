import { describe, expect, it } from "vitest";
import { LoginFormat } from "@/core/auth/login-models";
import { normalizeChatEndpoint } from "@/lib/server/ai-client";
import { sanitizeTicker, sanitizeTickerList } from "@/lib/server/cache";
import { parseIpotAbbrev, parseIpotHtml } from "@/lib/server/ipot-client";
import {
  signSessionToken,
  timingSafeEqualStr,
  verifySessionToken,
} from "@/lib/server/session";
import {
  STOCKBIT_MOVER_QUERY_MAP,
  computeDailyTechnicalSummary,
  liveBookToSnapshot,
  parseBandarDetectorJson,
  parseLiveBook,
  parseRunningTradeJson,
  parseTradeBookTotalsJson,
} from "@/lib/server/stockbit-client";
import type { Candle } from "@/core/models/technical";

describe("Server Security & Parsers Parity", () => {
  it("sanitizes ticker and blocks SSRF/path traversal", () => {
    expect(sanitizeTicker(" bbca.jk ")).toBe("BBCA");
    expect(sanitizeTicker("GOTO")).toBe("GOTO");
    expect(sanitizeTicker("../etc/passwd")).toBeNull();
    expect(sanitizeTicker("BBCA?foo=bar")).toBeNull();
    expect(sanitizeTickerList("bbca,BBRI,../bad,bbca,TLKM")).toEqual([
      "BBCA",
      "BBRI",
      "TLKM",
    ]);
  });

  it("parses Stockbit orderbook/v2 JSON to LiveBook and OrderBookSnapshot", () => {
    const raw = {
      data: {
        lastprice: "10,000",
        previous: "9,800",
        open: "9,850",
        high: "10,100",
        low: "9,800",
        percentage_change: 2.04,
        volume: "12,500,000",
        value: "125,000,000,000",
        ara: { value: "11,750", visible: true },
        arb: { value: "8,350", visible: true },
        iepiev: { iep: "10,025", iev: "50000" },
        bid: [{ price: "9,975", volume: "500,000", que_num: "120" }],
        offer: [{ price: "10,000", volume: "300,000", que_num: "80" }],
      },
    };
    const book = parseLiveBook("BBCA", raw)!;
    expect(book.last).toBe(10000);
    expect(book.ara).toBe(11750);
    expect(book.iep).toBe(10025);
    expect(book.bids[0].lots).toBe(5000); // shares / 100

    const snap = liveBookToSnapshot(book);
    expect(snap.totalBidLot).toBe(5000);
    expect(snap.totalOfferLot).toBe(3000);
  });

  it("parses Stockbit marketdetectors and detects Pure Bandar Accumulation", () => {
    const raw = {
      data: {
        bandar_detector: {
          avg: { accdist: "Big Acc", amount: 5_000_000_000, vol: 50000 },
          top1: { accdist: "Big Acc", percent: 25.4 },
        },
        broker_summary: {
          brokers_buy: [
            { netbs_broker_code: "BK", bval: 3_000_000_000, blot: 30000, netbs_buy_avg_price: 1000 },
            { netbs_broker_code: "AK", bval: 2_000_000_000, blot: 20000, netbs_buy_avg_price: 1005 },
          ],
          brokers_sell: [
            { netbs_broker_code: "YP", sval: 2_500_000_000, slot: 25000, netbs_sell_avg_price: 1002 },
            { netbs_broker_code: "PD", sval: 1_500_000_000, slot: 15000, netbs_sell_avg_price: 1001 },
          ],
        },
      },
    };
    const stat = parseBandarDetectorJson("BBCA", raw)!;
    expect(stat.accdistStatus).toBe("Big Acc");
    expect(stat.bandarProfile).toBe("PURE_ACCUMULATION");
    expect(stat.averagePrice).toBeCloseTo(1000, 0);
  });

  it("parses IPOT broker summary HTML abbreviations and bandar signal thresholds", () => {
    expect(parseIpotAbbrev("1.6 M")).toBe(1_600_000);
    expect(parseIpotAbbrev("2.5 B")).toBe(2_500_000_000);
    const html = `
      <table>
        <tr>
          <td class="text-foreign">BK</td><td>10 K</td><td>10 B</td><td>1000</td><td></td>
          <td>YP</td><td>2 K</td><td>2 B</td><td>1000</td>
        </tr>
      </table>
      <div>T. Val : 40 B | F. NVal : 8 B</div>
    `;
    const reading = parseIpotHtml("BBCA", 30, html)!;
    expect(reading.signal).toBe("BIG_ACC"); // (10B - 2B)/40B = +20% >= 15%
    expect(reading.foreignNetValue).toBe(8_000_000_000);
  });

  it("normalizes allowlisted AI endpoints and blocks SSRF / non-HTTPS hosts", () => {
    expect(normalizeChatEndpoint("https://tokenharbor.ai/v1")).toBe(
      "https://tokenharbor.ai/v1/chat/completions"
    );
    expect(normalizeChatEndpoint("https://api.groq.com/openai/v1/")).toBe(
      "https://api.groq.com/openai/v1/chat/completions"
    );
    expect(() => normalizeChatEndpoint("http://169.254.169.254/latest")).toThrow();
    expect(() => normalizeChatEndpoint("https://attacker.example/v1")).toThrow();
    expect(() =>
      normalizeChatEndpoint("https://user:pass@tokenharbor.ai/v1")
    ).toThrow();
  });

  it("signs, verifies, and rejects tampered or expired server session tokens", () => {
    const now = Date.now();
    const token = signSessionToken({
      code: "SCLPTEST0001",
      deviceId: "web-dev-1",
      expiresAtMillis: LoginFormat.LIFETIME_MILLIS,
      multiDevice: true,
      issuedAt: now,
    });
    const verified = verifySessionToken(token, now);
    expect(verified?.code).toBe("SCLPTEST0001");
    expect(verifySessionToken(`${token}tamper`, now)).toBeNull();

    const expired = signSessionToken({
      code: "SCLPEXPIRED1",
      deviceId: "web-dev-1",
      expiresAtMillis: now - 1000,
      multiDevice: false,
      issuedAt: now - 5000,
    });
    expect(verifySessionToken(expired, now)).toBeNull();
    expect(timingSafeEqualStr("secret123", "secret123")).toBe(true);
    expect(timingSafeEqualStr("secret123", "secret124")).toBe(false);
  });

  it("parses Running Trade prints into HAKA vs HAKI tape summary", () => {
    const raw = {
      data: {
        running_trade: [
          { time: "10:01:02", price: "10,000", lot: "500", action: "BUY" },
          { time: "10:01:05", price: "10,000", lot: "300", action: "BUY" },
          { time: "10:01:09", price: "9,975", lot: "200", action: "SELL" },
        ],
      },
    };
    const tape = parseRunningTradeJson("BBCA", raw)!;
    expect(tape.totalHakaLot).toBe(800);
    expect(tape.totalHakiLot).toBe(200);
    expect(tape.hakaFrequency).toBe(2);
    expect(tape.hakiFrequency).toBe(1);
    expect(tape.hakaRatioPct).toBe(80);
    expect(tape.prints).toHaveLength(3);
  });

  it("maps Stockbit mover types and computes DailyTechnicalSummary from Chartbit daily candles", () => {
    expect(STOCKBIT_MOVER_QUERY_MAP.TOP_FREQUENCY).toBe("MOVER_TYPE_TOP_FREQUENCY");
    expect(STOCKBIT_MOVER_QUERY_MAP.TOP_VALUE).toBe("MOVER_TYPE_TOP_VALUE");
    expect(STOCKBIT_MOVER_QUERY_MAP.TOP_GAINER).toBe("MOVER_TYPE_TOP_GAINER");
    expect(STOCKBIT_MOVER_QUERY_MAP.TOP_LOSER).toBe("MOVER_TYPE_TOP_LOSER");
    expect(STOCKBIT_MOVER_QUERY_MAP.TOP_VOLUME).toBe("MOVER_TYPE_TOP_VOLUME");

    // 25 uptrending daily candles with volume spike on last bar (3x previous avg)
    const candles: Candle[] = Array.from({ length: 25 }, (_, i) => {
      const close = 100 + i * 5;
      return {
        timestamp: 1_790_000_000 + i * 86400,
        open: close - 2,
        high: close + 3,
        low: close - 4,
        close,
        volume: i === 24 ? 3_000_000 : 1_000_000,
      };
    });
    const summary = computeDailyTechnicalSummary(candles)!;
    expect(summary.lastClose).toBe(220);
    expect(summary.lastVolume).toBe(3_000_000);
    // last 5 volumes: [1M, 1M, 1M, 1M, 3M] -> avg = 1,400,000
    expect(summary.volumeAvg5d).toBe(1_400_000);
    expect(summary.sma5).toBeGreaterThan(summary.sma9);
    expect(summary.sma9).toBeGreaterThan(summary.sma20);
    expect(summary.maAlignment).toContain("PERFECT BULLISH STACK");
    expect(summary.rsi14).toBe(100);
  });

  it("parses Stockbit trade-book book_total into HAKA vs HAKI rupiah and lot totals", () => {
    const raw = {
      data: {
        book_total: {
          buy_value_raw: 12616114600,
          sell_value_raw: 12034167800,
          buy_lot: "500,687",
          sell_lot: "480,621",
          buy_frequency: "9,180",
          sell_frequency: "6,895",
        },
      },
    };
    const tb = parseTradeBookTotalsJson(raw)!;
    expect(tb.buyValueRaw).toBe(12616114600);
    expect(tb.sellValueRaw).toBe(12034167800);
    expect(tb.buyLot).toBe(500687);
    expect(tb.sellLot).toBe(480621);
    expect(tb.buyFrequency).toBe(9180);
    expect(tb.sellFrequency).toBe(6895);
  });
});
