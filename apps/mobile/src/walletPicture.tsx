// The picture of a wallet: a small tile with a pattern, drawn from the wallet's address. It lets a
// person tell their own wallets apart at a glance. It is drawn here, from the address alone: nothing
// is fetched and nothing is sent. Which variation of the picture a person chose is kept in this
// browser's storage and nowhere else, like the wallet's name.
// The picture is never a check of an address. An address is compared as a whole, character by character.
import { useCallback, useSyncExternalStore } from 'react';
import { Image } from 'react-native';
import { PICTURE_GRID, readPictureVariation, walletPicture } from '@jayx/core';

const keyOf = (wallet: string): string => `jayx/wallet-picture/v1/${wallet}`;

const listeners = new Set<() => void>();
// What was read or set last, so that a choice still shows where the browser refuses to keep it.
const known = new Map<string, number>();

function read(wallet: string): number {
  const held = known.get(wallet);
  if (held !== undefined) return held;
  let variation = 0;
  // Whatever is in storage is checked like typed text: storage can be edited by hand.
  try { variation = readPictureVariation(globalThis.localStorage.getItem(keyOf(wallet))); } catch { /* no storage: the first picture */ }
  known.set(wallet, variation);
  return variation;
}

export const walletPictures = {
  get: read,
  /** Keeps the chosen variation. The first picture, 0, is the one a wallet has when nothing is kept. */
  set(wallet: string, variation: number): void {
    const chosen = readPictureVariation(variation);
    known.set(wallet, chosen);
    try {
      if (chosen === 0) globalThis.localStorage.removeItem(keyOf(wallet));
      else globalThis.localStorage.setItem(keyOf(wallet), String(chosen));
    } catch { /* shown, not kept */ }
    for (const listener of [...listeners]) listener();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

/** Which variation of its picture the wallet has on this browser. Follows a change made anywhere in the app. */
export function usePictureVariation(wallet: string): number {
  const get = useCallback(() => walletPictures.get(wallet), [wallet]);
  return useSyncExternalStore(walletPictures.subscribe, get, get);
}

const drawn = new Map<string, string>();

/** A tile that stands up from the page, or a flat disc for a small place beside a line of text. */
export type PictureShape = 'tile' | 'round';

/**
 * The picture as an address an image can show, in one of two shapes with the same pattern and colours.
 * The tile stands up a little from the page, as the buttons do: an edge under the face, the pattern
 * with its own shade under it, and a light from above. The disc is the same picture made for a small
 * place: no edge under it, so that its middle is the middle of its box and it lines up with text.
 * Its colours are its own and stay the same in the dark and the light scheme.
 */
function pictureUri(address: string, variation: number, shape: PictureShape): string {
  const id = `${shape} ${variation} ${address}`;
  let uri = drawn.get(id);
  if (uri === undefined) {
    const { cells, groundHue, markHue } = walletPicture(address, variation);
    const round = shape === 'round';
    // In the disc the pattern is a little smaller, so that its corners stay inside the circle.
    const pitch = round ? 8.2 : 9.2;
    const cell = round ? 7.4 : 8.4;
    const middle = round ? 32 : 30;
    const span = PICTURE_GRID * pitch - (pitch - cell);
    const left = 32 - span / 2;
    const top = middle - span / 2;
    let shade = '';
    let marks = '';
    cells.forEach((row, y) => row.forEach((on, x) => {
      if (!on) return;
      const at = `x="${(left + x * pitch).toFixed(1)}" width="${cell}" height="${cell}" rx="2"`;
      shade += `<rect ${at} y="${(top + y * pitch + (round ? 1 : 1.2)).toFixed(1)}"/>`;
      marks += `<rect ${at} y="${(top + y * pitch).toFixed(1)}"/>`;
    }));
    const pattern = `<g fill="hsl(${groundHue},60%,11%)" opacity="0.6">${shade}</g><g fill="hsl(${markHue},88%,76%)">${marks}</g>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>`
      + `<linearGradient id="f" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="hsl(${groundHue},52%,36%)"/><stop offset="1" stop-color="hsl(${groundHue},58%,22%)"/></linearGradient>`
      + `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.3"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>`
      + `<clipPath id="c"><circle cx="32" cy="32" r="31"/></clipPath></defs>`
      + (round
        ? `<circle cx="32" cy="32" r="31" fill="url(#f)"/>${pattern}<g clip-path="url(#c)"><ellipse cx="32" cy="10" rx="30" ry="18" fill="url(#g)"/></g>`
        : `<rect x="3" y="6" width="58" height="56" rx="15" fill="hsl(${groundHue},50%,13%)"/>`
          + `<rect x="3" y="2" width="58" height="56" rx="15" fill="url(#f)"/>${pattern}`
          + `<rect x="5" y="3.5" width="54" height="26" rx="13" fill="url(#g)"/>`)
      + `</svg>`;
    uri = `data:image/svg+xml;base64,${(globalThis as any).btoa(svg)}`;
    drawn.set(id, uri);
  }
  return uri;
}

/** A wallet's picture. Decoration: whose wallet it is, is said by the name and the address beside it. */
export function WalletPicture({ address, variation, size = 36, shape = 'tile' }: { address: string; variation: number; size?: number; shape?: PictureShape }) {
  return <Image aria-hidden source={{ uri: pictureUri(address, variation, shape) }} style={{ width: size, height: size }} />;
}
