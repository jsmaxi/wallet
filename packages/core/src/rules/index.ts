// The wallet's own rules as plain data, and what the wallet decides from them:
// which rule a signature names, what is left of a spending limit, and whether a change to the
// rules would lock the wallet. Nothing here talks to the network. The app's adapter reads the
// rules and hands them in.
//
// How the wallet's contract works, in three lines:
// - A rule says which calls it covers, which keys may sign under it and which policies must agree.
// - A signature names one rule per call. The contract checks that rule and no other.
// - A rule without a policy needs every one of its keys. So a second key on such a rule is not
//   a second way in: it makes every signature need both.
import { truncateMiddle } from '../address/index.ts';
import { LEDGERS_PER_DAY } from '../network/index.ts';
import type { TokenInfo } from '../network/index.ts';

/** Which calls a rule covers. */
export type RuleScope =
  | { type: 'any' }                          // every call, including changes to the wallet itself
  | { type: 'contract'; contract: string }   // calls to this one contract
  | { type: 'other'; label: string };        // anything else the contract knows. Read, never built here

/** A key that may sign under a rule. */
export type RuleSigner =
  | { type: 'key'; verifier: string; keyHex: string }   // checked by a verifier contract: a passkey, a plain key
  | { type: 'address'; address: string };               // another account or contract that approves by itself

export type WalletRule = {
  id: number;
  scope: RuleScope;
  name: string;
  signers: RuleSigner[];
  /** Policy contracts that must agree. */
  policies: string[];
  /** Ledger after which the rule no longer counts. Null: no end. */
  validUntil: number | null;
};

/** What a spending-limit policy holds for one rule. */
export type LimitData = {
  limit: bigint;
  periodLedgers: number;
  /** Payments counted so far, oldest first. */
  spent: { units: bigint; ledger: number }[];
};

/** Implemented by the app with the Stellar SDK. Every answer comes from the network itself. */
export interface RulesPort {
  /** All rules of the wallet. Complete, or an error: never a partial list. */
  list(wallet: string): Promise<{ rules: WalletRule[]; latestLedger: number }>;
  /** The limit one rule carries. */
  limit(wallet: string, ruleId: number): Promise<{ data: LimitData; latestLedger: number }>;
}

// Limits set by the wallet's contract.
export const MAX_RULE_SIGNERS = 15;
export const MAX_RULE_POLICIES = 5;
export const MAX_RULE_NAME_BYTES = 20;
/** A limit counts at most this many payments within its period. */
export const MAX_LIMIT_ENTRIES = 815;

/** The number a rule carries before the network has given it one. */
export const NEW_RULE_ID = -1;

/** One text per key, so that two keys can be compared exactly. */
export function signerKey(signer: RuleSigner): string {
  return signer.type === 'key' ? `key:${signer.verifier}:${signer.keyHex.toLowerCase()}` : `address:${signer.address}`;
}

export const sameSigner = (a: RuleSigner, b: RuleSigner): boolean => signerKey(a) === signerKey(b);

export const holds = (rule: WalletRule, signer: RuleSigner): boolean => rule.signers.some((other) => sameSigner(other, signer));

/**
 * A way in: a rule that lets one key do everything, by itself, for good.
 * That is: every call, no policy, no end, exactly one key.
 */
export function isWayIn(rule: WalletRule): boolean {
  return rule.scope.type === 'any' && rule.policies.length === 0 && rule.validUntil === null && rule.signers.length === 1;
}

export const waysIn = (rules: WalletRule[]): WalletRule[] => rules.filter(isWayIn);

const byId = (a: WalletRule, b: WalletRule): number => a.id - b.id;

export type RuleChoice = {
  rule: WalletRule;
  /** True when the rule carries a spending limit. */
  limited: boolean;
  /** Set when the rule needs a second signature as well: the post-quantum key that was offered. */
  together?: true;
};

export type RuleQuestion = {
  /** The key that will sign. */
  signer: RuleSigner;
  /** The call to approve. */
  contract: string;
  fn: string;
  /** The spending-limit policy contract. */
  limitPolicy: string;
  latestLedger: number;
  /**
   * A post-quantum key that can sign beside `signer` right now. With it (and `kinds`), a rule that
   * needs both keys is preferred to the key's own way in. Left out: such rules are never chosen.
   */
  partner?: RuleSigner | null;
  kinds?: KeyKinds;
};

