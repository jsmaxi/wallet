// The keys of the open wallet and what each can do, for the Settings screen.
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { Keys, KeysState } from '@jayx/core';
import { keysOf } from './wallet';
import { lastSeen, noteSeen } from './lastSeen';
import { useTokenListKey } from './tokenList';

const NOT_READ_YET: KeysState = { status: 'loading', keys: [], hasCode: false, waysIn: 0, refreshing: false, error: null };

/**
 * One keys store for as long as the screen that uses it is open. It reads once at the start.
 *
 * `quick`: while the first read runs, the screen gets what was last read on this page, if anything.
 * Only for a screen that shows a summary. The screen that changes keys always waits for the read.
 */
export function useKeys(address: string, { quick = false }: { quick?: boolean } = {}): { keys: Keys | null; state: KeysState } {
  const [keys, setKeys] = useState<Keys | null>(null);
  const list = useTokenListKey(address);
  const key = `${address}/${list}`;
  useLayoutEffect(() => {
    const store = keysOf(address);
    setKeys(store);
    void store.refresh();
    return () => {
      store.dispose();
      setKeys(null);
    };
    // Made again when the wallet's token list changes, so that it reads the list as it now is.
  }, [address, list]);
  const subscribe = useCallback((listener: () => void) => (keys ? keys.subscribe(listener) : () => {}), [keys]);
  const read = useCallback(() => {
    const now = keys ? keys.getState() : NOT_READ_YET;
    if (now.status === 'ready' && !now.refreshing && now.error === null) noteSeen('keys', key, now);
    if (!quick || now.status !== 'loading' || now.error !== null) return now;
    return lastSeen<KeysState>('keys', key) ?? now;
  }, [keys, key, quick]);
  const state = useSyncExternalStore(subscribe, read, read);
  return { keys, state };
}
