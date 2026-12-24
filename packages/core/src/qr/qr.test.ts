import test from 'node:test';
import assert from 'node:assert/strict';
import { QR_QUIET_ZONE, encodeQr, qrDataCodewords, qrFormatBits, qrSvg, reedSolomon } from './index.ts';
import type { QrCode } from './index.ts';
import { ACCOUNT, OTHER_ACCOUNT, OTHER_WALLET, SOME_CONTRACT, WALLET } from '../testing/fixtures.ts';

// A reader written for these tests. It shares no drawing code with the encoder: it works out by
// itself which modules are fixed, reads the format bits, removes the mask and reads the data back.
const TOTAL = [26, 44, 70, 100, 134, 172];
const BLOCKS = [1, 1, 1, 2, 2, 4];
const EC = [10, 16, 26, 18, 24, 16];
const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const MASK_TESTS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function isFixed(size: number, version: number, r: number, c: number): boolean {
  if (r === 6 || c === 6) return true;
  if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 8) || (r >= size - 8 && c <= 8)) return true;
  return version >= 2 && Math.abs(r - (size - 7)) <= 2 && Math.abs(c - (size - 7)) <= 2;
}

function formatCopies(code: QrCode): [number, number] {
  const { size, modules: m } = code;
  const at = (r: number, c: number) => (m[r]![c] ? 1 : 0);
  let first = 0;
  for (let i = 0; i <= 5; i++) first |= at(i, 8) << i;
  first |= at(7, 8) << 6;
  first |= at(8, 8) << 7;
  first |= at(8, 7) << 8;
  for (let i = 9; i < 15; i++) first |= at(8, 14 - i) << i;
  let second = 0;
  for (let i = 0; i < 8; i++) second |= at(8, size - 1 - i) << i;
  for (let i = 8; i < 15; i++) second |= at(size - 15 + i, 8) << i;
  return [first, second];
}

function read(code: QrCode): string {
  const { size, version, modules } = code;
  // Level and mask from the format bits: undo the fixed pattern, the top five bits are the data.
  const [first] = formatCopies(code);
  const format = (first ^ 0x5412) >>> 10;
  assert.equal(format >>> 3, 0, 'level M');
  const mask = MASK_TESTS[format & 7]!;

  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const r = ((right + 1) & 2) === 0 ? size - 1 - step : step;
        if (!isFixed(size, version, r, c)) bits.push((modules[r]![c] ? 1 : 0) ^ (mask(r, c) ? 1 : 0));
      }
    }
  }
  const total = TOTAL[version - 1]!;
  const stream: number[] = [];
  for (let i = 0; i < total; i++) {
    let value = 0;
    for (let j = 0; j < 8; j++) value = (value << 1) | bits[i * 8 + j]!;
    stream.push(value);
  }
  assert.ok(bits.slice(total * 8).every((bit) => bit === 0), 'left-over bits are light before masking');

  // Undo the interleaving and check every block's error-correction codewords.
  const blocks = BLOCKS[version - 1]!;
  const ec = EC[version - 1]!;
  const perBlock = total / blocks - ec;
  const data: number[] = [];
  for (let block = 0; block < blocks; block++) {
    const part: number[] = [];
    for (let i = 0; i < perBlock; i++) part.push(stream[i * blocks + block]!);
    const check: number[] = [];
    for (let i = 0; i < ec; i++) check.push(stream[perBlock * blocks + i * blocks + block]!);
    assert.deepEqual(reedSolomon(part, ec), check, `block ${block} error correction`);
    data.push(...part);
  }

  const dataBits = data.flatMap((byte) => [7, 6, 5, 4, 3, 2, 1, 0].map((shift) => (byte >>> shift) & 1));
  let position = 0;
  const take = (length: number) => { let value = 0; for (let i = 0; i < length; i++) value = (value << 1) | dataBits[position++]!; return value; };
  const mode = take(4);
  if (mode === 0b0010) {
    const count = take(9);
    let text = '';
    for (let i = 0; i + 1 < count; i += 2) { const pair = take(11); text += ALPHANUMERIC[Math.floor(pair / 45)]! + ALPHANUMERIC[pair % 45]!; }
    if (count % 2 === 1) text += ALPHANUMERIC[take(6)]!;
    return text;
  }
  assert.equal(mode, 0b0100, 'byte mode');
  const count = take(8);
  const bytes: number[] = [];
  for (let i = 0; i < count; i++) bytes.push(take(8));
  return new TextDecoder().decode(new Uint8Array(bytes));
}