/**
 * Which rule the signature names. The wallet decides this itself, every time:
 * - a `transfer` of a token that has a limit rule for this key goes under that rule,
 * - with a post-quantum key at hand, everything else goes under the rule that needs both keys,
 * - everything else goes under the key's way in.
 * A limit comes first: a rule for both keys covers every call and counts nothing, so a payment
 * under it would pass the limit by.
 * Null: this key cannot approve the call by itself.
 */
export function chooseRule(rules: WalletRule[], question: RuleQuestion): RuleChoice | null {
  const { signer, contract, fn, limitPolicy, latestLedger } = question;
  const live = (rule: WalletRule) => rule.validUntil === null || rule.validUntil >= latestLedger;
  if (fn === 'transfer') {
    // The limit policy counts transfers only and refuses every other function under its rule.
    const limited = rules
      .filter((rule) => live(rule) && rule.scope.type === 'contract' && rule.scope.contract === contract
        && rule.policies.includes(limitPolicy) && holds(rule, signer))
      .sort(byId)[0];
    if (limited) return { rule: limited, limited: true };
  }
  const { partner, kinds } = question;
  if (partner && kinds) {
    const pair = rules.filter((rule) => isPairRule(rule, kinds) && holds(rule, signer) && holds(rule, partner)).sort(byId)[0];
    if (pair) return { rule: pair, limited: false, together: true };
  }
  const open = rules.filter((rule) => isWayIn(rule) && holds(rule, signer)).sort(byId)[0];
  return open ? { rule: open, limited: false } : null;
}

/** The rule that limits this key's payments of a token, if there is one. The lowest number when there are several. */
export function limitRuleFor(rules: WalletRule[], token: string, signer: RuleSigner, limitPolicy: string, latestLedger: number): WalletRule | null {
  const choice = chooseRule(rules, { signer, contract: token, fn: 'transfer', limitPolicy, latestLedger });
  return choice && choice.limited ? choice.rule : null;
}

/** A new limit rule for one token: this key, the limit policy, no end. */
export function newLimitRule(token: TokenInfo, signer: RuleSigner, limitPolicy: string): Omit<WalletRule, 'id'> {
  let name = `limit ${token.symbol}`;
  while (utf8Length(name) > MAX_RULE_NAME_BYTES) name = name.slice(0, -1);
  return { scope: { type: 'contract', contract: token.contract }, name, signers: [signer], policies: [limitPolicy], validUntil: null };
}

/** What a limit policy is set up with. */
export type LimitSetting = { units: bigint; periodLedgers: number };

/** A period in plain words. Ledgers close about every five seconds, so every figure is "about". */
export function periodWords(ledgers: number): string {
  if (ledgers === LEDGERS_PER_DAY) return 'about a day';
  if (ledgers % LEDGERS_PER_DAY === 0) return `about ${ledgers / LEDGERS_PER_DAY} days`;
  const hours = Math.round((ledgers * 5) / 3600);
  return hours < 1 ? 'less than an hour' : hours === 1 ? 'about an hour' : `about ${hours} hours`;
}

export type LimitStatus = {
  limit: bigint;
  periodLedgers: number;
  /** Counted within the period that ends now. */
  spent: bigint;
  /** What a payment may still be. Never below zero. */
  left: bigint;
  /** True when the policy cannot count another payment in this period, whatever its size. */
  full: boolean;
};

/**
 * What is left of a limit. The policy counts each payment for `periodLedgers` after its own ledger.
 * A payment lands in a later ledger than the one this was read at, so the policy may have let go
 * of more by then: the answer here is never more than the policy will allow.
 */
export function limitStatus(data: LimitData, latestLedger: number): LimitStatus {
  const cutoff = Math.max(0, latestLedger - data.periodLedgers);
  let spent = 0n;
  let counted = 0;
  for (const entry of data.spent) {
    if (entry.ledger > cutoff) { spent += entry.units; counted++; }
  }
  return {
    limit: data.limit,
    periodLedgers: data.periodLedgers,
    spent,
    left: data.limit > spent ? data.limit - spent : 0n,
    full: counted >= MAX_LIMIT_ENTRIES,
  };
}

// ---------------------------------------------------------------------------------------------
// The lock-out guard. The wallet's contract accepts a change that leaves no usable key, and the
// wallet is then closed for good. So the app refuses to build such a change.
// ---------------------------------------------------------------------------------------------

