// What the sponsor pays for, written as plain rules over plain data.
// Nothing in this file reads the network or knows the transaction format: `read.ts` turns a
// request into the facts below, and these rules decide. Anything not named here is refused.

/** One authorization that came with the request. */
export type AuthFacts = {
  /** How the authorizer is named. Only the two address forms are ever accepted. */
  credentials: 'address' | 'address-v2' | 'source-account' | 'other';
  /** Who authorizes (G… or C…), when the entry names a plain address. */
  address: string | null;
  /** True when the authorized call is the call in the request, byte for byte. */
  coversExactlyTheCall: boolean;
  /** Further calls the same signature would also authorize. */
  subInvocations: number;
};

/** A token transfer out of a wallet. */
export type TransferFacts = {
  kind: 'transfer';
  /** Token contract (C…). */
  token: string;
  /** The paying address, when it is a contract (C…). Null for anything else. */
  from: string | null;
  argCount: number;
  auth: AuthFacts[];
};

/**
 * A claim of test tokens: a call to `claim(to)` on a test token that hands a fixed amount to
 * any address and asks nobody's approval.
 */
export type ClaimFacts = {
  kind: 'claim';
  /** Token contract (C…). */
  token: string;
  /** The receiving address, when it is a contract (C…). Null for anything else. */
  to: string | null;
  argCount: number;
  auth: AuthFacts[];
};

/** Creating a wallet. */
export type CreateWalletFacts = {
  kind: 'create-wallet';
  /** Hash of the contract code to install (hex), when the request installs uploaded code. */
  code: string | null;
  /** The address the new wallet's address is derived from. */
  deployer: string | null;
  /** True when the wallet starts with exactly one signer and that signer is a passkey. */
  onePasskeySigner: boolean;
  /** Contract that will check the passkey's signatures. */
  verifier: string | null;
  /** True when the address is derived from that same passkey. */
  saltMatchesPasskey: boolean;
  /** Extra rule contracts installed at creation. */
  policies: number;
  auth: AuthFacts[];
};

/** A wallet allowing someone to take a token from it: `approve(owner, spender, amount, end)`. */
export type ApproveFacts = {
  kind: 'approve';
  token: string;
  /** The wallet that gives the permission. Null when the first argument is not a contract address. */
  owner: string | null;
  argCount: number;
  auth: AuthFacts[];
};

/** A wallet adding or removing one of its own rules, for example a spending limit. */
export type WalletRuleFacts = {
  kind: 'wallet-rule';
  /** The wallet whose rules change: the contract that is called. */
  wallet: string;
  functionName: 'add_context_rule' | 'remove_context_rule';
  argCount: number;
  /** Policy contracts a new rule attaches. Empty for a removal. Null when they could not be read. */
  policies: string[] | null;
  auth: AuthFacts[];
};

/**
 * A trade on a pool: `swap(user, sell, amount, min_out)`. The pool takes what it is paid with a
 * permission the wallet gave it beforehand, so the wallet approves this one call and nothing under it.
 */
export type SwapFacts = {
  kind: 'swap';
  /** The pool contract that is called. */
  pool: string;
  /** The wallet that trades. Null when the first argument is not a contract address. */
  user: string | null;
  argCount: number;
  auth: AuthFacts[];
};

export type CallFacts =
  | TransferFacts
  | ClaimFacts
  | CreateWalletFacts
  | WalletRuleFacts
  | ApproveFacts
  | SwapFacts
  | { kind: 'other-call'; contract: string | null; functionName: string }
  | { kind: 'unsupported'; what: string };

export type SponsorPolicy = {
  /** Wallet code the sponsor pays for (hex hashes, lower case). */
  accountCodes: string[];
  /** The one address new wallets may be derived from. */
  deployer: string;
  /** The one passkey verifier new wallets may use. */
  verifier: string;
  /** Tokens whose transfers and permissions are paid for. */
  tokens: string[];
  /**
   * Also pay for a transfer of any classic asset, through the network's built-in asset contract.
   * That contract is the network's own code, the same for every asset, so a transfer runs nothing
   * that an issuer or anyone else wrote. A token that is someone's own contract is never covered by this.
   */
  classicAssets: boolean;
  /** Test tokens whose `claim` is paid for. Each must also be in `tokens`. */
  claimTokens: string[];
  /**
   * Spending-limit policy contracts. A new wallet rule may attach these and no other policy,
   * and when one of them refuses a payment the caller is told so.
   */
  limitPolicies: string[];
  /**
   * Pool contracts whose `swap` is paid for. Paying for a swap means paying for running the
   * pool's code, so only a pool whose code is known, and cannot change, belongs here.
   */
  swapPools: string[];
  /** The most one request may cost, in stroops (1 XLM = 10,000,000 stroops). */
  maxFeeStroops: bigint;
};

export type RefusalCode =
  | 'not-covered'
  | 'token-not-covered'
  | 'authorization-not-accepted'
  | 'wallet-code-not-covered'
  | 'fee-too-high';

export type Decision = { ok: true } | { ok: false; code: RefusalCode; message: string };

