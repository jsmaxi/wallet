// The wallets that were opened on this browser, kept so that the person can go from one to another.
// The list holds addresses and passkey identifiers, both public, and it is kept in this browser's
// storage and nowhere else. It is not sent to the network, to the fee sponsor or to a site that asks
// the wallet. Clearing the site data empties it: every wallet then opens again with its passkey.
import { useSyncExternalStore } from 'react';
import { createKnownWallets } from '@jayx/core';
import type { KnownWallet } from '@jayx/core';
import { session } from './wallet';

const KEY = 'jayx/wallets/v1';

function kept(): unknown {
  // Whatever is in storage is checked by the engine before any of it is used: storage can be edited by hand.
  try { return JSON.parse(globalThis.localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}

export const knownWallets = createKnownWallets({
  saved: kept(),
  onSave: (list) => {
    try {
      if (list.length === 0) globalThis.localStorage.removeItem(KEY);
      else globalThis.localStorage.setItem(KEY, JSON.stringify(list));
    } catch { /* shown, not kept */ }
  },
});

// Every wallet that opens here joins the list: a new one, one signed in to, one that was recovered,
// and the one this browser already had open before the list existed.
let noted = '';
function note(): void {
  const { status, wallet } = session.getState();
  if (status !== 'signed-in' || !wallet) { noted = ''; return; }
  const mark = `${wallet.address}/${wallet.passkeyId}`;
  if (mark === noted) return;
  noted = mark;
  knownWallets.note(wallet, Date.now());
}
session.subscribe(note);
note();

/** The wallets this browser knows, in the order they joined the list. */
export function useKnownWallets(): readonly KnownWallet[] {
  return useSyncExternalStore(knownWallets.subscribe, knownWallets.getState, knownWallets.getState);
}
