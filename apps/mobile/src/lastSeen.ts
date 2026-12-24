// What a screen last showed of a wallet, kept in the page's memory.
//
// Every visit of a screen reads the wallet afresh. Without this file the screen would stand empty
// for that second and then jump as the figures arrive. With it, a screen that asks for it shows
// what was read a moment ago and puts the new figures in their place when they are there.
// Nothing here is stored: it is gone when the page is loaded again or closed.
const seen = new Map<string, unknown>();

/** What was last read, or null. `kind` names the store, `key` the wallet and its token list. */
export function lastSeen<State>(kind: string, key: string): State | null {
  return (seen.get(`${kind}/${key}`) as State | undefined) ?? null;
}

/** Remembers a state that is complete: read to its end and without a fault. */
export function noteSeen<State>(kind: string, key: string, state: State): void {
  seen.set(`${kind}/${key}`, state);
}
