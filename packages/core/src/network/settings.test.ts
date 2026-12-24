import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENDPOINT_MAX, PASSPHRASE_MAX, PUBLIC_NETWORK_PASSPHRASE, checkEndpoint, checkNetworkSettings, checkPassphrase, customParts,
  readNetworkSettings, whatToConfirm, withNetworkSettings,
} from './settings.ts';
import { TESTNET } from './index.ts';

const problem = (text: unknown, options?: { query?: boolean }): string => { const read = checkEndpoint(text, options); return read.ok ? 'ok' : read.problem; };
const url = (text: unknown, options?: { query?: boolean }): string | null => { const read = checkEndpoint(text, options); return read.ok ? read.url : null; };

test('address: an https address is taken, tidied and told apart from this computer', () => {
  assert.deepEqual(checkEndpoint('https://rpc.example.com'), { ok: true, url: 'https://rpc.example.com', host: 'rpc.example.com', local: false });
  assert.equal(url('  HTTPS://RPC.Example.COM/  '), 'https://rpc.example.com');
  assert.equal(url('https://rpc.example.com:8443/soroban/rpc/'), 'https://rpc.example.com:8443/soroban/rpc');
  assert.equal(url('https://rpc.example.com/Path/Kept'), 'https://rpc.example.com/Path/Kept', 'only the site\'s name is lower-cased');
  assert.equal(url('https://rpc.example.com///'), 'https://rpc.example.com');
});

test('address: plain http is for this computer alone', () => {
  for (const local of ['http://localhost:8000/soroban/rpc', 'http://127.0.0.1:8000', 'http://[::1]:8000', 'http://localhost', 'https://localhost:8443']) {
    const read = checkEndpoint(local);
    assert.ok(read.ok, local);
    if (read.ok) assert.equal(read.local, true);
  }
  assert.equal(url('http://LOCALHOST:8000/'), 'http://localhost:8000');
  for (const far of ['http://rpc.example.com', 'http://localhost.example.com', 'http://127.0.0.2:8000', 'http://192.168.1.5:8000']) {
    assert.notEqual(problem(far), 'ok', far);
  }
  assert.equal(problem('http://rpc.example.com'), 'not-https');
});

test('address: what is not a full address is refused, with a reason', () => {
  assert.equal(problem(''), 'empty');
  assert.equal(problem('   '), 'empty');
  assert.equal(problem(undefined), 'empty');
  assert.equal(problem(42), 'empty');
  assert.equal(problem('rpc.example.com'), 'not-an-address', 'the scheme is not guessed');
  assert.equal(problem('ftp://rpc.example.com'), 'not-an-address');
  assert.equal(problem('javascript:alert(1)'), 'not-an-address');
  assert.equal(problem('https://'), 'not-an-address');
  assert.equal(problem('https://example'), 'not-an-address');
  assert.equal(problem('https://exa mple.com'), 'not-an-address');
  assert.equal(problem('https://rpc.example.com/a b'), 'not-an-address');
  assert.equal(problem('https://rpc.example.com/#part'), 'not-an-address');
  assert.equal(problem('https://rpc.exаmple.com'), 'not-an-address', 'a look-alike letter in the name');
  assert.equal(problem('https://1.2.3.4'), 'not-an-address', 'a bare number address');
  assert.equal(problem('https://rpc.example.com:0'), 'not-an-address');
  assert.equal(problem('https://rpc.example.com:70000'), 'not-an-address');
  assert.equal(problem('https://known.example.com@other.example.net/rpc'), 'sign-in');
  assert.equal(problem('https://user:pass@rpc.example.com'), 'sign-in');
});

test('address: the longest one is taken and one character more is not', () => {
  const start = 'https://rpc.example.com/';
  assert.equal(problem(start + 'a'.repeat(ENDPOINT_MAX - start.length)), 'ok');
  assert.equal(problem(start + 'a'.repeat(ENDPOINT_MAX - start.length + 1)), 'too-long');
});

