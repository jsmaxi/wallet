// The recent activity of the open wallet, for the screen that lists it.
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { Activity, ActivityState } from '@jayx/core';
import { activityOf } from './wallet';
import { lastSeen, noteSeen } from './lastSeen';
import { useTokenListKey } from './tokenList';

const NOT_READ_YET: ActivityState = { status: 'idle', items: [], unlisted: [], covered: 0, complete: false, error: null };

/**
 * One activity store for as long as the screen that uses it is open. It reads at the start and
 * again whenever the person comes back to the page. A later read asks only for what is new.
 *
 * `quick`: while a read runs, the screen gets the list as it was last read to its end on this page, if it was.
 */
export function useActivity(address: string, { quick = false }: { quick?: boolean } = {}): { activity: Activity | null; state: ActivityState } {
  const [activity, setActivity] = useState<Activity | null>(null);
  const list = useTokenListKey(address);
  const key = `${address}/${list}`;
  // Before the first paint, so that the list kept from the last visit is there in the first frame.
  useLayoutEffect(() => {
    const store = activityOf(address);
    setActivity(store);
    void store.read();
    const doc = (globalThis as any).document;
    const onVisible = () => { if (doc?.visibilityState === 'visible') void store.read(); };
    doc?.addEventListener?.('visibilitychange', onVisible);
    return () => {
      doc?.removeEventListener?.('visibilitychange', onVisible);
      store.dispose();
      setActivity(null);
    };
    // Made again when the wallet's token list changes, so that it reads the list as it now is.
  }, [address, list]);
  const subscribe = useCallback((listener: () => void) => (activity ? activity.subscribe(listener) : () => {}), [activity]);
  const read = useCallback(() => {
    const now = activity ? activity.getState() : NOT_READ_YET;
    if (now.status === 'ready' && now.error === null) noteSeen('activity', key, now);
    if (!quick || now.status === 'ready' || now.error !== null) return now;
    return lastSeen<ActivityState>('activity', key) ?? now;
  }, [activity, key, quick]);
  const state = useSyncExternalStore(subscribe, read, read);
  return { activity, state };
}
