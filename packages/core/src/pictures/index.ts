// A small picture for a wallet, made from its address: a pattern and two colours. It helps a
// person tell their own wallets apart at a glance. It is NOT a check of an address: two addresses
// can be made to give pictures that look alike, so the address itself is what gets compared.
// The same address and variation always give the same picture, on any device, with nothing fetched.

/** The pattern is this many cells wide and high. */
export const PICTURE_GRID = 5;
/** Variations are whole numbers from 0 (the picture an address starts with) up to this. */
export const PICTURE_VARIATION_MAX = 65535;

export type WalletPicture = {
  /** `PICTURE_GRID` rows of `PICTURE_GRID` cells, top row first. The right half mirrors the left. */
  cells: boolean[][];
  /** The colour of the ground, as a hue from 0 to 359. */
  groundHue: number;
  /** The colour of the pattern, as a hue from 0 to 359. Always well away from the ground's. */
  markHue: number;
};

/** A plain 32-bit mix of a text (FNV-1a). Good for spreading pictures apart, and for nothing else. */
function mix(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193);
    hash ^= text.charCodeAt(i) >>> 8;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** A run of numbers that follows from one start (xorshift). Never zero, so it never gets stuck. */
function runFrom(start: number): () => number {
  let state = start === 0 ? 0x9e3779b9 : start;
  return () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state;
  };
}

/** A stored or typed variation as a number that can be used. Anything else is the first picture. */
export function readPictureVariation(saved: unknown): number {
  const value = typeof saved === 'string' && /^\d{1,5}$/.test(saved) ? Number(saved) : saved;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= PICTURE_VARIATION_MAX ? value : 0;
}

/** Another variation than the current one. `random` is a number from 0 up to, not including, 1. */
export function nextPictureVariation(current: number, random: number): number {
  const share = Number.isFinite(random) ? Math.min(Math.max(random, 0), 0.999999) : 0;
  const picked = 1 + Math.floor(share * PICTURE_VARIATION_MAX);
  // One step on when chance lands on the picture already shown.
  return picked === current ? (picked % PICTURE_VARIATION_MAX) + 1 : picked;
}

/** The picture of an address. `variation` gives the same address another picture. */
export function walletPicture(address: string, variation = 0): WalletPicture {
  const next = runFrom(mix(`${readPictureVariation(variation)}:${address}`));
  // A few numbers are thrown away first: the start of such a run still resembles its seed.
  for (let i = 0; i < 4; i++) next();

  const half = Math.ceil(PICTURE_GRID / 2);
  const least = 5;
  const most = half * PICTURE_GRID - 3;
  let cells: boolean[][] = [];
  // A pattern that is almost empty or almost full says nothing, so such a one is drawn again.
  for (let attempt = 0; attempt < 8; attempt++) {
    let filled = 0;
    cells = [];
    for (let row = 0; row < PICTURE_GRID; row++) {
      const left: boolean[] = [];
      for (let column = 0; column < half; column++) {
        const on = (next() >>> 9) % 2 === 1;
        if (on) filled += 1;
        left.push(on);
      }
      const line: boolean[] = [];
      for (let column = 0; column < PICTURE_GRID; column++) line.push(left[column < half ? column : PICTURE_GRID - 1 - column] === true);
      cells.push(line);
    }
    if (filled >= least && filled <= most) break;
  }

  const groundHue = (next() >>> 4) % 360;
  // Between a third and two thirds of the way round, so the pattern never sinks into its ground.
  const markHue = (groundHue + 120 + ((next() >>> 4) % 121)) % 360;
  return { cells, groundHue, markHue };
}
