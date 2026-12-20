// QR codes, made here so that the wallet needs no library to show its own address.
// Follows ISO/IEC 18004 for what the wallet needs: versions 1 to 6 (21 to 41 modules a side),
// error-correction level M, alphanumeric or byte mode. An address is 56 upper-case characters
// and fits in version 3.

export type QrCode = {
  /** 1 to 6. */
  version: number;
  /** Modules along one side, without the quiet zone. */
  size: number;
  /** Which of the eight mask patterns was chosen. */
  mask: number;
  mode: 'alphanumeric' | 'bytes';
  /** modules[row][column], true for a dark module. A light border four modules wide must be drawn around it. */
  modules: boolean[][];
};

/** Modules of light border a reader needs around the code. */
export const QR_QUIET_ZONE = 4;

const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

// Level M, versions 1 to 6: data codewords per block, number of blocks, error-correction codewords per block.
const LAYOUT: { data: number; blocks: number; ec: number }[] = [
  { data: 16, blocks: 1, ec: 10 },
  { data: 28, blocks: 1, ec: 16 },
  { data: 44, blocks: 1, ec: 26 },
  { data: 32, blocks: 2, ec: 18 },
  { data: 43, blocks: 2, ec: 24 },
  { data: 27, blocks: 4, ec: 16 },
];

// Arithmetic in the field GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1.
const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
const multiply = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : EXP[(LOG[a]! + LOG[b]!) % 255]!);

/** The error-correction codewords for one block of data codewords. */
export function reedSolomon(data: number[], count: number): number[] {
  // Generator polynomial: the product of (x - 2^i) for i from 0 to count - 1. Highest power first, leading 1 left out.
  const generator: number[] = [];
  for (let i = 0; i < count; i++) generator.push(i === count - 1 ? 1 : 0);
  let root = 1;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) {
      generator[j] = multiply(generator[j]!, root);
      if (j + 1 < count) generator[j] = generator[j]! ^ generator[j + 1]!;
    }
    root = multiply(root, 2);
  }
  // Remainder of the data polynomial divided by the generator.
  const remainder: number[] = [];
  for (let i = 0; i < count; i++) remainder.push(0);
  for (const byte of data) {
    const factor = byte ^ (remainder.shift() ?? 0);
    remainder.push(0);
    for (let j = 0; j < count; j++) remainder[j] = remainder[j]! ^ multiply(generator[j]!, factor);
  }
  return remainder;
}

function utf8(text: string): number[] {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return bytes;
}

/** The text as data codewords, in the smallest version that holds it. */
export function qrDataCodewords(text: string): { version: number; mode: QrCode['mode']; codewords: number[] } {
  const bits: number[] = [];
  const put = (value: number, length: number) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };

  const alphanumeric = text.length > 0 && [...text].every((character) => ALPHANUMERIC.includes(character));
  let count: number;
  if (alphanumeric) {
    count = text.length;
    put(0b0010, 4);
    put(count, 9);
    for (let i = 0; i + 1 < text.length; i += 2) put(ALPHANUMERIC.indexOf(text[i]!) * 45 + ALPHANUMERIC.indexOf(text[i + 1]!), 11);
    if (text.length % 2 === 1) put(ALPHANUMERIC.indexOf(text[text.length - 1]!), 6);
  } else {
    const bytes = utf8(text);
    count = bytes.length;
    put(0b0100, 4);
    put(count, 8);
    for (const byte of bytes) put(byte, 8);
  }

  const index = LAYOUT.findIndex((layout) => bits.length <= layout.data * layout.blocks * 8);
  // The character count field is 9 or 8 bits wide in these versions.
  if (index < 0 || count >= (alphanumeric ? 512 : 256)) throw new RangeError('The text is too long for a QR code of this kind.');
  const capacity = LAYOUT[index]!.data * LAYOUT[index]!.blocks * 8;

  put(0, Math.min(4, capacity - bits.length)); // terminator
  put(0, (8 - (bits.length % 8)) % 8);         // up to a whole codeword
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j++) value = (value << 1) | bits[i + j]!;
    codewords.push(value);
  }
  return { version: index + 1, mode: alphanumeric ? 'alphanumeric' : 'bytes', codewords };
}

/** Data and error-correction codewords in the order they are drawn: block by block, one codeword from each in turn. */
function interleaved(version: number, data: number[]): number[] {
  const layout = LAYOUT[version - 1]!;
  const blocks: { data: number[]; ec: number[] }[] = [];
  for (let block = 0; block < layout.blocks; block++) {
    const part = data.slice(block * layout.data, (block + 1) * layout.data);
    blocks.push({ data: part, ec: reedSolomon(part, layout.ec) });
  }
  const out: number[] = [];
  for (let i = 0; i < layout.data; i++) for (const block of blocks) out.push(block.data[i]!);
  for (let i = 0; i < layout.ec; i++) for (const block of blocks) out.push(block.ec[i]!);
  return out;
}

