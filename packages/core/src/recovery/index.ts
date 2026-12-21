// Getting back into a wallet with a recovery code, when no passkey for it is at hand.
//
// A recovery code is a second key of the wallet, as strong as the passkey. Recovering does not
// move the wallet and does not replace anything: the code approves one change, which adds a
// new passkey on this device as one more way in. After that the wallet is opened with the new
// passkey, and the code goes back into the drawer.
//
// The order is fixed, and nothing is skipped:
//   check    the address and the code are read, the wallet's rules are read from the network,
//            and the code must be a way in right now. Nothing is created, nothing is signed.
//   confirm  the device prompt for the new passkey opens first, inside the press. Then the
//            lock-out guard, the network's preview of the one call, the code's signature,
//            the fee payer, a second look at the rules, and the wallet is opened.
//
// The code is kept in memory from "check" to the end and nowhere else. This module never
// stores it, never puts it into a message and never hands it to anything but the one port
// function that signs.
import { parseAddress } from '../address/index.ts';
import { decodeStrKey } from '../address/strkey.ts';
import type { Wallet } from '../account/index.ts';
import { decodeCall } from '../decode/index.ts';
import type { SimulationRecord } from '../decode/index.ts';
import { explainError } from '../errors/index.ts';
import type { ExplainedError } from '../errors/index.ts';
import type { FeePayer, HostCall, Submitted } from '../fees/index.ts';
import type { TokenInfo } from '../network/index.ts';
import {
  LATER_PASSKEY_RULE_NAME, checkRuleChange, chooseRule, compareRules, describeWaysIn, holds, isWayIn, newWayInRule, signerKind,
} from '../rules/index.ts';
import type { ChangeOutcome, KeyKinds, RuleSigner, RulesPort, WalletRule } from '../rules/index.ts';

// The engine is checked without browser or Node typings, so the one timer it uses is declared here.
declare function setTimeout(run: () => void, ms: number): unknown;

// ---------------------------------------------------------------------------------------------
// The code as text.
// ---------------------------------------------------------------------------------------------

/** A code is 56 characters. It is shown and typed in groups of this size. */
export const CODE_GROUP_SIZE = 4;
export const CODE_GROUPS = 14;
/** How many groups are typed back before a new code counts as written down. */
export const GROUPS_TO_TYPE_BACK = 2;

export type CodeProblem = 'empty' | 'not-a-code' | 'wrong-length' | 'mistyped';

export type ReadCode =
  | { ok: true; code: string }
  | { ok: false; problem: CodeProblem; message: string };

const CODE_LENGTH = CODE_GROUP_SIZE * CODE_GROUPS;

const CODE_MESSAGE: Record<Exclude<CodeProblem, 'wrong-length'>, string> = {
  'empty': 'Enter the recovery code.',
  'not-a-code': 'This is not a recovery code. A code starts with S and has 56 characters: 14 groups of four.',
  'mistyped': 'This code does not check out. A character is wrong. Compare it with what you wrote down, group by group.',
};

/** Spaces, line breaks and dashes are ignored and lower case is accepted: a code is typed from paper. */
const tidy = (text: string): string => text.replace(/[\s-]+/g, '').toUpperCase();

/** Checks a code as typed. Says nothing about whether it opens a wallet. */
export function readCode(text: string): ReadCode {
  const code = tidy(text);
  const fail = (problem: Exclude<CodeProblem, 'wrong-length'>): ReadCode => ({ ok: false, problem, message: CODE_MESSAGE[problem] });
  if (code.length === 0) return fail('empty');
  if (!/^S[A-Z2-7]*$/.test(code)) return fail('not-a-code');
  // The right letters, but too few or too many. The count is said, the code is not repeated.
  if (code.length !== CODE_LENGTH) {
    return { ok: false, problem: 'wrong-length', message: `A code has ${CODE_LENGTH} characters: ${CODE_GROUPS} groups of four. This has ${code.length}. A group is missing or was typed twice.` };
  }
  const decoded = decodeStrKey(code);
  if (!decoded.ok) return fail(decoded.problem === 'checksum' ? 'mistyped' : 'not-a-code');
  return decoded.kind === 'secretSeed' ? { ok: true, code } : fail('not-a-code');
}

/** A code in the groups it is shown in. */
export function codeGroups(code: string): string[] {
  const text = tidy(code);
  const groups: string[] = [];
  for (let at = 0; at < text.length; at += CODE_GROUP_SIZE) groups.push(text.slice(at, at + CODE_GROUP_SIZE));
  return groups;
}

