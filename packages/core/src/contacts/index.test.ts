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

// ---------------------------------------------------------------------------------------------
// More cases: what is kept of what was typed, which refusal comes first, what a refused or empty
// call leaves behind, a full list, a saved list with odd entries.
// ---------------------------------------------------------------------------------------------

const spaced = (address: string): string => ` ${address.toLowerCase().replace(/(.{4})/g, '$1 ')}\n`;

test('contact name: the length is counted without the spaces around it, and too long comes before wrong characters', () => {
  const problem = (text: unknown) => { const check = checkContactName(text); return check.ok ? 'ok' : check.problem; };
  assert.deepEqual(checkContactName(`   ${'a'.repeat(CONTACT_NAME_MAX)}   `), { ok: true, name: 'a'.repeat(CONTACT_NAME_MAX) });
  assert.equal(problem('ab cd ef gh ij kl mn o'), 'too-long');           // 21 with its spaces
  assert.equal(problem('ab cd ef gh ij kl mn'), 'ok');                   // 20 with its spaces
  assert.equal(problem('!'.repeat(CONTACT_NAME_MAX + 1)), 'too-long');
  assert.equal(problem('!'.repeat(CONTACT_NAME_MAX)), 'characters');
  assert.equal(problem('Alice\tB'), 'characters');
  assert.equal(problem('\tAlice\n'), 'ok');                              // white space around is not part of the name
  for (const value of [['Alice'], { name: 'Alice' }, true, undefined, () => 'Alice']) assert.equal(problem(value), 'empty');
});

test('contact name field: the cut comes after the tidying, and other white space is dropped, not turned into a space', () => {
  assert.equal(typeContactName(`${'!'.repeat(30)}Alice`), 'Alice');
  assert.equal(typeContactName('Alice\tB'), 'AliceB');
  assert.equal(typeContactName('Alice\nB'), 'AliceB');
  assert.equal(typeContactName('   '), '');
  assert.equal(typeContactName(`${'a'.repeat(19)} b`), `${'a'.repeat(19)} `);
  assert.equal(typeContactName('a b  c   d'), 'a b c d');
  // What the field holds does not change when it is put through the field again.
  for (const text of ['Alice ', '  Al-ice  B!', 'x'.repeat(50), 'a  b', '']) {
    const held = typeContactName(text);
    assert.equal(typeContactName(held), held, JSON.stringify(text));
    assert.ok(held.length <= CONTACT_NAME_MAX);
  }
});

test('contacts: what is kept is the tidy name and the address in its one spelling, also in what is saved', () => {
  const saves: { name: string; address: string }[][] = [];
  const contacts = createContacts({ onSave: (list) => { saves.push(list); } });
  const added = contacts.add('  Alice K ', spaced(ACCOUNT));
  assert.deepEqual(added, { ok: true, contact: { name: 'Alice K', address: ACCOUNT, kind: 'account' } });
  assert.deepEqual(contacts.getState(), [{ name: 'Alice K', address: ACCOUNT, kind: 'account' }]);
  assert.deepEqual(saves, [[{ name: 'Alice K', address: ACCOUNT }]]);
  // The same address in another spelling, and the same name with other spaces and case, are both taken.
  const again = contacts.add('Ben', ACCOUNT.toLowerCase());
  assert.equal(again.ok === false && again.problem, 'address-taken');
  const named = contacts.add(' alice k', OTHER_ACCOUNT);
  assert.equal(named.ok === false && named.problem, 'name-taken');
});

test('contacts: of several things wrong, the name is named first, then the address, then what is taken', () => {
  const contacts = createContacts();
  contacts.add('Alice', ACCOUNT);
  const problem = (name: string, address: string) => { const result = contacts.add(name, address); return result.ok ? 'ok' : result.problem; };
  const secret = encodeStrKey('secretSeed', new Uint8Array(32).fill(9));
  assert.equal(problem('', 'nonsense'), 'name');
  assert.equal(problem('', secret), 'name');
  assert.equal(problem('Alice', 'nonsense'), 'address');
  assert.equal(problem('Alice', secret), 'secret-key');
  assert.equal(problem('Alice', ACCOUNT), 'address-taken');
  assert.equal(problem('Ben', encodeStrKey('muxedAccount', new Uint8Array(40).fill(9))), 'address');
  assert.equal(problem('Ben', encodeStrKey('liquidityPool', new Uint8Array(32).fill(9))), 'address');
  assert.equal(contacts.getState().length, 1);
});

