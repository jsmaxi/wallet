import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PASTE_CHARS, checkPasted, readPaste } from './index.ts';
import type { PastedFacts } from './index.ts';
import { TESTNET } from '../network/index.ts';
import { encodeStrKey } from '../address/strkey.ts';
import { ACCOUNT, OTHER_WALLET, SOME_CONTRACT, WALLET, XLM, approveCall, transferCall } from '../testing/fixtures.ts';

const PASSPHRASE = TESTNET.passphrase;
const DATA = 'AAAAAgAAAAA=';
const link = (fields: Record<string, string>): string =>
  `web+stellar:tx?${Object.entries(fields).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&')}`;
const problem = (text: string): string => { const read = readPaste(text, PASSPHRASE); return read.ok ? 'ok' : read.problem; };

const facts = (change: Partial<Extract<PastedFacts, { readable: true }>> = {}): PastedFacts => ({
  readable: true, form: 'envelope', operations: 1, operation: 'contract-call', operationName: 'invokeHostFunction',
  call: approveCall(WALLET, ACCOUNT, 10_000_000n, 1_017_280), hasMemo: false, carriedApprovals: 0, signatures: 0, ...change,
});
const CONTEXT = { wallet: WALLET, tokens: TESTNET.tokens };
const refusal = (change: PastedFacts): string => { const checked = checkPasted(change, CONTEXT); return checked.ok ? 'ok' : checked.problem; };

test('base64 is taken as it is, with line breaks and spaces removed', () => {
  assert.deepEqual(readPaste(`  AAAA\nAgAA AAA=\n`, PASSPHRASE), { ok: true, data: DATA, from: 'text', notes: [] });
});

test('text that is not base64, or far too long, is refused with a reason', () => {
  assert.equal(problem(''), 'empty');
  assert.equal(problem('   '), 'empty');
  assert.equal(problem('hello there'), 'not-base64');
  assert.equal(problem('AAAA*AAA'), 'not-base64');
  assert.equal(problem('AAAAA'), 'not-base64'); // not a whole number of groups
  assert.equal(problem('{"tx":"AAAA"}'), 'not-base64');
  assert.equal(problem('A'.repeat(MAX_PASTE_CHARS + 4)), 'too-long');
  assert.equal(problem('A'.repeat(MAX_PASTE_CHARS)), 'ok');
  const read = readPaste('hello there', PASSPHRASE);
  assert.ok(!read.ok && read.message.length > 20);
});

test('a secret key is recognised and never treated as data', () => {
  // The shape of a secret key, made of the same letter throughout. It is no real key, and it is valid base64.
  const shaped = `S${'A'.repeat(55)}`;
  const read = readPaste(` ${shaped}\n`, PASSPHRASE);
  assert.ok(!read.ok && read.problem === 'secret-key');
  assert.match(read.ok ? '' : read.message, /secret key/i);
  // One letter more or less is not that shape. It is read on as data.
  assert.equal(problem(`${shaped}AAAA`), 'ok');
});

test('a transaction link for this network gives its data', () => {
  assert.deepEqual(readPaste(link({ xdr: DATA, network_passphrase: PASSPHRASE }), PASSPHRASE), { ok: true, data: DATA, from: 'link', notes: [] });
  // Data with plus signs and slashes survives, encoded or not.
  const tricky = 'AA+/AA+/';
  const encoded = readPaste(link({ xdr: tricky, network_passphrase: PASSPHRASE }), PASSPHRASE);
  assert.ok(encoded.ok && encoded.data === tricky);
  const raw = readPaste(`web+stellar:tx?xdr=${tricky}&network_passphrase=${encodeURIComponent(PASSPHRASE)}`, PASSPHRASE);
  assert.ok(raw.ok && raw.data === tricky);
  const upper = readPaste(link({ xdr: DATA, network_passphrase: PASSPHRASE }).replace('web+stellar:tx', 'WEB+STELLAR:TX'), PASSPHRASE);
  assert.ok(upper.ok);
});

test('a link for another network is refused, and a link that names none means the public network', () => {
  assert.equal(problem(link({ xdr: DATA })), 'other-network');
  assert.equal(problem(link({ xdr: DATA, network_passphrase: 'Public Global Stellar Network ; September 2015' })), 'other-network');
  const read = readPaste(link({ xdr: DATA }), PASSPHRASE);
  assert.ok(!read.ok && /public network/.test(read.message));
});

