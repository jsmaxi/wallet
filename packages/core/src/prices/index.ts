// What the balances are worth, counted in one token (the quote). Prices are read from a public
// price feed and are only ever shown: nothing in the wallet decides anything by them. Without a
// price there is simply no worth to show, and everything else works as before.
import type { TokenInfo } from '../network/index.ts';

/** One answer of the price feed: the price of one whole token, in the feed's own unit and precision. */
export type PriceReading = {
  price: bigint;
  /** When the feed recorded it, in seconds since 1970. */
  timestamp: number;
};

export type PricePort = {
  /** The latest price the feed holds under this name. Null when it holds none. */
  last(ticker: string): Promise<PriceReading | null>;
};

/** How many quote tokens one whole token is worth: `num / den`, kept exact. */
export type Rate = { num: bigint; den: bigint };

export type PricesState = {
  /** Rates by token contract. A token without an entry has no price right now. */
  rates: { [contract: string]: Rate };
  /** When the feed recorded the oldest price in use (milliseconds). Null while there are no rates. */
  pricedAt: number | null;
  reading: boolean;
};

export type Prices = {
  getState(): PricesState;
  subscribe(listener: () => void): () => void;
  /**
   * Reads the prices again if the last read is old enough, and drops prices that have grown too old.
   * Never throws and never reports a failure: a feed that cannot be reached means no prices.
   */
  refresh(): Promise<void>;
  dispose(): void;
};

export type PricesOptions = {
  port: PricePort;
  tokens: TokenInfo[];
  /** The feed's name for the token that worth is counted in. */
  quote: string;
  now?: () => number;
  /** A read newer than this is not repeated. The feed itself moves every few minutes. */
  freshForMs?: number;
  /** After a failed read, how long to wait before the next try. */
  retryAfterMs?: number;
  /** A price the feed recorded longer ago than this is not shown. */
  staleAfterMs?: number;
};

/** Decimals of every worth and price this module gives. */
export const WORTH_DECIMALS = 7;

const NO_PRICES: PricesState = { rates: {}, pricedAt: null, reading: false };
/** A feed's clock may run a little ahead of this device's. More than this, and the answer is not believed. */
const AHEAD_ALLOWED_MS = 10 * 60_000;