test('contacts: every refusal comes with words for the screen', () => {
  const contacts = createContacts();
  contacts.add('Alice', ACCOUNT);
  const said = [
    contacts.add('', OTHER_ACCOUNT), contacts.add('Ben', 'nonsense'), contacts.add('Ben', ACCOUNT),
    contacts.add('alice', OTHER_ACCOUNT), contacts.change(WALLET, { name: 'Ben', address: WALLET }),
  ].map((result) => (result.ok ? '' : result.message));
  assert.ok(said.every((message) => message.length > 10));
  assert.equal(new Set(said).size, said.length);
});

test('contacts: a call that changes nothing saves nothing, tells nobody and keeps the same list object', () => {
  let saved = 0;
  let told = 0;
  const contacts = createContacts({ saved: [{ name: 'Alice', address: ACCOUNT }], onSave: () => { saved += 1; } });
  contacts.subscribe(() => { told += 1; });
  const before = contacts.getState();
  assert.equal(saved, 0);                                                 // reading what was saved is not a change
  contacts.add('Alice', OTHER_ACCOUNT);
  contacts.add('Ben', 'nonsense');
  contacts.change(OTHER_ACCOUNT, { name: 'Ben', address: OTHER_ACCOUNT });
  contacts.change(ACCOUNT, { name: 'Be/n', address: ACCOUNT });
  contacts.change(ACCOUNT, { name: 'Ben', address: 'nonsense' });
  assert.equal(contacts.remove(OTHER_ACCOUNT), false);
  assert.equal(contacts.remove('nonsense'), false);
  assert.equal(contacts.remove(''), false);
  assert.equal(contacts.find(''), null);
  assert.equal(contacts.getState(), before);
  assert.deepEqual([saved, told], [0, 0]);

  const empty = createContacts({ onSave: () => { saved += 1; } });
  empty.subscribe(() => { told += 1; });
  assert.equal(empty.clear(), 0);
  assert.deepEqual([saved, told], [0, 0]);
});

test('contacts: each change is told once and saved once, and gives a new list object', () => {
  let saved = 0;
  let told = 0;
  const contacts = createContacts({ onSave: () => { saved += 1; } });
  contacts.subscribe(() => { told += 1; });
  const lists = new Set<unknown>([contacts.getState()]);
  contacts.add('Alice', ACCOUNT);
  lists.add(contacts.getState());
  contacts.change(ACCOUNT, { name: 'Alice', address: WALLET });
  lists.add(contacts.getState());
  contacts.add('Ben', OTHER_ACCOUNT);
  lists.add(contacts.getState());
  contacts.remove(WALLET);
  lists.add(contacts.getState());
  assert.equal(contacts.clear(), 1);
  lists.add(contacts.getState());
  assert.deepEqual([saved, told], [5, 5]);
  assert.equal(lists.size, 6);
});

test('contacts: a changed contact takes its place by its new name, with the kind of its new address', () => {
  const contacts = createContacts();
  contacts.add('Alice', ACCOUNT);
  contacts.add('Ben', OTHER_ACCOUNT);
  contacts.add('Cleo', WALLET);
  const changed = contacts.change(spaced(ACCOUNT), { name: '  Zed ', address: spaced(OTHER_WALLET) });
  assert.deepEqual(changed, { ok: true, contact: { name: 'Zed', address: OTHER_WALLET, kind: 'contract' } });
  assert.deepEqual(contacts.getState().map((contact) => contact.name), ['Ben', 'Cleo', 'Zed']);
  assert.equal(contacts.find(ACCOUNT), null);
  // The address it left is free again, and so is its old name.
  assert.equal(contacts.add('Alice', ACCOUNT).ok, true);
  // A secret key is no address to change to either.
  const secret = contacts.change(OTHER_WALLET, { name: 'Zed', address: encodeStrKey('secretSeed', new Uint8Array(32).fill(9)) });
  assert.equal(secret.ok === false && secret.problem, 'secret-key');
  assert.equal(contacts.find(OTHER_WALLET)?.name, 'Zed');
});

test('contacts: a full list still lets a contact be changed, and has room again after one is removed', () => {
  const contacts = createContacts();
  for (let n = 0; n < CONTACTS_MAX; n += 1) contacts.add(`Name ${n}`, numbered(n));
  assert.equal(contacts.change(numbered(0), { name: 'Renamed', address: numbered(CONTACTS_MAX) }).ok, true);
  assert.equal(contacts.getState().length, CONTACTS_MAX);
  const full = contacts.add('One more', numbered(0));
  assert.equal(full.ok === false && full.problem, 'full');
  assert.match(full.ok === false ? full.message : '', new RegExp(String(CONTACTS_MAX)));
  // What is already there is named before the list being full.
  const taken = contacts.add('One more', numbered(1));
  assert.equal(taken.ok === false && taken.problem, 'address-taken');
  assert.equal(contacts.remove(numbered(1)), true);
  assert.equal(contacts.add('One more', numbered(0)).ok, true);
  assert.equal(contacts.getState().length, CONTACTS_MAX);
});