/**
 * Which groups to ask back, as positions from 0. `random` returns a number from 0 up to, not
 * including, 1. The first group is never asked: it starts with the same letter in every code.
 */
export function groupsToAsk(random: () => number, count: number = GROUPS_TO_TYPE_BACK): number[] {
  const open = Array.from({ length: CODE_GROUPS - 1 }, (_, i) => i + 1);
  const asked: number[] = [];
  while (asked.length < count && open.length > 0) {
    const at = Math.min(open.length - 1, Math.max(0, Math.floor(random() * open.length)));
    asked.push(...open.splice(at, 1));
  }
  return asked.sort((a, b) => a - b);
}

/** True when the groups typed back are the code's groups at those positions. */
export function sameGroups(code: string, asked: number[], typed: string[]): boolean {
  const groups = codeGroups(code);
  return asked.length > 0 && asked.length === typed.length
    && asked.every((position, i) => groups[position] !== undefined && groups[position] === tidy(typed[i] ?? ''));
}

// ---------------------------------------------------------------------------------------------
// The way back in.
// ---------------------------------------------------------------------------------------------

/** A passkey that was just made for a wallet that already exists. */
export type NewPasskey = {
  /** The passkey's identifier. Public. */
  id: string;
  /** The passkey as the wallet's rules will list it. */
  key: RuleSigner;
};

/** Implemented by the app with the Stellar SDK, the smart-account library and the browser. */
export interface RecoveryPort {
  /** The public half of a code, as the wallet's rules list it. Throws when the text is not a code. Keeps nothing. */
  keyOf(code: string): RuleSigner;
  /**
   * Is there a wallet of the approved kind at this address, and in which ledger was it made?
   * Null: no such wallet. The ledger goes into the new passkey, so that the passkey alone can
   * find the wallet later.
   */
  locate(wallet: string): Promise<{ createdAtLedger: number } | null>;
  /** Opens the device prompt before doing anything else. Makes a passkey that carries the wallet's address. */
  makePasskey(wallet: string, createdAtLedger: number): Promise<NewPasskey>;
  /** Builds the call that adds `rule` to the wallet and lets the network preview it. Signs nothing. */
  prepare(wallet: string, rule: Omit<WalletRule, 'id'>): Promise<{
    handle: string;
    simulation: SimulationRecord;
    expiresAtLedger: number;
  }>;
  /** Signs the previewed call with the code, under rule `ruleId`. Opens no prompt. Keeps nothing. */
  sign(handle: string, code: string, ruleId: number): Promise<HostCall>;
  discard(handle: string): void;
  /** Opens the wallet with the new passkey, which the wallet now lists under rule `ruleId`. No prompt. */
  open(wallet: string, passkey: NewPasskey, ruleId: number): Promise<Wallet>;
}

export type RecoveryReview = {
  wallet: string;
  /** The rule the code signs under. */
  codeRuleId: number;
  /** Who can open the wallet now, one line each. */
  waysInNow: string[];
  /** Who can open it after the recovery, one line each. */
  waysInAfter: string[];
  feePaidBy: FeePayer['kind'];
};

/** Where a running recovery is. */
export type RecoveryStep = 'passkey' | 'preparing' | 'sending' | 'looking-again' | 'opening';

export type RecoveryState = {
  phase: 'idle' | 'checking' | 'ready' | 'working' | 'done';
  step: RecoveryStep | null;
  review: RecoveryReview | null;
  /** True once a passkey was made in this run. Trying again uses that passkey: no second prompt. */
  passkeyMade: boolean;
  /** Set once the network has confirmed the change. From then on trying again never sends a second one. */
  result: Submitted | null;
  /** The second look at the rules after the change. */
  outcome: ChangeOutcome | null;
  /** The wallet, once it is open. */
  wallet: Wallet | null;
  error: ExplainedError | null;
};

export type Recovery = {
  getState(): RecoveryState;
  subscribe(listener: () => void): () => void;
  /** Reads the address and the code and checks them against the wallet's rules on the network. */
  check(address: string, code: string): Promise<void>;
  /** Call directly from the press. Opens the device prompt at once, unless a passkey was already made. */
  confirm(): Promise<void>;
  /** Back to the start. Forgets the code. A passkey that was already made is forgotten too. */
  reset(): void;
  dispose(): void;
};

