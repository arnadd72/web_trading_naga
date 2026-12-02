/** Port 1:1 dari `OrderBookSnapshot.kt` + `StockbitCandleRepository.LiveBook`. */

export interface PriceLevel {
  price: number;
  lot: number;
  frequency: number;
}

export interface OrderBookSnapshot {
  ticker: string;
  lastPrice: number;
  changePercent: number;
  /** Epoch millis. */
  timestamp: number;
  bidLevels: PriceLevel[];
  offerLevels: PriceLevel[];
  totalBidLot: number;
  totalOfferLot: number;
  /** Harga ARA (Auto Reject Atas) — 0 jika tidak diketahui. */
  araPrice: number;
  /** Harga ARB (Auto Reject Bawah) — 0 jika tidak diketahui. */
  arbPrice: number;
}

/** Satu level antrean orderbook dari REST Stockbit (`lots` = lembar / 100). */
export interface BookLevel {
  price: number;
  lots: number;
  orders: number;
}

/**
 * Potret orderbook satu emiten dari
 * `GET /company-price-feed/v2/orderbook/companies/{SYM}`.
 */
export interface LiveBook {
  ticker: string;
  last: number;
  previous: number;
  open: number;
  high: number;
  low: number;
  changePercent: number;
  /** Volume hari ini dalam LEMBAR. */
  volumeShares: number;
  /** Nilai transaksi hari ini (Rp). */
  value: number;
  /** Batas ARA sesi berjalan dari bursa (0 bila tidak terlihat). */
  ara: number;
  /** Batas ARA sesi berikutnya (terisi setelah penutupan). */
  nextAra: number;
  arb: number;
  bids: BookLevel[];
  offers: BookLevel[];
  /** Harga indikatif pra-pembukaan/pra-penutupan (0 bila tidak ada). */
  iep: number;
  iev: number;
  notations: string[];
  uma: boolean;
  foreignNet: number;
  fetchedAt: number;
}

export function liveBookVolumeLots(book: LiveBook): number {
  return Math.trunc(book.volumeShares / 100);
}

export function liveBookBidLotsAtAra(book: LiveBook): number {
  if (book.ara <= 0) return 0;
  return book.bids
    .filter((b) => b.price >= book.ara)
    .reduce((acc, b) => acc + b.lots, 0);
}

export function liveBookLockedAtAra(book: LiveBook): boolean {
  return (
    book.ara > 0 &&
    book.last >= book.ara &&
    book.offers.every((o) => o.price > book.ara)
  );
}
