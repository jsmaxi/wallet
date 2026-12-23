// The wallets this browser has opened: a short list to switch between.
//
// Each wallet is its own contract on the network with its own passkey. This list holds no key and
// no secret: an address and a passkey's identifier are both public. It only remembers which wallets
// were opened here, so that the person can go from one to another without picking a passkey from
// the device's list each time. Removing a wallet from it changes nothing on the network and nothing
// on the device: the wallet opens again with its passkey.
import { parseAddress } from '../address/index.ts';
import type { Wallet } from '../account/index.ts';

/** The most wallets the list holds. */
export const KNOWN_WALLETS_MAX = 10;

export type KnownWallet = {
  address: string;
  /** The passkey it was last opened with on this browser. */
  passkeyId: string;
  /** When it joined the list and when it was last opened, in milliseconds. */
  addedAt: number;
  openedAt: number;
};

const PASSKEY_ID_MAX = 1024;
const moment = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function entry(value: unknown): KnownWallet | null {
  if (value === null || typeof value !== 'object') return null;
  const { address, passkeyId, addedAt, openedAt } = value as { [key: string]: unknown };
  if (typeof address !== 'string' || typeof passkeyId !== 'string') return null;
  const parsed = parseAddress(address);
  if (!parsed.ok || parsed.kind !== 'contract') return null;
  if (passkeyId === '' || passkeyId.length > PASSKEY_ID_MAX) return null;
  if (!moment(addedAt) || !moment(openedAt)) return null;
  return { address: parsed.text, passkeyId, addedAt, openedAt };
}

/** In the order the wallets joined the list. Entries that joined at the same moment go by address. */
const inOrder = (list: KnownWallet[]): KnownWallet[] =>
  [...list].sort((a, b) => a.addedAt - b.addedAt || (a.address < b.address ? -1 : a.address > b.address ? 1 : 0));

/** What was saved, as a list that can be trusted: only whole entries, each wallet once, no more than the list holds. */
export function readKnownWallets(saved: unknown, max: number = KNOWN_WALLETS_MAX): KnownWallet[] {
  if (!Array.isArray(saved)) return [];
  const list: KnownWallet[] = [];
  for (const value of saved) {
    const known = entry(value);
    if (known && !list.some((other) => other.address === known.address)) list.push(known);
  }
  return fit(list, max);
}

/** When there are too many, the ones opened longest ago leave. */
function fit(list: KnownWallet[], max: number, keep?: string): KnownWallet[] {
  let fitted = inOrder(list);
  while (fitted.length > max) {
    const oldest = fitted.filter((known) => known.address !== keep).reduce((a, b) => (b.openedAt < a.openedAt ? b : a));
    fitted = fitted.filter((known) => known !== oldest);
  }
  return fitted;
}

export interface KnownWallets {
  /** The wallets, in the order they joined the list. The same list object until something changes. */
  getState(): readonly KnownWallet[];
  subscribe(listener: () => void): () => void;
  find(address: string): KnownWallet | null;
  /** A wallet was opened: it joins the list, or its entry is brought up to date. */
  note(wallet: Wallet, now: number): void;
  /** Takes a wallet off the list. False when it was not on it. */
  remove(address: string): boolean;
}

export type KnownWalletsOptions = {
  /** What was kept from before, as it was read from storage. Checked here. */
  saved?: unknown;
  onSave?: (list: readonly KnownWallet[]) => void;
  max?: number;
};

export function createKnownWallets(options: KnownWalletsOptions = {}): KnownWallets {
  const max = Math.max(1, options.max ?? KNOWN_WALLETS_MAX);
  let state: readonly KnownWallet[] = readKnownWallets(options.saved, max);
  const listeners = new Set<() => void>();

  function set(next: KnownWallet[]): void {
    state = next;
    options.onSave?.(state);
    for (const listener of [...listeners]) listener();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    find: (address) => state.find((known) => known.address === address) ?? null,
    note(wallet, now) {
      const one = entry({ address: wallet.address, passkeyId: wallet.passkeyId, addedAt: now, openedAt: now });
      if (!one) return;
      const before = state.find((known) => known.address === one.address);
      if (before && before.passkeyId === one.passkeyId && before.openedAt === now) return;
      const others = state.filter((known) => known.address !== one.address);
      set(fit([...others, before ? { ...one, addedAt: before.addedAt } : one], max, one.address));
    },
    remove(address) {
      if (!state.some((known) => known.address === address)) return false;
      set(state.filter((known) => known.address !== address));
      return true;
    },
  };
}