test('other kinds of links, links without data and links that want fields replaced are refused', () => {
  assert.equal(problem('web+stellar:pay?destination=GABC&amount=5'), 'pay-link');
  assert.equal(problem('web+stellar:something?xdr=AAAA'), 'link-not-supported');
  assert.equal(problem('web+stellar:tx'), 'other-network');
  assert.equal(problem(link({ network_passphrase: PASSPHRASE })), 'link-without-data');
  assert.equal(problem(link({ xdr: DATA, network_passphrase: PASSPHRASE, replace: 'sourceAccount:X;X:account to pay from' })), 'link-replace');
  assert.equal(problem(link({ xdr: 'not base64 !', network_passphrase: PASSPHRASE })), 'not-base64');
  assert.equal(problem(`web+stellar:tx?xdr=%E0%A4%A&network_passphrase=x`), 'link-not-supported');
});

test('a link\'s callback address is pointed out and never used', () => {
  const read = readPaste(link({ xdr: DATA, network_passphrase: PASSPHRASE, callback: 'url:https://example.com/take', msg: 'Please sign' }), PASSPHRASE);
  assert.ok(read.ok);
  assert.equal(read.ok && read.notes.length, 1);
  assert.match(read.ok ? read.notes[0] ?? '' : '', /never does that/);
  // The link's message text is not passed on.
  assert.ok(read.ok && !read.notes.join(' ').includes('Please sign'));
});

test('one contract call in an envelope is taken, and what is left behind is said', () => {
  const checked = checkPasted(facts({ hasMemo: true, signatures: 1, carriedApprovals: 1 }), CONTEXT);
  assert.ok(checked.ok);
  if (!checked.ok) return;
  assert.equal(checked.form, 'envelope');
  assert.equal(checked.call.fn, 'approve');
  assert.equal(checked.payment, null);
  assert.equal(checked.notes.length, 4);
  assert.match(checked.notes.join(' '), /sequence number, fee/);
  assert.match(checked.notes.join(' '), /memo/);
  assert.match(checked.notes.join(' '), /signatures are not used/);
  assert.match(checked.notes.join(' '), /approvals that came with the call/);
});

test('a bare call is taken with nothing to say about it', () => {
  const checked = checkPasted(facts({ form: 'call' }), CONTEXT);
  assert.ok(checked.ok && checked.form === 'call' && checked.notes.length === 0);
});

test('everything that is not one call to an existing contract is refused', () => {
  assert.equal(refusal({ readable: false }), 'not-transaction-data');
  assert.equal(refusal(facts({ form: 'fee-bump' })), 'fee-bump');
  assert.equal(refusal(facts({ operations: 0, call: null })), 'no-operation');
  assert.equal(refusal(facts({ operations: 2 })), 'several-operations');
  assert.equal(refusal(facts({ operation: 'create-contract', call: null })), 'creates-contract');
  assert.equal(refusal(facts({ operation: 'upload-code', call: null })), 'creates-contract');
  assert.equal(refusal(facts({ operation: 'other', operationName: 'payment', call: null })), 'not-a-contract-call');
  assert.equal(refusal(facts({ call: null })), 'not-a-contract-call');
  const classic = checkPasted(facts({ operation: 'other', operationName: 'payment', call: null }), CONTEXT);
  assert.ok(!classic.ok && /"payment" operation/.test(classic.message));
  const many = checkPasted(facts({ operations: 3 }), CONTEXT);
  assert.ok(!many.ok && /3 operations/.test(many.message));
});

test('a plain payment of a listed token out of this wallet is marked as a payment', () => {
  const checked = checkPasted(facts({ call: transferCall(WALLET, ACCOUNT, 25_000_000n) }), CONTEXT);
  assert.ok(checked.ok);
  assert.deepEqual(checked.ok && checked.payment, { token: XLM, to: ACCOUNT, units: 25_000_000n });
});

test('a transfer from someone else, or of a token that is not listed, is not a payment of this wallet', () => {
  const other = checkPasted(facts({ call: transferCall(OTHER_WALLET, ACCOUNT, 25_000_000n) }), CONTEXT);
  assert.ok(other.ok && other.payment === null);
  const unlisted = checkPasted(facts({ call: transferCall(WALLET, ACCOUNT, 25_000_000n, SOME_CONTRACT) }), CONTEXT);
  assert.ok(unlisted.ok && unlisted.payment === null);
});

