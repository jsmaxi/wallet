// Everything that signs goes through here: Prepare, then Confirm.
//
// Prepare does all the network work: read the balance, let the network preview the payment,
// decode the preview, run the risk rules, and get the passkey request ready. Confirm then opens
// the device prompt at once, with nothing in between. Browsers refuse a passkey request that
// arrives late or after the page lost focus, so no waiting may happen after the press.
import { parseAddress, sameAddress } from '../address/index.ts';
import { decodeSimulation } from '../decode/index.ts';
import type { SimulationRecord, Summary } from '../decode/index.ts';
import { explainError } from '../errors/index.ts';
import type { ExplainedError } from '../errors/index.ts';
import type { FeePayer, HostCall, Submitted } from '../fees/index.ts';
import type { LedgerPort } from '../ledger/index.ts';
import type { TokenInfo } from '../network/index.ts';
import { assessTransfer } from '../risk/index.ts';
import type { Risk } from '../risk/index.ts';

/** What the person asked for. */
export type TransferIntent = { token: TokenInfo; to: string; units: bigint };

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
  /** All network work for a payment. Opens no device prompt. */
  prepare(from: string, intent: TransferIntent): Promise<PreparedTransfer>;
  /** Opens the device prompt before doing anything else. A handle can be signed once. */
  sign(handle: string): Promise<HostCall>;
  /** Drops a prepared payment that will not be signed. */
  discard(handle: string): void;
}

/** A payment that is ready for review. Screens show this and nothing else. */
export type Prepared = {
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
  preparedAt: number;
  /** After this moment Confirm prepares again first. */
  staleAt: number;
};

export type PipelinePhase = 'idle' | 'preparing' | 'ready' | 'signing' | 'submitting' | 'done' | 'failed';

export type PipelineState = {
  phase: PipelinePhase;
  prepared: Prepared | null;
  result: Submitted | null;
  /** Why the last step did not complete. Can be present while 'ready': the payment was prepared again. */
  error: ExplainedError | null;
  /** True when Confirm found the review out of date and prepared it again instead of signing. */
  refreshed: boolean;
};

export type Pipeline = {
  getState(): PipelineState;
  subscribe(listener: () => void): () => void;
  prepare(intent: TransferIntent): Promise<void>;
  /** Call directly from the press. Opens the device prompt at once when the review is current. */
  confirm(): Promise<void>;
  /** Back to the start. Drops whatever was prepared. */
  reset(): void;
  dispose(): void;
};

export type PipelineOptions = {
  wallet: string;
  transfers: TransferPort;
  fees: FeePayer;
  ledger: LedgerPort;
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
  const now = options.now ?? (() => Date.now());
  const staleAfterMs = options.staleAfterMs ?? 90_000;

  let state: PipelineState = { phase: 'idle', prepared: null, result: null, error: null, refreshed: false };
  const listeners = new Set<() => void>();
  let disposed = false;
  let handle: string | null = null;
  // Every prepare gets a number. A prepare that was overtaken by a newer one must not write its result.
  let run = 0;

  function set(patch: Partial<PipelineState>): void {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  function drop(): void {
    if (handle !== null) {
      const old = handle;
      handle = null;
      try { transfers.discard(old); } catch { /* nothing to drop */ }
    }
  }

  async function runPrepare(intent: TransferIntent, keep: { error: ExplainedError | null; refreshed: boolean }): Promise<void> {
    const mine = ++run;
    drop();
    set({ phase: 'preparing', prepared: null, result: null, error: keep.error, refreshed: keep.refreshed });
    try {
      const to = parseAddress(intent.to);
      if (!to.ok) throw named('ValidationError', 'The recipient is not a valid address.');
      if (sameAddress(intent.to, wallet)) throw named('OwnAddress', 'The recipient is this wallet\'s own address.');
      if (typeof intent.units !== 'bigint' || intent.units <= 0n) throw named('ValidationError', 'The amount must be more than zero.');

      const balance = await ledger.balance(intent.token, wallet);
      if (intent.units > balance) throw named('NotEnoughFunds', `The payment needs ${intent.units} units and the wallet holds ${balance}.`);

      const prepared = await transfers.prepare(wallet, { ...intent, to: to.text });
      if (disposed || mine !== run) {
        try { transfers.discard(prepared.handle); } catch { /* nothing to drop */ }
        return;
      }
      handle = prepared.handle;
      const checked: TransferIntent = { ...intent, to: to.text };
      const summary = decodeSimulation(prepared.simulation, { wallet, tokens: [intent.token] });
      const risks = assessTransfer({
        wallet, intent: checked, summary, balance,
        recipient: prepared.recipient,
        paidBefore: options.paidBefore ? options.paidBefore(to.text) : false,
      });
      const preparedAt = now();
      set({
        phase: 'ready',
        prepared: {
          intent: checked, summary, risks,
          blocked: risks.some((risk) => risk.level === 'block'),
          recipient: prepared.recipient,
          balance,
          resourceFee: prepared.simulation.resourceFee,
          feePaidBy: fees.kind,
          expiresAtLedger: prepared.expiresAtLedger,
          preparedAt,
          staleAt: preparedAt + staleAfterMs,
        },
      });
    } catch (error) {
      if (disposed || mine !== run) return;
      set({ phase: 'failed', prepared: null, error: explainError(error) });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    prepare(intent) {
      if (disposed || state.phase === 'signing' || state.phase === 'submitting') return Promise.resolve();
      return runPrepare(intent, { error: null, refreshed: false });
    },

    confirm() {
      const prepared = state.prepared;
      if (disposed || state.phase !== 'ready' || !prepared || prepared.blocked || handle === null) return Promise.resolve();

      // An old review is not signed. It is prepared again, and the person presses Confirm once more.
      if (now() >= prepared.staleAt) return runPrepare(prepared.intent, { error: null, refreshed: true });

      const signing = handle;
      handle = null; // a handle is good for one prompt
      const mine = run;
      // No await before this call: the device prompt has to open inside the press.
      let signed: Promise<HostCall>;
      try {
        signed = transfers.sign(signing);
      } catch (error) {
        signed = Promise.reject(error);
      }
      set({ phase: 'signing', error: null, refreshed: false });

      return (async () => {
        let call: HostCall;
        try {
          call = await signed;
        } catch (error) {
          if (disposed || mine !== run) return;
          const explained = explainError(error);
          // A closed prompt is not a failure: nothing was sent. Get ready for the next press.
          if (explained.safeToRetry) await runPrepare(prepared.intent, { error: explained, refreshed: false });
          else set({ phase: 'failed', prepared: null, error: explained });
          return;
        }
        if (disposed || mine !== run) return;
        set({ phase: 'submitting' });
        try {
          const result = await fees.submit(call);
          if (disposed || mine !== run) return;
          try { options.onPaid?.(prepared.intent.to); } catch { /* remembering the address is a convenience */ }
          set({ phase: 'done', result, error: null });
        } catch (error) {
          if (disposed || mine !== run) return;
          set({ phase: 'failed', prepared: null, error: explainError(error) });
        }
      })();
    },

    reset() {
      if (disposed || state.phase === 'signing' || state.phase === 'submitting') return;
      run++;
      drop();
      set({ phase: 'idle', prepared: null, result: null, error: null, refreshed: false });
    },

    dispose() {
      drop();
      disposed = true;
      listeners.clear();
    },
  };
}
