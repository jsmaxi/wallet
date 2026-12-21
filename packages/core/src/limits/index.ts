// The spending limits of one wallet, per token, kept in one small store like the balances.
// A limit belongs to a key: what is shown is what binds the key that is signed in.
import { explainError } from '../errors/index.ts';
import type { ExplainedError } from '../errors/index.ts';
import type { TokenInfo } from '../network/index.ts';
import { limitRuleFor, limitStatus } from '../rules/index.ts';
import type { LimitStatus, RuleSigner, RulesPort } from '../rules/index.ts';

export type TokenLimit = {
  token: TokenInfo;
  /** The limit rule's number. Null: this token has no limit. */
  ruleId: number | null;
  /** What the limit is and what is left of it. Null: no limit. */
  limit: LimitStatus | null;
};

export type LimitsState = {
  /** 'loading' until the first successful read. After that the last known values stay visible. */
  status: 'loading' | 'ready';
  items: TokenLimit[];
  updatedAt: number | null;
  refreshing: boolean;
  /** Why the last refresh failed. The values shown are then older than they look. */
  error: ExplainedError | null;
};

export type Limits = {
  getState(): LimitsState;
  subscribe(listener: () => void): () => void;
  /**
   * Reads the rules and the limits. A call made while a read is running does not start a second
   * one beside it: one more read follows the running one, because whoever asked may know of a
   * change that the running read was too early for. Both calls end when that last read has.
   */
  refresh(): Promise<void>;
  dispose(): void;
};

export type LimitsOptions = {
  rules: RulesPort;
  wallet: string;
  tokens: TokenInfo[];
  /** The key that is signed in. Null when it is not known: no limit can then be shown. */
  signer: () => RuleSigner | null;
  limitPolicy: string;
  now?: () => number;
};

export function createLimits(options: LimitsOptions): Limits {
  const { rules, wallet, tokens, limitPolicy } = options;
  const now = options.now ?? (() => Date.now());
  let state: LimitsState = { status: 'loading', items: [], updatedAt: null, refreshing: false, error: null };
  const listeners = new Set<() => void>();
  let disposed = false;
  let running: Promise<void> | null = null;
  let again = false;

  function set(patch: Partial<LimitsState>): void {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  async function readItems(signer: RuleSigner): Promise<TokenLimit[]> {
    const listed = await rules.list(wallet);
    return Promise.all(tokens.map(async (token): Promise<TokenLimit> => {
      const rule = limitRuleFor(listed.rules, token.contract, signer, limitPolicy, listed.latestLedger);
      if (!rule) return { token, ruleId: null, limit: null };
      const held = await rules.limit(wallet, rule.id);
      return { token, ruleId: rule.id, limit: limitStatus(held.data, held.latestLedger) };
    }));
  }

  async function read(): Promise<void> {
    set({ refreshing: true });
    try {
      const signer = options.signer();
      if (!signer) throw new Error('The key that is signed in could not be told, so its limits cannot be read.');
      let items: TokenLimit[];
      try {
        items = await readItems(signer);
      } catch {
        // The rules are read first and each limit after that. A limit that is removed in between
        // is still on the list and already gone from the policy. So: once more, from the list.
        items = await readItems(signer);
      }
      set({ status: 'ready', items, updatedAt: now(), refreshing: false, error: null });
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
