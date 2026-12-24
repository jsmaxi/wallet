// The balances of the open wallet, for any screen that shows or needs them.
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { Balances, BalancesState } from '@jayx/core';
import { lastSeen, noteSeen } from './lastSeen';
import { balancesOf } from './wallet';
import { useTokenListKey } from './tokenList';

const NOT_READ_YET: BalancesState = {
  status: 'loading', items: [], unread: [], updatedAt: null, refreshing: false, error: null, funding: 'idle', fundingToken: null, fundingError: null, arrived: null,
};

// A state with a request for test funds in it, as it is remembered: the balances without the request.
const calmed = new WeakMap<BalancesState, BalancesState>();
function calm(state: BalancesState): BalancesState {
  if (state.funding === 'idle' && state.fundingToken === null && state.fundingError === null && state.arrived === null) return state;
  let made = calmed.get(state);
  if (!made) {
    made = { ...state, funding: 'idle', fundingToken: null, fundingError: null, arrived: null };
    calmed.set(state, made);
  }
  return made;
}

/**
 * One balances store for as long as the screen that uses it is open. It reads once at the start
 * and again whenever the person comes back to the page.
 *
 * `quick`: while the first read runs, the screen gets what was last read for this wallet on this page,
 * if anything. For a screen that shows balances. A screen that decides by them leaves it off.
 */
export function useBalances(address: string, { quick = false }: { quick?: boolean } = {}): { balances: Balances | null; funds: BalancesState } {
  const [balances, setBalances] = useState<Balances | null>(null);
  const list = useTokenListKey(address);
  const key = `${address}/${list}`;
  // Before the first paint, so that the screen never shows a frame without its store.
  useLayoutEffect(() => {
    const store = balancesOf(address);
    setBalances(store);
    void store.refresh();
    const doc = (globalThis as any).document;
    const onVisible = () => { if (doc?.visibilityState === 'visible') void store.refresh(); };
    doc?.addEventListener?.('visibilitychange', onVisible);
    return () => {
      doc?.removeEventListener?.('visibilitychange', onVisible);
      store.dispose();
      setBalances(null);
    };
    // Made again when the wallet's token list changes, so that it reads the list as it now is.
  }, [address, list]);
  const subscribe = useCallback((listener: () => void) => (balances ? balances.subscribe(listener) : () => {}), [balances]);
  const read = useCallback(() => {
    const now = balances ? balances.getState() : NOT_READ_YET;
    if (now.status === 'ready' && !now.refreshing && now.error === null) noteSeen('balances', key, calm(now));
    if (!quick || now.status !== 'loading' || now.error !== null) return now;
    return lastSeen<BalancesState>('balances', key) ?? now;
  }, [balances, key, quick]);
  const funds = useSyncExternalStore(subscribe, read, read);
  return { balances, funds };
}
