import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeStrKey, encodeStrKey, crc16 } from './strkey.ts';
import { parseAddress, sameAddress, truncateMiddle, inGroups } from './index.ts';

// Test vectors from SEP-23 (Stellar "strkey" specification), section "Tests".
const KEY_HEX = '3f0c34bf93ad0d9971d04ccc90f705511c838aad9734a4a2fb0d7a03fc7fe89a';
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));

const VALID: { text: string; kind: string; payload: string }[] = [
  { text: 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ', kind: 'account', payload: KEY_HEX },
  { text: 'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUQ', kind: 'muxedAccount', payload: KEY_HEX + '0000000000000000' },
  { text: 'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVAAAAAAAAAAAAAJLK', kind: 'muxedAccount', payload: KEY_HEX + '8000000000000000' },
  { text: 'PA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAQACAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DUPB6IBZGM', kind: 'signedPayload', payload: KEY_HEX + '00000020' + '0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20' },
  { text: 'PA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAOQCAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DUAAAAFGBU', kind: 'signedPayload', payload: KEY_HEX + '0000001d' + '0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d' + '000000' },
  { text: 'CA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUWDA', kind: 'contract', payload: KEY_HEX },
  { text: 'LA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUPJN', kind: 'liquidityPool', payload: KEY_HEX },
  { text: 'BAAD6DBUX6J22DMZOHIEZTEQ64CVCHEDRKWZONFEUL5Q26QD7R76RGR4TU', kind: 'claimableBalance', payload: '00' + KEY_HEX },
  { text: 'WA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAAAWWC', kind: 'muxedContract', payload: KEY_HEX + '0000000000000000' },
  { text: 'WA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVAAAAAAAAAAAACWJY', kind: 'muxedContract', payload: KEY_HEX + '8000000000000000' },
];

const INVALID = [
  'GAAAAAAAACGC6',
  'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUR',
  'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZA',
  'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUACUSI',
  'G47QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVP2I',
  'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVAAAAAAAAAAAAAJLKA',
  'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVAAAAAAAAAAAAAAV75I',
  'M47QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUQ',
  'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUK===',
  'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUO',
  'PA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAQACAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DUPB6IAAAAAAAAPM',
  'PA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAOQCAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4Z2PQ',
  'PA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAOQCAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DXFH6',
  'BAAD6DBUX6J22DMZOHIEZTEQ64CVCHEDRKWZONFEUL5Q26QD7R76RGR4TV',
  'BAAT6DBUX6J22DMZOHIEZTEQ64CVCHEDRKWZONFEUL5Q26QD7R76RGXACA',
  'WA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAAAWWD',
  'WA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAAAWWCA',
  'WA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAAAAIOUI',
  'W47QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAADXHW',
  'WA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAAAWWA',
];

const G = VALID[0].text;
const C = VALID[5].text;

test('crc16 matches the XMODEM check value', () => {
  assert.equal(crc16(new TextEncoder().encode('123456789')), 0x31c3);
});

test('SEP-23 valid vectors decode to the right kind and bytes', () => {
  for (const vector of VALID) {
    const decoded = decodeStrKey(vector.text);
    assert.ok(decoded.ok, `${vector.text} should decode`);
    assert.equal(decoded.kind, vector.kind, vector.text);
    assert.equal(hex(decoded.payload), vector.payload, vector.text);
  }
});

test('SEP-23 valid vectors encode back to the same text', () => {
  for (const vector of VALID) {
    assert.equal(encodeStrKey(vector.kind as Parameters<typeof encodeStrKey>[0], fromHex(vector.payload)), vector.text);
  }
});

test('every SEP-23 invalid vector is rejected', () => {
  for (const text of INVALID) {
    assert.equal(decodeStrKey(text).ok, false, `${text} must be rejected`);
    assert.equal(parseAddress(text).ok, false, `${text} must not be an address`);
  }
});

test('one changed character anywhere is caught', () => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  for (let i = 0; i < G.length; i++) {
    const swapped = alphabet[(alphabet.indexOf(G[i]) + 1) % 32];
    const text = G.slice(0, i) + swapped + G.slice(i + 1);
    assert.equal(parseAddress(text).ok, false, `changed position ${i}`);
  }
});

test('accounts and contracts are addresses', () => {
  assert.deepEqual(parseAddress(G), { ok: true, kind: 'account', text: G });
  assert.deepEqual(parseAddress(C), { ok: true, kind: 'contract', text: C });
});