export type RuleChange =
  | { type: 'add-rule'; rule: Omit<WalletRule, 'id'> }
  | { type: 'remove-rule'; id: number }
  | { type: 'add-signer'; ruleId: number; signer: RuleSigner }
  | { type: 'remove-signer'; ruleId: number; signer: RuleSigner };

export type GuardProblem =
  | 'unknown-rule'
  | 'scope-not-supported'
  | 'name-too-long'
  | 'no-key'
  | 'key-twice'
  | 'key-already-there'
  | 'key-not-there'
  | 'too-many-keys'
  | 'too-many-policies'
  | 'several-keys-without-policy'
  | 'fewer-keys-on-shared-rule'
  | 'policy-on-open-rule'
  | 'end-on-open-rule'
  | 'last-way-in'
  | 'no-way-in-at-hand';

export type GuardResult =
  /** The rules as they will be. A rule that is added carries NEW_RULE_ID. */
  | { ok: true; after: WalletRule[] }
  | { ok: false; problem: GuardProblem; message: string };

const MESSAGE: Record<GuardProblem, string> = {
  'unknown-rule': 'The wallet has no rule with this number.',
  'scope-not-supported': 'This wallet only builds rules for every call or for one contract.',
  'name-too-long': `A rule's name can be at most ${MAX_RULE_NAME_BYTES} bytes long.`,
  'no-key': 'A rule needs a key that can sign under it.',
  'key-twice': 'The same key is listed twice.',
  'key-already-there': 'This key is already on the rule.',
  'key-not-there': 'This key is not on the rule.',
  'too-many-keys': `A rule can hold at most ${MAX_RULE_SIGNERS} keys.`,
  'too-many-policies': `A rule can hold at most ${MAX_RULE_POLICIES} policies.`,
  'several-keys-without-policy':
    'A rule without a policy needs every one of its keys for each signature. A second key there would not be a second way in: it would make the wallet need both keys every time. Give the new key a rule of its own.',
  'fewer-keys-on-shared-rule':
    'This rule needs all of its keys for each signature. With one key taken off, the others could sign without it. Remove the whole rule instead, and add a new one if it is still wanted.',
  'policy-on-open-rule': 'A rule that covers every call must stay free of policies, or the wallet could no longer change its own rules.',
  'end-on-open-rule': 'A rule that covers every call must not have an end date, or the wallet would close on that date.',
  'last-way-in': 'This would remove the last key that can open the wallet. The wallet would be locked for good.',
  'no-way-in-at-hand':
    'After this change, none of the keys you are using now could open the wallet. Add and test another way in first.',
};

function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const point = char.codePointAt(0) ?? 0;
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Problems of one rule taken by itself, as it would be after the change. */
function ruleProblem(rule: Omit<WalletRule, 'id'>, kinds: KeyKinds | null): GuardProblem | null {
  if (rule.scope.type === 'other') return 'scope-not-supported';
  if (utf8Length(rule.name) > MAX_RULE_NAME_BYTES) return 'name-too-long';
  if (rule.signers.length === 0) return 'no-key';
  if (new Set(rule.signers.map(signerKey)).size !== rule.signers.length) return 'key-twice';
  if (rule.signers.length > MAX_RULE_SIGNERS) return 'too-many-keys';
  if (rule.policies.length > MAX_RULE_POLICIES) return 'too-many-policies';
  if (rule.scope.type === 'any' && rule.policies.length > 0) return 'policy-on-open-rule';
  if (rule.scope.type === 'any' && rule.validUntil !== null) return 'end-on-open-rule';
  // One rule is meant to need two keys: a passkey together with a post-quantum key. It is no way
  // in and takes none away, so the lock-out check below is the same with or without it.
  if (rule.policies.length === 0 && rule.signers.length > 1 && !(kinds && isPairRule(rule, kinds))) return 'several-keys-without-policy';
  return null;
}

/**
 * Checks a change before it is built. `held` are the keys the person has at hand right now:
 * the passkey that is signed in, or during recovery the code and the new passkey.
 * `allow.pairs` names the verifiers when the caller means to build a rule for a passkey and a
 * post-quantum key together. Without it every rule that needs several keys is refused.
 */
