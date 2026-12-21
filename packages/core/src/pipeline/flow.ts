// The one way anything gets signed: Prepare, then Confirm. Payments, rule changes and calls
// that come from outside all go through this, each with its own preparation.
//
// Prepare does all the network work and ends with a review and a signature that is ready up to
// the device prompt. Confirm then opens the device prompt at once, with nothing in between.
// Browsers refuse a passkey request that arrives late or after the page lost focus, so no
// waiting may happen after the press.
import { explainError } from '../errors/index.ts';
import type { ExplainedError } from '../errors/index.ts';
import type { HostCall, Submitted } from '../fees/index.ts';

/** What every review carries, whatever it is a review of. */
export type Reviewed<Intent> = {
  /** What was asked for, tidied. Preparing again uses this. */
  intent: Intent;
  /** True when a rule forbids confirming. */
  blocked: boolean;
};

/** Added to a review by the flow itself. */
export type Stamp = {
  preparedAt: number;
  /** After this moment Confirm prepares again first. */
  staleAt: number;
};

export type FlowPhase = 'idle' | 'preparing' | 'ready' | 'signing' | 'submitting' | 'done' | 'failed';

export type FlowState<Review, Finding = never> = {
  phase: FlowPhase;
  prepared: (Review & Stamp) | null;
  result: Submitted | null;
  /** Why the last step did not complete. Can be present while 'ready': it was prepared again. */
  error: ExplainedError | null;
  /** True when Confirm found the review out of date and prepared it again instead of signing. */
  refreshed: boolean;
  /** True while a confirmed transaction's outcome is looked at once more. Only while 'done'. */
  verifying: boolean;
  /** What that second look found. Null before it finished, and for flows without one. */
  finding: Finding | null;
  /** Why the second look could not be completed. The transaction itself stays confirmed. */
  verifyError: ExplainedError | null;
};

export type Flow<Intent, Review, Finding = never> = {
  getState(): FlowState<Review, Finding>;
  subscribe(listener: () => void): () => void;
  prepare(intent: Intent): Promise<void>;
  /** Call directly from the press. Opens the device prompt at once when the review is current. */
  confirm(): Promise<void>;
  /** Back to the start. Drops whatever was prepared. */
  reset(): void;
  dispose(): void;
};

/** What a kind of transaction brings to the flow. */
export type FlowSteps<Intent, Review extends Reviewed<Intent>, Finding = never> = {
  /**
   * All checks and all network work. Opens no device prompt. Returns the review and a handle to
   * the signature that waits. Throws when there is nothing to review.
   * If it fails after it obtained a handle, it discards that handle itself.
   */
  prepare(intent: Intent): Promise<{ handle: string; review: Review }>;
  /** Opens the device prompt before doing anything else. A handle can be signed once. */
  sign(handle: string): Promise<HostCall>;
  /** Drops a prepared signature that will not be used. */
  discard(handle: string): void;
  /** Puts the signed call on the network and waits until it is final. */
  submit(call: HostCall): Promise<Submitted>;
  /** Called once the network has confirmed. A failure here changes nothing about the outcome. */
  done?(review: Review, result: Submitted): void;
  /**
   * A second look after the network has confirmed: is the outcome what the review promised?
   * Its answer is shown next to the confirmation. It can never turn a confirmed transaction
   * into a failed one.
   */
  verify?(review: Review, result: Submitted): Promise<Finding>;
};

export type FlowOptions = {
  now?: () => number;
  /** How long a review stays current. */
  staleAfterMs?: number;
};

export function createFlow<Intent, Review extends Reviewed<Intent>, Finding = never>(
  steps: FlowSteps<Intent, Review, Finding>, options: FlowOptions = {},
): Flow<Intent, Review, Finding> {
  const now = options.now ?? (() => Date.now());
  const staleAfterMs = options.staleAfterMs ?? 90_000;

  const untouched = { verifying: false, finding: null, verifyError: null };
  let state: FlowState<Review, Finding> = { phase: 'idle', prepared: null, result: null, error: null, refreshed: false, ...untouched };
  const listeners = new Set<() => void>();
  let disposed = false;
  let handle: string | null = null;
  // Every prepare gets a number. A prepare that was overtaken by a newer one must not write its result.
  let run = 0;

  function set(patch: Partial<FlowState<Review, Finding>>): void {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  function drop(): void {
    if (handle !== null) {
      const old = handle;
      handle = null;
      try { steps.discard(old); } catch { /* nothing to drop */ }
    }
  }

  async function runPrepare(intent: Intent, keep: { error: ExplainedError | null; refreshed: boolean }): Promise<void> {
    const mine = ++run;
    drop();
    set({ phase: 'preparing', prepared: null, result: null, error: keep.error, refreshed: keep.refreshed, ...untouched });
    try {
      const prepared = await steps.prepare(intent);
      if (disposed || mine !== run) {
        try { steps.discard(prepared.handle); } catch { /* nothing to drop */ }
        return;
      }
      handle = prepared.handle;
      const preparedAt = now();
      set({ phase: 'ready', prepared: { ...prepared.review, preparedAt, staleAt: preparedAt + staleAfterMs } });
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
        signed = steps.sign(signing);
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
        let result: Submitted;
        try {
          result = await steps.submit(call);
          if (disposed || mine !== run) return;
          try { steps.done?.(prepared, result); } catch { /* the outcome stands */ }
          set({ phase: 'done', result, error: null, verifying: steps.verify !== undefined });
        } catch (error) {
          if (disposed || mine !== run) return;
          set({ phase: 'failed', prepared: null, error: explainError(error) });
          return;
        }
        if (!steps.verify) return;
        try {
          const finding = await steps.verify(prepared, result);
          if (disposed || mine !== run) return;
          set({ verifying: false, finding });
        } catch (error) {
          if (disposed || mine !== run) return;
          set({ verifying: false, verifyError: explainError(error) });
        }
      })();
    },

    reset() {
      if (disposed || state.phase === 'signing' || state.phase === 'submitting') return;
      run++;
      drop();
      set({ phase: 'idle', prepared: null, result: null, error: null, refreshed: false, ...untouched });
    },

    dispose() {
      drop();
      disposed = true;
      listeners.clear();
    },
  };
}
