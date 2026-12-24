import test from 'node:test';
import assert from 'node:assert/strict';
import { REFUSED_MESSAGE, SITE_CHANNEL, SITE_CODES, SITE_READY, checkAsked, readSite, readSiteRequest, siteError, siteResult } from './index.ts';
import { MAX_PASTE_CHARS } from '../intake/index.ts';
import type { PastedFacts } from '../intake/index.ts';
import { TESTNET } from '../network/index.ts';
import { ACCOUNT, OTHER_WALLET, SOME_CONTRACT, WALLET, approveCall, transferCall } from '../testing/fixtures.ts';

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

const refusalOf = (read: ReturnType<typeof readSiteRequest>): { id: string | null; code: number; message: string } => {
  assert.ok(!read.ok);
  return read.ok ? { id: null, code: 0, message: '' } : { id: read.id, code: read.code, message: read.message };
};
const UNKNOWN_METHOD = 'This wallet does not know this method.';

test('each reason a site\'s address is not taken has its own words', () => {
  const why = (origin: unknown): string => { const read = readSite(origin); return read.ok ? 'ok' : read.message; };
  for (const none of ['null', '', undefined, null, 42, ['https://example.org'], { origin: 'https://example.org' }]) assert.match(why(none), /no address of its own/, String(none));
  for (const odd of ['about:blank', 'https://example.org/', 'https://example.org:8443/', 'https://example.org#x', 'https://example.org ', 'https://example.org\n', 'https://example_site.org', 'https://example.org:', 'https://example.org:8a', 'https://example.org:123456', 'https://[::1', 'https://[]', 'https://[example.org]', 'chrome-extension://abcdefgh', '//example.org', 'example.org']) {
    assert.match(why(odd), /cannot be read/, odd);
  }
  for (const plain of ['http://example.org', 'http://example.org:8080', 'http://[2001:db8::1]', 'http://192.168.1.10:3000']) assert.match(why(plain), /not on a secure address/, plain);
});

test('only this computer counts as local: a name that merely looks like it does not', () => {
  for (const local of ['http://localhost', 'https://localhost', 'http://a.b.localhost', 'http://[::1]', 'https://127.0.0.1:65535']) {
    const read = readSite(local);
    assert.ok(read.ok && read.site.local, local);
  }
  for (const far of ['http://localhost.example.org', 'http://evil-localhost', 'http://localhost-demo.org:4180', 'http://127.0.0.2', 'http://127.0.0.1.example.org', 'http://[::2]', 'http://[0:0:0:0:0:0:0:1]', 'http://0.0.0.0:4180']) {
    assert.equal(readSite(far).ok, false, far);
  }
  // On a secure address the same names are sites like any other.
  const site = readSite('https://localhost.example.org');
  assert.ok(site.ok && !site.site.local);
});

test('what is kept of a site: the address as the browser gave it, and the name without the port', () => {
  assert.deepEqual(readSite('https://example.org:8443'), { ok: true, site: { origin: 'https://example.org:8443', host: 'example.org', local: false, encoded: false } });
  assert.deepEqual(readSite('http://demo.localhost:4180'), { ok: true, site: { origin: 'http://demo.localhost:4180', host: 'demo.localhost', local: true, encoded: false } });
  assert.deepEqual(readSite('https://[2001:db8::1]:8443'), { ok: true, site: { origin: 'https://[2001:db8::1]:8443', host: '[2001:db8::1]', local: false, encoded: false } });
});

test('an encoded name is pointed out in any part of the address, and only where a part starts with the mark', () => {
  const encoded = (origin: string): boolean | null => { const read = readSite(origin); return read.ok ? read.site.encoded : null; };
  assert.equal(encoded('https://shop.xn--pple-43d.com'), true);
  assert.equal(encoded('https://example.xn--p1ai'), true);
  assert.equal(encoded('http://xn--pple-43d.localhost:4180'), true);
  assert.equal(encoded('https://axn--b.com'), false);
  assert.equal(encoded('https://a-xn--b.example.org'), false);
  assert.equal(encoded('https://xn-b.example.org'), false);
  // Letters from outside the plain alphabet are not an address a browser reports.
  assert.equal(encoded('https://\u0430pple.com'), null);
});

test('the id of a request is 1 to 64 characters, taken as written', () => {
  for (const id of ['x', ' ', 'x'.repeat(64), '0', 'r 1', 'null']) {
    const read = readSiteRequest(message('getAddress', {}, { id }), CONTEXT);
    assert.deepEqual(read, { ok: true, request: { id, method: 'getAddress' } });
  }
  for (const id of [null, 0, 1, true, ['r1'], { id: 'r1' }, 'x'.repeat(65)]) {
    const refused = refusalOf(readSiteRequest(message('getAddress', {}, { id }), CONTEXT));
    assert.deepEqual([refused.id, refused.code], [null, SITE_CODES.invalid]);
    assert.match(refused.message, /no usable id/);
  }
});