test('spacing and lower case are tolerated, the result is canonical', () => {
  const spaced = `  ${inGroups(G).join(' ')}\n`;
  assert.deepEqual(parseAddress(spaced), { ok: true, kind: 'account', text: G });
  assert.deepEqual(parseAddress(C.toLowerCase()), { ok: true, kind: 'contract', text: C });
  assert.ok(sameAddress(spaced, G.toLowerCase()));
  assert.equal(sameAddress(G, C), false);
  assert.equal(sameAddress('nonsense', 'nonsense'), false);
});

test('problems are named so the screen can say what to do', () => {
  const problem = (text: string) => { const r = parseAddress(text); return r.ok ? 'ok' : r.problem; };
  assert.equal(problem(''), 'empty');
  assert.equal(problem('   '), 'empty');
  assert.equal(problem('hello'), 'invalid');
  assert.equal(problem(G.slice(0, 55)), 'invalid');
  assert.equal(problem(G.slice(0, 55) + (G[55] === 'A' ? 'B' : 'A')), 'mistyped');
  assert.equal(problem(VALID[1].text), 'muxed-not-supported');
  assert.equal(problem(VALID[8].text), 'muxed-not-supported');
  assert.equal(problem(VALID[6].text), 'not-an-address');
  assert.equal(problem(VALID[7].text), 'not-an-address');
  assert.equal(problem(VALID[3].text), 'not-an-address');
});

test('a secret key is recognised and called out', () => {
  // Built from the specification's public test bytes: not a key anyone uses.
  const secret = encodeStrKey('secretSeed', fromHex(KEY_HEX));
  assert.ok(secret.startsWith('S'));
  const result = parseAddress(secret);
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.problem, 'secret-key');
  assert.match(!result.ok ? result.message : '', /secret key/i);
});

test('every problem comes with a message', () => {
  for (const text of ['', 'x', VALID[1].text, VALID[6].text]) {
    const result = parseAddress(text);
    assert.ok(!result.ok && result.message.length > 10);
  }
});

test('display helpers', () => {
  assert.equal(truncateMiddle(G), 'GA7Q…VSGZ');
  assert.equal(truncateMiddle(G, 6, 6), 'GA7QYN…UJVSGZ');
  assert.equal(truncateMiddle('SHORT'), 'SHORT');
  assert.equal(inGroups(G).length, 14);
  assert.equal(inGroups(G).join(''), G);
});