const yes: Decision = { ok: true };
const no = (code: RefusalCode, message: string): Decision => ({ ok: false, code, message });

/**
 * One authorization, by a plain address, for exactly the requested call and nothing more.
 * This is the rule that protects the paying account: an authorization "by the account that
 * sends the transaction" would be an authorization by the sponsor itself, and is never accepted.
 */
function authIsExact(auth: AuthFacts[], expected: string): Decision {
  if (auth.length !== 1) return no('authorization-not-accepted', 'The request must carry exactly one authorization.');
  const entry = auth[0]!;
  if (entry.credentials !== 'address' && entry.credentials !== 'address-v2') {
    return no('authorization-not-accepted', 'Only an authorization by a named address is accepted.');
  }
  if (entry.address === null || entry.address !== expected) {
    return no('authorization-not-accepted', 'The authorization is not by the address the call is for.');
  }
  if (!entry.coversExactlyTheCall) {
    return no('authorization-not-accepted', 'The authorization is for a different call than the one requested.');
  }
  if (entry.subInvocations !== 0) {
    return no('authorization-not-accepted', 'The authorization also covers further calls.');
  }
  return yes;
}

/** What the network holds at a token's address, for a token that is not on the sponsor's list. */
export type TokenSeen = {
  /** True when the address holds the network's built-in asset contract. False for anything else, and when nothing was read. */
  classicAsset: boolean;
};

/**
 * Decides from the request, and for a transfer of a token that is not listed from what the network
 * holds at the token's address. Without `seen` nothing was read, and such a transfer is refused.
 */
export function checkCall(facts: CallFacts, policy: SponsorPolicy, seen: TokenSeen = { classicAsset: false }): Decision {
  if (facts.kind === 'transfer') {
    if (facts.argCount !== 3) return no('not-covered', 'This is not a plain token transfer.');
    if (facts.from === null) return no('not-covered', 'Only transfers out of a smart wallet are paid for.');
    if (!policy.tokens.includes(facts.token) && !(policy.classicAssets && seen.classicAsset)) {
      return no('token-not-covered', 'Transfers of this token are not paid for.');
    }
    return authIsExact(facts.auth, facts.from);
  }
  if (facts.kind === 'claim') {
    if (facts.argCount !== 1) return no('not-covered', 'This is not a plain claim of test tokens.');
    if (!policy.claimTokens.includes(facts.token) || !policy.tokens.includes(facts.token)) {
      return no('token-not-covered', 'Claims of this token are not paid for.');
    }
    if (facts.to === null) return no('not-covered', 'Only claims for a smart wallet are paid for.');
    // A claim asks nobody's approval. An authorization that comes with one has no purpose the
    // sponsor knows of, so the request is refused rather than passed on.
    if (facts.auth.length !== 0) return no('authorization-not-accepted', 'A claim must carry no authorization.');
    return yes;
  }
  if (facts.kind === 'create-wallet') {
    if (facts.code === null || !policy.accountCodes.includes(facts.code.toLowerCase())) {
      return no('wallet-code-not-covered', 'Only wallets made from the approved wallet code are paid for.');
    }
    if (facts.deployer === null || facts.deployer !== policy.deployer) {
      return no('not-covered', 'The wallet address is not derived the way this app derives it.');
    }
    if (!facts.onePasskeySigner) return no('not-covered', 'A new wallet must start with exactly one passkey.');
    if (facts.verifier === null || facts.verifier !== policy.verifier) {
      return no('not-covered', 'The wallet would use a passkey verifier that is not approved.');
    }
    if (!facts.saltMatchesPasskey) return no('not-covered', 'The wallet address does not belong to its passkey.');
    if (facts.policies !== 0) return no('not-covered', 'A new wallet with extra rules attached is not paid for.');
    return authIsExact(facts.auth, facts.deployer);
  }
  if (facts.kind === 'approve') {
    // Whether the permission is wise is for the wallet's own review to judge. The sponsor only
    // makes sure that it pays for what a wallet of this app asked for, and for nothing beside it.
    if (facts.argCount !== 4) return no('not-covered', 'This is not a plain permission to spend a token.');
    if (facts.owner === null) return no('not-covered', 'Only permissions given by a smart wallet are paid for.');
    // Only for listed tokens: a permission is not something a person needs for a token they merely added to their list.
    if (!policy.tokens.includes(facts.token)) return no('token-not-covered', 'Permissions on this token are not paid for.');
    return authIsExact(facts.auth, facts.owner);
  }
  if (facts.kind === 'swap') {
    if (!policy.swapPools.includes(facts.pool)) return no('not-covered', 'Swaps on this contract are not paid for.');
    if (facts.argCount !== 4) return no('not-covered', 'This is not a plain swap.');
    if (facts.user === null) return no('not-covered', 'Only swaps by a smart wallet are paid for.');
    // What is traded, and for how much, is for the wallet's own review to judge. The approval
    // must be for this call alone: a swap that carries further approved calls is refused.
    return authIsExact(facts.auth, facts.user);
  }
  if (facts.kind === 'wallet-rule') {
    // A wallet changes its own rules by calling itself, and approves exactly that call. The
    // wallet's code decides whether the approval is good enough. That code is checked after this.
    if (facts.argCount !== (facts.functionName === 'add_context_rule' ? 5 : 1)) {
      return no('not-covered', 'This is not a plain change to a wallet\'s rules.');
    }
    // Attaching a policy runs that policy's code inside the paid transaction, so only known ones pass.
    if (facts.policies === null || !facts.policies.every((address) => policy.limitPolicies.includes(address))) {
      return no('not-covered', 'A wallet rule with a policy that is not approved is not paid for.');
    }
    return authIsExact(facts.auth, facts.wallet);
  }
  if (facts.kind === 'other-call') {
    return no('not-covered', `Calls to "${facts.functionName.slice(0, 32)}" are not paid for.`);
  }
  return no('not-covered', 'This kind of request is not paid for.');
}