test('the channel and the kind of message have to be exactly these', () => {
  for (const change of [{ channel: `${SITE_CHANNEL} ` }, { channel: SITE_CHANNEL.toUpperCase() }, { channel: SITE_CHANNEL.slice(0, -1) }, { channel: [SITE_CHANNEL] }, { channel: undefined }, { type: 'Request' }, { type: 'ready' }, { type: undefined }]) {
    const refused = refusalOf(readSiteRequest(message('getAddress', {}, change), CONTEXT));
    assert.deepEqual([refused.id, refused.code], [null, SITE_CODES.invalid]);
    assert.match(refused.message, /not a request to the wallet/);
  }
  // What else a message carries is of no interest.
  assert.equal(code(readSiteRequest(message('getNetwork', {}, { origin: 'https://example.org', extra: [1, 2] }), CONTEXT)), 'ok');
});

test('a request without a readable method or with unreadable parameters is invalid, and is answered under its id', () => {
  for (const method of [undefined, null, 5, {}, ['getAddress']]) {
    const refused = refusalOf(readSiteRequest(message(method, {}), CONTEXT));
    assert.deepEqual([refused.id, refused.code], ['r1', SITE_CODES.invalid]);
    assert.match(refused.message, /names no method/);
  }
  // Parameters are read before the method is looked at, also for a method that needs none or is not offered.
  for (const method of ['getAddress', 'getNetwork', 'getOperationsStatus', 'signTransaction', 'somethingElse']) {
    for (const params of [null, 'x', 7, [], [{}], true]) {
      const refused = refusalOf(readSiteRequest(message(method, params), CONTEXT));
      assert.deepEqual([refused.id, refused.code], ['r1', SITE_CODES.invalid], `${method} ${String(params)}`);
      assert.match(refused.message, /parameters cannot be read/);
    }
  }
  assert.equal(code(readSiteRequest(message('getAddress', { anything: 1, operations: 'x' }), CONTEXT)), 'ok');
});

test('a method is known by its exact name, and each signing method says why it is not offered', () => {
  for (const method of ['', 'getaddress', 'GetAddress', 'getAddress ', 'submitOperation', 'submitOperations\n', 'signtransaction', '__proto__', 'hasOwnProperty', 'valueOf']) {
    const refused = refusalOf(readSiteRequest(message(method, {}), CONTEXT));
    assert.deepEqual([refused.id, refused.code, refused.message], ['r1', SITE_CODES.unsupported, UNKNOWN_METHOD], method);
  }
  const reasons = ['signTransaction', 'signAuthEntry', 'signMessage'].map((method) => refusalOf(readSiteRequest(message(method), CONTEXT)).message);
  assert.equal(new Set([...reasons, UNKNOWN_METHOD]).size, 4);
  assert.match(reasons[0] ?? '', /submitOperations/);
  assert.match(reasons[1] ?? '', /submitOperations/);
  assert.match(reasons[2] ?? '', /contract account/);
});

test('a request id for the status question is a text of 1 to 128 characters', () => {
  const status = (requestId: unknown) => readSiteRequest(message('getOperationsStatus', { requestId, more: true }), CONTEXT);
  for (const good of ['x', 'x'.repeat(128), ' ', '0']) assert.deepEqual(status(good), { ok: true, request: { id: 'r1', method: 'getOperationsStatus', requestId: good } });
  for (const bad of ['', 'x'.repeat(129), 7, null, undefined, ['abc'], { requestId: 'abc' }]) {
    const refused = refusalOf(status(bad));
    assert.deepEqual([refused.id, refused.code], ['r1', SITE_CODES.invalid]);
    assert.match(refused.message, /1 to 128 characters/);
  }
});

test('an operation from a site is whole base64 with nothing around it, up to the longest the wallet reads', () => {
  const submit = (operation: unknown) => readSiteRequest(message('submitOperations', { operations: [operation] }), CONTEXT);
  for (const good of ['AAAA', 'AAA=', 'AA==', 'ab+/', 'AAAAAA==', 'A'.repeat(MAX_PASTE_CHARS)]) {
    const read = submit(good);
    assert.ok(read.ok && read.request.method === 'submitOperations' && read.request.operation === good, good.slice(0, 12));
  }
  // Unlike pasted text, nothing is tidied: a space or a line break makes it unreadable.
  for (const bad of ['', 'A===', '====', 'AA=A', '=AAA', 'AAAA====', 'AA-_', 'AAAA AAA', 'AAAA\nAAA', ' AAA', 'AAAA\n', null, undefined, {}, ['AAAA'], 'A'.repeat(MAX_PASTE_CHARS + 1)]) {
    const refused = refusalOf(submit(bad));
    assert.deepEqual([refused.id, refused.code], ['r1', SITE_CODES.invalid], String(bad).slice(0, 12));
    assert.match(refused.message, /not readable data/);
  }
});