// ---------------------------------------------------------------------------------------------
// More cases: every problem by its name, payload shapes, round trips for every kind, display edges.
// ---------------------------------------------------------------------------------------------

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** Base32 without padding, written again here so that keys can be made which `encodeStrKey` refuses to make. */
const base32 = (bytes: Uint8Array): string => {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  let text = '';
  for (let i = 0; i < bits.length; i += 5) text += ALPHABET[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return text;
};
/** A key text with a correct checksum, for any version byte and any payload. */
const raw = (version: number, payload: Uint8Array): string => {
  const body = Uint8Array.from([version, ...payload]);
  const crc = crc16(body);
  return base32(Uint8Array.from([...body, crc & 0xff, crc >>> 8]));
};
const problemOf = (text: string) => { const decoded = decodeStrKey(text); return decoded.ok ? 'ok' : decoded.problem; };
const bytes = (length: number, fill = 7) => new Uint8Array(length).fill(fill);
/** A signed payload: 32-byte key, 4-byte length, the data, then the padding given. */
const signed = (length: number, data: number[], padding: number[] = []) =>
  Uint8Array.from([...bytes(32), (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff, ...data, ...padding]);

test('strkey: a key made by hand here equals the specification\'s, so the cases below test the decoder', () => {
  assert.equal(raw(6 << 3, fromHex(KEY_HEX)), G);
  assert.equal(raw(2 << 3, fromHex(KEY_HEX)), C);
  assert.equal(crc16(new Uint8Array(0)), 0);
});

test('strkey: text that cannot be base32 of whole bytes is named by what is wrong with it', () => {
  assert.equal(problemOf(''), 'empty');
  for (const text of [G.toLowerCase(), `${G}=`, `${G.slice(0, 28)} ${G.slice(28)}`, 'GA0Q', 'GA1Q', 'GA8Q', 'GA9Q', 'GA-Q']) {
    assert.equal(problemOf(text), 'characters', text);
  }
  // One, three or six characters past a multiple of eight never come from whole bytes.
  for (const text of ['A', 'AAA', 'AAAAAA', `${G}A`, `${G}AAA`, `${G}AAAAAA`]) assert.equal(problemOf(text), 'length', text);
  // Fewer than three bytes: no room for a version byte and a checksum.
  for (const text of ['AA', 'AAAA']) assert.equal(problemOf(text), 'length', text);
  // Bits that are left over must be zero.
  assert.equal(problemOf('AB'), 'noncanonical');
  assert.equal(problemOf('MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUR'), 'noncanonical');
  assert.equal(problemOf('BAAD6DBUX6J22DMZOHIEZTEQ64CVCHEDRKWZONFEUL5Q26QD7R76RGR4TV'), 'noncanonical');
});

test('strkey: an unknown version byte is refused before the checksum is looked at', () => {
  assert.equal(problemOf('AAAAA'), 'version');
  assert.equal(problemOf(raw(0, bytes(32))), 'version');
  assert.equal(problemOf(raw(7 << 3, bytes(32))), 'version');
  // The same key kind with a low bit set in its version byte is another, unknown version.
  assert.equal(problemOf(raw((6 << 3) | 7, fromHex(KEY_HEX))), 'version');
  assert.equal(problemOf('G47QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVP2I'), 'version');
});

test('strkey: a wrong checksum is told apart from a wrong payload', () => {
  const lastChanged = G.slice(0, 55) + (G[55] === 'A' ? 'B' : 'A');
  assert.equal(problemOf(lastChanged), 'checksum');
  // The two checksum bytes the other way round.
  const body = Uint8Array.from([6 << 3, ...fromHex(KEY_HEX)]);
  const crc = crc16(body);
  assert.notEqual(crc >>> 8, crc & 0xff);
  assert.equal(problemOf(base32(Uint8Array.from([...body, crc >>> 8, crc & 0xff]))), 'checksum');
  // A right checksum over a payload of the wrong size.
  for (const length of [0, 1, 31, 33, 40, 64]) assert.equal(problemOf(raw(6 << 3, bytes(length))), 'payload', `account of ${length} bytes`);
  for (const length of [31, 33]) assert.equal(problemOf(raw(2 << 3, bytes(length))), 'payload', `contract of ${length} bytes`);
});

test('strkey: keys with an id, balances and signed payloads have their own shapes', () => {
  for (const version of [12 << 3, 22 << 3]) {
    assert.equal(problemOf(raw(version, bytes(40))), 'ok');
    for (const length of [32, 39, 41]) assert.equal(problemOf(raw(version, bytes(length))), 'payload', `${version} with ${length} bytes`);
  }
  // A claimable balance: a type byte of zero, then 32 bytes.
  assert.equal(problemOf(raw(1 << 3, Uint8Array.from([0, ...bytes(32)]))), 'ok');
  assert.equal(problemOf(raw(1 << 3, Uint8Array.from([1, ...bytes(32)]))), 'payload');
  assert.equal(problemOf(raw(1 << 3, bytes(32, 0))), 'payload');
  assert.equal(problemOf(raw(1 << 3, bytes(34, 0))), 'payload');
  // A signed payload: 1 to 64 bytes of data, padded with zeros to a multiple of four.
  const P = 15 << 3;
  assert.equal(problemOf(raw(P, signed(1, [9], [0, 0, 0]))), 'ok');
  assert.equal(problemOf(raw(P, signed(4, [9, 9, 9, 9]))), 'ok');
  assert.equal(problemOf(raw(P, signed(64, Array.from({ length: 64 }, () => 9)))), 'ok');
  assert.equal(problemOf(raw(P, signed(0, [0, 0, 0, 0]))), 'payload', 'no data');
  assert.equal(problemOf(raw(P, signed(65, Array.from({ length: 65 }, () => 9), [0, 0, 0]))), 'payload', 'too much data');
  assert.equal(problemOf(raw(P, signed(1, [9], [0, 0, 1]))), 'payload', 'padding that is not zero');
  assert.equal(problemOf(raw(P, signed(1, [9]))), 'payload', 'no padding');
  assert.equal(problemOf(raw(P, signed(4, [9, 9, 9, 9], [0, 0, 0, 0]))), 'payload', 'more bytes than the length says');
  assert.equal(problemOf(raw(P, signed(8, [9, 9, 9, 9]))), 'payload', 'fewer bytes than the length says');
  assert.equal(problemOf(raw(P, signed(0x01000001, [9], [0, 0, 0]))), 'payload', 'a length with high bytes set');
});

test('strkey: every kind starts with its own letter and decodes back to what was encoded', () => {
  const kinds = [
    ['account', 'G', bytes(32, 1)], ['muxedAccount', 'M', bytes(40, 2)], ['secretSeed', 'S', fromHex(KEY_HEX)],
    ['preAuthTx', 'T', bytes(32, 4)], ['hashX', 'X', bytes(32, 5)], ['signedPayload', 'P', signed(2, [8, 9], [0, 0])],
    ['contract', 'C', bytes(32, 7)], ['muxedContract', 'W', bytes(40, 8)], ['liquidityPool', 'L', bytes(32, 9)],
    ['claimableBalance', 'B', Uint8Array.from([0, ...bytes(32, 10)])],
  ] as const;
  const texts = new Set<string>();
  for (const [kind, letter, payload] of kinds) {
    const text = encodeStrKey(kind, payload);
    assert.equal(text[0], letter, kind);
    assert.match(text, /^[A-Z2-7]+$/, kind);
    const decoded = decodeStrKey(text);
    assert.ok(decoded.ok, kind);
    assert.equal(decoded.kind, kind);
    assert.equal(hex(decoded.payload), hex(payload), kind);
    texts.add(text);
  }
  assert.equal(texts.size, kinds.length);
  // Extremes of the bytes themselves.
  for (const fill of [0x00, 0xff]) {
    const decoded = decodeStrKey(encodeStrKey('account', bytes(32, fill)));
    assert.ok(decoded.ok && hex(decoded.payload) === hex(bytes(32, fill)), `all bytes ${fill}`);
  }
});

test('strkey: a payload of the wrong shape is not encoded', () => {
  assert.throws(() => encodeStrKey('account', bytes(31)), RangeError);
  assert.throws(() => encodeStrKey('account', bytes(33)), RangeError);
  assert.throws(() => encodeStrKey('contract', new Uint8Array(0)), RangeError);
  assert.throws(() => encodeStrKey('secretSeed', bytes(64)), RangeError);
  assert.throws(() => encodeStrKey('muxedAccount', bytes(32)), RangeError);
  assert.throws(() => encodeStrKey('muxedContract', bytes(41)), RangeError);
  assert.throws(() => encodeStrKey('claimableBalance', bytes(32)), RangeError);
  assert.throws(() => encodeStrKey('claimableBalance', Uint8Array.from([1, ...bytes(32)])), RangeError);
  assert.throws(() => encodeStrKey('signedPayload', signed(0, [0, 0, 0, 0])), RangeError);
  assert.throws(() => encodeStrKey('signedPayload', signed(3, [1, 2, 3], [9])), RangeError);
});

test('strkey: what is decoded is a copy, so changing it changes no later answer', () => {
  const first = decodeStrKey(G);
  assert.ok(first.ok);
  first.payload.fill(0);
  const second = decodeStrKey(G);
  assert.ok(second.ok && hex(second.payload) === KEY_HEX);
});

test('address: any white space is ignored, other separators are not', () => {
  const half = G.length / 2;
  for (const gap of ['\t', '\r\n', '\u00a0', '\u2003', ' \n \t ']) {
    assert.deepEqual(parseAddress(`${G.slice(0, half)}${gap}${G.slice(half)}`), { ok: true, kind: 'account', text: G }, JSON.stringify(gap));
  }
  for (const gap of ['-', '.', '_', '\u200b', '/']) {
    const result = parseAddress(`${G.slice(0, half)}${gap}${G.slice(half)}`);
    assert.equal(!result.ok && result.problem, 'invalid', JSON.stringify(gap));
  }
});

test('address: keys that sign or hash are not addresses, with or without an id', () => {
  const problem = (text: string) => { const r = parseAddress(text); return r.ok ? 'ok' : r.problem; };
  assert.equal(problem(encodeStrKey('preAuthTx', bytes(32))), 'not-an-address');
  assert.equal(problem(encodeStrKey('hashX', bytes(32))), 'not-an-address');
  assert.equal(problem(VALID[4].text), 'not-an-address');
  assert.equal(problem(VALID[2].text), 'muxed-not-supported');
  assert.equal(problem(VALID[9].text.toLowerCase()), 'muxed-not-supported');
  // A text of the right length and letters that carries the wrong kind of bytes is not "mistyped".
  assert.equal(problem(raw(6 << 3, bytes(31))), 'invalid');
  assert.equal(problem(raw(0, bytes(32))), 'invalid');
});

test('address: a secret key is named in any spelling, and the answer never carries it back', () => {
  const secret = encodeStrKey('secretSeed', fromHex(KEY_HEX));
  for (const text of [secret, secret.toLowerCase(), ` ${inGroups(secret).join(' ')} `, inGroups(secret.toLowerCase(), 7).join('\n')]) {
    const result = parseAddress(text);
    assert.equal(!result.ok && result.problem, 'secret-key');
    assert.deepEqual(Object.keys(result).sort(), ['message', 'ok', 'problem']);
    assert.equal(JSON.stringify(result).toUpperCase().includes(secret.slice(0, 12)), false);
  }
  // One wrong character and it is no longer known to be a secret key: only the checksum tells.
  const oneOff = secret.slice(0, 55) + (secret[55] === 'A' ? 'B' : 'A');
  const result = parseAddress(oneOff);
  assert.equal(!result.ok && result.problem, 'mistyped');
  assert.equal(sameAddress(secret, secret), false);
});

test('address: each problem has its own message', () => {
  const secret = encodeStrKey('secretSeed', fromHex(KEY_HEX));
  const texts = ['', secret, VALID[1].text, VALID[6].text, G.slice(0, 55) + (G[55] === 'A' ? 'B' : 'A'), 'hello'];
  const seen = new Map<string, string>();
  for (const text of texts) {
    const result = parseAddress(text);
    assert.ok(!result.ok);
    seen.set(result.problem, result.message);
  }
  assert.deepEqual([...seen.keys()].sort(), ['empty', 'invalid', 'mistyped', 'muxed-not-supported', 'not-an-address', 'secret-key']);
  assert.equal(new Set(seen.values()).size, 6);
  // The same problem always reads the same.
  const a = parseAddress('hello');
  const b = parseAddress('GAAA');
  assert.equal(!a.ok && !b.ok && a.message === b.message, true);
});

test('address: two texts are the same address only when both are addresses', () => {
  assert.equal(sameAddress(G, G), true);
  assert.equal(sameAddress(C.toLowerCase(), ` ${C} `), true);
  assert.equal(sameAddress('', ''), false);
  assert.equal(sameAddress(G, ''), false);
  assert.equal(sameAddress(VALID[1].text, VALID[1].text), false);
  assert.equal(sameAddress(G, G.slice(0, 55)), false);
  // An account and a contract made from the same bytes are two addresses.
  assert.equal(sameAddress(encodeStrKey('account', bytes(32)), encodeStrKey('contract', bytes(32))), false);
});

test('address: the short form is used only when it is shorter', () => {
  assert.equal(truncateMiddle(''), '');
  assert.equal(truncateMiddle('123456789'), '123456789');      // head + tail + the dots would be as long
  assert.equal(truncateMiddle('1234567890'), '1234…7890');
  assert.equal(truncateMiddle('1234567890', 2, 3), '12…890');
  assert.equal(truncateMiddle('1234567', 3, 3), '1234567');
  assert.equal(truncateMiddle('12345678', 3, 3), '123…678');
  assert.equal(truncateMiddle(C, 8, 8).length, 17);
  assert.ok(truncateMiddle(C).startsWith('CA7Q') && truncateMiddle(C).endsWith('UWDA'));
});

test('address: groups keep every character, the last one may be shorter', () => {
  assert.deepEqual(inGroups(''), []);
  assert.deepEqual(inGroups('ABCDEFGHIJ'), ['ABCD', 'EFGH', 'IJ']);
  assert.deepEqual(inGroups('ABCDEFGHIJ', 5), ['ABCDE', 'FGHIJ']);
  assert.deepEqual(inGroups('ABC', 10), ['ABC']);
  assert.deepEqual(inGroups('ABC', 1), ['A', 'B', 'C']);
  assert.ok(inGroups(C).every((group) => group.length === 4));
  assert.equal(inGroups(VALID[1].text).join(''), VALID[1].text);
  assert.equal(inGroups(VALID[1].text).at(-1)?.length, 1);     // 69 characters
});
