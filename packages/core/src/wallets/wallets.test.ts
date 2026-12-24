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

// ---------------------------------------------------------------------------------------------
// More cases: one spelling of an address, the edges of what an entry may hold, who leaves a full
// list, what a save is given and what comes back from it.
// ---------------------------------------------------------------------------------------------

const D = { address: contract(4), passkeyId: 'passkey-d' };
const spaced = (address: string): string => ` ${address.toLowerCase().replace(/(.{4})/g, '$1 ')}\n`;

test('known wallets: an address is kept in its one spelling, so a wallet is never listed twice', () => {
  const known = createKnownWallets();
  known.note({ address: spaced(A.address), passkeyId: A.passkeyId }, 100);
  known.note({ address: A.address.toLowerCase(), passkeyId: A.passkeyId }, 200);
  known.note(A, 300);
  assert.deepEqual(known.getState(), [{ ...A, addedAt: 100, openedAt: 300 }]);
  assert.deepEqual(known.find(A.address), { ...A, addedAt: 100, openedAt: 300 });
  assert.deepEqual(readKnownWallets([
    { address: spaced(B.address), passkeyId: 'first', addedAt: 1, openedAt: 1 },
    { ...B, passkeyId: 'second', addedAt: 2, openedAt: 2 },
  ]), [{ address: B.address, passkeyId: 'first', addedAt: 1, openedAt: 1 }]);
});

test('known wallets: only what a wallet is made of is kept, whatever else the opened wallet carries', () => {
  const saves: unknown[] = [];
  const known = createKnownWallets({ onSave: (list) => saves.push(JSON.parse(JSON.stringify(list))) });
  known.note({ ...A, name: 'Savings', secret: 'never kept' } as typeof A, 100);
  assert.deepEqual(Object.keys(known.getState()[0] as object).sort(), ['addedAt', 'address', 'openedAt', 'passkeyId']);
  assert.deepEqual(saves, [[{ ...A, addedAt: 100, openedAt: 100 }]]);
});

test('known wallets: a passkey identifier has a longest length, and a time may be zero but not below it', () => {
  const known = createKnownWallets();
  known.note({ address: A.address, passkeyId: 'x'.repeat(1025) }, 100);
  known.note(A, -1);
  known.note(A, Number.POSITIVE_INFINITY);
  known.note(A, Number.NEGATIVE_INFINITY);
  assert.deepEqual(known.getState(), []);
  known.note({ address: A.address, passkeyId: 'x'.repeat(1024) }, 0);
  assert.deepEqual(known.getState(), [{ address: A.address, passkeyId: 'x'.repeat(1024), addedAt: 0, openedAt: 0 }]);
  const entry = (passkeyId: unknown, addedAt: unknown, openedAt: unknown) => readKnownWallets([{ address: B.address, passkeyId, addedAt, openedAt }]).length;
  assert.equal(entry('p', 0, 0), 1);
  assert.equal(entry('x'.repeat(1024), 1, 1), 1);
  assert.equal(entry('x'.repeat(1025), 1, 1), 0);
  assert.equal(entry('', 1, 1), 0);
  assert.equal(entry('p', '1', 1), 0);
  assert.equal(entry('p', 1, null), 0);
  assert.equal(entry('p', 1, Number.POSITIVE_INFINITY), 0);
  assert.equal(entry('p', Number.NaN, 1), 0);
});

test('known wallets: keys that are not a wallet\'s address are not taken, when opened or when read back', () => {
  const account = encodeStrKey('account', new Uint8Array(32).fill(1));
  const withId = encodeStrKey('muxedContract', new Uint8Array(40).fill(1));
  const secret = encodeStrKey('secretSeed', new Uint8Array(32).fill(1));
  const oneOff = `${A.address.slice(0, 55)}${A.address.endsWith('A') ? 'B' : 'A'}`;
  const known = createKnownWallets();
  for (const address of [account, withId, secret, oneOff, '', A.address.slice(0, 40)]) {
    known.note({ address, passkeyId: 'p' }, 100);
    assert.deepEqual(readKnownWallets([{ address, passkeyId: 'p', addedAt: 1, openedAt: 1 }]), [], address);
  }
  assert.deepEqual(known.getState(), []);
});

