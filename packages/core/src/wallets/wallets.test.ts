import test from 'node:test';
import assert from 'node:assert/strict';
import { KNOWN_WALLETS_MAX, createKnownWallets, readKnownWallets } from './index.ts';
import { encodeStrKey } from '../address/strkey.ts';

/** A valid contract address made from one repeated byte. */
const contract = (byte: number): string => encodeStrKey('contract', new Uint8Array(32).fill(byte));
const A = { address: contract(1), passkeyId: 'passkey-a' };
const B = { address: contract(2), passkeyId: 'passkey-b' };
const C = { address: contract(3), passkeyId: 'passkey-c' };

test('an opened wallet joins the list, and the list keeps the order of joining', () => {
  const saves: unknown[] = [];
  const known = createKnownWallets({ onSave: (list) => saves.push(list) });
  assert.deepEqual(known.getState(), []);
  known.note(A, 100);
  known.note(B, 200);
  known.note(A, 300);
  assert.deepEqual(known.getState(), [
    { ...A, addedAt: 100, openedAt: 300 },
    { ...B, addedAt: 200, openedAt: 200 },
  ]);
  assert.equal(saves.length, 3);
  assert.deepEqual(known.find(B.address), { ...B, addedAt: 200, openedAt: 200 });
  assert.equal(known.find(C.address), null);
});

test('the passkey a wallet was last opened with is the one that is kept', () => {
  const known = createKnownWallets();
  known.note(A, 100);
  known.note({ ...A, passkeyId: 'passkey-added-later' }, 200);
  assert.deepEqual(known.getState(), [{ address: A.address, passkeyId: 'passkey-added-later', addedAt: 100, openedAt: 200 }]);
});

test('listeners hear of changes only, and the list object stays the same in between', () => {
  const known = createKnownWallets();
  let heard = 0;
  const stop = known.subscribe(() => { heard++; });
  known.note(A, 100);
  const first = known.getState();
  known.note(A, 100);
  assert.equal(known.getState(), first);
  assert.equal(heard, 1);
  assert.equal(known.remove(B.address), false);
  assert.equal(heard, 1);
  stop();
  assert.equal(known.remove(A.address), true);
  assert.equal(heard, 1);
  assert.deepEqual(known.getState(), []);
});

test('a full list lets go of the wallet opened longest ago, never of the one just opened', () => {
  const known = createKnownWallets({ max: 2 });
  known.note(A, 100);
  known.note(B, 200);
  known.note(A, 300);
  known.note(C, 400);
  assert.deepEqual(known.getState().map((one) => one.address), [A.address, C.address]);
  assert.equal(KNOWN_WALLETS_MAX, 10);
});

test('what is not a wallet is not taken', () => {
  const known = createKnownWallets();
  known.note({ address: 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ', passkeyId: 'passkey' }, 100);
  known.note({ address: A.address, passkeyId: '' }, 100);
  known.note({ address: 'not an address', passkeyId: 'passkey' }, 100);
  known.note(A, Number.NaN);
  assert.deepEqual(known.getState(), []);
});

test('what was saved is checked before it is believed', () => {
  const good = { ...A, addedAt: 100, openedAt: 150 };
  assert.deepEqual(readKnownWallets(null), []);
  assert.deepEqual(readKnownWallets('[]'), []);
  assert.deepEqual(readKnownWallets([
    good,
    { ...A, addedAt: 5, openedAt: 5 },
    { ...B, addedAt: -1, openedAt: 1 },
    { ...B, addedAt: 1 },
    { address: B.address, passkeyId: 7, addedAt: 1, openedAt: 1 },
    { address: 'CAAA', passkeyId: 'x', addedAt: 1, openedAt: 1 },
    { ...C, addedAt: 50, openedAt: 60, extra: 'left out' },
    null,
  ]), [{ ...C, addedAt: 50, openedAt: 60 }, good]);
  const many = Array.from({ length: 14 }, (_, i) => ({ address: contract(i + 10), passkeyId: 'p', addedAt: i, openedAt: 100 - i }));
  const kept = readKnownWallets(many);
  assert.equal(kept.length, KNOWN_WALLETS_MAX);
  assert.deepEqual(kept.map((one) => one.addedAt), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('a store starts from what was saved', () => {
  const known = createKnownWallets({ saved: [{ ...B, addedAt: 2, openedAt: 2 }, { ...A, addedAt: 1, openedAt: 9 }, 'junk'] });
  assert.deepEqual(known.getState().map((one) => one.address), [A.address, B.address]);
});
