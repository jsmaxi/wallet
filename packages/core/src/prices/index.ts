// What the balances are worth, counted in the money the price feed counts in (US dollars), or in
// another currency whose price in that money a second feed gives. Prices are read from public price
// feeds and are only ever shown: nothing in the wallet decides anything by them. Without a price
// there is simply no worth to show, and everything else works as before.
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

/** How much of the feed's money one whole token (or one of another currency) is worth: `num / den`, kept exact. */
export type Rate = { num: bigint; den: bigint };

/** Another currency worth can be counted in, such as the euro: where its price in the feed's money is read. */
export type CurrencySource = {
  /** Its code, such as "EUR". */
  code: string;
  /** Decimals of the prices this source gives. */
  decimals: number;
  /** The latest price of one of it. Null when there is none. */
  last(): Promise<PriceReading | null>;
};

export type PricesState = {
  /** Rates by token contract, in the feed's own money. A token without an entry has no price right now. */
  rates: { [contract: string]: Rate };
  /** What one of each other currency costs in the feed's money, by code. No entry: no price for it right now. */
  currencies: { [code: string]: Rate };
  /** When the feed recorded the oldest token price in use (milliseconds). Null while there are no rates. */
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
  /** Decimals of the feed's prices. */
  decimals: number;
  /** Other currencies to read a price for. */
  currencies?: CurrencySource[];
  now?: () => number;
  /** A read newer than this is not repeated. The feed itself moves every few minutes. */
  freshForMs?: number;
  /** After a failed read, how long to wait before the next try. */
  retryAfterMs?: number;
  /** A price the feed recorded longer ago than this is not shown. */
  staleAfterMs?: number;
  /**
   * The same for the price of a currency. Much longer: the markets for currencies close over
   * weekends and holidays, and a feed may record nothing new until they open again.
   */
  currencyStaleAfterMs?: number;
};

/** Decimals of every worth and price this module gives. */
export const WORTH_DECIMALS = 7;

const NO_PRICES: PricesState = { rates: {}, currencies: {}, pricedAt: null, reading: false };
/** A feed's clock may run a little ahead of this device's. More than this, and the answer is not believed. */
const AHEAD_ALLOWED_MS = 10 * 60_000;

