// The keys of the open wallet and what each can do, for the Settings screen.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { Keys, KeysState } from '@jayx/core';
import { keysOf } from './wallet';

const NOT_READ_YET: KeysState = { status: 'loading', keys: [], hasCode: false, waysIn: 0, refreshing: false, error: null };

/** One keys store for as long as the screen that uses it is open. It reads once at the start. */
export function useKeys(address: string): { keys: Keys | null; state: KeysState } {
  const [keys, setKeys] = useState<Keys | null>(null);
  useEffect(() => {
    const store = keysOf(address);
    setKeys(store);
    void store.refresh();
    return () => {
      store.dispose();
      setKeys(null);
    };
  }, [address]);
  const subscribe = useCallback((listener: () => void) => (keys ? keys.subscribe(listener) : () => {}), [keys]);
  const read = useCallback(() => (keys ? keys.getState() : NOT_READ_YET), [keys]);
  const state = useSyncExternalStore(subscribe, read, read);
  return { keys, state };
}
