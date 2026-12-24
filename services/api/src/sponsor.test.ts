import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Address, Keypair, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { createSponsor } from './sponsor.ts';
import type { SponsorConfig } from './sponsor.ts';
import type { Limiter, SponsorPolicy } from './rules.ts';

// These tests stop before the network: everything here is answered from the request alone.
// The server address below can never be reached, so a test that did reach for the network
// would get "sponsor-unavailable" in place of the answer it expects.
const UNREACHABLE = 'https://rpc.invalid';

// Under Node the SDK works with Node's own byte type, so the test values are of that type there.
const raw = (data: Uint8Array): Uint8Array => (typeof Buffer === 'undefined' ? data : Buffer.from(data));
const bytes = (length: number, fill: number): Uint8Array => raw(new Uint8Array(length).fill(fill));
const contract = (fill: number): string => StrKey.encodeContract(bytes(32, fill) as never);
const PAYER = Keypair.fromRawEd25519Seed(bytes(32, 9) as never);
const WALLET = contract(1);
const TOKEN = contract(3);
const OTHER_TOKEN = contract(4);
const POOL = contract(5);
const PERSON = Keypair.fromRawEd25519Seed(bytes(32, 7) as never).publicKey();
const APP = 'https://app.example';
const ELSEWHERE = 'https://elsewhere.example';

const policy: SponsorPolicy = {
  accountCodes: ['ab'.repeat(32)],
  deployer: Keypair.fromRawEd25519Seed(bytes(32, 8) as never).publicKey(),
  verifier: contract(6),
  tokens: [TOKEN],
  classicAssets: false,
  claimTokens: [TOKEN],
  limitPolicies: [],
  swapPools: [POOL],
  maxFeeStroops: 5_000_000n,
};

const open: Limiter = { take: () => true };

function service(changes: Partial<SponsorConfig> = {}) {
  const log: string[] = [];
  const handle = createSponsor({
    secret: PAYER.secret(),
    rpcUrl: UNREACHABLE,
    passphrase: 'Test SDF Network ; September 2015',
    network: 'testnet',
    origins: [APP],
    policy,
    limiter: open,
    log: (line) => log.push(line),
    ...changes,
  });
  return { handle, log };
}

// A browser sets the origin itself and lets no script set it, so the requests here are plain
// objects with the parts the sponsor reads.
function ask(method: string, path: string, options: { origin?: string | null; body?: string; headers?: Record<string, string> } = {}): Request {
  const headers = new Headers(options.headers ?? {});
  if (options.origin !== null) headers.set('origin', options.origin ?? APP);
  return { method, url: `https://sponsor.example${path}`, headers, text: async () => options.body ?? '' } as unknown as Request;
}

const post = (body: unknown, options: { origin?: string | null; headers?: Record<string, string>; path?: string } = {}): Request =>
  ask('POST', options.path ?? '/sponsor', { ...options, body: typeof body === 'string' ? body : JSON.stringify(body) });

async function read(response: Response): Promise<{ status: number; body: any; headers: Headers }> {
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : JSON.parse(text), headers: response.headers };
}

const address = (text: string) => Address.fromString(text).toScVal();
function call(target: string, name: string, args: xdr.ScVal[]): string {
  return xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(target).toScAddress(), functionName: name, args,
  })).toXDR('base64');
}
const transferArgs = [address(WALLET), address(PERSON), nativeToScVal(5n, { type: 'i128' })];

test('the status names the service, the network, the payer and what is paid for', async () => {
  const { handle } = service();
  for (const path of ['/', '/sponsor', '/sponsor/', '/api/sponsor']) {
    const { status, body } = await read(await handle(ask('GET', path)));
    assert.equal(status, 200, path);
    assert.deepEqual(body, {
      service: 'sponsor',
      network: 'testnet',
      payer: PAYER.publicKey(),
      pays: ['create-wallet', 'transfer', 'claim', 'wallet-rule', 'approve', 'swap'],
      maxFeeStroops: '5000000',
      classicAssets: false,
    });
  }
});

test('the status never holds the secret key', async () => {
  const { handle, log } = service();
  const response = await handle(ask('GET', '/'));
  const text = await response.text();
  assert.ok(!text.includes(PAYER.secret()));
  assert.ok(!/S[A-Z2-7]{55}/.test(text));
  assert.deepEqual(log, [], 'a status request is not logged');
});

test('a swap is named as paid for only when a pool is listed', async () => {
  const { handle } = service({ policy: { ...policy, swapPools: [], classicAssets: true, maxFeeStroops: 500_000_000n } });
  const { body } = await read(await handle(ask('GET', '/')));
  assert.deepEqual(body.pays, ['create-wallet', 'transfer', 'claim', 'wallet-rule', 'approve']);
  assert.equal(body.classicAssets, true);
  assert.equal(body.maxFeeStroops, '500000000');
});

