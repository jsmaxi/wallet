// The prices of the listed tokens, for a screen that shows what balances are worth. Read when the
// screen opens, when the person comes back to the page, and every few minutes while the page is in
// view. The price feed itself moves every five minutes, so asking more often would gain nothing.
import { useEffect, useSyncExternalStore } from 'react';
import type { PricesState } from '@jayx/core';
import { prices } from './wallet';

const NO_PRICES: PricesState = { rates: {}, currencies: {}, pricedAt: null, reading: false };
const LOOK_AGAIN_MS = 5 * 60_000;

const subscribe = (listener: () => void) => (prices ? prices.subscribe(listener) : () => {});
const read = () => (prices ? prices.getState() : NO_PRICES);

/** The prices as last read. Empty when there are none: a missing price is never an error. */
export function usePrices(): PricesState {
  useEffect(() => {
    if (!prices) return undefined;
    const store = prices;
    const doc = (globalThis as any).document;
    const look = () => { if (!doc || doc.visibilityState !== 'hidden') void store.refresh(); };
    look();
    const timer = setInterval(look, LOOK_AGAIN_MS);
    doc?.addEventListener?.('visibilitychange', look);
    return () => {
      clearInterval(timer);
      doc?.removeEventListener?.('visibilitychange', look);
    };
  }, []);
  return useSyncExternalStore(subscribe, read, read);
}
