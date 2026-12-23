// The balances of the open wallet, for any screen that shows or needs them.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { Balances, BalancesState } from '@jayx/core';
import { balancesOf } from './wallet';
import { useTokenListKey } from './tokenList';

const NOT_READ_YET: BalancesState = {
  status: 'loading', items: [], unread: [], updatedAt: null, refreshing: false, error: null, funding: 'idle', fundingToken: null, fundingError: null, arrived: null,
};

/**
 * One balances store for as long as the screen that uses it is open. It reads once at the start
 * and again whenever the person comes back to the page.
 */
export function useBalances(address: string): { balances: Balances | null; funds: BalancesState } {
  const [balances, setBalances] = useState<Balances | null>(null);
  const list = useTokenListKey(address);
  useEffect(() => {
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
  const read = useCallback(() => (balances ? balances.getState() : NOT_READ_YET), [balances]);
  const funds = useSyncExternalStore(subscribe, read, read);
  return { balances, funds };
}