test('known wallets: a wallet keeps its place in the list however often and however late it is opened again', () => {
  const known = createKnownWallets();
  known.note(B, 100);
  known.note(A, 200);
  known.note(C, 300);
  known.note(B, 400);
  known.note(A, 500);
  assert.deepEqual(known.getState().map((one) => [one.address, one.addedAt, one.openedAt]), [
    [B.address, 100, 400], [A.address, 200, 500], [C.address, 300, 300],
  ]);
  // Two that joined at the same moment go by address.
  const tied = createKnownWallets();
  tied.note(C, 100);
  tied.note(A, 100);
  tied.note(B, 100);
  assert.deepEqual(tied.getState().map((one) => one.address), [A.address, B.address, C.address]);
});

test('known wallets: opening with the same passkey at another time, or with another passkey at the same time, is a change', () => {
  let saved = 0;
  let heard = 0;
  const known = createKnownWallets({ onSave: () => { saved += 1; } });
  known.subscribe(() => { heard += 1; });
  known.note(A, 100);
  known.note(A, 100);                                   // nothing new
  known.note({ ...A, passkeyId: 'another' }, 100);      // another passkey
  known.note({ ...A, passkeyId: 'another' }, 101);      // another time
  known.note({ address: A.address.toLowerCase(), passkeyId: 'another' }, 101);   // nothing new, in another spelling
  assert.deepEqual([saved, heard], [3, 3]);
  assert.deepEqual(known.getState(), [{ address: A.address, passkeyId: 'another', addedAt: 100, openedAt: 101 }]);
});

test('known wallets: the list holds ten, and the eleventh pushes out the one opened longest ago', () => {
  const known = createKnownWallets();
  const wallets = Array.from({ length: KNOWN_WALLETS_MAX + 1 }, (_, i) => ({ address: contract(i + 20), passkeyId: `p${i}` }));
  for (let i = 0; i < KNOWN_WALLETS_MAX; i++) known.note(wallets[i]!, 100 + i);
  assert.equal(known.getState().length, KNOWN_WALLETS_MAX);
  // The first to join is opened again, so the second is now the one opened longest ago.
  known.note(wallets[0]!, 500);
  known.note(wallets[KNOWN_WALLETS_MAX]!, 600);
  const addresses = known.getState().map((one) => one.address);
  assert.equal(addresses.length, KNOWN_WALLETS_MAX);
  assert.equal(addresses.includes(wallets[1]!.address), false);
  assert.equal(addresses[0], wallets[0]!.address);
  assert.equal(addresses.at(-1), wallets[KNOWN_WALLETS_MAX]!.address);
  assert.equal(known.find(wallets[1]!.address), null);
});

test('known wallets: the wallet just opened stays even when its time is the earliest of all', () => {
  const known = createKnownWallets({ max: 2 });
  known.note(A, 100);
  known.note(B, 200);
  known.note(C, 50);                                    // a clock that was set back
  assert.deepEqual(known.getState().map((one) => one.address), [C.address, B.address]);
});

test('known wallets: a list always holds at least one wallet, whatever limit it is given', () => {
  for (const max of [0, -5]) {
    const known = createKnownWallets({ max });
    known.note(A, 100);
    known.note(B, 200);
    assert.deepEqual(known.getState().map((one) => one.address), [B.address], `max ${max}`);
  }
  const one = createKnownWallets({ max: 1, saved: [{ ...A, addedAt: 1, openedAt: 5 }, { ...B, addedAt: 2, openedAt: 9 }] });
  assert.deepEqual(one.getState().map((known) => known.address), [B.address]);
});

