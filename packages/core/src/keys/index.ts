// The keys of one wallet and what each of them can do, kept in one small store like the limits.
// Read from the wallet's rules on the network, never from memory of what this app once did.
import { explainError } from '../errors/index.ts';
import type { ExplainedError } from '../errors/index.ts';
import type { TokenInfo } from '../network/index.ts';
import { keysOf } from '../rules/index.ts';
import type { KeyKinds, RuleSigner, RulesPort, WalletKey } from '../rules/index.ts';

export type KeysState = {
  /** 'loading' until the first successful read. After that the last known list stays visible. */
  status: 'loading' | 'ready';
  keys: WalletKey[];
  /** True when the wallet has a recovery code that can open it. */
  hasCode: boolean;
  /** How many keys can open the wallet by themselves. */
  waysIn: number;
  refreshing: boolean;
  /** Why the last read failed. The list shown is then older than it looks. */
  error: ExplainedError | null;
};

export type Keys = {
  getState(): KeysState;
  subscribe(listener: () => void): () => void;
  /** Reads the rules. A call made while a read is running is followed by one more read, as with the limits. */
  refresh(): Promise<void>;
  dispose(): void;
};

export type KeysOptions = {
  rules: RulesPort;
  wallet: string;
  tokens: TokenInfo[];
  /** The key that is signed in. Null when it is not known: no key is then marked as "this passkey". */
  signer: () => RuleSigner | null;
  limitPolicy: string;
  kinds: KeyKinds;
};

export function createKeys(options: KeysOptions): Keys {
  const { rules, wallet, tokens, limitPolicy, kinds } = options;
  let state: KeysState = { status: 'loading', keys: [], hasCode: false, waysIn: 0, refreshing: false, error: null };
  const listeners = new Set<() => void>();
  let disposed = false;
  let running: Promise<void> | null = null;
  let again = false;

  function set(patch: Partial<KeysState>): void {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  async function read(): Promise<void> {
    set({ refreshing: true });
    try {
      const signer = options.signer();
      const listed = await rules.list(wallet);
      const keys = keysOf(listed.rules, signer ? [signer] : [], kinds, { tokens, limitPolicy });
      set({
        status: 'ready', keys, refreshing: false, error: null,
        hasCode: keys.some((key) => key.kind === 'code' && key.opens),
        waysIn: keys.filter((key) => key.opens).length,
      });
    } catch (error) {
      set({ refreshing: false, error: explainError(error) });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh() {
      if (disposed) return Promise.resolve();
      if (running) {
        again = true;
        return running;
      }
      const current: Promise<void> = (async () => {
        do {
          again = false;
          await read();
        } while (again && !disposed);
      })().finally(() => { if (running === current) running = null; });
      running = current;
      return running;
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