export function createPrices(options: PricesOptions): Prices {
  const { port, quote } = options;
  const priced = options.tokens.filter((token) => typeof token.priceTicker === 'string' && token.priceTicker !== '');
  const now = options.now ?? (() => Date.now());
  const freshForMs = options.freshForMs ?? 5 * 60_000;
  const retryAfterMs = options.retryAfterMs ?? 60_000;
  const staleAfterMs = options.staleAfterMs ?? 60 * 60_000;

  let state: PricesState = NO_PRICES;
  const listeners = new Set<() => void>();
  let disposed = false;
  let running: Promise<void> | null = null;
  let lastTry: number | null = null;
  let lastFailed = false;

  function set(next: PricesState): void {
    if (disposed) return;
    state = next;
    for (const listener of [...listeners]) listener();
  }

  /** A reading that can be used: a positive price, recorded neither too long ago nor in the future. */
  function usable(reading: PriceReading | null): reading is PriceReading {
    if (reading === null || typeof reading !== 'object') return false;
    if (typeof reading.price !== 'bigint' || reading.price <= 0n) return false;
    if (typeof reading.timestamp !== 'number' || !Number.isFinite(reading.timestamp)) return false;
    const at = reading.timestamp * 1000;
    return now() - at <= staleAfterMs && at - now() <= AHEAD_ALLOWED_MS;
  }

  function dropOld(): void {
    if (state.pricedAt !== null && now() - state.pricedAt > staleAfterMs) set({ ...NO_PRICES, reading: state.reading });
  }

  async function read(): Promise<void> {
    set({ ...state, reading: true });
    try {
      const tickers = [...new Set([quote, ...priced.map((token) => token.priceTicker as string)])];
      const answers = await Promise.all(tickers.map((ticker) => port.last(ticker).catch(() => null)));
      const readings = new Map<string, PriceReading>();
      tickers.forEach((ticker, i) => { const answer = answers[i] ?? null; if (usable(answer)) readings.set(ticker, answer); });

      // Everything is counted in the quote, so without its price there is nothing to count with.
      const base = readings.get(quote);
      if (!base) throw new Error('no price for the quote');
      const rates: { [contract: string]: Rate } = {};
      let oldest = base.timestamp;
      for (const token of priced) {
        const reading = readings.get(token.priceTicker as string);
        if (!reading) continue;
        rates[token.contract] = { num: reading.price, den: base.price };
        if (reading.timestamp < oldest) oldest = reading.timestamp;
      }
      lastFailed = false;
      set({ rates, pricedAt: oldest * 1000, reading: false });
    } catch {
      // Prices read earlier stay until they are too old. Nothing is reported.
      lastFailed = true;
      set({ ...state, reading: false });
      dropOld();
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh() {
      if (disposed) return Promise.resolve();
      if (running) return running;
      dropOld();
      const wait = lastFailed ? retryAfterMs : freshForMs;
      if (priced.length === 0 || (lastTry !== null && now() - lastTry < wait)) return Promise.resolve();
      lastTry = now();
      const current: Promise<void> = read().finally(() => { if (running === current) running = null; });
      running = current;
      return current;
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}

/**
 * The same rates counted in another token: the one at `contract`, which must have a rate itself.
 * Without that rate there is nothing to count with, and the answer is empty: no worth is shown.
 * Exact: only whole numbers are multiplied.
 */
export function ratesIn(rates: { [contract: string]: Rate }, contract: string): { [contract: string]: Rate } {
  const unit = Object.prototype.hasOwnProperty.call(rates, contract) ? rates[contract] : undefined;
  if (!unit || unit.num <= 0n || unit.den <= 0n) return {};
  const counted: { [contract: string]: Rate } = {};
  for (const key of Object.keys(rates)) {
    const rate = rates[key];
    if (!rate || rate.num <= 0n || rate.den <= 0n) continue;
    counted[key] = { num: rate.num * unit.den, den: rate.den * unit.num };
  }
  return counted;
}

/** The price of one whole token, in the quote's smallest parts. Cut off, never rounded up. */
export function priceUnits(rate: Rate): bigint {
  if (rate.den <= 0n || rate.num <= 0n) return 0n;
  return (rate.num * 10n ** BigInt(WORTH_DECIMALS)) / rate.den;
}

/** What an amount is worth, in the quote's smallest parts. Cut off, so it never reads larger than it is. */
export function worthUnits(units: bigint, decimals: number, rate: Rate): bigint {
  if (units <= 0n || rate.den <= 0n || rate.num <= 0n) return 0n;
  return (units * rate.num * 10n ** BigInt(WORTH_DECIMALS)) / (rate.den * 10n ** BigInt(decimals));
}

export type WorthLine = {
  token: TokenInfo;
  /** Price of one whole token. Null when the token has no price. */
  price: bigint | null;
  /** Worth of the amount held. Null when the token has no price. */
  worth: bigint | null;
};

export type Worth = {
  lines: WorthLine[];
  /** The sum of every line that has a worth. Null when no token has a price. */
  total: bigint | null;
  /** Symbols of tokens that are held but are not part of the total, because they have no price. */
  leftOut: string[];
};

/** The worth of each balance and of all of them together. */
export function sumWorth(items: { token: TokenInfo; units: bigint }[], rates: { [contract: string]: Rate }): Worth {
  let total: bigint | null = null;
  const leftOut: string[] = [];
  const lines = items.map(({ token, units }): WorthLine => {
    const rate = Object.prototype.hasOwnProperty.call(rates, token.contract) ? rates[token.contract] : undefined;
    if (!rate) {
      if (units > 0n) leftOut.push(token.symbol);
      return { token, price: null, worth: null };
    }
    const worth = worthUnits(units, token.decimals, rate);
    total = (total ?? 0n) + worth;
    return { token, price: priceUnits(rate), worth };
  });
  return { lines, total, leftOut };
}

/**
 * The order a list of balances is shown in: what the wallet holds comes before what it does not.
 *
 * First the tokens that are held and have a price, the largest worth on top. Then the tokens that
 * are held and have no price. Last the tokens with nothing in them. Within a group, and between
 * two equal worths, the given order stays. The list that was handed in is not changed.
 */
export function orderHoldings<Item extends { token: TokenInfo; units: bigint }>(items: readonly Item[], rates: { [contract: string]: Rate }): Item[] {
  const placed = items.map((item, index) => {
    const rate = Object.prototype.hasOwnProperty.call(rates, item.token.contract) ? rates[item.token.contract] : undefined;
    const held = item.units > 0n;
    const group = !held ? 2 : rate ? 0 : 1;
    return { item, index, group, worth: held && rate ? worthUnits(item.units, item.token.decimals, rate) : 0n };
  });
  placed.sort((a, b) => {
    if (a.group !== b.group) return a.group - b.group;
    if (a.worth !== b.worth) return a.worth > b.worth ? -1 : 1;
    return a.index - b.index;
  });
  return placed.map((entry) => entry.item);
}
