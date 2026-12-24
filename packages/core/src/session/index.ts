// The wallet's sign-in state, kept in one small store. Screens read the state and call the
// actions. They never talk to the account provider themselves.
import { parseAddress } from '../address/index.ts';
import { explainError } from '../errors/index.ts';
import type { ExplainedError } from '../errors/index.ts';
import type { AccountPort, Wallet } from '../account/index.ts';

export type SessionStatus = 'starting' | 'signed-out' | 'signed-in';
export type SessionActivity = 'creating' | 'signing-in' | 'signing-out' | 'switching';

export type SessionState = {
  status: SessionStatus;
  /** Set exactly when status is 'signed-in'. */
  wallet: Wallet | null;
  /** What is running right now. Only one thing runs at a time. */
  busy: SessionActivity | null;
  /** Why the last action did not finish. Cleared when the next one starts. */
  error: ExplainedError | null;
};

export type Session = {
  getState(): SessionState;
  /** Calls the listener after every change. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
  /** Looks for a wallet this browser is still signed in to. Runs once, however often it is called. */
  start(): Promise<void>;
  /** Runs the start check again after it failed. */
  retryStart(): Promise<void>;
  create(label: string): Promise<void>;
  /** With `only`, the device is asked for that wallet's passkey and for no other. */
  signIn(only?: Wallet): Promise<void>;
  /**
   * The next three work while a wallet is open and put another in its place. If one does not
   * finish, the wallet that was open stays open and the reason is in `error`.
   *
   * Creates a passkey and a new wallet, and opens it.
   */
  createAnother(label: string): Promise<void>;
  /** Opens the wallet of a passkey the person picks on the device. */
  signInAnother(): Promise<void>;
  /** Opens a wallet this browser has opened before. No device prompt. */
  switchTo(wallet: Wallet): Promise<void>;
  /**
   * Takes a wallet that was opened another way: by a recovery, which ends with an open wallet.
   * Only while signed out and with nothing else running. The account provider must already
   * have it open, so that a reload finds it again.
   */
  adopt(wallet: Wallet): void;
  signOut(): Promise<void>;
  clearError(): void;
};

function checked(wallet: Wallet): Wallet {
  // Never trust an address just because a library returned it.
  const parsed = parseAddress(wallet.address);
  if (!parsed.ok || parsed.kind !== 'contract' || typeof wallet.passkeyId !== 'string' || wallet.passkeyId === '') {
    throw new Error('The account provider returned a wallet that is not valid.');
  }
  return { address: parsed.text, passkeyId: wallet.passkeyId };
}

const NOT_THE_ONE_CHOSEN = 'Another wallet opened than the one that was chosen.';

export function createSession(account: AccountPort): Session {
  let state: SessionState = { status: 'starting', wallet: null, busy: null, error: null };
  const listeners = new Set<() => void>();
  let started: Promise<void> | null = null;

  function set(patch: Partial<SessionState>): void {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  async function restore(): Promise<void> {
    try {
      const wallet = await account.restore();
      if (wallet) set({ status: 'signed-in', wallet: checked(wallet), error: null });
      else set({ status: 'signed-out', wallet: null, error: null });
    } catch (error) {
      set({ status: 'signed-out', wallet: null, error: explainError(error) });
    }
  }

  async function open(activity: 'creating' | 'signing-in', work: () => Promise<Wallet>): Promise<void> {
    if (state.status !== 'signed-out' || state.busy) return;
    set({ busy: activity, error: null });
    try {
      const wallet = checked(await work());
      set({ status: 'signed-in', wallet, busy: null });
    } catch (error) {
      set({ busy: null, error: explainError(error) });
    }
  }

  // Another wallet in place of the open one. The account provider changes which wallet is open
  // only once the other one has opened, so after a failure the earlier wallet is still the open one.
  async function replace(activity: 'creating' | 'signing-in' | 'switching', work: () => Promise<Wallet>): Promise<void> {
    if (state.status !== 'signed-in' || state.busy) return;
    set({ busy: activity, error: null });
    try {
      const wallet = checked(await work());
      set({ wallet, busy: null });
    } catch (error) {
      set({ busy: null, error: explainError(error) });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start() {
      started ??= restore();
      return started;
    },
    retryStart() {
      if (state.status !== 'signed-out' || state.busy) return Promise.resolve();
      set({ status: 'starting', error: null });
      started = restore();
      return started;
    },
    create: (label) => open('creating', () => account.create(label)),
    signIn: (only) => open('signing-in', async () => {
      if (!only) return account.signIn();
      const asked = checked(only);
      const opened = checked(await account.signIn(asked));
      if (opened.address !== asked.address) {
        // The provider was told which wallet to open and opened another. That one must not stay
        // open there either, or a reload would find it signed in.
        await account.signOut().catch(() => {});
        throw new Error(NOT_THE_ONE_CHOSEN);
      }
      return opened;
    }),
    createAnother: (label) => replace('creating', () => account.create(label)),
    signInAnother: () => replace('signing-in', () => account.signIn()),
    switchTo(wallet) {
      // Addresses are compared in their one tidy spelling, whoever wrote them.
      const named = parseAddress(wallet.address);
      if (named.ok && state.wallet?.address === named.text) return Promise.resolve();
      return replace('switching', async () => {
        const asked = checked(wallet);
        const opened = checked(await account.open(asked));
        // The provider was told which wallet to open. Anything else is not what was pressed.
        if (opened.address !== asked.address) throw new Error(NOT_THE_ONE_CHOSEN);
        return opened;
      });
    },
    adopt(wallet) {
      if (state.status !== 'signed-out' || state.busy) return;
      try {
        set({ status: 'signed-in', wallet: checked(wallet), error: null });
      } catch (error) {
        set({ error: explainError(error) });
      }
    },
    async signOut() {
      if (state.status !== 'signed-in' || state.busy) return;
      set({ busy: 'signing-out', error: null });
      try {
        await account.signOut();
        set({ status: 'signed-out', wallet: null, busy: null });
      } catch (error) {
        set({ busy: null, error: explainError(error) });
      }
    },
    clearError() {
      if (state.error) set({ error: null });
    },
  };
}