test('a lone operation is taken as the call it holds, and a sender it named is left behind with a note', () => {
  const plain = checkPasted(facts({ form: 'operation' }), CONTEXT);
  assert.ok(plain.ok && plain.form === 'operation' && plain.notes.length === 0);
  const named = checkPasted(facts({ form: 'operation', hasSource: true, carriedApprovals: 1 }), CONTEXT);
  assert.ok(named.ok && named.notes.length === 2);
  assert.match(named.ok ? named.notes[0] ?? '' : '', /sender of its own/);
  assert.equal(refusal(facts({ form: 'operation', operation: 'other', operationName: 'payment', call: null })), 'not-a-contract-call');
});

const forThisNetwork = `network_passphrase=${encodeURIComponent(PASSPHRASE)}`;

test('a secret key that checks out is refused in any spelling, and its text is not repeated', () => {
  // Made at run time from a made-up seed: no secret key is written into this file.
  const secret = encodeStrKey('secretSeed', new Uint8Array(32).fill(7));
  const groups = secret.match(/.{4}/g) as string[];
  for (const text of [secret, secret.toLowerCase(), groups.join(' '), groups.join('\n'), `\t${secret.slice(0, 28)}\n${secret.slice(28)} `]) {
    const read = readPaste(text, PASSPHRASE);
    assert.ok(!read.ok && read.problem === 'secret-key', text.slice(0, 6));
    assert.ok(!read.message.includes(secret.slice(4, 16)));
    assert.match(read.message, /secret key/i);
  }
});

test('data is measured without its spaces and line breaks, to the character', () => {
  const lines = (length: number) => ('A'.repeat(64) + '\n').repeat(length / 64);
  assert.equal(MAX_PASTE_CHARS % 64, 0);
  const most = readPaste(lines(MAX_PASTE_CHARS), PASSPHRASE);
  assert.ok(most.ok && most.data.length === MAX_PASTE_CHARS);
  assert.equal(problem(`${lines(MAX_PASTE_CHARS)}AAAA`), 'too-long');
  // Too long is said before anything else about the text.
  assert.equal(problem(`${'A'.repeat(MAX_PASTE_CHARS)}*`), 'too-long');
  const long = readPaste('A'.repeat(MAX_PASTE_CHARS + 4), PASSPHRASE);
  assert.ok(!long.ok && /one call at a time/.test(long.message));
});

test('base64 has to be whole: groups of four, padding only at the end, the usual alphabet', () => {
  for (const good of ['AAAA', 'AAA=', 'AA==', 'ab+/', 'AAAAAAA=', '0123456789ab']) assert.equal(problem(good), 'ok', good);
  for (const bad of ['A', 'AA', 'AAA', 'AAAAAA', 'A===', '====', '=AAA', 'AA=A', 'AAAA====', 'AAAA=', 'AA-_', 'AAA.', 'AAAA,AAAA', 'ÄAAA', 'AAAA\u200b']) {
    assert.equal(problem(bad), 'not-base64', bad);
  }
});

test('a field named twice in a link counts once, with its first value', () => {
  const other = encodeURIComponent('Public Global Stellar Network ; September 2015');
  assert.equal(problem(`web+stellar:tx?xdr=${DATA}&network_passphrase=${other}&${forThisNetwork}`), 'other-network');
  assert.equal(problem(`web+stellar:tx?xdr=${DATA}&${forThisNetwork}&network_passphrase=${other}`), 'ok');
  const read = readPaste(`web+stellar:tx?xdr=AAAA&xdr=${DATA}&${forThisNetwork}`, PASSPHRASE);
  assert.ok(read.ok && read.data === 'AAAA');
  // An empty first value is a value: the second one does not fill it in.
  assert.equal(problem(`web+stellar:tx?xdr=&xdr=${DATA}&${forThisNetwork}`), 'link-without-data');
});

