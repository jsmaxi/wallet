// The balances of one wallet, kept in one small store. Made when a wallet is opened and
// disposed of when it is closed, so a late answer can never show up under another wallet.
import { explainError } from '../errors/index.ts';
import type { ExplainedError } from '../errors/index.ts';
import type { FaucetPort, LedgerPort } from '../ledger/index.ts';
import type { TokenInfo } from '../network/index.ts';

// The engine is checked without browser or Node typings, so the one timer it uses is declared here.
declare function setTimeout(run: () => void, ms: number): unknown;

export type TokenBalance = { token: TokenInfo; units: bigint };

export type BalancesState = {
  /** 'loading' until the first successful read. After that the last known values stay visible. */
  status: 'loading' | 'ready';
  items: TokenBalance[];
  /** When the values shown were read (milliseconds). Null before the first read. */
  updatedAt: number | null;
  refreshing: boolean;
  /** Why the last refresh failed. The values shown are then older than they look. */
  error: ExplainedError | null;
  /** 'requesting': the faucet is working. 'confirming': it is done and the new balance is being read. */
  funding: 'idle' | 'requesting' | 'confirming';
  fundingError: ExplainedError | null;
  /** How much the last faucet request added, per token symbol, once it showed up. */
  arrived: { symbol: string; units: bigint; decimals: number } | null;
};

export type Balances = {
  getState(): BalancesState;
  subscribe(listener: () => void): () => void;
  /** Reads all balances. Calls made while one is running share its result. */
  refresh(): Promise<void>;
  /** Asks the faucet for test funds, then waits until the balance shows them. */
  getTestFunds(): Promise<void>;
  clearMessages(): void;
  /** Stops all updates. Call when the wallet is closed. */
  dispose(): void;
};

export type BalancesOptions = {
  ledger: LedgerPort;
  faucet: FaucetPort;
  tokens: TokenInfo[];
  owner: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** How often to look again for faucet funds that do not show at once. */
  confirmAttempts?: number;
  confirmDelayMs?: number;
};

export function createBalances(options: BalancesOptions): Balances {
  const { ledger, faucet, tokens, owner } = options;
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const confirmAttempts = options.confirmAttempts ?? 6;
  const confirmDelayMs = options.confirmDelayMs ?? 1500;

  let state: BalancesState = {
    status: 'loading', items: [], updatedAt: null, refreshing: false,
    error: null, funding: 'idle', fundingError: null, arrived: null,
  };
  const listeners = new Set<() => void>();
  let disposed = false;
  let running: Promise<void> | null = null;

  function set(patch: Partial<BalancesState>): void {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  async function read(): Promise<void> {
    set({ refreshing: true });
    try {
      const units = await Promise.all(tokens.map((token) => ledger.balance(token, owner)));
      for (const value of units) {
        if (typeof value !== 'bigint' || value < 0n) throw new Error('The network returned a balance that is not valid.');
      }
      set({
        status: 'ready',
        items: tokens.map((token, i) => ({ token, units: units[i] as bigint })),
        updatedAt: now(),
        refreshing: false,
        error: null,
      });
    } catch (error) {
      set({ refreshing: false, error: explainError(error) });
    }
  }

  function refresh(): Promise<void> {
    if (disposed) return Promise.resolve();
    if (!running) {
      const current: Promise<void> = read().finally(() => { if (running === current) running = null; });
      running = current;
    }
    return running;
  }

  const total = (): bigint => state.items.reduce((sum, item) => sum + item.units, 0n);
  const snapshot = (): Map<string, bigint> => new Map(state.items.map((item) => [item.token.contract, item.units]));

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    async getTestFunds() {
      if (disposed || state.funding !== 'idle') return;
      set({ funding: 'requesting', fundingError: null, arrived: null });
      try {
        // Know the starting point, so that "arrived" is measured and not assumed.
        if (state.status !== 'ready') await refresh();
        const before = snapshot();
        const totalBefore = total();
        await faucet.fund(owner);
        set({ funding: 'confirming' });
        for (let attempt = 0; attempt < confirmAttempts && !disposed; attempt++) {
          if (attempt > 0) await sleep(confirmDelayMs);
          await refresh();
          if (total() > totalBefore) break;
        }
        const grown = state.items.find((item) => item.units > (before.get(item.token.contract) ?? 0n));
        set({
          funding: 'idle',
          arrived: grown
            ? { symbol: grown.token.symbol, decimals: grown.token.decimals, units: grown.units - (before.get(grown.token.contract) ?? 0n) }
            : null,
          fundingError: grown ? null : explainError(new Error('The test faucet reported success, but the funds do not show yet.')),
        });
      } catch (error) {
        set({ funding: 'idle', fundingError: explainError(error) });
      }
    },
    clearMessages() {
      if (state.error || state.fundingError || state.arrived) set({ error: null, fundingError: null, arrived: null });
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
