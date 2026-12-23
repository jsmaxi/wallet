// When this wallet was last signed in to on this browser, before the visit going on now.
// Kept on this browser only: nothing of it is stored on the network or sent anywhere.
//
// A visit lasts from the moment the wallet stands open until it is signed out or its tab is closed.
// Loading the page again in the same tab is the same visit, so the time shown does not jump to
// "a moment ago". The tab remembers which visit is its own, the browser remembers the times.
import { useMemo } from 'react';
import { noteSignIn, readSignIns, signInWords } from '@jayx/core';
import { session } from './wallet';

const timesKey = (wallet: string): string => `jayx/sign-ins/v1/${wallet}`;
const visitKey = (wallet: string): string => `jayx/visit/v1/${wallet}`;

/**
 * Records that the wallet stands open now and answers when the visit before this one began, or
 * `null` when there was none on this browser. Calling it again during the same visit changes nothing.
 */
export function previousSignIn(wallet: string): number | null {
  try {
    const kept = globalThis.localStorage;
    const tab = globalThis.sessionStorage;
    let saved: unknown = null;
    try { saved = JSON.parse(kept.getItem(timesKey(wallet)) ?? 'null'); } catch { /* read as never */ }
    const before = readSignIns(saved);
    const sameVisit = before.current !== null && tab.getItem(visitKey(wallet)) === String(before.current);
    const after = noteSignIn(before, Date.now(), sameVisit);
    if (after !== before) {
      kept.setItem(timesKey(wallet), JSON.stringify(after));
      tab.setItem(visitKey(wallet), String(after.current));
    }
    return after.previous;
  } catch {
    // A browser that keeps nothing: the line is left out.
    return null;
  }
}

// Signing out ends the visit, so that signing in again in the same tab counts as a new one.
let open: string | null = null;
session.subscribe(() => {
  const state = session.getState();
  const now = state.status === 'signed-in' && state.wallet ? state.wallet.address : null;
  if (open !== null && now !== open) {
    try { globalThis.sessionStorage.removeItem(visitKey(open)); } catch { /* nothing to end */ }
  }
  open = now;
});

/** A time as this device's clock shows it, with the clock named. */
export function signInText(at: number): string {
  const date = new Date(at);
  return signInWords({
    year: date.getFullYear(), month: date.getMonth(), day: date.getDate(), hour: date.getHours(), minute: date.getMinutes(),
    // A date object counts the other way round: minutes behind UTC.
    minutesAhead: -date.getTimezoneOffset(),
  }, new Date().getFullYear());
}

/** For a screen: the line to show for this wallet, or `null` when this is the first sign-in on this browser. */
export function useLastSignIn(wallet: string): string | null {
  return useMemo(() => {
    const at = previousSignIn(wallet);
    return at === null ? null : signInText(at);
  }, [wallet]);
}
