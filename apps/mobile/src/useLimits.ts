// The spending limits of the open wallet, for any screen that shows or needs them.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { Limits, LimitsState } from '@jayx/core';
import { limitsOf } from './wallet';
import { useTokenListKey } from './tokenList';

const NOT_READ_YET: LimitsState = { status: 'loading', items: [], updatedAt: null, refreshing: false, error: null };

/** One limits store for as long as the screen that uses it is open. It reads once at the start. */
export function useLimits(address: string): { limits: Limits | null; state: LimitsState } {
  const [limits, setLimits] = useState<Limits | null>(null);
  const list = useTokenListKey(address);
  useEffect(() => {
    const store = limitsOf(address);
    setLimits(store);
    void store.refresh();
    return () => {
      store.dispose();
      setLimits(null);
    };
    // Made again when the wallet's token list changes, so that it reads the list as it now is.
  }, [address, list]);
  const subscribe = useCallback((listener: () => void) => (limits ? limits.subscribe(listener) : () => {}), [limits]);
  const read = useCallback(() => (limits ? limits.getState() : NOT_READ_YET), [limits]);
  const state = useSyncExternalStore(subscribe, read, read);
  return { limits, state };
}
