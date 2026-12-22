import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTACTS_MAX, CONTACT_NAME_MAX, checkContactName, createContacts, readContacts, typeContactName } from './index.ts';
import { encodeStrKey } from '../address/strkey.ts';
import { ACCOUNT, OTHER_ACCOUNT, OTHER_WALLET, WALLET } from '../testing/fixtures.ts';

const numbered = (n: number): string => encodeStrKey('account', Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? n : 200)));

test('contact name: letters, digits and single spaces, one to twenty characters', () => {
  for (const name of ['A', 'Alice', 'Alice B', 'Shop 24', 'abcdefghij0123456789']) {
    assert.deepEqual(checkContactName(name), { ok: true, name });
  }
  assert.deepEqual(checkContactName('  Alice  '), { ok: true, name: 'Alice' });
  assert.equal(CONTACT_NAME_MAX, 20);
});

test('contact name: empty, too long, signs and other scripts are refused', () => {
  const problem = (text: unknown) => { const check = checkContactName(text); return check.ok ? 'ok' : check.problem; };
  assert.equal(problem(''), 'empty');
  assert.equal(problem('   '), 'empty');
  assert.equal(problem(null), 'empty');
  assert.equal(problem(7), 'empty');
  assert.equal(problem('a'.repeat(21)), 'too-long');
  for (const name of ['Alice  B', 'Alice-B', 'Alice_B', 'Alice.', 'Аlice', 'Alic\u00e9', 'A\nB', '<b>', 'G…A']) {
    assert.equal(problem(name), 'characters', name);
  }
});

test('contact name field: keeps what a name can have and lets a second word be typed', () => {
  assert.equal(typeContactName('Alice'), 'Alice');
  assert.equal(typeContactName('Alice '), 'Alice ');
  assert.equal(typeContactName('Alice   B'), 'Alice B');
  assert.equal(typeContactName('  Alice'), 'Alice');
  assert.equal(typeContactName('Al-ice_B!'), 'AliceB');
  assert.equal(typeContactName('a'.repeat(40)).length, CONTACT_NAME_MAX);
  // Whatever the field holds is a name once the space at the end is dropped, or it is empty.
  for (const typed of ['Alice ', 'x', ' ', '!!', 'a b c d']) {
    const held = typeContactName(typed);
    assert.ok(held.trim() === '' || checkContactName(held).ok, typed);
  }
});

test('contacts: added, found by address in any spelling, listed by name', () => {
  const contacts = createContacts();
  assert.deepEqual(contacts.getState(), []);
  assert.deepEqual(contacts.add('Zoe', ACCOUNT), { ok: true, contact: { name: 'Zoe', address: ACCOUNT, kind: 'account' } });
  assert.equal(contacts.add('alice', WALLET).ok, true);
  assert.equal(contacts.add('Ben', OTHER_ACCOUNT).ok, true);
  assert.deepEqual(contacts.getState().map((contact) => contact.name), ['alice', 'Ben', 'Zoe']);
  assert.equal(contacts.getState()[0]?.kind, 'contract');

  assert.equal(contacts.find(ACCOUNT)?.name, 'Zoe');
  assert.equal(contacts.find(` ${ACCOUNT.toLowerCase().replace(/(.{4})/g, '$1 ')}`)?.name, 'Zoe');
  assert.equal(contacts.find(OTHER_WALLET), null);
  assert.equal(contacts.find('not an address'), null);
});

test('contacts: a bad name, a bad address, a second name or a second address is refused, and nothing changes', () => {
  const contacts = createContacts();
  contacts.add('Alice', ACCOUNT);
  const before = contacts.getState();
  const problem = (name: string, address: string) => { const result = contacts.add(name, address); return result.ok ? 'ok' : result.problem; };

  assert.equal(problem('', OTHER_ACCOUNT), 'name');
  assert.equal(problem('An/na', OTHER_ACCOUNT), 'name');
  assert.equal(problem('Ben', ''), 'address');
  assert.equal(problem('Ben', `${OTHER_ACCOUNT.slice(0, -1)}A`), 'address');
  assert.equal(problem('Ben', ACCOUNT), 'address-taken');
  assert.equal(problem('ALICE', OTHER_ACCOUNT), 'name-taken');
  assert.equal(contacts.getState(), before);

  const taken = contacts.add('Ben', ACCOUNT);
  assert.equal(taken.ok === false && taken.message, 'This address is already saved as Alice.');
});

test('contacts: a secret key is named as one and never kept', () => {
  const secret = encodeStrKey('secretSeed', new Uint8Array(32).fill(9));
  let savedText = '';
  const contacts = createContacts({ onSave: (list) => { savedText += JSON.stringify(list); } });
  const result = contacts.add('Alice', secret);
  assert.equal(result.ok === false && result.problem, 'secret-key');
  assert.deepEqual(contacts.getState(), []);
  assert.equal(savedText.includes(secret), false);
});