test('options of a request: what is not given is not held against it, what is given has to fit', () => {
  const submit = (opts: unknown) => readSiteRequest(message('submitOperations', { operations: [DATA], opts }), CONTEXT);
  const taken = (opts: unknown) => { const read = submit(opts); return read.ok && read.request.method === 'submitOperations' ? [read.request.address, read.request.requestId] : null; };
  assert.deepEqual(taken({}), [null, null]);
  assert.deepEqual(taken(undefined), [null, null]);
  assert.deepEqual(taken({ networkPassphrase: undefined, address: undefined, memo: undefined, preconditions: undefined, requestId: undefined }), [null, null]);
  // Options the wallet does not know are passed over.
  assert.deepEqual(taken({ submit: false, timeoutSeconds: 30, requestId: 'x'.repeat(128) }), [null, 'x'.repeat(128)]);
  // The account is handed on as the site wrote it: whether it is this wallet is decided later, and not said.
  assert.deepEqual(taken({ address: ` ${WALLET.toLowerCase()} ` }), [` ${WALLET.toLowerCase()} `, null]);
  assert.deepEqual(taken({ address: '' }), ['', null]);
  for (const opts of [null, [], 'x', 7, true]) assert.match(refusalOf(submit(opts)).message, /options cannot be read/);
  assert.equal(code(submit({ address: null })), SITE_CODES.invalid);
  assert.equal(code(submit({ address: [WALLET] })), SITE_CODES.invalid);
  assert.equal(code(submit({ requestId: 7 })), SITE_CODES.invalid);
  assert.equal(code(submit({ requestId: null })), SITE_CODES.invalid);
  assert.equal(code(submit({ networkPassphrase: null })), SITE_CODES.unsupported);
  assert.equal(code(submit({ networkPassphrase: `${TESTNET.passphrase} ` })), SITE_CODES.unsupported);
  assert.equal(code(submit({ memo: null })), SITE_CODES.unsupported);
  assert.equal(code(submit({ memo: '' })), SITE_CODES.unsupported);
  assert.equal(code(submit({ preconditions: {} })), SITE_CODES.unsupported);
});

test('a request with several faults is answered for the first one, in a fixed order', () => {
  const said = (params: unknown) => { const refused = refusalOf(readSiteRequest(message('submitOperations', params), CONTEXT)); return [refused.code, refused.message] as const; };
  const bad = { networkPassphrase: 'other', address: 5, memo: 'm', preconditions: 1, requestId: '' };
  const without = (...names: (keyof typeof bad)[]) => Object.fromEntries(Object.entries(bad).filter(([name]) => !names.includes(name as keyof typeof bad)));
  // How many operations comes before whether they can be read, and both before the options.
  assert.deepEqual(said({ operations: ['!!', 7], opts: 'x' }), [SITE_CODES.unsupported, 'This wallet takes one operation at a time.']);
  assert.match(said({ operations: ['!!'], opts: 'x' })[1], /not readable data/);
  assert.match(said({ operations: [DATA], opts: bad })[1], /test network only/);
  assert.match(said({ operations: [DATA], opts: without('networkPassphrase') })[1], /account named in the request/);
  assert.match(said({ operations: [DATA], opts: without('networkPassphrase', 'address') })[1], /memo/);
  assert.match(said({ operations: [DATA], opts: without('networkPassphrase', 'address', 'memo') })[1], /conditions/);
  assert.match(said({ operations: [DATA], opts: without('networkPassphrase', 'address', 'memo', 'preconditions') })[1], /1 to 128 characters/);
});

test('the network a request may name is the one the wallet was told it works on', () => {
  const named = { operations: [DATA], opts: { networkPassphrase: TESTNET.passphrase } };
  assert.equal(code(readSiteRequest(message('submitOperations', named), CONTEXT)), 'ok');
  assert.equal(code(readSiteRequest(message('submitOperations', named), { passphrase: 'Another network' })), SITE_CODES.unsupported);
  // A request that names no network is taken on either.
  assert.equal(code(readSiteRequest(message('submitOperations', { operations: [DATA] }), { passphrase: 'Another network' })), 'ok');
});

