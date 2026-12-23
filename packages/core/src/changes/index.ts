// Changes to the wallet's own rules: setting and removing a spending limit, adding a recovery
// code or another passkey, and removing a rule (which is how a key is taken off the wallet).
// They go through the same flow as a payment: prepare, review, confirm. Three things are added:
// - before anything is built, the lock-out guard is asked,
// - the network's preview must be exactly the expected call on this wallet and nothing else,
// - after the network confirmed, the rules are read again and compared with what was promised.
import { formatUnits } from '../amount/index.ts';
import { decodeCall } from '../decode/index.ts';
import type { CallSummary, SimulationRecord } from '../decode/index.ts';
import type { FeePayer, HostCall } from '../fees/index.ts';
import type { TokenInfo } from '../network/index.ts';
import { createFlow } from '../pipeline/flow.ts';
import type { Flow, FlowState } from '../pipeline/flow.ts';
import { assessCall } from '../risk/index.ts';
import type { Risk } from '../risk/index.ts';
import {
  LATER_PASSKEY_RULE_NAME, RECOVERY_CODE_RULE_NAME, checkRuleChange, chooseRule, compareRules, describeWaysIn, holds, isPairRule, isWayIn, limitRuleFor,
  newLimitRule, newPairRule, newWayInRule, periodWords, signerKind, waysIn,
} from '../rules/index.ts';
import type { ChangeOutcome, KeyKinds, LimitSetting, RuleChange, RuleSigner, RulesPort, WalletRule } from '../rules/index.ts';

// The engine is checked without browser or Node typings, so the one timer it uses is declared here.
declare function setTimeout(run: () => void, ms: number): unknown;

/** What the person asked for. */
export type RuleRequest =
  | { type: 'set-limit'; token: TokenInfo; units: bigint; periodLedgers: number }
  | { type: 'remove-limit'; token: TokenInfo }
  /** A recovery code becomes a second way in. `key` is the code's public half. The code itself never comes here. */
  | { type: 'add-code'; key: RuleSigner }
  /** Another passkey becomes one more way in. `key` is the new passkey as the wallet's rules will list it. */
  | { type: 'add-passkey'; key: RuleSigner }
  /**
   * A post-quantum key joins the passkey that is signed in, under a rule that needs both. `key` is
   * the new key as the wallet's rules will list it. The passkey keeps its own way in.
   */
  | { type: 'add-post-quantum'; key: RuleSigner }
  /** One rule goes. Taking a key off the wallet is this, once for every rule the key is on. */
  | { type: 'remove-rule'; ruleId: number };

/** Implemented by the app with the smart-account library and the Stellar SDK. */
export interface RuleChangePort {
  /**
   * Builds the call for a change, lets the network preview it and gets the signature ready,
   * to be made under rule `ruleId`. Opens no device prompt.
   */
  prepare(wallet: string, change: RuleChange, options: { ruleId: number; limit: LimitSetting | null }): Promise<{
    handle: string;
    simulation: SimulationRecord;
    /** Ledger after which the signature is no longer accepted. */
    expiresAtLedger: number;
  }>;
  /** Opens the device prompt before doing anything else. A handle can be signed once. */
  sign(handle: string): Promise<HostCall>;
  discard(handle: string): void;
}

/** A rule change that is ready for review. */
export type ChangeReview = {
  intent: RuleRequest;
  /** One sentence: what will be different. */
  effect: string;
  change: RuleChange;
  /** The wallet's rules as they will be. */
  after: WalletRule[];
  /** Who can open the wallet after the change, one line each. */
  waysIn: string[];
  summary: CallSummary;
  risks: Risk[];
  blocked: boolean;
  /** The rule the signature is made under. */
  ruleId: number;
  resourceFee: bigint;
  feePaidBy: FeePayer['kind'];
  expiresAtLedger: number;
};

export type RuleChanges = Flow<RuleRequest, ChangeReview, ChangeOutcome>;
export type RuleChangesState = FlowState<ChangeReview, ChangeOutcome>;

export type RuleChangesOptions = {
  wallet: string;
  rules: RulesPort;
  changes: RuleChangePort;
  fees: FeePayer;
  /** The key that signs: the passkey that is signed in. Null when it is not known. */
  signer: () => RuleSigner | null;
  /** The spending-limit policy contract and the verifier contracts. */
  limitPolicy: string;
  kinds: KeyKinds;
  /** The wallet's token list, for amounts in the review. */
  tokens: TokenInfo[];
  /** Called once a change is confirmed, whatever the second look finds. */
  onChanged?: () => void;
  now?: () => number;
  staleAfterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** How often the rules are read after a change before a difference is reported. */
  verifyAttempts?: number;
  verifyDelayMs?: number;
};

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });

/** Guard refusals that are about being locked out. The rest are requests that make no sense as things are. */
const LOCK_OUT = ['last-way-in', 'no-way-in-at-hand', 'several-keys-without-policy', 'policy-on-open-rule', 'end-on-open-rule'];

/** The wallet function each kind of change is made with. */
const FUNCTION: Record<RuleChange['type'], string> = {
  'add-rule': 'add_context_rule',
  'remove-rule': 'remove_context_rule',
  'add-signer': 'add_signer',
  'remove-signer': 'remove_signer',
};

/** A request in one sentence. */
export function describeRequest(request: RuleRequest): string {
  if (request.type === 'add-code') return 'Adds a recovery code: a second key that can open this wallet by itself.';
  if (request.type === 'add-passkey') return 'Adds a passkey: one more key that can open this wallet by itself.';
  if (request.type === 'add-post-quantum') {
    return 'Adds a post-quantum key to this wallet, under a rule that needs this passkey and that key together. Payments from this browser can then carry both signatures.';
  }
  if (request.type === 'remove-rule') return `Removes rule ${request.ruleId} from this wallet.`;
  const symbol = request.token.symbol;
  if (request.type === 'set-limit') {
    return `Payments of ${symbol} from this wallet: at most ${formatUnits(request.units, request.token.decimals)} ${symbol} within ${periodWords(request.periodLedgers)}.`;
  }
  return `The spending limit on ${symbol} is removed. Payments of ${symbol} from this wallet are no longer limited.`;
}

/** Whose key a rule belongs to, for a sentence: "this passkey", "another passkey", "the recovery code". */
function ownerWords(rule: WalletRule, signer: RuleSigner, kinds: KeyKinds): string {
  const key = rule.signers[0];
  if (!key || rule.signers.length !== 1) return 'several keys';
  if (holds(rule, signer)) return 'this passkey';
  const kind = signerKind(key, kinds);
  return kind === 'passkey' ? 'another passkey' : kind === 'code' ? 'the recovery code' : 'another key';
}

/** What removing one rule means, in one sentence. */
function describeRemoval(rule: WalletRule, signer: RuleSigner, context: { kinds: KeyKinds; tokens: TokenInfo[]; limitPolicy: string }): string {
  if (isPairRule(rule, context.kinds)) {
    const whose = holds(rule, signer) ? 'this passkey' : 'another passkey';
    return `Removes the rule under which ${whose} and a post-quantum key sign together (rule ${rule.id}). That post-quantum key can no longer sign for this wallet. The passkey stays as it is.`;
  }
  const owner = ownerWords(rule, signer, context.kinds);
  if (isWayIn(rule)) {
    return owner === 'the recovery code'
      ? `Removes the recovery code (rule ${rule.id}). The code can no longer open this wallet.`
      : `Removes ${owner} as a way into this wallet (rule ${rule.id}). That key can no longer open the wallet or change it.`;
  }
  const scope = rule.scope;
  if (scope.type === 'contract' && rule.policies.includes(context.limitPolicy)) {
    const token = context.tokens.find((candidate) => candidate.contract === scope.contract);
    const symbol = token ? token.symbol : 'one token';
    return owner === 'this passkey'
      ? `The spending limit on ${symbol} is removed. Payments of ${symbol} from this wallet are no longer limited.`
      : `Removes the rule that lets ${owner} pay ${symbol} within a spending limit (rule ${rule.id}). That key can no longer pay ${symbol} under it. The limit goes with the rule: it does not pass to any other key.`;
  }
  return `Removes rule ${rule.id} ("${rule.name}"), which belongs to ${owner}.`;
}

