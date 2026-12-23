// Wires the engine to the outside world. Screens import from here.
import {
  TESTNET, createActivity, createBalances, createKeys, createLimits, createOutsideCalls, createPipeline, createPrices, createRecovery, createRuleChanges, createSession,
  pairRulesOf, sponsorPaysFor, sponsorPaysToken,
} from '@jayx/core';
import type {
  Activity, Balances, FaucetPort, KeyKinds, Keys, LedgerPort, Limits, OutsideCalls, PairRule, Pipeline, Prices, Recovery, RuleChanges, RuleSigner, RulesPort, Wallet,
} from '@jayx/core';
import { createDevFeePayer } from './adapters/devFeePayer';
import { createSponsorFeePayer } from './adapters/sponsorFeePayer';
import { createKitWallet } from './adapters/kitAccount';
import { browserNamesItself, forgetKey, heldKey, makeKey, postQuantumProblem, postQuantumReason, signWithKey, usesPostQuantum } from './adapters/postQuantum';
import type { PostQuantumProblem } from './adapters/postQuantum';
import { EVENT_SPAN, claimCall, lastPrice, readEventRange, readLimit, readRules, readTokenEvents, sendTestFunds, tokenBalance } from './adapters/stellar';
import { createOutsideCallPort } from './adapters/outsideCalls';
import { createRecoveryPort } from './adapters/recovery';
import { createRuleChangePort } from './adapters/ruleChanges';
import { createTransfers } from './adapters/transfers';
import { SPONSOR_URL } from './config';
import { listKey, listedTokens } from './tokenList';

export { TEST_FUNDS_XLM, TEST_TOKEN_CLAIM, exampleTransaction, newRecoveryCode, readNetwork, readPasted } from './adapters/stellar';
export type { ExampleKind, NetworkFacts } from './adapters/stellar';

// Who pays the network fees: the sponsor service when the build names one, otherwise a
// throwaway test account kept in this browser.
export const feePayer = SPONSOR_URL ? createSponsorFeePayer(SPONSOR_URL) : createDevFeePayer();
/** The same choice in words, for the About screen. */
export const feesPaidBy: 'sponsor' | 'test-account' = SPONSOR_URL ? 'sponsor' : 'test-account';
const kitWallet = createKitWallet(feePayer);
export const session = createSession(kitWallet.account);
// This browser's post-quantum key for the passkey that is signed in, as a rule of the wallet lists it.
async function postQuantumKeyOf(wallet: string): Promise<RuleSigner | null> {
  const passkey = kitWallet.signer.identity();
  if (!passkey || !TESTNET.postQuantum) return null;
  const held = await heldKey(wallet, passkey);
  return held ? held.signer : null;
}
const transfers = createTransfers(kitWallet.signer, {
  forWallet: async (wallet) => {
    const passkey = kitWallet.signer.identity();
    const signer = await postQuantumKeyOf(wallet);
    return passkey && signer ? { signer, sign: (digest) => signWithKey(wallet, passkey, signer, digest) } : null;
  },
});
const ruleChanges = createRuleChangePort(kitWallet.signer, kitWallet.rules);
const outsideCalls = createOutsideCallPort(kitWallet.signer);
const recoveryPort = createRecoveryPort(kitWallet.laterPasskeys);
const KINDS: KeyKinds = { webauthnVerifier: TESTNET.webauthnVerifier, ed25519Verifier: TESTNET.ed25519Verifier, postQuantumVerifier: TESTNET.postQuantum?.verifier };

const ledger: LedgerPort = { balance: (token, owner) => tokenBalance(token.contract, owner) };
// The wallet's rules are read from the network for every payment, so that the wallet names the
// rule each signature is made under and knows about a spending limit before the device prompt.
const rules: RulesPort = { list: readRules, limit: readLimit };
// Test XLM comes from the public faucet. The test token hands itself out: anyone may call its
// `claim`, and whoever pays the network fees submits that call.
const faucet: FaucetPort = {
  fund: async (address, token) => {
    // A token that is handed out by a site outside this app has no request the app could make.
    // Test funds are handed out for the wallet's own tokens only. A token a person added is never asked for anything.
    if (token.added) throw new Error(`Test ${token.symbol} is not handed out by this app.`);
    if (token.faucetUrl) throw new Error(`Test ${token.symbol} is handed out at ${token.faucetUrl}, not by this app.`);
    if (token.native) await sendTestFunds(address);
    else await feePayer.submit(claimCall(token.contract, address));
  },
};

