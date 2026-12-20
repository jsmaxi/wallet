// What the wallet accepts as "an address someone can be paid at", and how addresses are shown.
import { decodeStrKey } from './strkey.ts';
import type { StrKeyKind } from './strkey.ts';

export type AddressKind = 'account' | 'contract';

export type AddressProblem =
  | 'empty'
  | 'secret-key'          // the text is a secret key: warn loudly, never keep it
  | 'muxed-not-supported' // M… and W… addresses carry an extra id; not handled yet
  | 'not-an-address'      // a valid Stellar key of another kind (pool, balance, signer…)
  | 'mistyped'            // right shape, wrong checksum: most likely a typo or a cut-off paste
  | 'invalid';            // anything else

export type ParsedAddress =
  | { ok: true; kind: AddressKind; text: string }
  | { ok: false; problem: AddressProblem; message: string };

const MESSAGES: Record<AddressProblem, string> = {
  'empty': 'Enter an address.',
  'secret-key': 'This is a secret key, not an address. Never paste a secret key anywhere. If it is real, treat it as exposed.',
  'muxed-not-supported': 'Addresses that carry an extra id (starting with M or W) are not supported yet.',
  'not-an-address': 'This is a Stellar key, but not an address that can receive a payment.',
  'mistyped': 'This address does not check out. It may be mistyped or cut off. Paste it again.',
  'invalid': 'This is not a Stellar address. Addresses start with G or C and are 56 characters long.',
};

const fail = (problem: AddressProblem): ParsedAddress => ({ ok: false, problem, message: MESSAGES[problem] });

const KIND_RESULT: Record<StrKeyKind, AddressKind | AddressProblem> = {
  account: 'account',
  contract: 'contract',
  secretSeed: 'secret-key',
  muxedAccount: 'muxed-not-supported',
  muxedContract: 'muxed-not-supported',
  preAuthTx: 'not-an-address',
  hashX: 'not-an-address',
  signedPayload: 'not-an-address',
  liquidityPool: 'not-an-address',
  claimableBalance: 'not-an-address',
};

/**
 * Checks text typed or pasted by a person. Spaces and line breaks are ignored
 * (addresses are often shown in groups) and lower case is accepted, because the
 * checksum still protects against a wrong address.
 */
export function parseAddress(input: string): ParsedAddress {
  const text = input.replace(/\s+/g, '').toUpperCase();
  if (text.length === 0) return fail('empty');
  const decoded = decodeStrKey(text);
  if (!decoded.ok) return fail(decoded.problem === 'checksum' ? 'mistyped' : 'invalid');
  const result = KIND_RESULT[decoded.kind];
  if (result === 'account' || result === 'contract') return { ok: true, kind: result, text };
  return fail(result);
}

/** True when both texts name the same address, ignoring spacing and case. */
export function sameAddress(a: string, b: string): boolean {
  const left = parseAddress(a);
  const right = parseAddress(b);
  return left.ok && right.ok && left.text === right.text;
}

/** `GABC…WXYZ`. Shows the start and the end, which is where people compare. */
export function truncateMiddle(text: string, head = 4, tail = 4): string {
  if (text.length <= head + tail + 1) return text;
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}

/** The full address in groups, for reading it aloud or comparing it by eye. */
export function inGroups(text: string, size = 4): string[] {
  const groups: string[] = [];
  for (let i = 0; i < text.length; i += size) groups.push(text.slice(i, i + size));
  return groups;
}
