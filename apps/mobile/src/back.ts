// The browser's Back button. Without this file it knows nothing of the app's screens and leaves the site,
// on a phone often in the middle of a payment.
//
// Every layer that Back should close (a full screen, the open wallet panel) is one step in the browser's
// history for as long as it is open. Back then closes the top layer. A layer that is closed on the screen
// takes its step out of the history again. While something is being signed or sent, Back does nothing.
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

type Layer = { close: () => void; closing: boolean };

const page: any = globalThis;
const usable = Platform.OS === 'web' && !!page.history && typeof page.history.pushState === 'function' && typeof page.addEventListener === 'function';
const KEY = 'jayxLayer';
// How long a layer that was told to close may take to go, before its step is put back.
const CLOSE_WITHIN_MS = 500;
// How long to wait for the browser to report a move in the history that was asked for here.
const MOVE_WITHIN_MS = 1000;

/** The layers that are open now, the top one last. */
const layers: Layer[] = [];
/** The steps of ours in the browser's history, as far as it has told us. */
let steps = 0;
let locks = 0;
/** Not zero: a move in the history was asked for here and has not been reported yet. */
let moving = 0;
let moves = 0;
let scheduled = false;

function stepOf(state: unknown): number {
  const value = state !== null && typeof state === 'object' ? (state as Record<string, unknown>)[KEY] : 0;
  return typeof value === 'number' && value > 0 ? Math.floor(value) : 0;
}

/** Makes the history hold exactly one step for each open layer. */
function settle(): void {
  scheduled = false;
  if (!usable || moving !== 0) return;
  const wanted = layers.filter((layer) => !layer.closing).length;
  while (steps < wanted) {
    steps += 1;
    page.history.pushState({ [KEY]: steps }, '');
  }
  if (steps > wanted) {
    moves += 1;
    const move = moves;
    moving = move;
    page.history.go(wanted - steps);
    // A browser that never reports the move must not leave this file waiting for ever.
    setTimeout(() => {
      if (moving !== move) return;
      moving = 0;
      steps = stepOf(page.history.state);
      later();
    }, MOVE_WITHIN_MS);
  }
}

function later(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(settle, 0);
}

function onMove(event: { state: unknown }): void {
  steps = stepOf(event.state);
  if (moving !== 0) {
    // The move asked for here. Nothing closes.
    moving = 0;
    later();
    return;
  }
  // Back or Forward was pressed. Back closes what lies above the step the browser is on now.
  // With a lock nothing closes, and the steps are put back.
  if (locks === 0) {
    for (const layer of layers.slice(steps).reverse()) {
      if (layer.closing) continue;
      layer.closing = true;
      layer.close();
      // A layer that does not go keeps its step.
      setTimeout(() => { if (layers.includes(layer)) { layer.closing = false; later(); } }, CLOSE_WITHIN_MS);
    }
  }
  later();
}

if (usable) {
  page.addEventListener('popstate', onMove);
  // After a reload the history can still hold steps of layers that are gone. They are taken out.
  steps = stepOf(page.history.state);
  if (steps > 0) later();
}

/** While `active`, the browser's Back button calls `close` instead of leaving this layer open. */
export function useBackCloses(active: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active || !usable) return undefined;
    const layer: Layer = { close: () => latest.current(), closing: false };
    layers.push(layer);
    later();
    return () => {
      const at = layers.indexOf(layer);
      if (at >= 0) layers.splice(at, 1);
      later();
    };
  }, [active]);
}

/** While `active`, Back closes nothing. For the moments when the screen's own Cancel is switched off too. */
export function useBackLock(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    locks += 1;
    return () => { locks -= 1; };
  }, [active]);
}
