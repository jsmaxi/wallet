// Payments: what the person asked for, checked, previewed by the network, decoded, judged by
// the risk rules, and then signed and sent through the shared flow in flow.ts.
import { parseAddress, sameAddress } from '../address/index.ts';
import { decodeSimulation } from '../decode/index.ts';
import type { SimulationRecord, Summary } from '../decode/index.ts';
import type { FeePayer, HostCall } from '../fees/index.ts';
import type { LedgerPort } from '../ledger/index.ts';
import type { TokenInfo } from '../network/index.ts';
import { assessTransfer } from '../risk/index.ts';
import type { Risk } from '../risk/index.ts';
import { chooseRule, limitStatus } from '../rules/index.ts';
import type { KeyKinds, LimitStatus, RuleSigner, RulesPort } from '../rules/index.ts';
import { createFlow } from './flow.ts';
import type { Flow, FlowPhase, FlowState, Stamp } from './flow.ts';

/** What the person asked for. */
export type TransferIntent = {
  token: TokenInfo;
  to: string;
  units: bigint;
  /** Send a payment over the spending limit anyway, to see the wallet's contract refuse it. */
  pastLimit?: boolean;
};

/** What is at the recipient's address, as far as the network can tell. */
export type RecipientKind =
  | 'account'           // a classic account (G…) that exists
  | 'missing-account'   // a classic account that was never opened
  | 'memo-account'      // a classic account that asks for a memo with every payment
  | 'wallet'            // a smart account running the code this app creates
  | 'token'             // a token contract
  | 'contract'          // some other contract
  | 'missing-contract'  // a contract address with nothing at it
  | 'unknown';          // could not be checked

/** What the network adapter hands back from Prepare. Plain data, plus a handle for signing. */
export type PreparedTransfer = {
  handle: string;
  simulation: SimulationRecord;
  /** Ledger after which the signature is no longer accepted. */
  expiresAtLedger: number;
  recipient: RecipientKind;
};

/** Implemented by the app with the smart-account library and the Stellar SDK. */
export interface TransferPort {
  /**
   * All network work for a payment. Opens no device prompt.
   * `ruleId` is the wallet rule the signature must name. Null: the signing library chooses.
   * `together` is set when that rule also needs this browser's post-quantum key, whose signature
   * is then added right after the passkey's.
   */
  prepare(from: string, intent: TransferIntent, options?: { ruleId: number | null; together?: boolean }): Promise<PreparedTransfer>;
  /** Opens the device prompt before doing anything else. A handle can be signed once. */
  sign(handle: string): Promise<HostCall>;
  /** Drops a prepared payment that will not be signed. */
  discard(handle: string): void;
}

/** The wallet rule a payment is signed under. */
export type PreparedRule = {
  id: number;
  /** What is left of the rule's spending limit. Null: the rule has no limit. */
  limit: LimitStatus | null;
  /** True when the rule needs the passkey and this browser's post-quantum key together. */
  together?: boolean;
};

/** A payment that is ready for review. Screens show this and nothing else. */
export type Prepared = PaymentReview & Stamp;

export type PaymentReview = {
  intent: TransferIntent;
  summary: Summary;
  risks: Risk[];
  /** True when a rule forbids confirming. */
  blocked: boolean;
  recipient: RecipientKind;
  /** The wallet's balance of the token when this was prepared. */
  balance: bigint;
  /** Network resource fee from the preview, in the native token's smallest units. The fee payer covers it. */
  resourceFee: bigint;
  feePaidBy: FeePayer['kind'];
  expiresAtLedger: number;
  /** Null when the wallet's rules were not read: the signing library then chooses the rule. */
  rule: PreparedRule | null;
};

export type PipelinePhase = FlowPhase;
export type PipelineState = FlowState<PaymentReview>;
export type Pipeline = Flow<TransferIntent, PaymentReview>;