export function checkRuleChange(rules: WalletRule[], change: RuleChange, held: RuleSigner[], allow?: { pairs: KeyKinds }): GuardResult {
  const refuse = (problem: GuardProblem): GuardResult => ({ ok: false, problem, message: MESSAGE[problem] });
  let after: WalletRule[];
  let touched: Omit<WalletRule, 'id'> | null = null;

  if (change.type === 'add-rule') {
    touched = change.rule;
    after = [...rules, { ...change.rule, signers: [...change.rule.signers], policies: [...change.rule.policies], id: NEW_RULE_ID }];
  } else if (change.type === 'remove-rule') {
    if (!rules.some((rule) => rule.id === change.id)) return refuse('unknown-rule');
    after = rules.filter((rule) => rule.id !== change.id);
  } else {
    const rule = rules.find((candidate) => candidate.id === change.ruleId);
    if (!rule) return refuse('unknown-rule');
    const there = holds(rule, change.signer);
    if (change.type === 'add-signer' && there) return refuse('key-already-there');
    if (change.type === 'remove-signer' && !there) return refuse('key-not-there');
    // A rule without a policy needs every one of its keys. Taking one off does not remove a way
    // in: it lets the remaining keys do alone what took all of them before.
    if (change.type === 'remove-signer' && rule.policies.length === 0 && rule.signers.length > 1) return refuse('fewer-keys-on-shared-rule');
    const changed: WalletRule = {
      ...rule,
      signers: change.type === 'add-signer' ? [...rule.signers, change.signer] : rule.signers.filter((other) => !sameSigner(other, change.signer)),
    };
    touched = changed;
    after = rules.map((candidate) => (candidate.id === rule.id ? changed : candidate));
  }

  const problem = touched ? ruleProblem(touched, allow ? allow.pairs : null) : null;
  if (problem) return refuse(problem);

  const open = waysIn(after);
  if (open.length === 0) return refuse('last-way-in');
  if (!open.some((rule) => held.some((key) => holds(rule, key)))) return refuse('no-way-in-at-hand');
  return { ok: true, after };
}

function sameContent(a: Omit<WalletRule, 'id'>, b: Omit<WalletRule, 'id'>): boolean {
  const scope = (rule: Omit<WalletRule, 'id'>) =>
    rule.scope.type === 'any' ? 'any' : rule.scope.type === 'contract' ? `contract:${rule.scope.contract}` : `other:${rule.scope.label}`;
  const sorted = (items: string[]) => [...items].sort().join('|');
  return scope(a) === scope(b) && a.name === b.name && a.validUntil === b.validUntil
    && sorted(a.signers.map(signerKey)) === sorted(b.signers.map(signerKey))
    && sorted(a.policies) === sorted(b.policies);
}

export type ChangeOutcome = {
  /** True when the rules on the network are exactly what the review promised. */
  ok: boolean;
  /** The number the network gave an added rule. */
  newRuleId: number | null;
  /** What differs, in plain words. Empty when ok. */
  differences: string[];
};

/** After a change was confirmed: are the rules now what was promised? `promised` is the guard's `after`. */
export function compareRules(promised: WalletRule[], actual: WalletRule[]): ChangeOutcome {
  const differences: string[] = [];
  const known = new Set<number>();
  let newRuleId: number | null = null;
  for (const rule of promised.filter((candidate) => candidate.id !== NEW_RULE_ID)) {
    known.add(rule.id);
    const found = actual.find((candidate) => candidate.id === rule.id);
    if (!found) differences.push(`Rule ${rule.id} ("${rule.name}") is missing.`);
    else if (!sameContent(rule, found)) differences.push(`Rule ${rule.id} ("${rule.name}") is not as expected.`);
  }
  const extra = actual.filter((candidate) => !known.has(candidate.id));
  for (const rule of promised.filter((candidate) => candidate.id === NEW_RULE_ID)) {
    const at = extra.findIndex((candidate) => sameContent(rule, candidate));
    if (at < 0) { differences.push(`The new rule "${rule.name}" is not there.`); continue; }
    newRuleId = (extra[at] as WalletRule).id;
    extra.splice(at, 1);
  }
  for (const rule of extra) differences.push(`There is a rule that was not expected: ${rule.id} ("${rule.name}").`);
  return { ok: differences.length === 0, newRuleId, differences };
}

/** The verifier contracts, which tell what kind of key a signer is. */
export type KeyKinds = {
  webauthnVerifier: string;
  ed25519Verifier: string;
  /** The verifier of post-quantum (ML-DSA) signatures. Left out: such keys count as unknown. */
  postQuantumVerifier?: string;
};

export type KeyKind = 'passkey' | 'code' | 'post-quantum' | 'other';

