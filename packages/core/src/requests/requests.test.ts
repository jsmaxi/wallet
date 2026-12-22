import test from 'node:test';
import assert from 'node:assert/strict';
import { SITE_CHANNEL, SITE_CODES, checkAsked, readSite, readSiteRequest, siteError, siteResult } from './index.ts';
import { MAX_PASTE_CHARS } from '../intake/index.ts';
import type { PastedFacts } from '../intake/index.ts';
import { TESTNET } from '../network/index.ts';
import { ACCOUNT, OTHER_WALLET, WALLET, approveCall, transferCall } from '../testing/fixtures.ts';

const CONTEXT = { passphrase: TESTNET.passphrase };
const DATA = 'AAAAAgAAAAA=';
const message = (method: unknown, params?: unknown, change: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ channel: SITE_CHANNEL, type: 'request', id: 'r1', method, params, ...change });
const code = (read: ReturnType<typeof readSiteRequest>): number | 'ok' => (read.ok ? 'ok' : read.code);

test('a site is known by the address the browser reports, and only a secure or local one counts', () => {
  const site = readSite('https://app.example.org');
  assert.deepEqual(site, { ok: true, site: { origin: 'https://app.example.org', host: 'app.example.org', local: false, encoded: false } });
  assert.equal(readSite('https://example.org:8443').ok, true);
  assert.equal(readSite('http://example.org').ok, false);
  for (const local of ['http://localhost:4180', 'http://127.0.0.1:4180', 'http://[::1]:4180', 'http://demo.localhost:4180']) {
    const read = readSite(local);
    assert.ok(read.ok && read.site.local, local);
  }
});

test('a page without an address, or with one that is not plainly an address, is refused', () => {
  for (const bad of ['null', '', undefined, 42, 'file://', 'https://', 'https://example.org/path', 'https://example.org?x=1', 'ftp://example.org', 'https://user@example.org', ' https://example.org', 'HTTPS://EXAMPLE.ORG']) {
    assert.equal(readSite(bad).ok, false, String(bad));
  }
});

test('a name written in its encoded form is pointed out', () => {
  const read = readSite('https://xn--pple-43d.com');
  assert.ok(read.ok && read.site.encoded);
});

test('the two questions that need no data are read as they are', () => {
  assert.deepEqual(readSiteRequest(message('getAddress', {}), CONTEXT), { ok: true, request: { id: 'r1', method: 'getAddress' } });
  assert.deepEqual(readSiteRequest(message('getNetwork'), CONTEXT), { ok: true, request: { id: 'r1', method: 'getNetwork' } });
});

test('anything that is not a request on this channel is refused without an id to answer under', () => {
  for (const bad of [null, 'text', 7, [], {}, { ...message('getAddress'), channel: 'other' }, { ...message('getAddress'), type: 'answer' }]) {
    const read = readSiteRequest(bad, CONTEXT);
    assert.ok(!read.ok && read.id === null && read.code === SITE_CODES.invalid);
  }
  for (const id of [undefined, '', 5, 'x'.repeat(65)]) {
    const read = readSiteRequest(message('getAddress', {}, { id }), CONTEXT);
    assert.ok(!read.ok && read.id === null);
  }
});

test('one operation is taken, with the account and the request id the site named', () => {
  const read = readSiteRequest(message('submitOperations', { operations: [DATA], opts: { networkPassphrase: TESTNET.passphrase, address: WALLET, requestId: 'abc' } }), CONTEXT);
  assert.deepEqual(read, { ok: true, request: { id: 'r1', method: 'submitOperations', operation: DATA, address: WALLET, requestId: 'abc' } });
  const bare = readSiteRequest(message('submitOperations', { operations: [DATA] }), CONTEXT);
  assert.deepEqual(bare, { ok: true, request: { id: 'r1', method: 'submitOperations', operation: DATA, address: null, requestId: null } });
});

test('operations that cannot be read are invalid, and what the wallet does not offer is unsupported', () => {
  const submit = (params: unknown) => code(readSiteRequest(message('submitOperations', params), CONTEXT));
  assert.equal(submit({}), SITE_CODES.invalid);
  assert.equal(submit({ operations: [] }), SITE_CODES.invalid);
  assert.equal(submit({ operations: 'AAAA' }), SITE_CODES.invalid);
  assert.equal(submit({ operations: [7] }), SITE_CODES.invalid);
  assert.equal(submit({ operations: ['not base64!'] }), SITE_CODES.invalid);
  assert.equal(submit({ operations: ['AAAAA'] }), SITE_CODES.invalid);
  assert.equal(submit({ operations: ['A'.repeat(MAX_PASTE_CHARS + 4)] }), SITE_CODES.invalid);
  assert.equal(submit({ operations: [DATA], opts: 'x' }), SITE_CODES.invalid);
  assert.equal(submit({ operations: [DATA], opts: { address: 5 } }), SITE_CODES.invalid);
  assert.equal(submit({ operations: [DATA], opts: { requestId: '' } }), SITE_CODES.invalid);
  assert.equal(submit({ operations: [DATA], opts: { requestId: 'x'.repeat(129) } }), SITE_CODES.invalid);
  assert.equal(submit({ operations: [DATA, DATA] }), SITE_CODES.unsupported);
  assert.equal(submit({ operations: [DATA], opts: { networkPassphrase: 'Public Global Stellar Network ; September 2015' } }), SITE_CODES.unsupported);
  assert.equal(submit({ operations: [DATA], opts: { memo: 'AAAA' } }), SITE_CODES.unsupported);
  assert.equal(submit({ operations: [DATA], opts: { preconditions: 'AAAA' } }), SITE_CODES.unsupported);
  assert.equal(code(readSiteRequest(message('submitOperations', 'x'), CONTEXT)), SITE_CODES.invalid);
});