export function createRuleChanges(options: RuleChangesOptions): RuleChanges {
  const { wallet, rules, changes, fees, limitPolicy } = options;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const verifyAttempts = options.verifyAttempts ?? 5;
  const verifyDelayMs = options.verifyDelayMs ?? 1500;

  return createFlow<RuleRequest, ChangeReview, ChangeOutcome>({
    async prepare(intent) {
      if (intent.type === 'set-limit') {
        if (typeof intent.units !== 'bigint' || intent.units <= 0n) throw named('ChangeNotPossible', 'A limit must be more than zero.');
        if (!Number.isInteger(intent.periodLedgers) || intent.periodLedgers <= 0) throw named('ChangeNotPossible', 'A limit needs a period.');
      }
      const signer = options.signer();
      if (!signer) throw named('ChangeNotPossible', 'The key that is signed in could not be told. Sign out and in again.');

      const read = await rules.list(wallet);
      let change: RuleChange;
      let limit: LimitSetting | null = null;
      let effect = describeRequest(intent);
      const cautions: Risk[] = [];
      if (intent.type === 'add-code') {
        const key = intent.key;
        if (key.type !== 'key' || signerKind(key, options.kinds) !== 'code') throw named('ChangeNotPossible', 'This is not the key of a recovery code.');
        if (read.rules.some((rule) => holds(rule, key))) throw named('ChangeNotPossible', 'This code is already a key of this wallet.');
        // One code at a time. Two codes would be two papers to keep safe, and nobody could tell which one a given paper is.
        if (waysIn(read.rules).some((rule) => signerKind(rule.signers[0] as RuleSigner, options.kinds) === 'code')) {
          throw named('ChangeNotPossible', 'This wallet already has a recovery code. Remove it first, then add the new one.');
        }
        change = { type: 'add-rule', rule: newWayInRule(key, RECOVERY_CODE_RULE_NAME) };
        cautions.push({
          code: 'adds-way-in', level: 'caution',
          title: 'Whoever has this code can do everything with this wallet.',
          detail: 'The code is a second key, as strong as your passkey. It needs no device and no fingerprint. Keep it offline. Nobody who helps you will ever need it.',
        });
      } else if (intent.type === 'add-passkey') {
        const key = intent.key;
        if (key.type !== 'key' || signerKind(key, options.kinds) !== 'passkey') throw named('ChangeNotPossible', 'This is not the key of a passkey.');
        if (read.rules.some((rule) => holds(rule, key))) throw named('ChangeNotPossible', 'This passkey is already a key of this wallet.');
        // Its own rule, never a place on an existing one: a rule without a policy needs every one of its keys.
        change = { type: 'add-rule', rule: newWayInRule(key, LATER_PASSKEY_RULE_NAME) };
        cautions.push({
          code: 'adds-way-in', level: 'caution',
          title: 'The new passkey can do everything with this wallet.',
          detail: 'It is as strong as the passkey you use now. It can pay, change limits and remove other keys, this one included. It starts with no spending limits.',
        });
      } else if (intent.type === 'add-post-quantum') {
        const key = intent.key;
        if (key.type !== 'key' || signerKind(key, options.kinds) !== 'post-quantum') throw named('ChangeNotPossible', 'This is not a post-quantum key this wallet can use.');
        if (signerKind(signer, options.kinds) !== 'passkey') throw named('ChangeNotPossible', 'A post-quantum key is added beside a passkey. Sign in with a passkey first.');
        if (read.rules.some((rule) => holds(rule, key))) throw named('ChangeNotPossible', 'This post-quantum key is already a key of this wallet.');
        // The passkey must keep a way in of its own. The new rule is an addition, never the only rule the passkey has.
        if (!waysIn(read.rules).some((rule) => holds(rule, signer))) {
          throw named('ChangeNotPossible', 'The passkey that is signed in cannot open this wallet by itself, so nothing is added beside it.');
        }
        change = { type: 'add-rule', rule: newPairRule(signer, key) };
        cautions.push({
          code: 'adds-pair-rule', level: 'info',
          title: 'Your passkey keeps working by itself.',
          detail: 'This adds a second signature to payments from this browser. It does not yet protect the wallet from a quantum computer: for that the wallet would have to refuse the passkey alone, and this build does not offer that.',
        });
      } else if (intent.type === 'remove-rule') {
        const rule = read.rules.find((candidate) => candidate.id === intent.ruleId);
        if (!rule) throw named('ChangeNotPossible', `The wallet has no rule ${intent.ruleId} any more. Read the keys again.`);
        change = { type: 'remove-rule', id: rule.id };
        effect = describeRemoval(rule, signer, { kinds: options.kinds, tokens: options.tokens, limitPolicy });
        if (isWayIn(rule)) {
          const left = waysIn(read.rules).length - 1;
          cautions.push(left === 1 ? {
            code: 'one-way-in-left', level: 'caution',
            title: 'After this, one key is left that can open the wallet.',
            detail: 'If that key is lost, nothing and nobody can open the wallet again. Add a recovery code once this is done.',
          } : {
            code: 'removes-way-in', level: 'caution',
            title: 'This takes away a key that can open the wallet.',
            detail: 'It cannot be put back. The same key could only be added again as a new one.',
          });
        }
      } else {
        const existing = limitRuleFor(read.rules, intent.token.contract, signer, limitPolicy, read.latestLedger);
        if (intent.type === 'set-limit') {
          if (existing) throw named('ChangeNotPossible', `${intent.token.symbol} already has a spending limit. Remove it first, then set the new one.`);
          change = { type: 'add-rule', rule: newLimitRule(intent.token, signer, limitPolicy) };
          limit = { units: intent.units, periodLedgers: intent.periodLedgers };
        } else {
          if (!existing) throw named('ChangeNotPossible', `${intent.token.symbol} has no spending limit to remove.`);
          change = { type: 'remove-rule', id: existing.id };
        }
      }

      // The guard, before anything is built.
      // A rule that needs two keys passes it only for the one request that means to build such a rule.
      const guard = checkRuleChange(read.rules, change, [signer], intent.type === 'add-post-quantum' ? { pairs: options.kinds } : undefined);
      if (!guard.ok) throw named(LOCK_OUT.includes(guard.problem) ? 'WouldLockWallet' : 'ChangeNotPossible', guard.message);

      // A change to the wallet is a call to the wallet itself, signed under this key's own way in.
      const way = chooseRule(read.rules, { signer, contract: wallet, fn: FUNCTION[change.type], limitPolicy, latestLedger: read.latestLedger });
      if (!way || way.limited) throw named('ChangeNotPossible', 'The key that is signed in cannot change this wallet by itself.');

      const prepared = await changes.prepare(wallet, change, { ruleId: way.rule.id, limit });
      try {
        const summary = decodeCall(prepared.simulation, { wallet, tokens: options.tokens });
        const risks = assessCall({ wallet, summary, tokens: options.tokens, balance: null, latestLedger: prepared.simulation.latestLedger, origin: 'wallet' });
        // The preview must be the expected call on this wallet, approved once by this wallet, and nothing else.
        const call = summary.call;
        const removes = change.type === 'remove-rule' ? change.id : null;
        const firstArg = call?.args[0];
        const exact = summary.kind === 'wallet' && call !== null && call.fn === FUNCTION[change.type]
          && summary.approvesTheCall && summary.furtherCalls.length === 0 && summary.otherSigners.length === 0
          && summary.leaving.length === 0 && summary.arriving.length === 0
          && (removes === null || (call.args.length === 1 && firstArg?.type === 'int' && firstArg.value === BigInt(removes)));
        if (!exact) {
          risks.unshift({
            code: 'does-not-match', level: 'block',
            title: 'The prepared transaction is not the change you asked for.',
            detail: 'The network\'s preview shows a different call, or more than this one call. Nothing can be confirmed. Start again.',
          });
        }
        risks.push(...cautions);
        return {
          handle: prepared.handle,
          review: {
            intent,
            effect,
            change,
            after: guard.after,
            waysIn: describeWaysIn(guard.after, [signer], options.kinds),
            summary, risks,
            blocked: risks.some((risk) => risk.level === 'block'),
            ruleId: way.rule.id,
            resourceFee: prepared.simulation.resourceFee,
            feePaidBy: fees.kind,
            expiresAtLedger: prepared.expiresAtLedger,
          },
        };
      } catch (error) {
        try { changes.discard(prepared.handle); } catch { /* nothing to drop */ }
        throw error;
      }
    },
    sign: (handle) => changes.sign(handle),
    discard: (handle) => changes.discard(handle),
    submit: (call: HostCall) => fees.submit(call),
    done: () => { options.onChanged?.(); },
    // The rules are read again. A server can be a moment behind the ledger that just closed, so a
    // difference is believed only after a few tries.
    async verify(review) {
      let outcome: ChangeOutcome = { ok: false, newRuleId: null, differences: [] };
      for (let attempt = 0; attempt < verifyAttempts; attempt++) {
        if (attempt > 0) await sleep(verifyDelayMs);
        outcome = compareRules(review.after, (await rules.list(wallet)).rules);
        if (outcome.ok) break;
      }
      return outcome;
    },
  }, { now: options.now, staleAfterMs: options.staleAfterMs });
}
