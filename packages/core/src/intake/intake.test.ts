import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PASTE_CHARS, checkPasted, readPaste } from './index.ts';
import type { PastedFacts } from './index.ts';
import { TESTNET } from '../network/index.ts';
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