test('what a site sent is judged in one order, and the first fault is the one that is said', () => {
  const said = (change: PastedFacts, context = ASKED): string => { const checked = checkAsked(change, context); return checked.ok ? 'ok' : `${checked.code} ${checked.message}`; };
  assert.match(said(facts({ form: 'envelope', hasSource: true, carriedApprovals: 2, operation: 'other' })), /^-3 The data is not one operation/);
  assert.match(said(facts({ form: 'fee-bump', call: null })), /^-3 The data is not one operation/);
  assert.match(said(facts({ hasSource: true, carriedApprovals: 2, operation: 'upload-code', call: null })), /^-3 .*sender of its own/);
  assert.match(said(facts({ carriedApprovals: 1, operation: 'upload-code', call: null })), /^-3 .*approvals attached/);
  // Only a call to a contract is something this kind of account can approve.
  for (const other of [facts({ operation: 'upload-code', call: null }), facts({ operation: 'contract-call', call: null }), facts({ operation: 'create-contract' }), facts({ operation: 'other', operationName: 'changeTrust' })]) {
    assert.match(said(other), /^-5 /);
  }
  // What the paste rules refuse is refused here too, as invalid.
  assert.match(said(facts({ operations: 0 })), /^-3 /);
  assert.match(said(facts({ operations: 2 })), /^-3 /);
  assert.notEqual(said(facts({ operations: 2 })), said(facts({ form: 'call' })));
});

test('what does no harm in a paste does none here: a memo flag, signatures, a missing word about the sender', () => {
  assert.equal(asked(facts({ hasMemo: true, signatures: 2 })), 'ok');
  assert.equal(asked(facts({ hasSource: undefined })), 'ok');
  assert.equal(asked(facts({ operationName: '' })), 'ok');
});

test('the account a site names has to be the open one to the letter, and that is looked at before the payment rule', () => {
  const said = (change: PastedFacts, address: string | null): string => { const checked = checkAsked(change, { ...ASKED, address }); return checked.ok ? 'ok' : `${checked.code} ${checked.message}`; };
  const payment = facts({ call: transferCall(WALLET, ACCOUNT, 10_000_000n) });
  for (const address of ['', ` ${WALLET}`, WALLET.toLowerCase(), ACCOUNT, OTHER_WALLET]) assert.match(said(facts(), address), /^-4 .*another account/, address);
  assert.match(said(payment, OTHER_WALLET), /^-4 .*another account/);
  assert.match(said(payment, WALLET), /^-4 .*with Send/);
  assert.match(said(payment, null), /^-4 .*with Send/);
  // Both are the same code to a site, and the sentence it is sent says neither.
  assert.ok(!/account|payment|Send|rule/i.test(REFUSED_MESSAGE));
});

test('a payment is what the paste rules call one: this wallet pays a listed token, more than nothing', () => {
  const second = TESTNET.tokens[1];
  assert.ok(second);
  assert.equal(asked(facts({ call: transferCall(WALLET, ACCOUNT, 1n, second.contract) })), SITE_CODES.refused);
  assert.equal(asked(facts({ call: transferCall(WALLET, WALLET, 1n) })), SITE_CODES.refused);
  // These are calls like any other, for the review to judge.
  assert.equal(asked(facts({ call: transferCall(WALLET, ACCOUNT, 1n, SOME_CONTRACT) })), 'ok');
  assert.equal(asked(facts({ call: transferCall(WALLET, ACCOUNT, 0n) })), 'ok');
  assert.equal(asked(facts({ call: { ...transferCall(WALLET, ACCOUNT, 1n), fn: 'transfer_from' } })), 'ok');
  // Which wallet is open decides: the same transfer is another wallet's payment.
  const context = { wallet: OTHER_WALLET, tokens: TESTNET.tokens, address: null };
  assert.equal(asked(facts({ call: transferCall(WALLET, ACCOUNT, 1n) }), context), 'ok');
  assert.equal(asked(facts({ call: transferCall(OTHER_WALLET, ACCOUNT, 1n) }), context), SITE_CODES.refused);
});

test('the answer codes are the interface\'s, and an answer holds a result or an error, never both', () => {
  assert.deepEqual(SITE_CODES, { internal: -1, service: -2, invalid: -3, refused: -4, unsupported: -5, unknownRequest: -6 });
  assert.deepEqual(SITE_READY, { channel: SITE_CHANNEL, type: 'ready' });
  for (const value of Object.values(SITE_CODES)) {
    const answer = siteError('r9', value, REFUSED_MESSAGE);
    assert.deepEqual(answer, { channel: SITE_CHANNEL, type: 'answer', id: 'r9', error: { code: value, message: REFUSED_MESSAGE } });
    assert.ok(!('result' in answer));
  }
  const result = { requestId: 'abc', status: 'pending' };
  const answer = siteResult('r9', result);
  assert.ok(!('error' in answer) && 'result' in answer && answer.result === result);
  assert.deepEqual(siteResult('', {}), { channel: SITE_CHANNEL, type: 'answer', id: '', result: {} });
});