test('signing methods of a classic account, and unknown methods, are unsupported and keep their id', () => {
  for (const method of ['signTransaction', 'signAuthEntry', 'signMessage', 'somethingElse', 'toString', 'constructor']) {
    const read = readSiteRequest(message(method, {}), CONTEXT);
    assert.ok(!read.ok && read.id === 'r1' && read.code === SITE_CODES.unsupported, method);
    assert.ok(!read.ok && typeof read.message === 'string' && read.message.length > 10, method);
  }
  assert.equal(code(readSiteRequest(message(undefined), CONTEXT)), SITE_CODES.invalid);
});

test('the status question needs a request id', () => {
  assert.deepEqual(readSiteRequest(message('getOperationsStatus', { requestId: 'abc' }), CONTEXT), { ok: true, request: { id: 'r1', method: 'getOperationsStatus', requestId: 'abc' } });
  assert.equal(code(readSiteRequest(message('getOperationsStatus', {}), CONTEXT)), SITE_CODES.invalid);
});

const facts = (change: Partial<Extract<PastedFacts, { readable: true }>> = {}): PastedFacts => ({
  readable: true, form: 'operation', operations: 1, operation: 'contract-call', operationName: 'invokeHostFunction',
  call: approveCall(WALLET, ACCOUNT, 10_000_000n, 1_017_280), hasMemo: false, carriedApprovals: 0, signatures: 0, hasSource: false, ...change,
});
const ASKED = { wallet: WALLET, tokens: TESTNET.tokens, address: null };
const asked = (change: PastedFacts, context = ASKED): number | 'ok' => { const checked = checkAsked(change, context); return checked.ok ? 'ok' : checked.code; };

test('a bare contract call for this wallet is taken', () => {
  assert.equal(asked(facts()), 'ok');
  assert.equal(asked(facts(), { ...ASKED, address: WALLET }), 'ok');
});

test('a site is held to the interface: one operation, no sender, no approvals, this account', () => {
  assert.equal(asked({ readable: false }), SITE_CODES.invalid);
  assert.equal(asked(facts({ form: 'envelope' })), SITE_CODES.invalid);
  assert.equal(asked(facts({ form: 'call' })), SITE_CODES.invalid);
  assert.equal(asked(facts({ hasSource: true })), SITE_CODES.invalid);
  assert.equal(asked(facts({ carriedApprovals: 1 })), SITE_CODES.invalid);
  assert.equal(asked(facts({ operation: 'other', operationName: 'payment', call: null })), SITE_CODES.unsupported);
  assert.equal(asked(facts({ operation: 'create-contract', call: null })), SITE_CODES.unsupported);
});

test('what depends on which wallet is open comes back as a plain no, so a site cannot test a guessed address', () => {
  assert.equal(asked(facts(), { ...ASKED, address: OTHER_WALLET }), SITE_CODES.refused);
  // The same request to the wallet it names is taken, so only the answer code could tell the two apart.
  assert.equal(asked(facts(), { wallet: OTHER_WALLET, tokens: TESTNET.tokens, address: OTHER_WALLET }), 'ok');
  // A request that is wrong in itself gets the same answer whichever account it names.
  for (const address of [null, WALLET, OTHER_WALLET]) {
    assert.equal(asked({ readable: false }, { ...ASKED, address }), SITE_CODES.invalid);
    assert.equal(asked(facts({ hasSource: true }), { ...ASKED, address }), SITE_CODES.invalid);
    assert.equal(asked(facts({ operation: 'other', operationName: 'payment', call: null }), { ...ASKED, address }), SITE_CODES.unsupported);
  }
});

test('a payment out of the wallet is not made on a site\'s request', () => {
  assert.equal(asked(facts({ call: transferCall(WALLET, ACCOUNT, 10_000_000n) })), SITE_CODES.refused);
  // A transfer from someone else is not this wallet's payment. It is reviewed as any other call.
  assert.equal(asked(facts({ call: transferCall(OTHER_WALLET, ACCOUNT, 10_000_000n) })), 'ok');
});

test('answers carry the channel, the id and either a result or a code', () => {
  assert.deepEqual(siteResult('r1', { address: WALLET }), { channel: SITE_CHANNEL, type: 'answer', id: 'r1', result: { address: WALLET } });
  assert.deepEqual(siteError('r1', SITE_CODES.refused, 'No.'), { channel: SITE_CHANNEL, type: 'answer', id: 'r1', error: { code: -4, message: 'No.' } });
});
