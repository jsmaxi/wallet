import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { configFromSettings, sharedDeployer } from './settings.ts';

// A key made for these tests from fixed bytes. It exists on no network and holds nothing.
// Under Node the SDK works with Node's own byte type, so the test values are of that type there.
const raw = (data: Uint8Array): Uint8Array => (typeof Buffer === 'undefined' ? data : Buffer.from(data));
const SECRET = Keypair.fromRawEd25519Seed(raw(new Uint8Array(32).fill(9)) as never).secret();
const base = { SPONSOR_SECRET: SECRET, ALLOWED_ORIGINS: 'https://app.example' };

test('without a secret key there is no configuration', () => {
  assert.throws(() => configFromSettings({}), /SPONSOR_SECRET is not set/);
  assert.throws(() => configFromSettings({ SPONSOR_SECRET: '' }), /SPONSOR_SECRET is not set/);
  assert.throws(() => configFromSettings({ SPONSOR_SECRET: '   ' }), /SPONSOR_SECRET is not set/);
});

test('the secret key is trimmed and passed on unchanged', () => {
  assert.equal(configFromSettings({ SPONSOR_SECRET: `  ${SECRET}\n` }).secret, SECRET);
});

test('the network is the test network, whatever the settings say', () => {
  const config = configFromSettings({ ...base, NETWORK: 'public', PASSPHRASE: 'Public Global Stellar Network ; September 2015', NETWORK_PASSPHRASE: 'x' });
  assert.equal(config.network, 'testnet');
  assert.equal(config.passphrase, 'Test SDF Network ; September 2015');
});

test('another server can be named, and an empty name means the usual one', () => {
  const usual = configFromSettings(base).rpcUrl;
  assert.match(usual, /^https:\/\/.*testnet/);
  assert.equal(configFromSettings({ ...base, RPC_URL: '' }).rpcUrl, usual);
  assert.equal(configFromSettings({ ...base, RPC_URL: '   ' }).rpcUrl, usual);
  assert.equal(configFromSettings({ ...base, RPC_URL: ' https://rpc.example ' }).rpcUrl, 'https://rpc.example');
});

test('origins come from the setting alone, and without it nothing is allowed', () => {
  assert.deepEqual(configFromSettings({ SPONSOR_SECRET: SECRET }).origins, []);
  assert.deepEqual(configFromSettings(base).origins, ['https://app.example']);
  assert.deepEqual(
    configFromSettings({ ...base, ALLOWED_ORIGINS: ' https://a.example , http://localhost:8081,, ' }).origins,
    ['https://a.example', 'http://localhost:8081'],
  );
});

test('the built-in lists hold well-formed addresses, and the claim token is one of the tokens', () => {
  const { policy } = configFromSettings(base);
  assert.equal(policy.tokens.length, 4);
  for (const token of [...policy.tokens, ...policy.claimTokens, ...policy.limitPolicies, ...policy.swapPools, policy.verifier]) {
    assert.ok(StrKey.isValidContract(token), token);
  }
  assert.equal(new Set(policy.tokens).size, policy.tokens.length, 'no token twice');
  assert.equal(policy.claimTokens.length, 1);
  assert.ok(policy.tokens.includes(policy.claimTokens[0]!));
  assert.equal(policy.limitPolicies.length, 1);
  assert.ok(policy.swapPools.length <= 1);
  // A pool, a policy and the verifier are never tokens.
  for (const other of [...policy.swapPools, ...policy.limitPolicies, policy.verifier]) assert.ok(!policy.tokens.includes(other));
});

test('the approved wallet code is one hash in lower case', () => {
  const { policy } = configFromSettings(base);
  assert.equal(policy.accountCodes.length, 1);
  assert.match(policy.accountCodes[0]!, /^[0-9a-f]{64}$/);
});