test('contacts: a name or an address can be changed, within the same rules', () => {
  const contacts = createContacts();
  contacts.add('Alice', ACCOUNT);
  contacts.add('Ben', OTHER_ACCOUNT);

  assert.equal(contacts.change(ACCOUNT, { name: 'Alice K', address: ACCOUNT }).ok, true);
  assert.equal(contacts.find(ACCOUNT)?.name, 'Alice K');
  // A contact keeps its own name and its own address without tripping over itself.
  assert.equal(contacts.change(ACCOUNT, { name: 'alice k', address: ACCOUNT }).ok, true);
  assert.equal(contacts.change(ACCOUNT, { name: 'alice k', address: WALLET }).ok, true);
  assert.equal(contacts.find(ACCOUNT), null);
  assert.equal(contacts.find(WALLET)?.name, 'alice k');
  assert.equal(contacts.getState().length, 2);

  const problem = (address: string, next: { name: string; address: string }) => {
    const result = contacts.change(address, next);
    return result.ok ? 'ok' : result.problem;
  };
  assert.equal(problem(WALLET, { name: 'Ben', address: WALLET }), 'name-taken');
  assert.equal(problem(WALLET, { name: 'Alice', address: OTHER_ACCOUNT }), 'address-taken');
  assert.equal(problem(ACCOUNT, { name: 'Alice', address: ACCOUNT }), 'not-found');
  assert.equal(contacts.find(WALLET)?.name, 'alice k');
});

test('contacts: one is removed, or all of them', () => {
  const contacts = createContacts();
  contacts.add('Alice', ACCOUNT);
  contacts.add('Ben', OTHER_ACCOUNT);
  contacts.add('Cleo', WALLET);
  assert.equal(contacts.remove(OTHER_ACCOUNT), true);
  assert.equal(contacts.remove(OTHER_ACCOUNT), false);
  assert.deepEqual(contacts.getState().map((contact) => contact.name), ['Alice', 'Cleo']);
  assert.equal(contacts.clear(), 2);
  assert.equal(contacts.clear(), 0);
  assert.deepEqual(contacts.getState(), []);
});

test('contacts: every change is saved whole and told to listeners, and a failing save breaks nothing', () => {
  const saves: { name: string; address: string }[][] = [];
  let told = 0;
  const contacts = createContacts({ onSave: (list) => { saves.push(list); } });
  const stop = contacts.subscribe(() => { told += 1; });
  contacts.add('Ben', OTHER_ACCOUNT);
  contacts.add('Alice', ACCOUNT);
  contacts.add('Alice', WALLET); // refused: not saved, not told
  contacts.remove(OTHER_ACCOUNT);
  assert.equal(told, 3);
  assert.deepEqual(saves, [
    [{ name: 'Ben', address: OTHER_ACCOUNT }],
    [{ name: 'Alice', address: ACCOUNT }, { name: 'Ben', address: OTHER_ACCOUNT }],
    [{ name: 'Alice', address: ACCOUNT }],
  ]);
  stop();
  contacts.clear();
  assert.equal(told, 3);

  const fragile = createContacts({ onSave: () => { throw new Error('storage is full'); } });
  assert.equal(fragile.add('Alice', ACCOUNT).ok, true);
  assert.equal(fragile.getState().length, 1);
});

test('contacts: a saved list is read back entry by entry, and what does not pass is left out', () => {
  const saved = [
    { name: 'Zoe', address: ACCOUNT },
    { name: 'Alice', address: WALLET.toLowerCase() },
    { name: 'zoe', address: OTHER_ACCOUNT },   // the name again
    { name: 'Ben', address: ACCOUNT },         // the address again
    { name: 'Bad/name', address: OTHER_WALLET },
    { name: 'Cut', address: OTHER_WALLET.slice(0, 40) },
    { name: 'Key', address: encodeStrKey('secretSeed', new Uint8Array(32).fill(3)) },
    null, 'text', 5, { name: 'No address' }, { address: OTHER_WALLET },
  ];
  assert.deepEqual(readContacts(saved), [
    { name: 'Alice', address: WALLET, kind: 'contract' },
    { name: 'Zoe', address: ACCOUNT, kind: 'account' },
  ]);
  assert.deepEqual(createContacts({ saved }).getState().map((contact) => contact.name), ['Alice', 'Zoe']);
  for (const nothing of [undefined, null, 'x', 3, {}, { length: 2 }]) assert.deepEqual(readContacts(nothing), []);
});

test('contacts: the list has a longest length, when adding and when reading back', () => {
  const contacts = createContacts();
  for (let n = 0; n < CONTACTS_MAX; n += 1) assert.equal(contacts.add(`Name ${n}`, numbered(n)).ok, true);
  const more = contacts.add('One more', numbered(CONTACTS_MAX));
  assert.equal(more.ok === false && more.problem, 'full');
  assert.equal(contacts.getState().length, CONTACTS_MAX);
  // A bad entry is named for what is wrong with it, also when the list is full.
  const bad = contacts.add('', numbered(CONTACTS_MAX));
  assert.equal(bad.ok === false && bad.problem, 'name');

  const long = Array.from({ length: CONTACTS_MAX + 20 }, (_, n) => ({ name: `Name ${n}`, address: numbered(n) }));
  assert.equal(readContacts(long).length, CONTACTS_MAX);
});