test('known wallets: what was saved is cut to the limit by when each was opened, and kept in the order of joining', () => {
  const saved = [
    { ...A, addedAt: 1, openedAt: 10 },
    { ...B, addedAt: 2, openedAt: 40 },
    { ...C, addedAt: 3, openedAt: 20 },
    { ...D, addedAt: 4, openedAt: 30 },
  ];
  assert.deepEqual(readKnownWallets(saved, 4).map((one) => one.address), [A.address, B.address, C.address, D.address]);
  assert.deepEqual(readKnownWallets(saved, 3).map((one) => one.address), [B.address, C.address, D.address]);
  assert.deepEqual(readKnownWallets(saved, 2).map((one) => one.address), [B.address, D.address]);
  assert.deepEqual(readKnownWallets(saved, 1).map((one) => one.address), [B.address]);
  assert.deepEqual(readKnownWallets(saved, 0), []);
  // Saved in any order, read in the order of joining.
  assert.deepEqual(readKnownWallets([...saved].reverse()).map((one) => one.addedAt), [1, 2, 3, 4]);
  for (const nothing of [undefined, {}, 7, { length: 1, 0: saved[0] }]) assert.deepEqual(readKnownWallets(nothing), []);
});

test('known wallets: taking a wallet off is saved and told once, and it joins anew when it is opened again', () => {
  const saves: number[] = [];
  let heard = 0;
  const known = createKnownWallets({ onSave: (list) => saves.push(list.length) });
  known.subscribe(() => { heard += 1; });
  known.note(A, 100);
  known.note(B, 200);
  assert.equal(known.remove(A.address), true);
  assert.equal(known.remove(A.address), false);
  assert.equal(known.remove(''), false);
  assert.deepEqual(saves, [1, 2, 1]);
  assert.equal(heard, 3);
  assert.equal(known.find(A.address), null);
  known.note(A, 300);
  assert.deepEqual(known.getState(), [{ ...B, addedAt: 200, openedAt: 200 }, { ...A, addedAt: 300, openedAt: 300 }]);
});

test('known wallets: every change gives a new list object, and a save is given the list as it now stands', () => {
  const given: unknown[] = [];
  const known = createKnownWallets({ onSave: (list) => given.push(list) });
  const empty = known.getState();
  known.note(A, 100);
  const one = known.getState();
  known.note(A, 200);
  const later = known.getState();
  known.remove(A.address);
  assert.equal(new Set([empty, one, later, known.getState()]).size, 4);
  assert.deepEqual(given.map((list) => (list as unknown[]).length), [1, 1, 0]);
  assert.equal(given[2], known.getState());
  // The list that was handed out earlier still shows what it showed then.
  assert.deepEqual(one, [{ ...A, addedAt: 100, openedAt: 100 }]);
});

test('known wallets: what was saved as text is the start of the next list, with nothing lost', () => {
  let stored = '';
  const first = createKnownWallets({ onSave: (list) => { stored = JSON.stringify(list); } });
  first.note(B, 100);
  first.note(A, 200);
  first.note(C, 300);
  first.note({ ...B, passkeyId: 'passkey-b2' }, 400);
  first.remove(A.address);
  const second = createKnownWallets({ saved: JSON.parse(stored) });
  assert.deepEqual(second.getState(), first.getState());
  assert.deepEqual(second.getState(), [{ address: B.address, passkeyId: 'passkey-b2', addedAt: 100, openedAt: 400 }, { ...C, addedAt: 300, openedAt: 300 }]);
  // Reading what was saved is not a change: nothing is saved again.
  let saved = 0;
  createKnownWallets({ saved: JSON.parse(stored), onSave: () => { saved += 1; } });
  assert.equal(saved, 0);
});

test('known wallets: a listener can stop listening, twice over, and one added twice hears once', () => {
  const known = createKnownWallets();
  let heard = 0;
  const listener = () => { heard += 1; };
  const stop = known.subscribe(listener);
  known.subscribe(listener);
  known.note(A, 100);
  assert.equal(heard, 1);
  stop();
  stop();
  known.note(B, 200);
  assert.equal(heard, 1);
  // One that stops itself while being told does not keep another from being told.
  let once = 0;
  let other = 0;
  const stopOnce = known.subscribe(() => { once += 1; stopOnce(); });
  known.subscribe(() => { other += 1; });
  known.note(C, 300);
  known.note(D, 400);
  assert.deepEqual([once, other], [1, 2]);
});