test('the textbook example gives the textbook codewords', () => {
  // "HELLO WORLD" at version 1, level M: the worked example used in QR code tutorials.
  const { version, mode, codewords } = qrDataCodewords('HELLO WORLD');
  assert.equal(version, 1);
  assert.equal(mode, 'alphanumeric');
  assert.deepEqual(codewords, [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]);
  assert.deepEqual(reedSolomon(codewords, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('data plus error-correction codewords are a valid Reed-Solomon word', () => {
  // A valid word evaluates to zero at the first `count` powers of two in GF(256).
  const exp: number[] = [];
  const log: number[] = [];
  for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : exp[(log[a]! + log[b]!) % 255]!);
  for (const count of [10, 16, 18, 24, 26]) {
    const data = Array.from({ length: 30 }, (_unused, i) => (i * 37 + count) % 256);
    const word = [...data, ...reedSolomon(data, count)];
    for (let power = 0; power < count; power++) {
      let value = 0;
      for (const byte of word) value = mul(value, exp[power]!) ^ byte;
      assert.equal(value, 0, `count ${count}, power ${power}`);
    }
  }
});

test('the format bits match the published table', () => {
  // Level M, masks 0 to 7, from the table of format strings in the standard.
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => qrFormatBits(mask).toString(2).padStart(15, '0')),
    ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'],
  );
});

test('an address becomes a version 3 code in the compact mode', () => {
  for (const address of [WALLET, ACCOUNT]) {
    const code = encodeQr(address);
    assert.equal(code.version, 3);
    assert.equal(code.size, 29);
    assert.equal(code.mode, 'alphanumeric');
    assert.equal(code.modules.length, 29);
    assert.ok(code.modules.every((row) => row.length === 29));
  }
  assert.equal(QR_QUIET_ZONE, 4);
});

test('the three finder patterns, the timing lines and the dark module are where a reader expects them', () => {
  const code = encodeQr(WALLET);
  const { size, modules: m } = code;
  const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]] as const) {
    for (let r = 0; r < 7; r++) assert.equal(m[top + r]!.slice(left, left + 7).map((v) => (v ? '1' : '0')).join(''), finder[r]);
  }
  // Light separators next to the finder patterns.
  for (let i = 0; i < 8; i++) {
    assert.equal(m[7]![i], false);
    assert.equal(m[i]![7], false);
    assert.equal(m[7]![size - 1 - i], false);
    assert.equal(m[size - 8]![i], false);
  }
  for (let i = 8; i < size - 8; i++) {
    assert.equal(m[6]![i], i % 2 === 0);
    assert.equal(m[i]![6], i % 2 === 0);
  }
  assert.equal(m[size - 8]![8], true);
  // The alignment pattern near the fourth corner.
  const centre = size - 7;
  assert.equal(m[centre]![centre], true);
  assert.equal(m[centre - 1]![centre], false);
  assert.equal(m[centre - 2]![centre - 2], true);
});

test('both copies of the format bits say level M and the mask that was used', () => {
  for (const text of [WALLET, ACCOUNT, OTHER_WALLET, 'HELLO WORLD', 'a longer text in lower case that needs the byte mode']) {
    const code = encodeQr(text);
    const [first, second] = formatCopies(code);
    assert.equal(first, qrFormatBits(code.mask));
    assert.equal(second, qrFormatBits(code.mask));
  }
});