test('address: a part after a question mark stays only where it is allowed', () => {
  assert.equal(url('https://rpc.example.com/v1?key=abc123', { query: true }), 'https://rpc.example.com/v1?key=abc123');
  assert.equal(url('https://rpc.example.com/v1/?key=abc123', { query: true }), 'https://rpc.example.com/v1?key=abc123');
  assert.equal(url('https://rpc.example.com?', { query: true }), 'https://rpc.example.com');
  assert.equal(problem('https://horizon.example.com/?key=abc123'), 'has-query');
  assert.equal(problem('https://horizon.example.com/?key=abc123', {}), 'has-query');
});

test('address: a refusal never repeats what was typed', () => {
  for (const typed of ['https://user:hunter2@rpc.example.com', 'https://rpc.example.com/?key=secret-key-123', 'ftp://private.example.com/x']) {
    const read = checkEndpoint(typed);
    assert.equal(read.ok, false);
    if (!read.ok) assert.ok(!read.message.includes('hunter2') && !read.message.includes('secret-key-123') && !read.message.includes('private.example'));
  }
});

test('passphrase: any plain text names a network, except the main network', () => {
  assert.deepEqual(checkPassphrase('Test SDF Network ; September 2015'), { ok: true, passphrase: 'Test SDF Network ; September 2015' });
  assert.deepEqual(checkPassphrase('  Standalone Network ; February 2017  '), { ok: true, passphrase: 'Standalone Network ; February 2017' });
  const refused = (text: unknown): string => { const read = checkPassphrase(text); return read.ok ? 'ok' : read.problem; };
  assert.equal(refused(''), 'empty');
  assert.equal(refused('   '), 'empty');
  assert.equal(refused(null), 'empty');
  assert.equal(refused('a'.repeat(PASSPHRASE_MAX)), 'ok');
  assert.equal(refused('a'.repeat(PASSPHRASE_MAX + 1)), 'too-long');
  assert.equal(refused('Test\nNetwork'), 'characters');
  assert.equal(refused('Tést Network'), 'characters');
  assert.equal(refused(PUBLIC_NETWORK_PASSPHRASE), 'public-network');
  assert.equal(refused(`  ${PUBLIC_NETWORK_PASSPHRASE}  `), 'public-network');
  const main = checkPassphrase(PUBLIC_NETWORK_PASSPHRASE);
  if (!main.ok) assert.match(main.message, /Mainnet is coming later/);
});

test('the screen\'s three fields: empty means as built in, and so does the built-in value itself', () => {
  const nothing = checkNetworkSettings({ rpcUrl: '', horizonUrl: '  ', passphrase: '' }, TESTNET);
  assert.deepEqual(nothing, { ok: true, settings: {} });
  const same = checkNetworkSettings({ rpcUrl: `${TESTNET.rpcUrl}/`, horizonUrl: TESTNET.horizonUrl.toUpperCase().replace('HTTPS', 'https'), passphrase: ` ${TESTNET.passphrase} ` }, TESTNET);
  assert.deepEqual(same, { ok: true, settings: {} });
  const own = checkNetworkSettings({ rpcUrl: 'https://rpc.example.com/v1?key=1', horizonUrl: '', passphrase: '' }, TESTNET);
  assert.deepEqual(own, { ok: true, settings: { rpcUrl: 'https://rpc.example.com/v1?key=1' } });
  const all = checkNetworkSettings({ rpcUrl: 'http://localhost:8000/rpc', horizonUrl: 'http://localhost:8000', passphrase: 'Standalone Network ; February 2017' }, TESTNET);
  assert.deepEqual(all, { ok: true, settings: { rpcUrl: 'http://localhost:8000/rpc', horizonUrl: 'http://localhost:8000', passphrase: 'Standalone Network ; February 2017' } });
});

