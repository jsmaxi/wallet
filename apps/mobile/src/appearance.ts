// Which scheme the app shows right now: dark or light. The person chooses dark, light or "as the
// device is set" (kept with the other preferences), and this file turns that into one of the two,
// following the device when it changes.
import { useSyncExternalStore } from 'react';
import { prefs } from './prefs';
import type { Scheme } from './theme';

const page: any = globalThis;
const deviceIsLight: any = typeof page.matchMedia === 'function' ? page.matchMedia('(prefers-color-scheme: light)') : null;

function resolve(): Scheme {
  const choice = prefs.getState().theme;
  if (choice === 'dark' || choice === 'light') return choice;
  return deviceIsLight && deviceIsLight.matches ? 'light' : 'dark';
}

let current: Scheme = resolve();
const listeners = new Set<() => void>();

function update(): void {
  const next = resolve();
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

prefs.subscribe(update);
if (deviceIsLight && typeof deviceIsLight.addEventListener === 'function') deviceIsLight.addEventListener('change', update);

export const appearance = {
  getState: (): Scheme => current,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

/** The scheme in use, for the few things that cannot take a colour by name, such as a drawing. */
export function useScheme(): Scheme {
  return useSyncExternalStore(appearance.subscribe, appearance.getState, appearance.getState);
}