test('contacts: the list is in the order of the names whatever their case, digits before letters', () => {
  const contacts = createContacts();
  ['bob', 'Alice', 'carol', 'Bea', '9 lives', 'alice 2', 'Zed'].forEach((name, n) => contacts.add(name, numbered(n)));
  assert.deepEqual(contacts.getState().map((contact) => contact.name), ['9 lives', 'Alice', 'alice 2', 'Bea', 'bob', 'carol', 'Zed']);
});

test('contacts: what a save was given can be changed by whoever got it without changing the list', () => {
  const contacts = createContacts({
    onSave: (list) => { list.length = 0; list.push({ name: 'Mallory', address: OTHER_WALLET }); },
  });
  contacts.add('Alice', ACCOUNT);
  assert.deepEqual(contacts.getState(), [{ name: 'Alice', address: ACCOUNT, kind: 'account' }]);
});

test('contacts: what was saved by one list is the start of the next, with nothing lost', () => {
  let stored = '';
  const first = createContacts({ onSave: (list) => { stored = JSON.stringify(list); } });
  first.add('Zoe', ACCOUNT);
  first.add('alice', WALLET);
  first.add('Ben 2', OTHER_ACCOUNT);
  first.change(WALLET, { name: 'Alice', address: OTHER_WALLET });
  first.remove(ACCOUNT);
  const second = createContacts({ saved: JSON.parse(stored) });
  assert.deepEqual(second.getState(), first.getState());
  assert.equal(second.find(OTHER_WALLET)?.kind, 'contract');
  assert.doesNotMatch(stored, /kind/);
});

test('contacts: reading back keeps the first of two entries, tidies what it keeps, and believes no saved kind', () => {
  const read = readContacts([
    { name: '  Alice ', address: spaced(ACCOUNT), kind: 'contract', note: 'left out' },
    { name: 'Later', address: ACCOUNT },
    { name: 'ALICE', address: OTHER_ACCOUNT },
    { name: 'With id', address: encodeStrKey('muxedAccount', new Uint8Array(40).fill(9)) },
    { name: 'a'.repeat(CONTACT_NAME_MAX + 1), address: OTHER_ACCOUNT },
    { name: 7, address: OTHER_ACCOUNT },
    { name: 'Number', address: 7 },
    ['Ben', WALLET],
    { name: 'Ben', address: WALLET },
  ]);
  assert.deepEqual(read, [{ name: 'Alice', address: ACCOUNT, kind: 'account' }, { name: 'Ben', address: WALLET, kind: 'contract' }]);
});

test('contacts: reading back counts only what passes, and takes the first hundred as they were saved', () => {
  const bad = Array.from({ length: 150 }, (_, n) => ({ name: `Bad/${n}`, address: numbered(n) }));
  const good = Array.from({ length: CONTACTS_MAX + 5 }, (_, n) => ({ name: `Name ${String(n).padStart(3, '0')}`, address: numbered(n) }));
  const read = readContacts([...bad, ...good.slice().reverse()]);
  assert.equal(read.length, CONTACTS_MAX);
  // Saved last first: the five that are left out are the first five names, not the last five.
  assert.equal(read[0]?.name, 'Name 005');
  assert.equal(read.at(-1)?.name, `Name ${CONTACTS_MAX + 4}`);
  // A list read back full is full.
  const contacts = createContacts({ saved: good });
  const more = contacts.add('One more', numbered(200));
  assert.equal(more.ok === false && more.problem, 'full');
});

test('contacts: a listener can stop listening, twice over, and one added twice is told once', () => {
  const contacts = createContacts();
  let told = 0;
  const listener = () => { told += 1; };
  const stopFirst = contacts.subscribe(listener);
  const stopSecond = contacts.subscribe(listener);
  contacts.add('Alice', ACCOUNT);
  assert.equal(told, 1);
  stopFirst();
  stopFirst();
  contacts.add('Ben', OTHER_ACCOUNT);
  assert.equal(told, 1);
  stopSecond();
  // One that stops itself while being told does not keep another from being told.
  let once = 0;
  let other = 0;
  const stopOnce = contacts.subscribe(() => { once += 1; stopOnce(); });
  contacts.subscribe(() => { other += 1; });
  contacts.remove(ACCOUNT);
  contacts.remove(OTHER_ACCOUNT);
  assert.deepEqual([once, other], [1, 2]);
});