export function createPrices(options: PricesOptions): Prices {
  const { port } = options;
  const unit = 10n ** BigInt(options.decimals);
  const sources = options.currencies ?? [];
  const priced = options.tokens.filter((token) => typeof token.priceTicker === 'string' && token.priceTicker !== '');
  const now = options.now ?? (() => Date.now());
  const freshForMs = options.freshForMs ?? 5 * 60_000;
  const retryAfterMs = options.retryAfterMs ?? 60_000;
  const staleAfterMs = options.staleAfterMs ?? 60 * 60_000;
  const currencyStaleAfterMs = options.currencyStaleAfterMs ?? 4 * 24 * 60 * 60_000;
  /** The last usable price of each currency and when the feed recorded it. A failed read leaves it. */
  const held = new Map<string, { rate: Rate; at: number }>();
  /**
   * The last usable reading of each token price. A read that brings none for one of them leaves
   * the earlier reading until it is too old, whether the other prices arrived or not.
   */
  const last = new Map<string, PriceReading>();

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
  function usable(reading: PriceReading | null, staleAfter: number = staleAfterMs): reading is PriceReading {
    if (reading === null || typeof reading !== 'object') return false;
    if (typeof reading.price !== 'bigint' || reading.price <= 0n) return false;
    if (typeof reading.timestamp !== 'number' || !Number.isFinite(reading.timestamp)) return false;
    const at = reading.timestamp * 1000;
    return now() - at <= staleAfter && at - now() <= AHEAD_ALLOWED_MS;
  }

  /** The currencies whose last price is not too old. */
  function currenciesNow(): { [code: string]: Rate } {
    const current: { [code: string]: Rate } = {};
    for (const [code, entry] of held) {
      if (now() - entry.at <= currencyStaleAfterMs) current[code] = entry.rate;
      else held.delete(code);
    }
    return current;
  }

  /** The rates of every reading that can still be used, and the time of the oldest of them. */
  function ratesNow(): { rates: { [contract: string]: Rate }; pricedAt: number | null } {
    for (const [ticker, reading] of [...last]) if (!usable(reading)) last.delete(ticker);
    const rates: { [contract: string]: Rate } = {};
    let oldest: number | null = null;
    for (const token of priced) {
      const reading = last.get(token.priceTicker as string);
      if (!reading) continue;
      rates[token.contract] = { num: reading.price, den: unit };
      if (oldest === null || reading.timestamp < oldest) oldest = reading.timestamp;
    }
    return { rates, pricedAt: oldest === null ? null : oldest * 1000 };
  }

  /** Takes out the prices that have become too old. The others stay. */
  function dropOld(): void {
    if (state.pricedAt === null || now() - state.pricedAt <= staleAfterMs) return;
    const { rates, pricedAt } = ratesNow();
    set(pricedAt === null ? { ...NO_PRICES, reading: state.reading } : { ...state, rates, pricedAt });
  }

  async function read(): Promise<void> {
    set({ ...state, reading: true });
    try {
      const tickers = [...new Set(priced.map((token) => token.priceTicker as string))];
      const [answers, others] = await Promise.all([
        Promise.all(tickers.map((ticker) => port.last(ticker).catch(() => null))),
        Promise.all(sources.map((source) => source.last().catch(() => null))),
      ]);
      let arrived = 0;
      tickers.forEach((ticker, i) => {
        const answer = answers[i] ?? null;
        if (!usable(answer)) return;
        last.set(ticker, { price: answer.price, timestamp: answer.timestamp });
        arrived += 1;
      });
      sources.forEach((source, i) => {
        const answer = others[i] ?? null;
        if (usable(answer, currencyStaleAfterMs) && Number.isInteger(source.decimals) && source.decimals >= 0) {
          held.set(source.code, { rate: { num: answer.price, den: 10n ** BigInt(source.decimals) }, at: answer.timestamp * 1000 });
        }
      });

      if (arrived === 0) throw new Error('no prices');
      const { rates, pricedAt } = ratesNow();
      lastFailed = false;
      set({ rates, currencies: currenciesNow(), pricedAt, reading: false });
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
 * The same rates counted in another currency: `unit` is what one of it costs in the money the rates
 * are in. Without that price there is nothing to count with, and the answer is empty: no worth is
 * shown. Exact: only whole numbers are multiplied.
 */
export function ratesPer(rates: { [contract: string]: Rate }, unit: Rate | null | undefined): { [contract: string]: Rate } {
  if (!unit || typeof unit.num !== 'bigint' || typeof unit.den !== 'bigint' || unit.num <= 0n || unit.den <= 0n) return {};
  const counted: { [contract: string]: Rate } = {};
  for (const key of Object.keys(rates)) {
    const rate = rates[key];
    if (!rate || rate.num <= 0n || rate.den <= 0n) continue;
    counted[key] = { num: rate.num * unit.den, den: rate.den * unit.num };
  }
  return counted;
}

/** The price of one whole token, in the smallest parts worth is counted in. Cut off, never rounded up. */
export function priceUnits(rate: Rate): bigint {
  if (rate.den <= 0n || rate.num <= 0n) return 0n;
  return (rate.num * 10n ** BigInt(WORTH_DECIMALS)) / rate.den;
}

/** What an amount is worth, in the smallest parts worth is counted in. Cut off, so it never reads larger than it is. */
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

/** An amount under one of this many parts of a whole counts as tiny: under a hundredth. */
export const TINY_PARTS = 100n;

/**
 * Is this amount tiny? Nothing at all is. With a price: worth under a hundredth of the money the
 * rates count in. Without a price: under a hundredth of one token, since there is nothing else to
 * measure it by. Only ever used to leave a line off a list: nothing is decided by it.
 */
export function isTiny(token: TokenInfo, units: bigint, rates: { [contract: string]: Rate }): boolean {
  if (units <= 0n) return true;
  const rate = Object.prototype.hasOwnProperty.call(rates, token.contract) ? rates[token.contract] : undefined;
  if (rate && rate.num > 0n && rate.den > 0n) {
    return worthUnits(units, token.decimals, rate) * TINY_PARTS < 10n ** BigInt(WORTH_DECIMALS);
  }
  if (!Number.isInteger(token.decimals) || token.decimals < 0) return false;
  return units * TINY_PARTS < 10n ** BigInt(token.decimals);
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