export type PipelineOptions = {
  wallet: string;
  transfers: TransferPort;
  fees: FeePayer;
  ledger: LedgerPort;
  /**
   * The wallet's rules. With this set, the wallet itself names the rule every signature is made
   * under, and a spending limit is checked before the device prompt. The contract checks a limit
   * only once a signature is there, so without this a payment over the limit would be refused
   * after the prompt instead of before it.
   */
  rules?: {
    port: RulesPort;
    /** The key that signs: the passkey that is signed in. Null when it is not known. */
    signer: () => RuleSigner | null;
    /** The spending-limit policy contract. */
    limitPolicy: string;
    /**
     * The post-quantum key this browser can sign with beside the passkey, right now. Null: none,
     * or the person chose not to use it. With `kinds`, a payment that no limit covers is then
     * signed under the rule that needs both keys.
     */
    partner?: () => RuleSigner | null | Promise<RuleSigner | null>;
    kinds?: KeyKinds;
  };
  /**
   * Does whoever pays the network fee pay to send this token? Knowing it here stops a payment the
   * fee payer would refuse before the device prompt. Absent: every token is paid for.
   */
  paysFor?: (token: TokenInfo) => boolean;
  /** Has this wallet paid the address before? Used for the "first payment" note. */
  paidBefore?: (address: string) => boolean;
  /** Called once a payment is confirmed on the network. */
  onPaid?: (address: string) => void;
  now?: () => number;
  /** How long a review stays current. */
  staleAfterMs?: number;
};

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });

export function createPipeline(options: PipelineOptions): Pipeline {
  const { wallet, transfers, fees, ledger } = options;

  /** Which rule the payment is signed under, and what its limit leaves. */
  async function ruleFor(intent: TransferIntent): Promise<PreparedRule | null> {
    const source = options.rules;
    const signer = source ? source.signer() : null;
    if (!source || !signer) return null;
    // A second key that cannot be read is a second key that is not there: the passkey then signs alone, as it always could.
    let partner: RuleSigner | null = null;
    if (source.partner && source.kinds) {
      try { partner = await source.partner(); } catch { partner = null; }
    }
    const { rules, latestLedger } = await source.port.list(wallet);
    const choice = chooseRule(rules, {
      signer, contract: intent.token.contract, fn: 'transfer', limitPolicy: source.limitPolicy, latestLedger, partner, kinds: source.kinds,
    });
    // No rule this key can use by itself: nothing to name. The signing step will say what is wrong.
    if (!choice) return null;
    if (choice.together) return { id: choice.rule.id, limit: null, together: true };
    if (!choice.limited) return { id: choice.rule.id, limit: null };
    const read = await source.port.limit(wallet, choice.rule.id);
    return { id: choice.rule.id, limit: limitStatus(read.data, read.latestLedger) };
  }

  return createFlow<TransferIntent, PaymentReview>({
    async prepare(intent) {
      const to = parseAddress(intent.to);
      if (!to.ok) throw named('ValidationError', 'The recipient is not a valid address.');
      if (sameAddress(intent.to, wallet)) throw named('OwnAddress', 'The recipient is this wallet\'s own address.');
      if (typeof intent.units !== 'bigint' || intent.units <= 0n) throw named('ValidationError', 'The amount must be more than zero.');

      const [balance, rule] = await Promise.all([ledger.balance(intent.token, wallet), ruleFor(intent)]);
      if (intent.units > balance) throw named('NotEnoughFunds', `The payment needs ${intent.units} units and the wallet holds ${balance}.`);

      const checked: TransferIntent = { ...intent, to: to.text };
      const prepared = await transfers.prepare(wallet, checked, rule && rule.together ? { ruleId: rule.id, together: true } : { ruleId: rule ? rule.id : null });
      try {
        const summary = decodeSimulation(prepared.simulation, { wallet, tokens: [intent.token] });
        const risks = assessTransfer({
          wallet, intent: checked, summary, balance,
          recipient: prepared.recipient,
          paidBefore: options.paidBefore ? options.paidBefore(to.text) : false,
          limit: rule ? rule.limit : null,
          pastLimit: intent.pastLimit === true,
          paidFor: options.paysFor ? options.paysFor(intent.token) : true,
        });
        return {
          handle: prepared.handle,
          review: {
            intent: checked, summary, risks,
            blocked: risks.some((risk) => risk.level === 'block'),
            recipient: prepared.recipient,
            balance,
            resourceFee: prepared.simulation.resourceFee,
            feePaidBy: fees.kind,
            expiresAtLedger: prepared.expiresAtLedger,
            rule,
          },
        };
      } catch (error) {
        try { transfers.discard(prepared.handle); } catch { /* nothing to drop */ }
        throw error;
      }
    },
    sign: (handle) => transfers.sign(handle),
    discard: (handle) => transfers.discard(handle),
    submit: (call: HostCall) => fees.submit(call),
    // Remembering the address is a convenience. The flow ignores a failure here.
    done: (review) => { options.onPaid?.(review.intent.to); },
  }, { now: options.now, staleAfterMs: options.staleAfterMs });
}