export function signerKind(signer: RuleSigner, kinds: KeyKinds): KeyKind {
  if (signer.type !== 'key') return 'other';
  if (signer.verifier === kinds.webauthnVerifier) return 'passkey';
  if (signer.verifier === kinds.ed25519Verifier) return 'code';
  if (kinds.postQuantumVerifier !== undefined && signer.verifier === kinds.postQuantumVerifier) return 'post-quantum';
  return 'other';
}

// ---------------------------------------------------------------------------------------------
// A passkey and a post-quantum key together. The one rule in this wallet that is meant to need
// two keys: every call, no policy, no end, exactly one passkey and one post-quantum key. The
// passkey keeps its own way in beside it, so this rule adds a second signature where the wallet
// chooses to use it and can never lock anything.
// ---------------------------------------------------------------------------------------------

/** The name such a rule gets. The contract does not read names. */
export const POST_QUANTUM_RULE_NAME = 'post-quantum';

export function isPairRule(rule: Omit<WalletRule, 'id'>, kinds: KeyKinds): boolean {
  if (rule.scope.type !== 'any' || rule.policies.length !== 0 || rule.validUntil !== null || rule.signers.length !== 2) return false;
  const found = rule.signers.map((signer) => signerKind(signer, kinds));
  return found.includes('passkey') && found.includes('post-quantum');
}

/** A new rule for a passkey and a post-quantum key together. */
export function newPairRule(passkey: RuleSigner, postQuantum: RuleSigner): Omit<WalletRule, 'id'> {
  return { scope: { type: 'any' }, name: POST_QUANTUM_RULE_NAME, signers: [passkey, postQuantum], policies: [], validUntil: null };
}

export type PairRule = {
  rule: WalletRule;
  passkey: RuleSigner;
  postQuantum: RuleSigner;
  /** True when the passkey of the rule is the one in use. */
  mine: boolean;
  /** True when the rule's post-quantum key is the one this browser holds. */
  here: boolean;
};

/**
 * Every rule of the wallet that needs a passkey and a post-quantum key together, lowest number
 * first. `signer` is the passkey in use, `held` the post-quantum key this browser has for it.
 */
export function pairRulesOf(rules: WalletRule[], signer: RuleSigner | null, held: RuleSigner | null, kinds: KeyKinds): PairRule[] {
  return rules.filter((rule) => isPairRule(rule, kinds)).sort(byId).map((rule) => {
    const passkey = rule.signers.find((key) => signerKind(key, kinds) === 'passkey') as RuleSigner;
    const postQuantum = rule.signers.find((key) => signerKind(key, kinds) === 'post-quantum') as RuleSigner;
    return {
      rule, passkey, postQuantum,
      mine: signer !== null && sameSigner(passkey, signer),
      here: held !== null && sameSigner(postQuantum, held),
    };
  });
}

/**
 * Who can open the wallet, one line per way in. For the review of a rule change:
 * "After this change the wallet can be opened by: …".
 */
