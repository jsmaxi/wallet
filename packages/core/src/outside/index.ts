// A call that came from outside the wallet, through the same flow as a payment: prepare,
// review, confirm. What is different:
// - the call is not the wallet's own, so nothing about it is taken on trust. The review is
//   built from the network's preview, and the preview must be of the very call that was pasted
// - a call that a rule blocks never gets a signature prepared for it
// - nothing that changes the wallet itself can be confirmed (risk rules, origin "outside")
import { decodeCall, sameCall } from '../decode/index.ts';
import type { CallSummary, Invocation, SimulationRecord } from '../decode/index.ts';
import type { FeePayer, HostCall } from '../fees/index.ts';
import { checkPasted } from '../intake/index.ts';
import type { PastedFacts } from '../intake/index.ts';
import type { LedgerPort } from '../ledger/index.ts';
import type { TokenInfo } from '../network/index.ts';
import { createFlow } from '../pipeline/flow.ts';
import type { Flow, FlowState } from '../pipeline/flow.ts';
import { assessCall } from '../risk/index.ts';
import { sponsorPaysToken } from '../tokens/index.ts';
import type { Risk } from '../risk/index.ts';
import { chooseRule, limitRuleFor } from '../rules/index.ts';
import type { RuleSigner, RulesPort } from '../rules/index.ts';

/** Implemented by the app with the Stellar SDK and the smart-account library. */
export interface OutsideCallPort {
  /** Reads pasted transaction data (base64) into plain facts. Never throws. */
  read(data: string): PastedFacts;
  /**
   * Builds the one contract call in the data, with the fee payer's kind of account as the
   * sender, and lets the network preview it. Nothing is signed and nothing is prepared.
   */
  preview(wallet: string, data: string): Promise<{ handle: string; simulation: SimulationRecord }>;
  /**
   * Gets the signature for a previewed call ready, to be made under rule `ruleId` (null: the
   * signing library chooses). Opens no device prompt. Returns the ledger after which the
   * signature is no longer accepted.
   */
  arm(handle: string, options: { ruleId: number | null }): Promise<{ expiresAtLedger: number }>;
  /** Opens the device prompt before doing anything else. A handle can be signed once. */
  sign(handle: string): Promise<HostCall>;
  discard(handle: string): void;
}

export type OutsideIntent = {
  /** Transaction data in base64, as `readPaste` returned it. */
  data: string;
  /** Sentences from reading the pasted text, shown with the review. */
  notes?: string[];
  /** Set when a site asked for this call: the site's address as the browser gave it. */
  askedBy?: string;
};

/** A call from outside that is ready for review. */
export type OutsideReview = {
  intent: OutsideIntent;
  form: 'envelope' | 'call' | 'operation';
  /** What of the paste was left behind, one sentence each. */
  notes: string[];
  summary: CallSummary;
  risks: Risk[];
  blocked: boolean;
  /** The wallet's balance of the token a permission to spend is about. Null when not read. */
  balance: bigint | null;
  /** The rule the signature is made under. Null when blocked, or when the library chooses. */
  ruleId: number | null;
  resourceFee: bigint;
  feePaidBy: FeePayer['kind'];
  latestLedger: number;
  /** Null when the call is blocked: no signature was prepared. */
  expiresAtLedger: number | null;
};

export type OutsideCalls = Flow<OutsideIntent, OutsideReview>;
export type OutsideCallsState = FlowState<OutsideReview>;

export type OutsideCallsOptions = {
  wallet: string;
  port: OutsideCallPort;
  fees: FeePayer;
  ledger: LedgerPort;
  rules: RulesPort;
  /** The key that signs: the passkey that is signed in. Null when it is not known. */
  signer: () => RuleSigner | null;
  limitPolicy: string;
  tokens: TokenInfo[];
  /**
   * Does whoever pays the network fee pay for this call? Without it everything is taken as
   * paid for. The fee payer itself has the last word when the call is submitted.
   */
  paidFor?: (summary: CallSummary) => boolean;
  now?: () => number;
  staleAfterMs?: number;
};

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });

/**
 * What the fee sponsor pays for among calls from outside, as the app knows it: a payment or a
 * permission to spend on one of the wallet's own tokens, a payment of a classic asset the person
 * added, or a trade (`swap`) on one of `pools`. Each approved once by the wallet, for exactly that call.
 * A copy of the sponsor's own rules, kept so that a call it would refuse is stopped before the
 * device prompt. The sponsor decides for itself in any case.
 */
export function sponsorPaysFor(summary: CallSummary, pools: readonly string[] = []): boolean {
  const exact = summary.approvesTheCall && summary.furtherCalls.length === 0 && summary.otherSigners.length === 0;
  const call = summary.call;
  if (summary.kind === 'other' && call && call.fn === 'swap' && pools.includes(call.contract)) {
    // swap(user, sell, amount, min_out)
    return call.args.length === 4 && call.args[0]?.type === 'address' && exact;
  }
  const token = summary.kind === 'transfer' ? summary.transfer?.token : summary.kind === 'approve' ? summary.approve?.token : null;
  if (token == null || !sponsorPaysToken(token, summary.kind === 'approve' ? 'approve' : 'transfer')) return false;
  return exact;
}

export function createOutsideCalls(options: OutsideCallsOptions): OutsideCalls {
  const { wallet, port, fees, ledger, rules, tokens, limitPolicy } = options;

  return createFlow<OutsideIntent, OutsideReview>({
    async prepare(intent) {
      const checked = checkPasted(port.read(intent.data), { wallet, tokens });
      if (!checked.ok) throw named('NotATransaction', checked.message);
      // A plain payment never takes this road: it would miss the recipient checks and the spending limit.
      if (checked.payment) {
        throw named('NotATransaction', 'This is a plain payment out of this wallet. It is reviewed as a payment, where the recipient and the spending limit are checked.');
      }
      const pasted: Invocation = checked.call;

      const previewed = await port.preview(wallet, intent.data);
      const handle = previewed.handle;
      try {
        const simulation = previewed.simulation;
        // The preview has to be of the call that was pasted, not of something else.
        if (!simulation.call || !sameCall(simulation.call, pasted)) {
          throw named('NotATransaction', 'The network previewed a different call than the one that was pasted.');
        }
        const summary = decodeCall(simulation, { wallet, tokens });

        // What the risk rules need to know about this wallet: the balance a permission is
        // measured against, and whether the token has a spending limit.
        const signer = options.signer();
        const about = summary.approve?.token ?? null;
        const [balance, listed] = await Promise.all([
          about ? ledger.balance(about, wallet) : Promise.resolve(null),
          rules.list(wallet),
        ]);
        const tokenHasLimit = about !== null && signer !== null
          && limitRuleFor(listed.rules, about.contract, signer, limitPolicy, listed.latestLedger) !== null;

        const risks = assessCall({
          wallet, summary, tokens, balance, latestLedger: simulation.latestLedger, origin: 'outside',
          paidFor: options.paidFor ? options.paidFor(summary) : true,
          tokenHasLimit,
          askedBy: intent.askedBy,
        });
        const blocked = risks.some((risk) => risk.level === 'block');

        // A signature is prepared only for a call that can be confirmed.
        let ruleId: number | null = null;
        let expiresAtLedger: number | null = null;
        if (blocked) {
          port.discard(handle);
        } else {
          const call = simulation.call;
          const choice = signer
            ? chooseRule(listed.rules, { signer, contract: call.contract, fn: call.fn, limitPolicy, latestLedger: listed.latestLedger })
            : null;
          ruleId = choice ? choice.rule.id : null;
          expiresAtLedger = (await port.arm(handle, { ruleId })).expiresAtLedger;
        }

        return {
          handle,
          review: {
            intent,
            form: checked.form,
            notes: [...(intent.notes ?? []), ...checked.notes],
            summary, risks, blocked, balance, ruleId,
            resourceFee: simulation.resourceFee,
            feePaidBy: fees.kind,
            latestLedger: simulation.latestLedger,
            expiresAtLedger,
          },
        };
      } catch (error) {
        try { port.discard(handle); } catch { /* nothing to drop */ }
        throw error;
      }
    },
    sign: (handle) => port.sign(handle),
    discard: (handle) => port.discard(handle),
    submit: (call: HostCall) => fees.submit(call),
  }, { now: options.now, staleAfterMs: options.staleAfterMs });
}