test('only a listed origin is told that it may call', async () => {
  const { handle } = service();
  const listed = await handle(ask('GET', '/'));
  assert.equal(listed.headers.get('access-control-allow-origin'), APP);
  assert.equal(listed.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
  assert.equal(listed.headers.get('access-control-allow-headers'), 'content-type');
  for (const origin of [ELSEWHERE, 'http://app.example', 'https://app.example:8443', 'https://app.example.evil.example', 'null', null]) {
    const other = await handle(ask('GET', '/', { origin }));
    assert.equal(other.status, 200);
    assert.equal(other.headers.get('access-control-allow-origin'), null, String(origin));
  }
});

test('every answer is JSON that must not be kept, and says that it depends on the origin', async () => {
  const { handle } = service();
  const answers = [
    await handle(ask('GET', '/')),
    await handle(ask('GET', '/nowhere')),
    await handle(post('not json')),
    await handle(post({}, { origin: ELSEWHERE })),
  ];
  for (const response of answers) {
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('vary'), 'origin');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  }
});

test('the question a browser asks before it calls is answered without a body', async () => {
  const { handle } = service();
  const listed = await handle(ask('OPTIONS', '/sponsor'));
  assert.equal(listed.status, 204);
  assert.equal(await listed.text(), '');
  assert.equal(listed.headers.get('access-control-allow-origin'), APP);
  const other = await handle(ask('OPTIONS', '/sponsor', { origin: ELSEWHERE }));
  assert.equal(other.status, 204);
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('anything but the two routes is not found', async () => {
  const { handle, log } = service();
  for (const [method, path] of [['GET', '/other'], ['GET', '/sponsor/more'], ['POST', '/'], ['POST', '/other'], ['PUT', '/sponsor'], ['DELETE', '/sponsor']]) {
    const { status, body } = await read(await handle(ask(method!, path!, { body: '{}' })));
    assert.equal(status, 404, `${method} ${path}`);
    assert.equal(body.error.code, 'not-found');
  }
  assert.equal(log.length, 6);
});

test('a call from an origin that is not listed is refused before anything is counted or read', async () => {
  let taken = 0;
  let wasRead = false;
  const { handle } = service({ limiter: { take: () => { taken += 1; return true; } } });
  for (const origin of [ELSEWHERE, null]) {
    const request = ask('POST', '/sponsor', { origin, body: '{}' });
    (request as unknown as { text: () => Promise<string> }).text = async () => { wasRead = true; return '{}'; };
    const { status, body } = await read(await handle(request));
    assert.equal(status, 403);
    assert.equal(body.error.code, 'origin-not-allowed');
  }
  assert.equal(taken, 0);
  assert.equal(wasRead, false);
});

test('with no origin listed, nobody may call', async () => {
  const { handle } = service({ origins: [] });
  const { status, body } = await read(await handle(post({})));
  assert.equal(status, 403);
  assert.equal(body.error.code, 'origin-not-allowed');
});

test('a caller over the request limit is told to retry later, and the body is not read', async () => {
  let wasRead = false;
  const { handle } = service({ limiter: { take: () => false } });
  const request = post({});
  (request as unknown as { text: () => Promise<string> }).text = async () => { wasRead = true; return '{}'; };
  const response = await handle(request);
  const { status, body } = await read(response);
  assert.equal(status, 429);
  assert.equal(body.error.code, 'busy');
  assert.equal(response.headers.get('retry-after'), '5');
  assert.equal(wasRead, false);
});

test('the limit counts by the caller the host names, and all callers together when it names none', async () => {
  const seen: string[] = [];
  const limiter: Limiter = { take: (client) => { seen.push(client); return true; } };
  const named = service({ limiter, clientOf: (request) => request.headers.get('x-caller') ?? 'nobody' });
  await named.handle(post({}, { headers: { 'x-caller': 'one' } }));
  await named.handle(post({}));
  const unnamed = service({ limiter });
  await unnamed.handle(post({}, { headers: { 'x-forwarded-for': '203.0.113.9' } }));
  assert.deepEqual(seen, ['one', 'nobody', 'unknown']);
});

test('a limiter that answers later is waited for', async () => {
  const { handle } = service({ limiter: { take: async () => false } });
  assert.equal((await handle(post({}))).status, 429);
  const allowed = service({ limiter: { take: async () => true } });
  assert.equal((await allowed.handle(post('not json'))).status, 400);
});

test('a body that is too large is refused, by its stated size or by its real one', async () => {
  const { handle } = service();
  let wasRead = false;
  const stated = post({}, { headers: { 'content-length': '48001' } });
  (stated as unknown as { text: () => Promise<string> }).text = async () => { wasRead = true; return '{}'; };
  assert.equal((await handle(stated)).status, 413);
  assert.equal(wasRead, false, 'a body that says it is too large is not read');

  const real = await read(await handle(post('x'.repeat(48_001))));
  assert.equal(real.status, 413);
  assert.equal(real.body.error.code, 'bad-request');
  // Exactly at the limit it is read, and then refused for what it is.
  assert.equal((await handle(post('x'.repeat(48_000)))).status, 400);
});

test('a body that is not JSON, or not a call with its approvals, is a bad request', async () => {
  const { handle } = service();
  for (const body of ['', 'not json', '{', 'null', '7', '[]', '{}', '{"func":7,"auth":[]}', '{"func":"AAAA"}', '{"func":"AAAA","auth":"AAAA"}']) {
    const answer = await read(await handle(post(body)));
    assert.equal(answer.status, 400, body);
    assert.equal(answer.body.error.code, 'bad-request', body);
  }
});

test('text that is not transaction data is a bad request', async () => {
  const { handle } = service();
  const answer = await read(await handle(post({ func: 'AAAA', auth: [] })));
  assert.equal(answer.status, 400);
  assert.equal(answer.body.error.code, 'bad-request');
});

test('a call that is not paid for is refused from the request alone', async () => {
  const { handle } = service();
  const refused: Array<[string, { func: string; auth: string[] }, string]> = [
    ['a function that is not on the list', { func: call(TOKEN, 'burn', transferArgs), auth: [] }, 'not-covered'],
    ['a change of a wallet\'s signers', { func: call(WALLET, 'add_signer', []), auth: [] }, 'not-covered'],
    ['a transfer with no approval', { func: call(TOKEN, 'transfer', transferArgs), auth: [] }, 'authorization-not-accepted'],
    ['a transfer of a token that is not listed', { func: call(OTHER_TOKEN, 'transfer', transferArgs), auth: [] }, 'token-not-covered'],
    ['a transfer out of a plain account', { func: call(TOKEN, 'transfer', [address(PERSON), address(WALLET), nativeToScVal(5n, { type: 'i128' })]), auth: [] }, 'not-covered'],
    ['a transfer in another shape', { func: call(TOKEN, 'transfer', transferArgs.slice(0, 2)), auth: [] }, 'not-covered'],
    ['a claim for a plain account', { func: call(TOKEN, 'claim', [address(PERSON)]), auth: [] }, 'not-covered'],
    ['a claim on a token that is not listed', { func: call(OTHER_TOKEN, 'claim', [address(WALLET)]), auth: [] }, 'token-not-covered'],
    ['a swap on a contract that is not a listed pool', { func: call(TOKEN, 'swap', [address(WALLET), address(TOKEN), nativeToScVal(1n, { type: 'i128' }), nativeToScVal(1n, { type: 'i128' })]), auth: [] }, 'not-covered'],
    ['a swap with no approval', { func: call(POOL, 'swap', [address(WALLET), address(TOKEN), nativeToScVal(1n, { type: 'i128' }), nativeToScVal(1n, { type: 'i128' })]), auth: [] }, 'authorization-not-accepted'],
    ['uploading code', { func: xdr.HostFunction.hostFunctionTypeUploadContractWasm(bytes(8, 1) as never).toXDR('base64'), auth: [] }, 'not-covered'],
  ];
  for (const [what, body, code] of refused) {
    const answer = await read(await handle(post(body)));
    assert.equal(answer.status, 403, what);
    assert.equal(answer.body.error.code, code, what);
    assert.equal(typeof answer.body.error.message, 'string');
    assert.equal(answer.body.hash, undefined, what);
  }
});

test('a transfer of a token that is not listed, in the wrong shape, is refused without asking the network', async () => {
  // With classic assets paid for, a well-formed transfer of such a token costs one read of the network.
  // A malformed one must not: it is refused first.
  const { handle } = service({ policy: { ...policy, classicAssets: true } });
  const noApproval = await read(await handle(post({ func: call(OTHER_TOKEN, 'transfer', transferArgs), auth: [] })));
  assert.equal(noApproval.status, 403);
  assert.equal(noApproval.body.error.code, 'authorization-not-accepted');
  const wrongShape = await read(await handle(post({ func: call(OTHER_TOKEN, 'transfer', transferArgs.slice(0, 2)), auth: [] })));
  assert.equal(wrongShape.status, 403);
  assert.equal(wrongShape.body.error.code, 'not-covered');
});

test('a refusal is logged as one line without anything from the request', async () => {
  const { handle, log } = service();
  await handle(post({ func: call(TOKEN, 'burn', transferArgs), auth: [] }));
  await handle(post('not json'));
  await handle(post({}, { origin: ELSEWHERE }));
  assert.deepEqual(log, [
    'POST /sponsor -> 403 not-covered',
    'POST /sponsor -> 400 bad-request',
    'POST /sponsor -> 403 origin-not-allowed',
  ]);
  for (const line of log) {
    for (const value of [WALLET, TOKEN, PERSON, ELSEWHERE, PAYER.secret()]) assert.ok(!line.includes(value), line);
  }
});

test('the sponsor answers under any address that ends with its name', async () => {
  const { handle } = service();
  for (const path of ['/sponsor', '/api/sponsor', '/api/sponsor/', '/v1/anything/sponsor']) {
    const answer = await read(await handle(post({ func: call(TOKEN, 'burn', []), auth: [] }, { path })));
    assert.equal(answer.status, 403, path);
    assert.equal(answer.body.error.code, 'not-covered', path);
  }
});

test('a secret that is not a secret key stops the service from starting', () => {
  assert.throws(() => service({ secret: '' }));
  assert.throws(() => service({ secret: 'not a key' }));
  assert.throws(() => service({ secret: PAYER.publicKey() }));
});
