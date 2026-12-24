// The spending limits of the open wallet, for any screen that shows or needs them.
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { Limits, LimitsState } from '@jayx/core';
import { limitsOf } from './wallet';
import { lastSeen, noteSeen } from './lastSeen';
import { useTokenListKey } from './tokenList';

const NOT_READ_YET: LimitsState = { status: 'loading', items: [], updatedAt: null, refreshing: false, error: null };

/**
 * One limits store for as long as the screen that uses it is open. It reads once at the start.
 *
 * `quick`: while the first read runs, the screen gets what was last read on this page, if anything.
 * Only for a screen that shows a summary. A screen that pays or changes a limit always waits for the read.
 */
export function useLimits(address: string, { quick = false }: { quick?: boolean } = {}): { limits: Limits | null; state: LimitsState } {
  const [limits, setLimits] = useState<Limits | null>(null);
  const list = useTokenListKey(address);
  const key = `${address}/${list}`;
  useLayoutEffect(() => {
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
  const read = useCallback(() => {
    const now = limits ? limits.getState() : NOT_READ_YET;
    if (now.status === 'ready' && !now.refreshing && now.error === null) noteSeen('limits', key, now);
    if (!quick || now.status !== 'loading' || now.error !== null) return now;
    return lastSeen<LimitsState>('limits', key) ?? now;
  }, [limits, key, quick]);
  const state = useSyncExternalStore(subscribe, read, read);
  return { limits, state };
}