test('a link is refused for its first fault: fields to replace, then the network, then the data', () => {
  assert.equal(problem(`web+stellar:tx?replace=x&xdr=${DATA}`), 'link-replace');
  assert.equal(problem(`web+stellar:tx?xdr=!!!&network_passphrase=other&replace`), 'link-replace');
  assert.equal(problem(`web+stellar:tx?replace=&${forThisNetwork}&xdr=${DATA}`), 'link-replace');
  assert.equal(problem('web+stellar:tx?network_passphrase=other'), 'other-network');
  assert.equal(problem('web+stellar:tx?xdr=!!!&network_passphrase=other'), 'other-network');
  assert.equal(problem(`web+stellar:tx?${forThisNetwork}`), 'link-without-data');
  assert.equal(problem(`web+stellar:tx?xdr&${forThisNetwork}`), 'link-without-data');
  assert.equal(problem(`web+stellar:tx?xdr=%20%20&${forThisNetwork}`), 'not-base64');
  assert.equal(problem(`web+stellar:tx?xdr=!!!&${forThisNetwork}`), 'not-base64');
});

test('the network a link names has to be this one to the letter', () => {
  const named = (value: string) => problem(`web+stellar:tx?xdr=${DATA}&network_passphrase=${value}`);
  assert.equal(named(encodeURIComponent(PASSPHRASE)), 'ok');
  assert.equal(named(encodeURIComponent(PASSPHRASE.toLowerCase())), 'other-network');
  assert.equal(named(encodeURIComponent(`${PASSPHRASE} `)), 'other-network');
  assert.equal(named(encodeURIComponent(PASSPHRASE.slice(0, -1))), 'other-network');
  assert.equal(named(''), 'other-network');
  // The name of the field is taken as written.
  assert.equal(problem(`web+stellar:tx?xdr=${DATA}&Network_Passphrase=${encodeURIComponent(PASSPHRASE)}`), 'other-network');
  assert.equal(problem(`web+stellar:tx?xdr=${DATA}&network%5Fpassphrase=${encodeURIComponent(PASSPHRASE)}`), 'other-network');
  // And it is the network the wallet was told it works on, whichever that is.
  const elsewhere = readPaste(`web+stellar:tx?xdr=${DATA}&network_passphrase=other`, 'other');
  assert.ok(elsewhere.ok);
});

test('links that are cut off or written oddly', () => {
  assert.equal(problem('web+stellar:'), 'link-not-supported');
  assert.equal(problem('web+stellar:?xdr=AAAA'), 'link-not-supported');
  assert.equal(problem('web+stellar:txx?xdr=AAAA'), 'link-not-supported');
  assert.equal(problem(`web+stellar:tx/more?xdr=${DATA}&${forThisNetwork}`), 'link-not-supported');
  assert.equal(problem('web+stellar:pay'), 'pay-link');
  assert.equal(problem('Web+Stellar:PAY?destination=GABC'), 'pay-link');
  assert.equal(problem('web+stellar:tx?'), 'other-network');
  // Empty parts between the fields are passed over, and so is space around the whole link.
  assert.equal(problem(`  web+stellar:Tx?&&xdr=${DATA}&&${forThisNetwork}&\n`), 'ok');
  // A value that cannot be read spoils the link, whichever field it is in.
  assert.equal(problem(`web+stellar:tx?xdr=${DATA}&${forThisNetwork}&msg=%E0%A4%A`), 'link-not-supported');
  assert.equal(problem(`web+stellar:tx?xdr=${DATA}&${forThisNetwork}&msg=100%`), 'link-not-supported');
  // A link without its first part is just text.
  assert.equal(problem(`stellar:tx?xdr=${DATA}`), 'not-base64');
  assert.equal(problem(`tx?xdr=${DATA}&${forThisNetwork}`), 'not-base64');
});

test('data in a link: a plus sign that arrived as a space is put back, and the same length limit holds', () => {
  const spaced = readPaste(`web+stellar:tx?xdr=AA%20/AA%20/&${forThisNetwork}`, PASSPHRASE);
  assert.ok(spaced.ok && spaced.data === 'AA+/AA+/' && spaced.from === 'link');
  const padded = readPaste(`web+stellar:tx?xdr=${encodeURIComponent('AAA=')}&${forThisNetwork}`, PASSPHRASE);
  assert.ok(padded.ok && padded.data === 'AAA=');
  const most = readPaste(`web+stellar:tx?xdr=${'A'.repeat(MAX_PASTE_CHARS)}&${forThisNetwork}`, PASSPHRASE);
  assert.ok(most.ok && most.data.length === MAX_PASTE_CHARS);
  assert.equal(problem(`web+stellar:tx?xdr=${'A'.repeat(MAX_PASTE_CHARS + 4)}&${forThisNetwork}`), 'too-long');
});

