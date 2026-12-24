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
  /**
   * Contracts of added tokens whose balance could not be read this time. They have no line in
   * `items`. A token the wallet is built with is never here: if one of those cannot be read, the
   * whole read counts as failed.
   */
  unread: string[];
  /** When the values shown were read (milliseconds). Null before the first read. */
  updatedAt: number | null;
  refreshing: boolean;
  /** Why the last refresh failed. The values shown are then older than they look. */
  error: ExplainedError | null;
  /** 'requesting': the faucet is working. 'confirming': it is done and the new balance is being read. */
  funding: 'idle' | 'requesting' | 'confirming';
  /** Contract of the token that test funds are being requested for. Null while idle. */
  fundingToken: string | null;
  fundingError: ExplainedError | null;
  /** How much the last faucet request added, per token symbol, once it showed up. */
  arrived: { symbol: string; units: bigint; decimals: number } | null;
};

export type Balances = {
  getState(): BalancesState;
  subscribe(listener: () => void): () => void;
  /** Reads all balances. Calls made while one is running share its result. */
  refresh(): Promise<void>;
  /** Asks for test funds of one token, then waits until that token's balance shows them. */
  getTestFunds(token: TokenInfo): Promise<void>;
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
  /** How many tokens are read at the same time. */
  parallel?: number;
};

export function createBalances(options: BalancesOptions): Balances {
  const { ledger, faucet, tokens, owner } = options;
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const confirmAttempts = options.confirmAttempts ?? 6;
  const confirmDelayMs = options.confirmDelayMs ?? 1500;
  const parallel = Math.max(1, options.parallel ?? 4);

  let state: BalancesState = {
    status: 'loading', items: [], unread: [], updatedAt: null, refreshing: false,
    error: null, funding: 'idle', fundingToken: null, fundingError: null, arrived: null,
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
      // Each token is read on its own, a few at a time. A token the person added may be a contract
      // that does not answer: it is then marked as not read, and the others still show.
      const items: TokenBalance[] = [];
      const unread: string[] = [];
      for (let start = 0; start < tokens.length; start += parallel) {
        const part = tokens.slice(start, start + parallel);
        const answers = await Promise.all(part.map((token) => ledger.balance(token, owner).then(
          (value) => ({ value, error: null as unknown }),
          (error: unknown) => ({ value: null, error }),
        )));
        for (let i = 0; i < part.length; i++) {
          const token = part[i] as TokenInfo;
          const answer = answers[i];
          const value = answer ? answer.value : null;
          if (typeof value === 'bigint' && value >= 0n) items.push({ token, units: value });
          else if (token.added) unread.push(token.contract);
          else if (answer && answer.error !== null) throw answer.error;
          else throw new Error('The network returned a balance that is not valid.');
        }
      }
      set({
        status: 'ready',
        items,
        unread,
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

  const held = (token: TokenInfo): bigint => state.items.find((item) => item.token.contract === token.contract)?.units ?? 0n;
  /** Has this token's balance been read? Only then is there a starting point to measure from. */
  const known = (token: TokenInfo): boolean => state.status === 'ready' && state.items.some((item) => item.token.contract === token.contract);

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    async getTestFunds(token) {
      if (disposed || state.funding !== 'idle') return;
      if (!tokens.some((listed) => listed.contract === token.contract)) return;
      set({ funding: 'requesting', fundingToken: token.contract, fundingError: null, arrived: null });
      try {
        // Know the starting point, so that "arrived" is measured and not assumed.
        if (!known(token)) await refresh();
        if (!known(token)) {
          // Without it, what the wallet already holds would be counted as arrived. The faucet is
          // not asked: the person sees why, and can try again.
          set({
            funding: 'idle',
            fundingToken: null,
            fundingError: state.error ?? explainError(new Error('The balance could not be read, so the test funds were not requested.')),
          });
          return;
        }
        const before = held(token);
        await faucet.fund(owner, token);
        set({ funding: 'confirming' });
        for (let attempt = 0; attempt < confirmAttempts && !disposed; attempt++) {
          if (attempt > 0) await sleep(confirmDelayMs);
          await refresh();
          if (held(token) > before) break;
        }
        const grown = held(token) - before;
        set({
          funding: 'idle',
          fundingToken: null,
          arrived: grown > 0n ? { symbol: token.symbol, decimals: token.decimals, units: grown } : null,
          fundingError: grown > 0n ? null : explainError(new Error('The test faucet reported success, but the funds do not show yet.')),
        });
      } catch (error) {
        set({ funding: 'idle', fundingToken: null, fundingError: explainError(error) });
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
