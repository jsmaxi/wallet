// Checks for the two things a person types when sending: who to pay and how much.
// Plain functions, no network. The network's own checks follow in the pipeline's Prepare.
import { parseAddress, sameAddress } from '../address/index.ts';
import type { AddressKind } from '../address/index.ts';
import { formatUnits, parseAmount } from '../amount/index.ts';
import type { TokenInfo } from '../network/index.ts';

export type RecipientCheck =
  | { ok: true; address: string; kind: AddressKind }
  | { ok: false; problem: 'empty' | 'own-address' | 'not-valid'; message: string };

/** Is this text an address the wallet can pay? `wallet` is the paying wallet's own address. */
export function checkRecipient(input: string, wallet: string): RecipientCheck {
  const parsed = parseAddress(input);
  if (!parsed.ok) return { ok: false, problem: parsed.problem === 'empty' ? 'empty' : 'not-valid', message: parsed.message };
  if (sameAddress(parsed.text, wallet)) {
    return { ok: false, problem: 'own-address', message: 'This is your own wallet\'s address. Enter the address you want to pay.' };
  }
  return { ok: true, address: parsed.text, kind: parsed.kind };
}

export type AmountCheck =
  | { ok: true; units: bigint }
  | { ok: false; problem: 'empty' | 'not-valid' | 'zero' | 'more-than-balance'; message: string };

/**
 * Is this text an amount the wallet can send? `balance` is what the wallet holds, or null while
 * that is not known yet. Then only the form of the amount is checked here.
 */
export function checkAmount(input: string, token: TokenInfo, balance: bigint | null): AmountCheck {
  const parsed = parseAmount(input, token.decimals);
  if (!parsed.ok) return { ok: false, problem: parsed.problem === 'empty' ? 'empty' : 'not-valid', message: parsed.message };
  if (parsed.units === 0n) return { ok: false, problem: 'zero', message: 'Enter an amount above zero.' };
  if (balance !== null && parsed.units > balance) {
    return {
      ok: false, problem: 'more-than-balance',
      message: `You have ${formatUnits(balance, token.decimals)} ${token.symbol}. Enter that or less.`,
    };
  }
  return { ok: true, units: parsed.units };
}

/** The text to put in the amount field for "send everything": exact, with no grouping. */
export function wholeBalanceText(balance: bigint, token: TokenInfo): string {
  return formatUnits(balance > 0n ? balance : 0n, token.decimals, { group: '' });
}