test('what else a link carries is left behind without a word, and a callback is pointed out even when it is empty', () => {
  const quiet = readPaste(link({ xdr: DATA, network_passphrase: PASSPHRASE, msg: 'Sign this now', origin_domain: 'example.com', signature: 'AAAA', pubkey: ACCOUNT, chain: 'web+stellar:tx?xdr=AAAA' }), PASSPHRASE);
  assert.deepEqual(quiet, { ok: true, data: DATA, from: 'link', notes: [] });
  for (const callback of ['callback=', 'callback', `callback=${encodeURIComponent('url:https://example.com/take?x=1&y=2')}`]) {
    const read = readPaste(`web+stellar:tx?xdr=${DATA}&${forThisNetwork}&${callback}`, PASSPHRASE);
    assert.ok(read.ok && read.notes.length === 1, callback);
    // The address itself is not passed on.
    assert.ok(read.ok && !read.notes.join(' ').includes('example.com'));
  }
});

test('the reasons a transaction is refused come in a fixed order', () => {
  assert.equal(refusal(facts({ form: 'fee-bump', operations: 0, call: null })), 'fee-bump');
  assert.equal(refusal(facts({ form: 'fee-bump', operations: 5, operation: 'create-contract' })), 'fee-bump');
  assert.equal(refusal(facts({ operations: 0, operation: 'create-contract', call: null })), 'no-operation');
  assert.equal(refusal(facts({ operations: 2, operation: 'upload-code', call: null })), 'several-operations');
  assert.equal(refusal(facts({ operations: 100, operation: 'other', operationName: 'payment', call: null })), 'several-operations');
  // A call that came with something that makes a contract does not save it.
  assert.equal(refusal(facts({ operation: 'create-contract' })), 'creates-contract');
  assert.equal(refusal(facts({ operation: 'other', operationName: 'payment' })), 'not-a-contract-call');
  for (const form of ['call', 'operation'] as const) {
    assert.equal(refusal(facts({ form, operation: 'upload-code', call: null })), 'creates-contract');
  }
});

test('the name of an operation is shown in the refusal, cut short', () => {
  const long = checkPasted(facts({ operation: 'other', operationName: `${'n'.repeat(40)}TAIL`, call: null }), CONTEXT);
  assert.ok(!long.ok && long.message.includes(`"${'n'.repeat(40)}"`) && !long.message.includes('TAIL'));
  const exact = checkPasted(facts({ operation: 'other', operationName: 'manageSellOffer', call: null }), CONTEXT);
  assert.ok(!exact.ok && exact.message.includes('"manageSellOffer" operation'));
  assert.ok(!exact.ok && /cannot be the sender/.test(exact.message));
});

test('everything that is left behind is said, each thing once and in one order', () => {
  const all = checkPasted(facts({ hasSource: true, hasMemo: true, signatures: 3, carriedApprovals: 2 }), CONTEXT);
  assert.ok(all.ok);
  assert.deepEqual(all.ok && all.notes.map((note) => (/sequence number/.test(note) ? 'transaction' : /sender of its own/.test(note) ? 'sender' : /memo/.test(note) ? 'memo' : /already signed/.test(note) ? 'signatures' : /approvals/.test(note) ? 'approvals' : note)),
    ['transaction', 'sender', 'memo', 'signatures', 'approvals']);
  // A bare call has no transaction around it to speak of, but what came with it is still said.
  const bare = checkPasted(facts({ form: 'call', carriedApprovals: 1 }), CONTEXT);
  assert.ok(bare.ok && bare.notes.length === 1 && /approvals/.test(bare.notes[0] ?? ''));
  const unsigned = checkPasted(facts({ signatures: 0, carriedApprovals: 0, hasSource: false }), CONTEXT);
  assert.ok(unsigned.ok && unsigned.notes.length === 1);
});