test('extra tokens are added after the built-in ones and never become claim tokens', () => {
  const extra = StrKey.encodeContract(raw(new Uint8Array(32).fill(4)) as never);
  const usual = configFromSettings(base).policy;
  const { policy } = configFromSettings({ ...base, EXTRA_TOKENS: ` ${extra} ,` });
  assert.deepEqual(policy.tokens, [...usual.tokens, extra]);
  assert.deepEqual(policy.claimTokens, usual.claimTokens);
  assert.deepEqual(policy.swapPools, usual.swapPools);
});

test('classic assets are paid for unless the setting says off', () => {
  assert.equal(configFromSettings(base).policy.classicAssets, true);
  for (const off of ['off', 'OFF', ' Off ']) assert.equal(configFromSettings({ ...base, CLASSIC_ASSETS: off }).policy.classicAssets, false, off);
  for (const on of ['on', '', 'no', 'false', '0', 'of f']) assert.equal(configFromSettings({ ...base, CLASSIC_ASSETS: on }).policy.classicAssets, true, on);
});

test('the fee limit is half an XLM unless set, and a value that is not a number is an error', () => {
  assert.equal(configFromSettings(base).policy.maxFeeStroops, 5_000_000n);
  assert.equal(configFromSettings({ ...base, MAX_FEE_STROOPS: '' }).policy.maxFeeStroops, 5_000_000n);
  assert.equal(configFromSettings({ ...base, MAX_FEE_STROOPS: '500000000' }).policy.maxFeeStroops, 500_000_000n);
  assert.equal(configFromSettings({ ...base, MAX_FEE_STROOPS: '0' }).policy.maxFeeStroops, 0n);
  for (const bad of ['50 XLM', '-1', '1.5', '1e9']) {
    assert.throws(() => configFromSettings({ ...base, MAX_FEE_STROOPS: bad }), /MAX_FEE_STROOPS/, bad);
  }
});

test('the request limits come from the settings', () => {
  const { limiter } = configFromSettings({ ...base, RATE_PER_CLIENT: '1', RATE_OVERALL: '2', RATE_WINDOW_SECONDS: '3600' });
  assert.equal(limiter.take('a'), true);
  assert.equal(limiter.take('a'), false, 'one request for each caller');
  assert.equal(limiter.take('b'), true);
  assert.equal(limiter.take('c'), false, 'two requests in all');
});

test('without settings the request limits are thirty for each caller', () => {
  const { limiter } = configFromSettings(base);
  for (let i = 0; i < 30; i++) assert.equal(limiter.take('a'), true, `request ${i + 1}`);
  assert.equal(limiter.take('a'), false);
  assert.equal(limiter.take('b'), true);
});

test('a request limit that is not a whole number is an error that names the setting', () => {
  for (const name of ['RATE_PER_CLIENT', 'RATE_OVERALL', 'RATE_WINDOW_SECONDS']) {
    for (const bad of ['many', '-1', '1.5', '1234567']) {
      assert.throws(() => configFromSettings({ ...base, [name]: bad }), new RegExp(`${name} must be a whole number`), `${name}=${bad}`);
    }
  }
});

test('a limiter, a caller name and a log given by the host are used as they are', () => {
  const limiter = { take: () => true };
  const clientOf = () => 'someone';
  const log = () => {};
  // With a limiter given, the settings for the built-in one are not read at all.
  const config = configFromSettings({ ...base, RATE_PER_CLIENT: 'nonsense' }, { limiter, clientOf, log });
  assert.equal(config.limiter, limiter);
  assert.equal(config.clientOf, clientOf);
  assert.equal(config.log, log);
  const plain = configFromSettings(base);
  assert.equal(plain.clientOf, undefined);
  assert.equal(plain.log, undefined);
});

test('the shared deployer is one fixed account address', () => {
  const deployer = sharedDeployer();
  assert.ok(StrKey.isValidEd25519PublicKey(deployer));
  assert.equal(sharedDeployer(), deployer);
  assert.equal(configFromSettings(base).policy.deployer, deployer);
  // It is not the paying account.
  assert.notEqual(deployer, Keypair.fromSecret(SECRET).publicKey());
});