test('a separate reader gets the same text back out of the modules', () => {
  const texts = [
    WALLET, OTHER_WALLET, SOME_CONTRACT, ACCOUNT, OTHER_ACCOUNT,
    'A', 'HELLO WORLD', '0123456789', 'ODD:LENGTH/TEXT+1',
    'lower case', 'web+stellar:pay?destination=' + ACCOUNT, 'Grüße, 你好, 🙂',
    'X'.repeat(20), 'X'.repeat(21), 'X'.repeat(61), 'X'.repeat(62), 'X'.repeat(90), 'X'.repeat(122), 'X'.repeat(154),
    'y'.repeat(14), 'y'.repeat(15), 'y'.repeat(60), 'y'.repeat(106),
  ];
  for (const text of texts) assert.equal(read(encodeQr(text)), text);
});

test('the smallest version that fits is used', () => {
  const version = (text: string) => encodeQr(text).version;
  assert.equal(version('X'.repeat(20)), 1);
  assert.equal(version('X'.repeat(21)), 2);
  assert.equal(version('X'.repeat(38)), 2);
  assert.equal(version('X'.repeat(61)), 3);
  assert.equal(version('X'.repeat(62)), 4);
  assert.equal(version('X'.repeat(154)), 6);
  assert.equal(version('y'.repeat(14)), 1);
  assert.equal(version('y'.repeat(106)), 6);
});

test('a text that does not fit is refused, not cut off', () => {
  assert.throws(() => encodeQr('X'.repeat(155)), RangeError);
  assert.throws(() => encodeQr('y'.repeat(107)), RangeError);
});

test('the same text always gives the same code', () => {
  assert.deepEqual(encodeQr(WALLET), encodeQr(WALLET));
  assert.notDeepEqual(encodeQr(WALLET).modules, encodeQr(OTHER_WALLET).modules);
});