test('the call is handed on as it was read, in each of the three forms', () => {
  const call = approveCall(WALLET, ACCOUNT, 10_000_000n, 1_017_280);
  for (const form of ['envelope', 'call', 'operation'] as const) {
    const checked = checkPasted(facts({ form, call }), CONTEXT);
    assert.ok(checked.ok && checked.form === form && checked.call === call);
  }
});

test('a payment is only what has exactly the shape of one: this wallet pays a listed token, more than nothing', () => {
  const second = TESTNET.tokens[1] ?? XLM;
  const paid = (call: ReturnType<typeof transferCall>, tokens = TESTNET.tokens) => {
    const checked = checkPasted(facts({ form: 'call', call }), { wallet: WALLET, tokens });
    assert.ok(checked.ok);
    return checked.ok ? checked.payment : null;
  };
  assert.deepEqual(paid(transferCall(WALLET, OTHER_WALLET, 1n, second.contract)), { token: second, to: OTHER_WALLET, units: 1n });
  // Paid to the wallet itself: still a payment, so that Send's own checks refuse it.
  assert.deepEqual(paid(transferCall(WALLET, WALLET, 5n)), { token: XLM, to: WALLET, units: 5n });
  assert.equal(paid(transferCall(WALLET, ACCOUNT, 0n)), null);
  assert.equal(paid(transferCall(WALLET, ACCOUNT, -5n)), null);
  assert.equal(paid(transferCall(ACCOUNT, WALLET, 5n)), null);
  assert.equal(paid(transferCall(WALLET, ACCOUNT, 5n), []), null);
  const base = transferCall(WALLET, ACCOUNT, 5n);
  assert.equal(paid({ ...base, fn: 'transfer_from' }), null);
  assert.equal(paid({ ...base, fn: 'Transfer' }), null);
  assert.equal(paid({ ...base, args: [...base.args, { type: 'int', value: 1n }] }), null);
  assert.equal(paid({ ...base, args: base.args.slice(0, 2) }), null);
  assert.equal(paid({ ...base, args: [base.args[0]!, { type: 'text', value: ACCOUNT }, base.args[2]!] }), null);
  assert.equal(paid({ ...base, args: [base.args[0]!, base.args[1]!, { type: 'text', value: '5' }] }), null);
});

// A secret key with a letter wrong, in any spelling, and a key inside a link.
const mistypedSecret = (): string => {
  const secret = encodeStrKey('secretSeed', new Uint8Array(32).fill(7));
  return secret.slice(0, 55) + (secret[55] === 'A' ? 'B' : 'A');
};
const inFours = (text: string, between: string): string => (text.match(/.{1,4}/g) ?? []).join(between);

test('paste: a secret key with a letter wrong is refused in every spelling', () => {
  const wrong = mistypedSecret();
  const spellings = [
    wrong, wrong.toLowerCase(), ` ${wrong}\n`, inFours(wrong, ' '), inFours(wrong, '-'), inFours(wrong, '\n'),
    inFours(wrong.toLowerCase(), ' '), `${wrong.slice(0, 28)}\n${wrong.slice(28)}`, inFours(wrong, '  '),
  ];
  for (const text of spellings) {
    const read = readPaste(text, PASSPHRASE);
    assert.equal(read.ok, false);
    if (read.ok) continue;
    assert.equal(read.problem, 'secret-key');
    assert.ok(!read.message.includes(wrong.slice(0, 12)), 'the answer does not repeat the key');
  }
});

test('paste: a secret key where a link\'s transaction belongs is refused, right or mistyped', () => {
  const right = encodeStrKey('secretSeed', new Uint8Array(32).fill(7));
  for (const key of [right, right.toLowerCase(), mistypedSecret(), mistypedSecret().toLowerCase()]) {
    assert.equal(problem(link({ xdr: key, network_passphrase: PASSPHRASE })), 'secret-key');
  }
});

test('paste: data that only resembles a secret key in part is still read as data', () => {
  const key = encodeStrKey('secretSeed', new Uint8Array(32).fill(7));
  // Longer or shorter than a key, or with a character no key has: not the shape, so it is data.
  assert.equal(problem(key + 'AAAA'), 'ok');
  assert.equal(problem(key.slice(0, 52)), 'ok');
  assert.equal(problem('S' + '0'.repeat(55)), 'ok');
  assert.equal(problem('A' + key.slice(1)), 'ok', 'another first letter is not a secret key');
});
