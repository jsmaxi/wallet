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