// Prices are the same whichever wallet is open, so there is one store for the app. They are read
// from the price feed through the same network address as everything else, and only ever shown.
const priceFeed = TESTNET.priceFeed;
export const prices: Prices | null = priceFeed
  ? createPrices({
    port: { last: (ticker) => lastPrice(priceFeed.contract, ticker) },
    tokens: TESTNET.tokens,
    decimals: priceFeed.decimals,
    // What one of another currency costs in the feed's money, read the same way from a feed of currency prices.
    currencies: priceFeed.currencies.map((other) => ({ code: other.code, decimals: other.decimals, last: () => lastPrice(other.contract, other.ticker) })),
  })
  : null;

/** A balances store for one wallet. Whoever makes it disposes of it when the wallet is closed. */
export function balancesOf(address: string): Balances {
  return createBalances({ ledger, faucet, tokens: listedTokens(address), owner: address });
}

// What the network's events said about this wallet when they were last read. Public information,
// kept so that a later visit reads only what is new. The engine checks it before showing any of it.
const activityKey = (wallet: string) => `jayx/activity/v1/${wallet}`;

/** The activity of one wallet over the time the network keeps events. Whoever makes it disposes of it. */
export function activityOf(address: string): Activity {
  const tokens = listedTokens(address);
  // What was kept is of use only for the token list it was read with: events of a token that was
  // not listed then were left out, so after a token has joined the list the period is read afresh.
  const list = listKey(tokens);
  let saved: unknown = null;
  try {
    const kept = JSON.parse(globalThis.localStorage.getItem(activityKey(address)) ?? 'null') as { list?: unknown } | null;
    if (kept !== null && typeof kept === 'object' && (kept.list ?? listKey(TESTNET.tokens)) === list) saved = kept;
  } catch { /* read afresh */ }
  return createActivity({
    port: { range: readEventRange, events: (wallet, _tokens, from, to) => readTokenEvents(wallet, from, to) },
    wallet: address, tokens, span: EVENT_SPAN, saved,
    onSave: (value) => { try { globalThis.localStorage.setItem(activityKey(address), JSON.stringify({ ...value, list })); } catch { /* shown, not kept */ } },
  });
}

