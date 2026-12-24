// Token amounts as whole numbers of the token's smallest unit. No floating point anywhere:
// 0.1 + 0.2 must never decide how much money moves.

export type AmountProblem = 'empty' | 'not-a-number' | 'too-many-decimals' | 'too-large';

export type ParsedAmount =
  | { ok: true; units: bigint }
  | { ok: false; problem: AmountProblem; message: string };

/** Largest amount a Soroban token can hold (signed 128-bit). */
export const MAX_UNITS = (1n << 127n) - 1n;

/** Decimals of XLM and of classic Stellar assets. */
export const STELLAR_DECIMALS = 7;

function checkDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 38) throw new RangeError('decimals must be a whole number from 0 to 38');
}

/**
 * Reads an amount typed by a person: digits with at most one decimal separator ("." or ",").
 * No signs, no spaces, no thousands separators, no exponents. Zero is accepted here;
 * whether zero may be sent is the caller's rule.
 */
export function parseAmount(input: string, decimals: number): ParsedAmount {
  checkDecimals(decimals);
  const text = input.trim();
  if (text.length === 0) return { ok: false, problem: 'empty', message: 'Enter an amount.' };
  const match = /^(\d*)(?:[.,](\d*))?$/.exec(text);
  if (!match || (match[1] === '' && (match[2] ?? '') === '')) {
    return { ok: false, problem: 'not-a-number', message: 'Use digits only, with one decimal point.' };
  }
  const whole = match[1] === '' ? '0' : match[1];
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  if (fraction.length > decimals) {
    return {
      ok: false,
      problem: 'too-many-decimals',
      message: decimals === 0 ? 'This token has no decimals.' : `This token has at most ${decimals} decimals.`,
    };
  }
  const units = BigInt(whole + fraction.padEnd(decimals, '0'));
  if (units > MAX_UNITS) return { ok: false, problem: 'too-large', message: 'This amount is too large.' };
  return { ok: true, units };
}

/** A key of the wallet's own number pad: a digit, the decimal separator, delete the last sign, or clear all. */
export type AmountKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'separator' | 'delete' | 'clear';

/**
 * The amount text after one key of the number pad. A key that would make the text something
 * `parseAmount` refuses is ignored: a second separator, more decimals than the token has, a number
 * too large to hold. The text is then returned unchanged, so the caller can tell that nothing happened.
 */
export function pressAmountKey(text: string, key: AmountKey, decimals: number): string {
  checkDecimals(decimals);
  if (key === 'clear') return '';
  if (key === 'delete') return text.slice(0, -1);
  const separator = /[.,]/.exec(text);
  if (key === 'separator') {
    if (decimals === 0 || separator) return text;
    return text === '' ? '0.' : `${text}.`;
  }
  if (separator && text.length - separator.index - 1 >= decimals) return text;
  // No number starts with a needless zero: the next digit takes its place.
  const next = !separator && text === '0' ? key : text + key;
  // Too large is checked behind the separator as well: a decimal can be the digit that tips it over.
  const parsed = parseAmount(next, decimals);
  return !parsed.ok && parsed.problem === 'too-large' ? text : next;
}

export type FormatOptions = {
  /** Always show at least this many decimals. Default 0. */
  minFraction?: number;
  /** Show at most this many decimals. The rest is cut off, never rounded up. Default: all of them. */
  maxFraction?: number;
  /** Thousands separator. Default ",". Use "" for none. */
  group?: string;
  /** Decimal separator. Default ".". */
  decimal?: string;
};

/**
 * Exact text for an amount. The one rounding rule of the wallet lives here:
 * extra decimals are cut off, so a balance is never shown larger than it is.
 */
export function formatUnits(units: bigint, decimals: number, options: FormatOptions = {}): string {
  checkDecimals(decimals);
  const { minFraction = 0, maxFraction = decimals, group = ',', decimal = '.' } = options;
  const negative = units < 0n;
  const digits = (negative ? -units : units).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  let fraction = digits.slice(digits.length - decimals).slice(0, Math.max(0, maxFraction));
  fraction = fraction.replace(/0+$/, '').padEnd(Math.min(minFraction, Math.max(0, maxFraction)), '0');
  const grouped = group ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, group) : whole;
  const text = fraction ? `${grouped}${decimal}${fraction}` : grouped;
  const isZero = !/[1-9]/.test(text);
  return negative && !isZero ? `-${text}` : text;
}

/** What can be sent when `keep` must stay behind. Never negative. */
export function maxSendable(balance: bigint, keep = 0n): bigint {
  return balance > keep ? balance - keep : 0n;
}

/** Share of `whole` that `part` makes up, in hundredths of a percent (10000 = all of it). */
export function shareBps(part: bigint, whole: bigint): number {
  if (whole <= 0n || part <= 0n) return 0;
  if (part >= whole) return 10000;
  return Number((part * 10000n) / whole);
}