test('the drawing has exactly the dark modules, inside a light border of four', () => {
  for (const text of [WALLET, ACCOUNT, 'HELLO WORLD']) {
    const code = encodeQr(text);
    const svg = qrSvg(code);
    const across = code.size + 8;
    assert.match(svg, new RegExp(`viewBox="0 0 ${across} ${across}"`));
    assert.match(svg, /shape-rendering="crispEdges"/);
    assert.match(svg, new RegExp(`<rect width="${across}" height="${across}" fill="#fff"/>`));
    // Paint the rectangles of the path back onto a grid and compare it with the modules.
    const painted = Array.from({ length: across }, () => Array.from({ length: across }, () => false));
    const path = /<path d="([^"]*)"/.exec(svg)?.[1] ?? '';
    let rectangles = 0;
    for (const match of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
      const [x, y, width, back] = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
      assert.equal(width, back);
      for (let i = 0; i < width; i++) painted[y]![x + i] = true;
      rectangles++;
    }
    assert.equal(path.replace(/M\d+ \d+h\d+v1h-\d+z/g, ''), '', 'nothing else in the path');
    assert.ok(rectangles > 0);
    for (let r = 0; r < across; r++) {
      for (let c = 0; c < across; c++) {
        const inside = r >= 4 && c >= 4 && r < across - 4 && c < across - 4;
        assert.equal(painted[r]![c], inside ? code.modules[r - 4]![c - 4] : false, `row ${r}, column ${c}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------------------------
// More cases: byte mode worked by hand, every version's edge in both modes, every version's fixed
// patterns, the format bits' spacing, drawings of hand-made codes.
// ---------------------------------------------------------------------------------------------

test('qr: one lower-case letter gives the codewords worked out by hand', () => {
  // Mode 0100, count 00000001, the letter 01100001, terminator 0000, then the two pad bytes in turn.
  const { version, mode, codewords } = qrDataCodewords('a');
  assert.equal(version, 1);
  assert.equal(mode, 'bytes');
  assert.deepEqual(codewords, [0x40, 0x16, 0x10, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec]);
});

test('qr: one character of the compact kind gives the codewords worked out by hand', () => {
  // Mode 0010, count 000000001, "A" is 10 as six bits 001010, terminator 0000, one bit to fill the byte.
  const { version, mode, codewords } = qrDataCodewords('A');
  assert.equal(version, 1);
  assert.equal(mode, 'alphanumeric');
  assert.deepEqual(codewords.slice(0, 3), [0x20, 0x09, 0x40]);
  assert.deepEqual(codewords.slice(3), [0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec]);
});

test('qr: the data always fills its version exactly, whatever the length of the text', () => {
  const capacity = [16, 28, 44, 64, 86, 108];
  for (const text of ['', 'A', 'X'.repeat(20), 'X'.repeat(21), 'X'.repeat(90), 'X'.repeat(154), 'y', 'y'.repeat(14), 'y'.repeat(15), 'y'.repeat(106), WALLET]) {
    const { version, codewords } = qrDataCodewords(text);
    assert.equal(codewords.length, capacity[version - 1], `${text.length} characters`);
    assert.ok(codewords.every((value) => Number.isInteger(value) && value >= 0 && value <= 255));
  }
});

test('qr: text that fills a version to the last bit has no terminator and no padding', () => {
  // Byte mode, version 1: 4 + 8 + 14 * 8 = 124 of 128 bits, so the terminator is the last four bits.
  const fourteen = qrDataCodewords('y'.repeat(14)).codewords;
  assert.equal(fourteen.at(-1), (0x79 << 4) & 0xff);
  assert.equal(fourteen.includes(0xec), false);
  // The compact mode, version 1: 20 characters are 4 + 9 + 110 = 123 bits, then four bits of terminator and one to fill.
  const twenty = qrDataCodewords('X'.repeat(20)).codewords;
  assert.equal(twenty.length, 16);
  assert.equal(twenty.includes(0xec), false);
});

test('qr: every version\'s last fitting length and first too-long length, in both modes', () => {
  const version = (text: string) => qrDataCodewords(text).version;
  // The compact mode: 13 bits, then 11 for each pair of characters and 6 for an odd one.
  for (const [fits, v] of [[20, 1], [38, 2], [61, 3], [90, 4], [122, 5], [154, 6]] as const) {
    assert.equal(version('X'.repeat(fits)), v, `${fits} characters`);
    if (v < 6) assert.equal(version('X'.repeat(fits + 1)), v + 1, `${fits + 1} characters`);
  }
  // Byte mode: 12 bits, then 8 for each byte.
  for (const [fits, v] of [[14, 1], [26, 2], [42, 3], [62, 4], [84, 5], [106, 6]] as const) {
    assert.equal(version('y'.repeat(fits)), v, `${fits} bytes`);
    if (v < 6) assert.equal(version('y'.repeat(fits + 1)), v + 1, `${fits + 1} bytes`);
  }
});

test('qr: texts at the edges of the larger versions read back whole', () => {
  for (const text of ['X'.repeat(39), 'X'.repeat(91), 'X'.repeat(123), 'y'.repeat(26), 'y'.repeat(27), 'y'.repeat(42), 'y'.repeat(43), 'y'.repeat(62), 'y'.repeat(63), 'y'.repeat(84), 'y'.repeat(85)]) {
    assert.equal(read(encodeQr(text)), text, `${text[0]} times ${text.length}`);
  }
});

test('qr: an empty text is a code too, and reads back as nothing', () => {
  const code = encodeQr('');
  assert.equal(code.version, 1);
  assert.equal(code.mode, 'bytes');
  assert.equal(read(code), '');
});

test('qr: each of the 45 compact characters keeps the compact mode, one other character ends it', () => {
  for (const character of ALPHANUMERIC) {
    assert.equal(qrDataCodewords(character).mode, 'alphanumeric', JSON.stringify(character));
    assert.equal(read(encodeQr(`A${character}Z`)), `A${character}Z`);
  }
  for (const character of ['a', 'z', '#', '_', '\n', '\u00c9', '=', '?', '&', ',']) {
    assert.equal(qrDataCodewords(`ABC${character}`).mode, 'bytes', JSON.stringify(character));
  }
});

test('qr: an address in lower case needs the larger code, which is why it is shown in upper case', () => {
  const upper = encodeQr(WALLET);
  const lower = encodeQr(WALLET.toLowerCase());
  assert.equal(upper.version, 3);
  assert.equal(lower.version, 4);
  assert.equal(lower.mode, 'bytes');
  assert.equal(read(lower), WALLET.toLowerCase());
});

test('qr: length is counted in bytes, so characters outside plain text take more room', () => {
  // Two bytes each: 53 fit in version 6, 54 do not.
  assert.equal(encodeQr('\u00e9'.repeat(53)).version, 6);
  assert.throws(() => encodeQr('\u00e9'.repeat(54)), RangeError);
  // Three bytes each.
  assert.equal(read(encodeQr('\u20ac'.repeat(35))), '\u20ac'.repeat(35));
  assert.throws(() => encodeQr('\u20ac'.repeat(36)), RangeError);
  // Four bytes each.
  assert.equal(read(encodeQr('\uD83D\uDE42'.repeat(26))), '\uD83D\uDE42'.repeat(26));
  assert.throws(() => encodeQr('\uD83D\uDE42'.repeat(27)), RangeError);
  assert.equal(qrDataCodewords('\u00e9').codewords[1], 0x2c);   // count 2: 0000 0010 after the mode, then 1100 of the first byte
  assert.throws(() => qrDataCodewords('X'.repeat(600)), RangeError);
  assert.throws(() => qrDataCodewords('y'.repeat(300)), RangeError);
});

test('qr: every version has its size, its three corner patterns, its timing lines and its dark module', () => {
  const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  const texts = ['HELLO', 'X'.repeat(30), 'X'.repeat(50), 'X'.repeat(80), 'X'.repeat(100), 'X'.repeat(140)];
  texts.forEach((text, index) => {
    const code = encodeQr(text);
    const { size, modules: m } = code;
    assert.equal(code.version, index + 1);
    assert.equal(size, 21 + 4 * index);
    assert.equal(m.length, size);
    assert.ok(m.every((row) => row.length === size && row.every((value) => typeof value === 'boolean')));
    for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]] as const) {
      for (let r = 0; r < 7; r++) assert.equal(m[top + r]!.slice(left, left + 7).map((v) => (v ? '1' : '0')).join(''), finder[r], `version ${code.version}`);
    }
    for (let i = 8; i < size - 8; i++) {
      assert.equal(m[6]![i], i % 2 === 0);
      assert.equal(m[i]![6], i % 2 === 0);
    }
    assert.equal(m[size - 8]![8], true);
    assert.ok(Number.isInteger(code.mask) && code.mask >= 0 && code.mask <= 7);
    if (code.version >= 2) {
      // The alignment pattern: dark ring, light ring, dark centre.
      const centre = size - 7;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) assert.equal(m[centre + dr]![centre + dc], Math.max(Math.abs(dr), Math.abs(dc)) !== 1, `version ${code.version}`);
      }
    }
    assert.equal(read(code), text);
  });
});

test('qr: a code is neither mostly dark nor mostly light', () => {
  for (const text of [WALLET, ACCOUNT, 'A', 'X'.repeat(154), 'y'.repeat(106), '0'.repeat(100), ' '.repeat(60)]) {
    const code = encodeQr(text);
    const dark = code.modules.flat().filter(Boolean).length;
    const share = dark / (code.size * code.size);
    assert.ok(share > 0.35 && share < 0.65, `${text.slice(0, 8)}: ${Math.round(share * 100)}% dark`);
  }
});

test('qr: any two format words differ in at least seven places, so a smudge cannot turn one mask into another', () => {
  const words = [0, 1, 2, 3, 4, 5, 6, 7].map(qrFormatBits);
  for (const word of words) assert.ok(word > 0 && word < 1 << 15);
  for (let a = 0; a < 8; a++) {
    for (let b = a + 1; b < 8; b++) {
      let differ = 0;
      for (let bit = 0; bit < 15; bit++) if (((words[a]! ^ words[b]!) >>> bit) & 1) differ += 1;
      assert.ok(differ >= 7, `masks ${a} and ${b} differ in ${differ} places`);
    }
  }
});

test('qr: error correction of nothing is nothing, one codeword of it is the sum, and it adds up', () => {
  assert.deepEqual(reedSolomon([0, 0, 0, 0], 10), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(reedSolomon([], 5), [0, 0, 0, 0, 0]);
  // With one codeword the generator is x + 1, and the remainder is all data bytes added without carry.
  assert.deepEqual(reedSolomon([0x12, 0x34, 0x56], 1), [0x12 ^ 0x34 ^ 0x56]);
  assert.deepEqual(reedSolomon([0xff], 1), [0xff]);
  // The codewords of two blocks added together are the codewords of the two blocks' sum.
  const a = Array.from({ length: 20 }, (_unused, i) => (i * 29 + 3) % 256);
  const b = Array.from({ length: 20 }, (_unused, i) => (i * 101 + 77) % 256);
  for (const count of [10, 16, 26]) {
    const sum = reedSolomon(a.map((value, i) => value ^ b[i]!), count);
    const each = reedSolomon(a, count).map((value, i) => value ^ reedSolomon(b, count)[i]!);
    assert.deepEqual(sum, each, `count ${count}`);
    assert.equal(sum.length, count);
  }
  // The data given is left as it was.
  const kept = [...a];
  reedSolomon(a, 18);
  assert.deepEqual(a, kept);
});

test('qr: one changed character changes the code, and a code handed out is the caller\'s own', () => {
  const changed = `${WALLET.slice(0, -1)}${WALLET.endsWith('A') ? 'B' : 'A'}`;
  assert.notDeepEqual(encodeQr(WALLET).modules, encodeQr(changed).modules);
  const first = encodeQr(WALLET);
  const before = JSON.stringify(first.modules);
  for (const row of first.modules) row.fill(true);
  assert.equal(JSON.stringify(encodeQr(WALLET).modules), before);
});

test('qr: the drawing of a small hand-made code is exactly its runs of dark modules', () => {
  const code = (modules: boolean[][]): QrCode => ({ version: 1, size: modules.length, mask: 0, mode: 'bytes', modules });
  const T = true;
  const F = false;
  const path = (svg: string) => /<path d="([^"]*)"/.exec(svg)?.[1];
  assert.equal(path(qrSvg(code([[T, T], [F, T]]))), 'M4 4h2v1h-2zM5 5h1v1h-1z');
  // Two runs in one row, one of them ending at the edge.
  assert.equal(path(qrSvg(code([[T, F, T, T], [F, F, F, F], [F, T, T, F], [T, F, F, T]]))), 'M4 4h1v1h-1zM6 4h2v1h-2zM5 6h2v1h-2zM4 7h1v1h-1zM7 7h1v1h-1z');
  // Nothing dark: an empty path on the white ground.
  const blank = qrSvg(code([[F, F], [F, F]]));
  assert.equal(path(blank), '');
  assert.match(blank, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 10 10" shape-rendering="crispEdges"><rect width="10" height="10" fill="#fff"\/><path d="" fill="#000"\/><\/svg>$/);
  // All dark: one rectangle for each row.
  assert.equal(path(qrSvg(code([[T, T, T], [T, T, T], [T, T, T]]))), 'M4 4h3v1h-3zM4 5h3v1h-3zM4 6h3v1h-3z');
});

test('qr: the drawing of a real code is one piece of markup with nothing in it but numbers and path letters', () => {
  for (const text of [WALLET, 'y'.repeat(106), '<svg onload="x">&"\'']) {
    const svg = qrSvg(encodeQr(text));
    assert.match(svg, /^<svg [^<>]*><rect [^<>]*\/><path d="[Mhvz0-9 -]*" fill="#000"\/><\/svg>$/);
    assert.equal(svg.includes(text.slice(0, 8)), false);
  }
});