// Addresses this wallet has paid from this browser. Public information, kept so that a first
// payment to an address can be pointed out.
const paidKey = (wallet: string) => `jayx/paid/v1/${wallet}`;
function paidList(wallet: string): string[] {
  try {
    const stored: unknown = JSON.parse(globalThis.localStorage.getItem(paidKey(wallet)) ?? '[]');
    return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** Addresses this wallet has paid from this browser, the latest first. */
export const paidAddresses = (address: string): string[] => paidList(address).reverse();

/** A payment pipeline for one wallet. Whoever makes it disposes of it. */
export function pipelineOf(address: string): Pipeline {
  return createPipeline({
    wallet: address,
    transfers,
    fees: feePayer,
    ledger,
    rules: {
      port: rules, signer: () => kitWallet.signer.identity(), limitPolicy: TESTNET.spendingLimitPolicy,
      // A payment that no spending limit covers carries a second signature when this browser holds
      // a post-quantum key for the passkey and the person has not switched it off.
      partner: () => (usesPostQuantum(address) ? postQuantumKeyOf(address) : null),
      kinds: KINDS,
    },
    // The sponsor pays for a short list of tokens. Knowing that here saves a device prompt for a payment it would refuse.
    paysFor: feePayer.kind === 'sponsor' ? (token) => sponsorPaysToken(token, 'transfer') : undefined,
    paidBefore: (to) => paidList(address).includes(to),
    onPaid: (to) => {
      const list = paidList(address);
      if (!list.includes(to)) globalThis.localStorage.setItem(paidKey(address), JSON.stringify([...list, to].slice(-200)));
    },
  });
}

/** The spending limits of one wallet, as they bind the passkey that is signed in. Whoever makes it disposes of it. */
export function limitsOf(address: string): Limits {
  return createLimits({
    // A limit counts payments of a token in the one way a classic asset makes them. A custom contract gives no such promise.
    rules, wallet: address, tokens: listedTokens(address).filter((token) => token.added?.kind !== 'contract'),
    signer: () => kitWallet.signer.identity(), limitPolicy: TESTNET.spendingLimitPolicy,
  });
}

/** Changes to one wallet's rules: review, confirm, then compare with the network. Whoever makes it disposes of it. */
export function ruleChangesOf(address: string, onChanged?: () => void): RuleChanges {
  return createRuleChanges({
    wallet: address,
    rules,
    changes: ruleChanges,
    fees: feePayer,
    signer: () => kitWallet.signer.identity(),
    limitPolicy: TESTNET.spendingLimitPolicy,
    kinds: KINDS,
    tokens: listedTokens(address),
    onChanged,
  });
}

/** The keys of one wallet and what each can do, read from the wallet's rules. Whoever makes it disposes of it. */
export function keysOf(address: string): Keys {
  return createKeys({
    rules, wallet: address, tokens: listedTokens(address),
    signer: () => kitWallet.signer.identity(), limitPolicy: TESTNET.spendingLimitPolicy, kinds: KINDS,
  });
}

// ---------------------------------------------------------------------------------------------
// The post-quantum key: an ML-DSA key of this browser that signs beside the passkey.
// ---------------------------------------------------------------------------------------------

export { setUsesPostQuantum, usesPostQuantum } from './adapters/postQuantum';
export type { PostQuantumProblem };

/** How things stand between this browser, the passkey that is signed in and the wallet's rules. */
export type PostQuantumState = {
  /** Why this browser cannot make or use such a key. Null: it can. */
  problem: PostQuantumProblem | 'no-passkey' | null;
  /** What the browser itself said when it refused. Null: no problem, or nothing to tell. */
  reason: string | null;
  /** How the browser names itself, for a report. Null: it does not say. */
  browser: string | null;
  /** The key this browser holds for the passkey, as a rule would list it. Null: none. */
  held: RuleSigner | null;
  /** Every rule of the wallet that needs a passkey and a post-quantum key together. */
  rules: PairRule[];
  /** The rule that this passkey and this browser's key can sign under. Null: none. */
  ready: PairRule | null;
};

/** Reads it all afresh: the browser's key from its database, the rules from the network. */
export async function postQuantumOf(address: string): Promise<PostQuantumState> {
  const problem = await postQuantumProblem();
  const passkey = kitWallet.signer.identity();
  const listed = await rules.list(address);
  const held = passkey && !problem ? await postQuantumKeyOf(address) : null;
  const found = pairRulesOf(listed.rules, passkey, held, KINDS);
  return {
    problem: problem ?? (passkey ? null : 'no-passkey'),
    reason: problem ? postQuantumReason() : null,
    browser: problem ? browserNamesItself() : null,
    held,
    rules: found,
    ready: found.find((item) => item.mine && item.here) ?? null,
  };
}

/** The key for the passkey that is signed in: the one this browser holds, or a new one. Kept before it is handed back. */
export async function makePostQuantumKey(address: string): Promise<RuleSigner> {
  const passkey = kitWallet.signer.identity();
  if (!passkey) throw new Error('The passkey that is signed in could not be told. Sign out and in again.');
  return (await makeKey(address, passkey)).signer;
}

/** Drops this browser's key for the passkey that is signed in. For a key no rule of the wallet names. */
export async function forgetPostQuantumKey(address: string): Promise<void> {
  const passkey = kitWallet.signer.identity();
  if (passkey) await forgetKey(address, passkey);
}

/**
 * For "Add another passkey": reads what a new passkey for the open wallet has to carry and
 * returns the routine that makes it. That routine opens the device prompt at once.
 */
export const anotherPasskeyFor = (address: string) => kitWallet.laterPasskeys.ready(address);

// A wallet that was opened by a recovery in this browser. Public information, kept so that Home
// can point out, until the person has seen it, that the earlier passkey still works.
const recoveredKey = (wallet: string) => `jayx/recovered/v1/${wallet}`;
export function wasRecoveredHere(address: string): boolean {
  try { return globalThis.localStorage.getItem(recoveredKey(address)) === '1'; } catch { return false; }
}
export function forgetRecoveredHere(address: string): void {
  try { globalThis.localStorage.removeItem(recoveredKey(address)); } catch { /* nothing to forget */ }
}

/**
 * A way back into a wallet with its recovery code, while no wallet is open. It ends with the
 * wallet open and the session signed in. Whoever makes it disposes of it.
 */
export function recoveryOf(): Recovery {
  return createRecovery({
    port: recoveryPort,
    rules,
    fees: feePayer,
    limitPolicy: TESTNET.spendingLimitPolicy,
    kinds: KINDS,
    tokens: TESTNET.tokens,
    onOpened: (wallet: Wallet) => {
      try { globalThis.localStorage.setItem(recoveredKey(wallet.address), '1'); } catch { /* the notice is a convenience */ }
      session.adopt(wallet);
    },
  });
}

/** Calls that came from outside the wallet: previewed, explained and risk-checked before any prompt. Whoever makes it disposes of it. */
export function outsideCallsOf(address: string): OutsideCalls {
  return createOutsideCalls({
    wallet: address,
    port: outsideCalls,
    fees: feePayer,
    ledger,
    rules,
    signer: () => kitWallet.signer.identity(),
    limitPolicy: TESTNET.spendingLimitPolicy,
    tokens: listedTokens(address),
    // The sponsor pays for a short list of calls. Knowing that here saves a device prompt for a call it would refuse.
    paidFor: feePayer.kind === 'sponsor' ? (summary) => sponsorPaysFor(summary, TESTNET.swapPools.map((pool) => pool.contract)) : undefined,
  });
}

/** When the last passkey request for a payment reached the browser (performance.now()). For measuring. */
export const lastPasskeyRequestAt = (): number | null => kitWallet.signer.lastRequestAt();