export type RecoveryOptions = {
  port: RecoveryPort;
  rules: RulesPort;
  fees: FeePayer;
  limitPolicy: string;
  kinds: KeyKinds;
  tokens: TokenInfo[];
  /** Called once with the open wallet. */
  onOpened?: (wallet: Wallet) => void;
  sleep?: (ms: number) => Promise<void>;
  /** How often the rules are read after the change before the new passkey counts as missing. */
  verifyAttempts?: number;
  verifyDelayMs?: number;
};

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });

const NOT_THIS_CODE = 'This code is not a key that can open this wallet by itself.';

const START: RecoveryState = {
  phase: 'idle', step: null, review: null, passkeyMade: false, result: null, outcome: null, wallet: null, error: null,
};

export function createRecovery(options: RecoveryOptions): Recovery {
  const { port, rules, fees, limitPolicy, kinds } = options;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const verifyAttempts = options.verifyAttempts ?? 5;
  const verifyDelayMs = options.verifyDelayMs ?? 1500;

  let state: RecoveryState = START;
  const listeners = new Set<() => void>();
  let disposed = false;
  // Every check and every reset gets a number. Work that was overtaken must not write its result.
  let run = 0;

  // What a run holds in memory. All of it goes when the run ends, one way or the other.
  let code: string | null = null;
  let codeKey: RuleSigner | null = null;
  let wallet: string | null = null;
  let createdAtLedger = 0;
  let passkey: NewPasskey | null = null;
  /** The rules as they must be after the change. Set once the change was sent. */
  let promised: WalletRule[] | null = null;

  function forget(): void {
    code = null;
    codeKey = null;
    wallet = null;
    createdAtLedger = 0;
    passkey = null;
    promised = null;
  }

  function set(patch: Partial<RecoveryState>): void {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  /** The rule this code opens the wallet under, or the error that says it does not. */
  function wayOf(target: string, key: RuleSigner, list: WalletRule[], latestLedger: number): WalletRule {
    const way = chooseRule(list, { signer: key, contract: target, fn: 'add_context_rule', limitPolicy, latestLedger });
    if (!way || way.limited) throw named('CodeDoesNotOpen', NOT_THIS_CODE);
    return way.rule;
  }

  async function runCheck(addressText: string, codeText: string): Promise<void> {
    const mine = ++run;
    forget();
    set({ ...START, phase: 'checking' });
    try {
      const parsed = parseAddress(addressText);
      if (!parsed.ok) throw named('NotAWallet', parsed.message);
      if (parsed.kind !== 'contract') throw named('NotAWallet', 'This is the address of an account. A wallet\'s address starts with C.');
      const read = readCode(codeText);
      if (!read.ok) throw named('CodeDoesNotOpen', read.message);
      const key = port.keyOf(read.code);
      if (key.type !== 'key' || signerKind(key, kinds) !== 'code') throw named('CodeDoesNotOpen', 'The key of this code has a form this wallet does not use.');

      const found = await port.locate(parsed.text);
      if (disposed || mine !== run) return;
      if (!found) throw named('NotAWallet', 'The network holds no wallet of this app\'s kind at this address.');
      const listed = await rules.list(parsed.text);
      if (disposed || mine !== run) return;

      const way = wayOf(parsed.text, key, listed.rules, listed.latestLedger);
      wallet = parsed.text;
      code = read.code;
      codeKey = key;
      createdAtLedger = found.createdAtLedger;
      set({
        phase: 'ready',
        review: {
          wallet: parsed.text,
          codeRuleId: way.id,
          waysInNow: describeWaysIn(listed.rules, [key], kinds),
          waysInAfter: [...describeWaysIn(listed.rules, [key], kinds), 'A new passkey on this device'],
          feePaidBy: fees.kind,
        },
      });
    } catch (error) {
      if (disposed || mine !== run) return;
      forget();
      set({ ...START, error: explainError(error) });
    }
  }

  /**
   * Reads the rules until they are what was promised and the new passkey's way in is among them.
   * A server can be a moment behind the ledger that just closed, so a difference is believed
   * only after a few tries. `ruleId` is null when the passkey's rule never showed up.
   */
  async function lookAgain(target: string, key: RuleSigner): Promise<{ outcome: ChangeOutcome | null; ruleId: number | null }> {
    let outcome: ChangeOutcome | null = null;
    let ruleId: number | null = null;
    for (let attempt = 0; attempt < verifyAttempts; attempt++) {
      if (attempt > 0) await sleep(verifyDelayMs);
      const actual = (await rules.list(target)).rules;
      outcome = promised ? compareRules(promised, actual) : null;
      ruleId = actual.find((candidate) => isWayIn(candidate) && holds(candidate, key))?.id ?? null;
      if (ruleId !== null && (outcome === null || outcome.ok)) break;
    }
    return { outcome, ruleId };
  }

  async function runConfirm(): Promise<void> {
    if (state.phase !== 'ready' || !wallet || !code || !codeKey) return;
    const mine = run;
    const target = wallet;
    const secret = code;
    const key = codeKey;
    // The device prompt first. Nothing is awaited before this call: a browser refuses a passkey
    // request that does not follow the press at once.
    const making = passkey ? null : port.makePasskey(target, createdAtLedger);
    set({ phase: 'working', step: passkey ? 'preparing' : 'passkey', error: null });
    try {
      if (making) {
        const made = await making;
        if (disposed || mine !== run) return;
        passkey = made;
        set({ passkeyMade: true, step: 'preparing' });
      }
      const mineKey = passkey as NewPasskey;

      if (!promised) {
        const listed = await rules.list(target);
        if (disposed || mine !== run) return;
        // An earlier try may have got as far as the network without this page learning of it.
        const already = listed.rules.find((candidate) => isWayIn(candidate) && holds(candidate, mineKey.key));
        if (!already) {
          const way = wayOf(target, key, listed.rules, listed.latestLedger);
          const rule = newWayInRule(mineKey.key, LATER_PASSKEY_RULE_NAME);
          // The guard. During a recovery the keys at hand are the code and the new passkey.
          const guard = checkRuleChange(listed.rules, { type: 'add-rule', rule }, [key, mineKey.key]);
          if (!guard.ok) throw named('WouldLockWallet', guard.message);
          if (!guard.after.some((candidate) => isWayIn(candidate) && holds(candidate, mineKey.key))) {
            throw named('WouldLockWallet', 'The change would not let the new passkey open the wallet by itself.');
          }

          const prepared = await port.prepare(target, rule);
          let call: HostCall;
          try {
            if (disposed || mine !== run) { port.discard(prepared.handle); return; }
            // The preview must be this one call on this wallet, approved once by this wallet, and nothing else.
            const summary = decodeCall(prepared.simulation, { wallet: target, tokens: options.tokens });
            const exact = summary.kind === 'wallet' && summary.call !== null && summary.call.fn === 'add_context_rule'
              && summary.approvesTheCall && summary.furtherCalls.length === 0 && summary.otherSigners.length === 0
              && summary.leaving.length === 0 && summary.arriving.length === 0;
            if (!exact) throw named('ChangeNotPossible', 'The network\'s preview shows a different call, or more than the one call that adds the passkey. Nothing was signed.');
            set({ step: 'sending' });
            call = await port.sign(prepared.handle, secret, way.id);
          } catch (error) {
            try { port.discard(prepared.handle); } catch { /* nothing to drop */ }
            throw error;
          }
          const result = await fees.submit(call);
          promised = guard.after;
          if (disposed || mine !== run) return;
          set({ result });
        }
      }

      set({ step: 'looking-again' });
      const seen = await lookAgain(target, mineKey.key);
      if (disposed || mine !== run) return;
      set({ outcome: seen.outcome });
      if (seen.ruleId === null) {
        throw named('NotConfirmedYet', 'The new passkey is not in the wallet\'s rules as the network shows them right now.');
      }

      set({ step: 'opening' });
      const opened = await port.open(target, mineKey, seen.ruleId);
      if (disposed || mine !== run) return;
      forget();
      set({ phase: 'done', step: null, wallet: opened });
      options.onOpened?.(opened);
    } catch (error) {
      if (disposed || mine !== run) return;
      set({ phase: 'ready', step: null, error: explainError(error) });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    check(address, codeText) {
      if (disposed || state.phase === 'checking' || state.phase === 'working' || state.phase === 'done') return Promise.resolve();
      return runCheck(address, codeText);
    },
    confirm() {
      if (disposed) return Promise.resolve();
      return runConfirm();
    },
    reset() {
      if (disposed || state.phase === 'working' || state.phase === 'done') return;
      run++;
      forget();
      set(START);
    },
    dispose() {
      disposed = true;
      run++;
      forget();
      listeners.clear();
    },
  };
}