const MASKS: ((row: number, column: number) => boolean)[] = [
  (row, column) => (row + column) % 2 === 0,
  (row) => row % 2 === 0,
  (_row, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0,
  (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => ((row * column) % 2) + ((row * column) % 3) === 0,
  (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2 === 0,
  (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2 === 0,
];

/** The 15 format bits: level M and the mask number, protected by a BCH code. */
export function qrFormatBits(mask: number): number {
  const data = (0b00 << 3) | mask; // 00 is level M
  let remainder = data;
  for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  return ((data << 10) | remainder) ^ 0x5412;
}

type Grid = { size: number; dark: boolean[][]; fixed: boolean[][] };

function emptyGrid(size: number): Grid {
  const make = (): boolean[][] => Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  return { size, dark: make(), fixed: make() };
}

/** Draws everything that is not data: finder, timing and alignment patterns, and keeps room for the format bits. */
function drawFixed(grid: Grid, version: number): void {
  const { size } = grid;
  const set = (row: number, column: number, dark: boolean) => {
    if (row < 0 || column < 0 || row >= size || column >= size) return;
    grid.dark[row]![column] = dark;
    grid.fixed[row]![column] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // Finder patterns with their light separators, in three corners.
  for (const [centerRow, centerColumn] of [[3, 3], [3, size - 4], [size - 4, 3]] as const) {
    for (let dr = -4; dr <= 4; dr++) {
      for (let dc = -4; dc <= 4; dc++) {
        const distance = Math.max(Math.abs(dr), Math.abs(dc));
        set(centerRow + dr, centerColumn + dc, distance !== 2 && distance !== 4);
      }
    }
  }
  // One alignment pattern near the fourth corner, from version 2 on.
  if (version >= 2) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) set(size - 7 + dr, size - 7 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }
  drawFormat(grid, 0); // reserves the places; the real bits follow once the mask is chosen
}

function drawFormat(grid: Grid, mask: number): void {
  const { size } = grid;
  const bits = qrFormatBits(mask);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  const set = (row: number, column: number, dark: boolean) => { grid.dark[row]![column] = dark; grid.fixed[row]![column] = true; };
  // First copy, around the top-left finder pattern.
  for (let i = 0; i <= 5; i++) set(i, 8, bit(i));
  set(7, 8, bit(6));
  set(8, 8, bit(7));
  set(8, 7, bit(8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, bit(i));
  // Second copy, split between the other two finder patterns.
  for (let i = 0; i < 8; i++) set(8, size - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) set(size - 15 + i, 8, bit(i));
  set(size - 8, 8, true); // always dark
}

function drawData(grid: Grid, codewords: number[]): void {
  const { size } = grid;
  let i = 0;
  // Two columns at a time from the right edge, snaking up and down. The timing column is skipped.
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      for (let j = 0; j < 2; j++) {
        const column = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - step : step;
        if (!grid.fixed[row]![column] && i < codewords.length * 8) {
          grid.dark[row]![column] = ((codewords[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }
}

function applyMask(grid: Grid, mask: number): void {
  const test = MASKS[mask]!;
  for (let row = 0; row < grid.size; row++) {
    for (let column = 0; column < grid.size; column++) {
      if (!grid.fixed[row]![column] && test(row, column)) grid.dark[row]![column] = !grid.dark[row]![column];
    }
  }
}

/** How hard a pattern is to read, by the standard's four rules. Lower is better. */
function penalty(grid: Grid): number {
  const { size, dark } = grid;
  let score = 0;
  const lines: boolean[][] = [];
  for (let i = 0; i < size; i++) {
    lines.push(dark[i]!);
    lines.push(dark.map((row) => row[i]!));
  }
  for (const line of lines) {
    // Rule 1: five or more modules of one colour in a row.
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else { if (run >= 5) score += run - 2; run = 1; }
    }
    // Rule 3: something that looks like a finder pattern, with four light modules on one side.
    for (let i = 0; i + 11 <= size; i++) {
      const eleven = line.slice(i, i + 11).map((value) => (value ? '1' : '0')).join('');
      if (eleven === '10111010000' || eleven === '00001011101') score += 40;
    }
  }
  // Rule 2: two-by-two squares of one colour.
  for (let row = 0; row + 1 < size; row++) {
    for (let column = 0; column + 1 < size; column++) {
      const colour = dark[row]![column];
      if (colour === dark[row]![column + 1] && colour === dark[row + 1]![column] && colour === dark[row + 1]![column + 1]) score += 3;
    }
  }
  // Rule 4: how far the share of dark modules is from one half.
  let count = 0;
  for (const row of dark) for (const value of row) if (value) count++;
  score += Math.floor(Math.abs(count * 20 - size * size * 10) / (size * size)) * 10;
  return score;
}

/**
 * The QR code for a text. Upper-case letters, digits and " $%*+-./:" are stored compactly,
 * anything else as UTF-8 bytes. Throws a RangeError when the text does not fit in version 6.
 */
export function encodeQr(text: string): QrCode {
  const { version, mode, codewords } = qrDataCodewords(text);
  const size = 17 + 4 * version;
  const all = interleaved(version, codewords);

  let best: { mask: number; score: number; grid: Grid } | null = null;
  for (let mask = 0; mask < MASKS.length; mask++) {
    const grid = emptyGrid(size);
    drawFixed(grid, version);
    drawData(grid, all);
    applyMask(grid, mask);
    drawFormat(grid, mask);
    const score = penalty(grid);
    if (best === null || score < best.score) best = { mask, score, grid };
  }
  if (best === null) throw new Error('No mask could be applied.');
  return { version, size, mask: best.mask, mode, modules: best.grid.dark };
}

/**
 * The code as an SVG drawing: black on white, with the light border a reader needs.
 * One unit is one module. Edges are kept crisp, so no hairlines appear between modules
 * whatever the screen's pixel density is.
 */
export function qrSvg(code: QrCode): string {
  const across = code.size + 2 * QR_QUIET_ZONE;
  let path = '';
  code.modules.forEach((row, r) => {
    // Each run of dark modules in a row becomes one rectangle.
    let start = -1;
    for (let c = 0; c <= row.length; c++) {
      const dark = c < row.length && row[c] === true;
      if (dark && start < 0) start = c;
      if (!dark && start >= 0) {
        path += `M${start + QR_QUIET_ZONE} ${r + QR_QUIET_ZONE}h${c - start}v1h-${c - start}z`;
        start = -1;
      }
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${across} ${across}" shape-rendering="crispEdges">`
    + `<rect width="${across}" height="${across}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
