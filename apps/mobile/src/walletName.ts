// The name a person gave a wallet on this browser. It is kept in this browser's storage and
// nowhere else: it is not sent to the network, to the fee sponsor or to a site that asks the
// wallet. Another browser, or this one after its site data was cleared, shows the wallet without it.
import { useCallback, useSyncExternalStore } from 'react';
import { checkWalletName } from '@jayx/core';

const keyOf = (wallet: string): string => `jayx/wallet-name/v1/${wallet}`;

const listeners = new Set<() => void>();
// What was read or set last, so that a name still shows where the browser refuses to keep it.
const known = new Map<string, string | null>();

function read(wallet: string): string | null {
  const held = known.get(wallet);
  if (held !== undefined) return held;
  let name: string | null = null;
  try {
    // Whatever is in storage is checked like typed text: storage can be edited by hand.
    const check = checkWalletName(globalThis.localStorage.getItem(keyOf(wallet)));
    if (check.ok) name = check.name;
  } catch { /* no storage: no name */ }
  known.set(wallet, name);
  return name;
}

export const walletNames = {
  get: read,
  /** Sets the name, or removes it with `null`. A name that is not valid is not kept: the answer says so. */
  set(wallet: string, name: string | null): boolean {
    if (name !== null && !checkWalletName(name).ok) return false;
    known.set(wallet, name);
    try {
      if (name === null) globalThis.localStorage.removeItem(keyOf(wallet));
      else globalThis.localStorage.setItem(keyOf(wallet), name);
    } catch { /* shown, not kept */ }
    for (const listener of [...listeners]) listener();
    return true;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

/** The wallet's name on this browser, or null. Follows a change made anywhere in the app. */
export function useWalletName(wallet: string): string | null {
  const get = useCallback(() => walletNames.get(wallet), [wallet]);
  return useSyncExternalStore(walletNames.subscribe, get, get);
}

// Shown in the device prompt and in the device's passkey list. The date and time are added for us.
// With a wallet name the label carries it, so that two wallets can be told apart when signing in.
// The longest it gets is 24 characters, which is all a label may have: 5 + 12 + 7.
const PASSKEY_LABEL = 'JAYX testnet wallet';
export const passkeyLabel = (name: string): string => (name === '' ? PASSKEY_LABEL : `JAYX ${name} (test)`);