test('the screen\'s three fields: the first one that cannot be used is named', () => {
  const field = (typed: { rpcUrl: string; horizonUrl: string; passphrase: string }): string => { const read = checkNetworkSettings(typed, TESTNET); return read.ok ? 'ok' : read.field; };
  assert.equal(field({ rpcUrl: 'rpc.example.com', horizonUrl: 'nope', passphrase: PUBLIC_NETWORK_PASSPHRASE }), 'rpcUrl');
  assert.equal(field({ rpcUrl: '', horizonUrl: 'https://horizon.example.com/?k=1', passphrase: PUBLIC_NETWORK_PASSPHRASE }), 'horizonUrl');
  assert.equal(field({ rpcUrl: 'https://rpc.example.com', horizonUrl: '', passphrase: PUBLIC_NETWORK_PASSPHRASE }), 'passphrase');
});

test('kept settings are read back part by part, and a part that does not pass is left out', () => {
  assert.deepEqual(readNetworkSettings(null), {});
  assert.deepEqual(readNetworkSettings('https://rpc.example.com'), {});
  assert.deepEqual(readNetworkSettings(['https://rpc.example.com']), {});
  assert.deepEqual(readNetworkSettings({}), {});
  assert.deepEqual(
    readNetworkSettings({ rpcUrl: 'https://rpc.example.com/', horizonUrl: 'http://horizon.example.com', passphrase: PUBLIC_NETWORK_PASSPHRASE, more: 1 }),
    { rpcUrl: 'https://rpc.example.com' },
  );
  assert.deepEqual(
    readNetworkSettings({ rpcUrl: 7, horizonUrl: 'https://horizon.example.com', passphrase: 'My Network' }),
    { horizonUrl: 'https://horizon.example.com', passphrase: 'My Network' },
  );
  // What the screen keeps comes back as it was kept.
  const kept = checkNetworkSettings({ rpcUrl: 'https://rpc.example.com/v1?key=1', horizonUrl: 'https://horizon.example.com/', passphrase: 'My Network' }, TESTNET);
  assert.ok(kept.ok);
  if (kept.ok) assert.deepEqual(readNetworkSettings(JSON.parse(JSON.stringify(kept.settings))), kept.settings);
});

test('the network in use: own parts take the place of the built-in ones, and nothing else changes', () => {
  assert.deepEqual(withNetworkSettings(TESTNET, {}), TESTNET);
  const own = withNetworkSettings(TESTNET, { rpcUrl: 'https://rpc.example.com' });
  assert.equal(own.rpcUrl, 'https://rpc.example.com');
  assert.equal(own.horizonUrl, TESTNET.horizonUrl);
  assert.equal(own.passphrase, TESTNET.passphrase);
  assert.equal(own.tokens, TESTNET.tokens);
  assert.equal(own.webauthnVerifier, TESTNET.webauthnVerifier);
  assert.equal(TESTNET.rpcUrl, 'https://soroban-testnet.stellar.org', 'what is built in is not written over');
});

test('which parts are the person\'s own', () => {
  assert.deepEqual(customParts(TESTNET, {}), { rpcUrl: false, horizonUrl: false, passphrase: false, any: false });
  assert.deepEqual(customParts(TESTNET, { rpcUrl: TESTNET.rpcUrl, passphrase: TESTNET.passphrase }), { rpcUrl: false, horizonUrl: false, passphrase: false, any: false });
  assert.deepEqual(customParts(TESTNET, { horizonUrl: 'https://horizon.example.com' }), { rpcUrl: false, horizonUrl: true, passphrase: false, any: true });
});

test('which addresses are asked before settings are kept', () => {
  assert.deepEqual(whatToConfirm(TESTNET, {}), { rpc: false, horizon: false, passphrase: TESTNET.passphrase });
  assert.deepEqual(whatToConfirm(TESTNET, { rpcUrl: 'https://rpc.example.com' }), { rpc: true, horizon: false, passphrase: TESTNET.passphrase });
  assert.deepEqual(whatToConfirm(TESTNET, { horizonUrl: 'https://horizon.example.com' }), { rpc: false, horizon: true, passphrase: TESTNET.passphrase });
  // Another network name: both are asked, also when their addresses are the built-in ones.
  assert.deepEqual(whatToConfirm(TESTNET, { passphrase: 'My Network' }), { rpc: true, horizon: true, passphrase: 'My Network' });
});