export function describeWaysIn(rules: WalletRule[], held: RuleSigner[], kinds: KeyKinds): string[] {
  // A way in that is about to be added has no number yet. It is listed last.
  const order = (rule: WalletRule): number => (rule.id === NEW_RULE_ID ? Number.MAX_SAFE_INTEGER : rule.id);
  return waysIn(rules).sort((a, b) => order(a) - order(b)).map((rule) => {
    const signer = rule.signers[0] as RuleSigner;
    const mine = held.some((key) => sameSigner(key, signer));
    switch (signerKind(signer, kinds)) {
      case 'passkey': return mine ? 'The passkey you are using now' : 'Another passkey';
      case 'code': return mine ? 'The recovery code you entered' : 'A recovery code';
      case 'post-quantum': return 'A post-quantum key, by itself';
      case 'other': return signer.type === 'address'
        ? `The account or contract ${truncateMiddle(signer.address)}`
        : `A key of a kind this wallet does not know (checked by ${truncateMiddle(signer.verifier)})`;
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Keys. A rule is how the contract thinks. A person thinks in keys: "my passkey", "my recovery
// code", "the passkey on my old phone". These helpers turn the rules into that view.
// ---------------------------------------------------------------------------------------------

/** The name of the rule a recovery code gets. The contract does not read names. They are for people and for this app. */
export const RECOVERY_CODE_RULE_NAME = 'recovery code';
/** The name of the rule a passkey gets that was added after the wallet was created. */
export const LATER_PASSKEY_RULE_NAME = 'passkey';

/**
 * A new way in for one key: every call, no policy, no end, this key alone.
 * A second key never goes onto an existing rule. A rule without a policy needs all of its keys.
 */
export function newWayInRule(signer: RuleSigner, name: string): Omit<WalletRule, 'id'> {
  return { scope: { type: 'any' }, name, signers: [signer], policies: [], validUntil: null };
}

/** Every rule a key is on, lowest number first. */
export const rulesOfKey = (rules: WalletRule[], signer: RuleSigner): WalletRule[] => rules.filter((rule) => holds(rule, signer)).sort(byId);

export type WalletKey = {
  signer: RuleSigner;
  kind: KeyKind;
  /** True when this is a key the person is using right now. */
  mine: boolean;
  /** "This passkey", "A recovery code", "Another passkey". */
  label: string;
  /** Every rule the key is on, lowest number first. */
  rules: WalletRule[];
  /** True when the key can open the wallet by itself. */
  opens: boolean;
  /** What the key can do, one entry per rule, the way in first. */
  can: string[];
  /**
   * The rules to remove so that the key can do nothing any more, in the order to remove them:
   * a rule shared with a post-quantum key first, then limits, the way in last. Null when the key
   * shares a rule of any other kind with another key. This app does not take such a rule apart.
   */
  removal: number[] | null;
};

/**
 * Every key of the wallet with everything it can do. A key that lost its way in but kept a
 * limit rule still shows up here: it can still pay under that rule.
 */
export function keysOf(
  rules: WalletRule[], held: RuleSigner[], kinds: KeyKinds, context: { tokens: TokenInfo[]; limitPolicy: string },
): WalletKey[] {
  const seen = new Map<string, RuleSigner>();
  for (const rule of [...rules].sort(byId)) {
    for (const signer of rule.signers) if (!seen.has(signerKey(signer))) seen.set(signerKey(signer), signer);
  }
  const keys = [...seen.values()].map((signer): WalletKey => {
    const own = rulesOfKey(rules, signer);
    const kind = signerKind(signer, kinds);
    const mine = held.some((key) => sameSigner(key, signer));
    const label = kind === 'passkey' ? (mine ? 'This passkey' : 'Another passkey')
      : kind === 'code' ? (mine ? 'The recovery code you entered' : 'A recovery code')
        : kind === 'post-quantum' ? (mine ? 'This browser\'s post-quantum key' : 'A post-quantum key')
          : signer.type === 'address' ? `The account or contract ${truncateMiddle(signer.address)}`
            : `A key of a kind this wallet does not know (checked by ${truncateMiddle(signer.verifier)})`;
    const say = (rule: WalletRule): string => {
      if (isPairRule(rule, kinds)) {
        return kind === 'post-quantum' ? `signs together with a passkey, never by itself (rule ${rule.id})` : `signs together with a post-quantum key (rule ${rule.id})`;
      }
      if (rule.signers.length > 1) return `signs under rule ${rule.id} together with ${rule.signers.length - 1} other ${rule.signers.length === 2 ? 'key' : 'keys'}`;
      if (isWayIn(rule)) return `can open the wallet (rule ${rule.id})`;
      const scope = rule.scope;
      if (scope.type === 'contract' && rule.policies.includes(context.limitPolicy)) {
        const token = context.tokens.find((candidate) => candidate.contract === scope.contract);
        return `spending limit on ${token ? token.symbol : truncateMiddle(scope.contract)} (rule ${rule.id})`;
      }
      return `signs under rule ${rule.id} ("${rule.name}")`;
    };
    const first = [...own.filter(isWayIn), ...own.filter((rule) => !isWayIn(rule))];
    // A rule for a passkey and a post-quantum key goes as a whole: the post-quantum key is on no other rule.
    const pairs = own.filter((rule) => isPairRule(rule, kinds));
    const apart = own.filter((rule) => !isPairRule(rule, kinds));
    return {
      signer, kind, mine, label, rules: own,
      opens: own.some(isWayIn),
      can: first.map(say),
      removal: apart.some((rule) => rule.signers.length > 1)
        ? null
        : [...pairs, ...apart.filter((rule) => !isWayIn(rule)), ...apart.filter(isWayIn)].map((rule) => rule.id),
    };
  });
  // The person's own keys first, then in the order of their first rule.
  return keys.sort((a, b) => Number(b.mine) - Number(a.mine) || (a.rules[0]?.id ?? 0) - (b.rules[0]?.id ?? 0));
}