/** Must the network be asked what a transfer's token is? Only for a token that is not listed, and only when classic assets are paid for. */
export function needsTokenLook(facts: CallFacts, policy: SponsorPolicy): facts is TransferFacts {
  return facts.kind === 'transfer' && policy.classicAssets && !policy.tokens.includes(facts.token);
}

/**
 * The wallet a transfer or a permission comes from, a claim goes to, that trades on a pool, or whose rules change must run approved wallet code.
 * `code` is what the network holds for it.
 */
export function checkWalletCode(code: string | null, policy: SponsorPolicy): Decision {
  if (code !== null && policy.accountCodes.includes(code.toLowerCase())) return yes;
  return no('wallet-code-not-covered', 'The address is not a wallet made from the approved wallet code.');
}

/** `totalFee` is everything the paying account would be charged at most, in stroops. */
export function checkFee(totalFee: bigint, policy: SponsorPolicy): Decision {
  if (totalFee >= 0n && totalFee <= policy.maxFeeStroops) return yes;
  return no('fee-too-high', 'This request would cost more than the sponsor pays for one request.');
}

// ---------------------------------------------------------------------------------------------
// Request sizes
// ---------------------------------------------------------------------------------------------

/** The call of a request, as base64 text. The largest one the app builds is far below this. */
export const MAX_CALL_CHARS = 8_192;

/**
 * One approval of a request, as base64 text. An approval signed by a passkey takes about
 * 1,100 characters. One that also carries an ML-DSA public key and signature takes about
 * 6,300 (ML-DSA-44), 8,300 (ML-DSA-65) or 10,900 (ML-DSA-87), as measured on the test network.
 */
export const MAX_APPROVAL_CHARS = 12_288;

export const MAX_APPROVALS = 4;

/**
 * Whether the two parts of a request are text of a size the sponsor reads at all.
 * Says nothing about what they hold. Answers the part that does not fit.
 */
export function checkRequestSize(func: unknown, auth: unknown): 'ok' | 'func' | 'auth' {
  if (typeof func !== 'string' || func === '' || func.length > MAX_CALL_CHARS) return 'func';
  if (!Array.isArray(auth) || auth.length > MAX_APPROVALS) return 'auth';
  for (const entry of auth) {
    if (typeof entry !== 'string' || entry === '' || entry.length > MAX_APPROVAL_CHARS) return 'auth';
  }
  return 'ok';
}

// ---------------------------------------------------------------------------------------------
// Request limits
// ---------------------------------------------------------------------------------------------

export type Limiter = {
  /** Counts one request by `client`. False when the client or the whole service is over its limit. */
  take(client: string): boolean | Promise<boolean>;
};

/**
 * Counts requests in fixed windows, in memory. Good for one running process.
 * A host that runs many copies needs a shared counter behind the same interface.
 */
export function createWindowLimiter(options: {
  perClient: number;
  overall: number;
  windowMs: number;
  now?: () => number;
}): Limiter {
  const now = options.now ?? (() => Date.now());
  let windowStart = now();
  let total = 0;
  let counts = new Map<string, number>();
  return {
    take(client) {
      const time = now();
      if (time - windowStart >= options.windowMs) {
        windowStart = time;
        total = 0;
        counts = new Map();
      }
      const used = counts.get(client) ?? 0;
      if (total >= options.overall || used >= options.perClient) return false;
      total += 1;
      counts.set(client, used + 1);
      return true;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------

const list = (value: string | undefined): string[] =>
  (value ?? '').split(',').map((item) => item.trim()).filter((item) => item !== '');

/**
 * Reads a whole number of stroops from a setting. A missing setting gives the default.
 * A setting that is present but not a plain non-negative whole number is an error:
 * a limit must never silently become something else.
 */
export function stroopsSetting(value: string | undefined, fallback: bigint, name: string): bigint {
  if (value === undefined || value.trim() === '') return fallback;
  if (!/^\d{1,15}$/.test(value.trim())) throw new Error(`${name} must be a whole number of stroops.`);
  return BigInt(value.trim());
}

/** Splits a comma-separated setting. Empty entries are dropped. */
export const listSetting = list;
