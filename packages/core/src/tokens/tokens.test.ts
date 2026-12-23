import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTNET } from '../network/index.ts';
import type { TokenInfo } from '../network/index.ts';
import { createBalances } from '../balances/index.ts';
import { createActivity } from '../activity/index.ts';
import type { TokenEvent } from '../activity/index.ts';
import {
  ADDED_TOKENS_MAX, checkToken, createTokens, readTokenAsk, readTokenList, readTokens, searchTokenList, sponsorPaysToken, tokenOrigin, tokenKind,
} from './index.ts';
import type { TokenCandidate, TokenFacts, TokensSaved } from './index.ts';

// Addresses in a valid form, borrowed from the network settings. What they are there does not matter here.
const BUILT_IN = TESTNET.tokens;
const USDC = BUILT_IN[2] as TokenInfo;
const C1 = TESTNET.webauthnVerifier;
const C2 = TESTNET.ed25519Verifier;
const C3 = TESTNET.spendingLimitPolicy;
const G1 = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const G2 = USDC.issuer as string;
const WALLET = (TESTNET.priceFeed as { contract: string }).contract;

const candidate = (patch: Partial<TokenCandidate> = {}): TokenCandidate => ({ contract: C1, code: null, issuer: null, decimals: null, name: null, source: 'typed', ...patch });
const asset = (code: string, issuer: string, contract = C1): TokenFacts => ({ kind: 'asset', decimals: 7, symbol: code, name: `${code}:${issuer}`, assetContract: contract });
const custom = (symbol: string, name = 'Some Token', decimals = 7): TokenFacts => ({ kind: 'contract', decimals, symbol, name, assetContract: null });
const context = (listed: TokenInfo[] = BUILT_IN) => ({ listed, now: 1000 });

test('a published list is reduced to what can be used, and the rest is counted', () => {
  const read = readTokenList({
    name: 'Top 50', provider: 'Somebody <script>', description: 'See https://example.org/win now!', network: 'testnet',
    assets: [
      { code: 'ABC', issuer: G1, contract: C1, name: 'Alpha Coin', org: 'unknown', decimals: 7, domain: 'Example.org' },
      { contract: C2, name: C2, org: 'unknown' },
      { code: 'ABC', issuer: G1, contract: C1 },                       // the same contract again
      { code: 'ABC', issuer: G1 },                                     // no contract
      { code: 'visit site.xyz', issuer: G1, contract: C3 },            // not a plain code
      { issuer: G1, contract: C3 },                                    // an issuer without a code
      { code: 'DEF', issuer: 'GNOTANADDRESS', contract: C3 },
      { code: 'DEF', issuer: G1, contract: C3, decimals: 40 },
      { code: 'DEF', issuer: G1, contract: G1 },                       // an account where a contract belongs
      'nonsense',
    ],
  }, 'testnet');
  assert.ok(read.ok);
  assert.equal(read.list.provider, 'Somebody script');
  assert.equal(read.list.description, 'See https example org win now');
  assert.equal(read.list.leftOut, 8);
  assert.deepEqual(read.list.entries, [
    { contract: C1, code: 'ABC', issuer: G1, decimals: 7, name: 'Alpha Coin', site: 'example.org' },
    { contract: C2, code: null, issuer: null, decimals: null, name: C2.slice(0, 32), site: null },
  ]);
});

test('a list for another network, and anything that is not a list, is refused', () => {
  const other = readTokenList({ network: 'public', assets: [] }, 'testnet');
  assert.ok(!other.ok && other.problem === 'other-network');
  for (const bad of [null, 'text', 7, [], {}, { assets: 'many' }]) {
    const read = readTokenList(bad, 'testnet');
    assert.ok(!read.ok && read.problem === 'not-a-list');
  }
  // A list that does not say its network is taken: the form does not require it.
  assert.ok(readTokenList({ assets: [] }, 'testnet').ok);
});

test('a list is searched by code, name, issuer and contract', () => {
  const read = readTokenList({ assets: [{ code: 'ABC', issuer: G1, contract: C1, name: 'Alpha Coin' }, { code: 'XYZ', issuer: G2, contract: C2, name: 'Other' }] }, 'testnet');
  assert.ok(read.ok);
  const { entries } = read.list;
  assert.equal(searchTokenList(entries, '').length, 2);
  assert.deepEqual(searchTokenList(entries, 'abc').map((entry) => entry.code), ['ABC']);
  assert.deepEqual(searchTokenList(entries, ' alpha ').map((entry) => entry.code), ['ABC']);
  assert.deepEqual(searchTokenList(entries, G2.slice(0, 8)).map((entry) => entry.code), ['XYZ']);
  assert.deepEqual(searchTokenList(entries, C2.slice(0, 10).toLowerCase()).map((entry) => entry.code), ['XYZ']);
  assert.equal(searchTokenList(entries, 'nothing').length, 0);
});

test('what is typed into "add by address" is read as a contract or as a code with its issuer', () => {
  assert.deepEqual(readTokenAsk(` ${C1} `), { ok: true, ask: { kind: 'contract', contract: C1 } });
  assert.deepEqual(readTokenAsk(`yXLM:${G1}`), { ok: true, ask: { kind: 'asset', code: 'yXLM', issuer: G1 } });
  assert.deepEqual(readTokenAsk(`USDC-${G2}`), { ok: true, ask: { kind: 'asset', code: 'USDC', issuer: G2 } });
  const problems = (text: string) => { const read = readTokenAsk(text); return read.ok ? 'ok' : read.problem; };
  assert.equal(problems(''), 'empty');
  assert.equal(problems(G1), 'account');
  assert.equal(problems(`USDC:${C1}`), 'not-a-token');
  assert.equal(problems('USDC'), 'not-a-token');
  assert.equal(problems(`S${'A'.repeat(55)}`), 'secret-key');
  const secret = readTokenAsk(`S${'B'.repeat(55)}`);
  assert.ok(!secret.ok && !secret.message.includes('BBBB'));
});

test('a classic asset is added when its contract belongs to the code and issuer it names', () => {
  const check = checkToken(candidate({ code: 'ABC', issuer: G1, decimals: 7, name: 'Alpha Coin', source: 'Top 50' }), asset('ABC', G1), context());
  assert.ok(check.ok);
  assert.deepEqual(check.token, { contract: C1, symbol: 'ABC', name: 'ABC', decimals: 7, native: false, issuer: G1, added: { kind: 'asset', source: 'Top 50', at: 1000 } });
  assert.deepEqual(check.cautions, []);
  // Named by its contract alone: code and issuer come from the network.
  const bare = checkToken(candidate(), asset('ABC', G1), context());
  assert.ok(bare.ok && bare.token.issuer === G1 && bare.token.symbol === 'ABC');
});

test('a second token with a code that is listed gets a caution, and never a price', () => {
  const check = checkToken(candidate({ code: 'USDC', issuer: G1 }), asset('USDC', G1), context());
  assert.ok(check.ok);
  assert.deepEqual(check.cautions.map((caution) => caution.code), ['same-code']);
  assert.match(check.cautions[0]?.detail ?? '', /different issuer/);
  assert.equal(check.token.priceTicker, undefined);
  const twin = checkToken(candidate({ contract: C2 }), custom('usdc', 'USDCoin'), context());
  assert.ok(twin.ok);
  assert.deepEqual(twin.cautions.map((caution) => caution.code), ['same-code', 'custom-contract']);
});

test('what does not match the network is not added', () => {
  const problem = (c: TokenCandidate, f: TokenFacts, listed = BUILT_IN) => { const check = checkToken(c, f, context(listed)); return check.ok ? 'ok' : check.problem; };
  assert.equal(problem(candidate({ contract: USDC.contract }), asset('USDC', G2, USDC.contract)), 'already-listed');
  assert.equal(problem(candidate({ code: 'ABC', issuer: G1 }), { kind: 'missing', decimals: null, symbol: null, name: null, assetContract: null }), 'no-contract-yet');
  assert.equal(problem(candidate(), { kind: 'missing', decimals: null, symbol: null, name: null, assetContract: null }), 'nothing-there');
  assert.equal(problem(candidate(), { kind: 'unknown', decimals: null, symbol: null, name: null, assetContract: null }), 'not-checked');
  assert.equal(problem(candidate(), { kind: 'contract', decimals: null, symbol: null, name: null, assetContract: null }), 'not-a-token');
  // The contract belongs to another asset than its address says.
  assert.equal(problem(candidate(), asset('ABC', G1, C2)), 'does-not-match');
  // The list names another code or issuer than the contract does.
  assert.equal(problem(candidate({ code: 'XYZ', issuer: G1 }), asset('ABC', G1)), 'does-not-match');
  assert.equal(problem(candidate({ code: 'ABC', issuer: G2 }), asset('ABC', G1)), 'does-not-match');
  assert.equal(problem(candidate({ decimals: 6 }), asset('ABC', G1)), 'does-not-match');
  // Named as a classic asset, but the address holds someone's own code.
  assert.equal(problem(candidate({ code: 'ABC', issuer: G1 }), custom('ABC')), 'does-not-match');
  assert.equal(problem(candidate({ code: 'ABC' }), custom('XYZ')), 'does-not-match');
  assert.equal(problem(candidate(), custom('free-money.xyz')), 'symbol-unusable');
  assert.equal(problem(candidate(), custom('')), 'symbol-unusable');
  assert.equal(problem(candidate(), custom('OK', 'Fine', 19)), 'not-a-token');
});

test('a custom contract is added with a caution, and its own name is cut down to plain words', () => {
  const check = checkToken(candidate({ source: 'Top 50' }), custom('SOR18', 'Visit https://evil.example/claim <b>now</b>', 18), context());
  assert.ok(check.ok);
  assert.equal(check.token.name, 'Visit https evil example claim b');
  assert.equal(check.token.issuer, undefined);
  assert.deepEqual(check.token.added, { kind: 'contract', source: 'Top 50', at: 1000 });
  assert.deepEqual(check.cautions.map((caution) => caution.code), ['custom-contract']);
});

const added = (contract: string, symbol: string, kind: 'asset' | 'contract' = 'asset'): TokenInfo => (
  kind === 'asset'
    ? { contract, symbol, name: symbol, decimals: 7, native: false, issuer: G1, added: { kind, source: 'typed', at: 5 } }
    : { contract, symbol, name: symbol, decimals: 7, native: false, added: { kind, source: 'typed', at: 5 } });

test('the list keeps built-in tokens first, and hides, shows and removes', () => {
  const kept: TokensSaved[] = [];
  const tokens = createTokens({ builtIn: BUILT_IN, onSave: (saved) => kept.push(saved) });
  assert.deepEqual(tokens.getState().all, BUILT_IN);
  assert.deepEqual(tokens.add(added(C1, 'ABC')), { ok: true });
  assert.deepEqual(tokens.getState().all.map((token) => token.symbol), ['XLM', 'JTEST', 'USDC', 'EURC', 'ABC']);
  const again = tokens.add(added(C1, 'ABC'));
  assert.ok(!again.ok && again.problem === 'already-listed');
  const builtIn = tokens.add(USDC);
  assert.ok(!builtIn.ok && builtIn.problem === 'already-listed');

  assert.deepEqual(tokens.setHidden(C1, true), { ok: true });
  assert.deepEqual(tokens.setHidden(USDC.contract, true), { ok: true });
  assert.deepEqual(tokens.getState().shown.map((token) => token.symbol), ['XLM', 'JTEST', 'EURC']);
  assert.equal(tokens.getState().all.length, 5);
  const native = tokens.setHidden((BUILT_IN[0] as TokenInfo).contract, true);
  assert.ok(!native.ok && native.problem === 'cannot-hide');
  assert.deepEqual(tokens.setHidden(USDC.contract, false), { ok: true });

  const fixed = tokens.remove(USDC.contract);
  assert.ok(!fixed.ok && fixed.problem === 'not-found');
  assert.deepEqual(tokens.remove(C1), { ok: true });
  assert.deepEqual(tokens.getState().hidden, []);
  assert.deepEqual(tokens.getState().all, BUILT_IN);
  assert.deepEqual(kept[kept.length - 1], { added: [], hidden: [], ignored: [] });
});

test('listeners hear of a change, and the state is the same object until one happens', () => {
  const tokens = createTokens({ builtIn: BUILT_IN });
  let heard = 0;
  const stop = tokens.subscribe(() => { heard += 1; });
  const before = tokens.getState();
  assert.equal(tokens.getState(), before);
  tokens.add(added(C1, 'ABC'));
  assert.notEqual(tokens.getState(), before);
  tokens.setHidden(C1, false);                 // already shown: nothing changes
  assert.equal(heard, 1);
  stop();
  tokens.remove(C1);
  assert.equal(heard, 1);
});

test('a token in a form the list could not read back is not added, and the list has an end', () => {
  const tokens = createTokens({ builtIn: BUILT_IN });
  const odd = tokens.add({ ...added(C1, 'ABC'), symbol: 'not a code' });
  assert.ok(!odd.ok && odd.problem === 'not-valid');
  const plain = tokens.add({ contract: C1, symbol: 'ABC', name: 'ABC', decimals: 7, native: false });
  assert.ok(!plain.ok && plain.problem === 'not-valid');
  const many = Array.from({ length: ADDED_TOKENS_MAX }, (_, i) => ({ contract: C1, symbol: `T${i}`, name: 'x', decimals: 7, issuer: null, kind: 'contract', source: 'typed', at: 1 }));
  // The same contract twenty times is one token: the cap is tested through `checkToken`.
  assert.equal(readTokens({ added: many }, BUILT_IN).added.length, 1);
  const full = Array.from({ length: ADDED_TOKENS_MAX }, (_, i) => added(C1, `T${i}`));
  const check = checkToken(candidate({ contract: C2 }), custom('NEW'), context([...BUILT_IN, ...full]));
  assert.ok(!check.ok && check.problem === 'full');
});

test('a saved list is read back with every part checked', () => {
  const read = readTokens({
    added: [
      { contract: C1, symbol: 'ABC', name: 'ABC <i>', decimals: 7, issuer: G1, kind: 'asset', source: 'Top 50', at: 9 },
      { contract: C1, symbol: 'ABC', name: 'ABC', decimals: 7, issuer: G1, kind: 'asset', source: 'Top 50', at: 9 },   // twice
      { contract: USDC.contract, symbol: 'USDC', name: 'USDC', decimals: 7, issuer: G2, kind: 'asset', source: 'x', at: 9 },   // built in
      { contract: C2, symbol: 'DEF', name: 'DEF', decimals: 7, issuer: null, kind: 'asset', source: 'x', at: 9 },   // an asset without an issuer
      { contract: C2, symbol: 'DEF', name: 'DEF', decimals: 7, issuer: G1, kind: 'contract', source: 'x', at: 9 },  // a contract with one
      { contract: C2, symbol: 'DEF', name: '', decimals: 18, issuer: null, kind: 'contract', source: '', at: 'then' },
      { contract: G1, symbol: 'GGG', name: 'G', decimals: 7, issuer: null, kind: 'contract', source: 'x', at: 9 },
      { contract: C3, symbol: 'a b', name: 'x', decimals: 7, issuer: null, kind: 'contract', source: 'x', at: 9 },
      'nonsense',
    ],
    hidden: [C1, USDC.contract, (BUILT_IN[0] as TokenInfo).contract, C3, 7, C1],
    ignored: [C3, C1, 'nonsense', C3],
  }, BUILT_IN);
  assert.deepEqual(read.added, [
    { contract: C1, symbol: 'ABC', name: 'ABC i', decimals: 7, native: false, issuer: G1, added: { kind: 'asset', source: 'Top 50', at: 9 } },
    { contract: C2, symbol: 'DEF', name: 'DEF', decimals: 18, native: false, added: { kind: 'contract', source: 'typed', at: 0 } },
  ]);
  assert.deepEqual(read.hidden, [C1, USDC.contract]);
  assert.deepEqual(read.ignored, [C3]);
  for (const bad of [null, 'x', 7, [], { added: 'many' }]) assert.deepEqual(readTokens(bad, BUILT_IN), { added: [], hidden: [], ignored: [] });
});

test('what is saved is read back as the same list', () => {
  let kept: TokensSaved | null = null;
  const first = createTokens({ builtIn: BUILT_IN, onSave: (saved) => { kept = saved; } });
  first.add(added(C1, 'ABC'));
  first.add(added(C2, 'DEF', 'contract'));
  first.setHidden(C2, true);
  first.ignore(C3);
  first.ignore(C1);            // listed: nothing to ignore
  first.ignore('nonsense');
  const second = createTokens({ builtIn: BUILT_IN, saved: JSON.parse(JSON.stringify(kept)) });
  assert.deepEqual(second.getState(), first.getState());
  assert.deepEqual(second.getState().ignored, [C3]);
  // Adding a contract that was ignored takes it off that list.
  second.add(added(C3, 'GHI'));
  assert.deepEqual(second.getState().ignored, []);
});

test('all tokens are hidden or shown at once, except the network\'s own, and it is kept once', () => {
  const kept: TokensSaved[] = [];
  let told = 0;
  const tokens = createTokens({ builtIn: BUILT_IN, onSave: (saved) => kept.push(saved) });
  tokens.add(added(C1, 'ABC'));
  tokens.subscribe(() => { told += 1; });
  const before = kept.length;
  tokens.setAllHidden(true);
  assert.deepEqual(tokens.getState().shown.map((token) => token.symbol), ['XLM']);
  assert.equal(tokens.getState().hidden.length, 4);
  assert.equal(kept.length, before + 1);
  assert.equal(told, 1);
  // Nothing left to hide: nothing is told or kept again.
  tokens.setAllHidden(true);
  assert.equal(told, 1);
  tokens.setHidden(USDC.contract, false);
  tokens.setAllHidden(false);
  assert.deepEqual(tokens.getState().hidden, []);
  assert.equal(tokens.getState().shown.length, 5);
  tokens.setAllHidden(false);
  assert.equal(told, 3);
});

test('a token says what it is on the network', () => {
  assert.equal(tokenKind(BUILT_IN[0] as TokenInfo), 'native');
  assert.equal(tokenKind(BUILT_IN[1] as TokenInfo), 'contract');
  assert.equal(tokenKind(USDC), 'asset');
  assert.equal(tokenKind(added(C1, 'ABC')), 'asset');
  assert.equal(tokenKind(added(C2, 'OWN', 'contract')), 'contract');
});

test('tokens with the same code are told apart by where they come from', () => {
  const twin = added(C1, 'USDC');
  const own = added(C2, 'OWN', 'contract');
  const list = [...BUILT_IN, twin, own];
  assert.equal(tokenOrigin(twin, list), `${G1.slice(0, 4)}…${G1.slice(-4)}`);
  assert.equal(tokenOrigin(own, list), `${C2.slice(0, 4)}…${C2.slice(-4)}`);
  assert.equal(tokenOrigin(USDC, list), `${G2.slice(0, 4)}…${G2.slice(-4)}`);
  assert.equal(tokenOrigin(USDC, BUILT_IN), null);
  assert.equal(tokenOrigin(BUILT_IN[0] as TokenInfo, list), null);
  assert.equal(tokenOrigin(BUILT_IN[3] as TokenInfo, list), null);
});

test('the sponsor pays for built-in tokens, for sending an added asset, and for nothing on a custom contract', () => {
  assert.equal(sponsorPaysToken(USDC, 'transfer'), true);
  assert.equal(sponsorPaysToken(USDC, 'approve'), true);
  assert.equal(sponsorPaysToken(added(C1, 'ABC'), 'transfer'), true);
  assert.equal(sponsorPaysToken(added(C1, 'ABC'), 'approve'), false);
  assert.equal(sponsorPaysToken(added(C1, 'ABC', 'contract'), 'transfer'), false);
});

test('balances: an added token that cannot be read is marked, and the others still show', async () => {
  const broken = added(C1, 'ABC', 'contract');
  const fine = added(C2, 'DEF');
  let running = 0;
  let most = 0;
  const balances = createBalances({
    owner: WALLET, tokens: [...BUILT_IN, broken, fine], parallel: 2,
    faucet: { fund: async () => {} },
    ledger: {
      balance: async (token) => {
        running += 1;
        most = Math.max(most, running);
        await new Promise<void>((resolve) => { setTimeout(resolve, 1); });
        running -= 1;
        if (token.contract === C1) throw new Error('HostError: Error(Storage, MissingValue)');
        return token.contract === C2 ? 5n : 70n;
      },
    },
  });
  await balances.refresh();
  const state = balances.getState();
  assert.equal(state.status, 'ready');
  assert.equal(state.error, null);
  assert.deepEqual(state.items.map((item) => [item.token.symbol, item.units]), [['XLM', 70n], ['JTEST', 70n], ['USDC', 70n], ['EURC', 70n], ['DEF', 5n]]);
  assert.deepEqual(state.unread, [C1]);
  assert.equal(most, 2);
});

test('balances: a built-in token that cannot be read still fails the whole read', async () => {
  const balances = createBalances({
    owner: WALLET, tokens: [...BUILT_IN, added(C1, 'ABC')],
    faucet: { fund: async () => {} },
    ledger: { balance: async (token) => { if (token.symbol === 'USDC') throw new Error('The network is not reachable.'); return 1n; } },
  });
  await balances.refresh();
  assert.equal(balances.getState().status, 'loading');
  assert.notEqual(balances.getState().error, null);
  assert.deepEqual(balances.getState().items, []);
});

const HASH = 'ab'.repeat(32);
const event = (id: string, ledger: number, contract: string, topics: (string | null)[], amount: bigint | null = 5n): TokenEvent => ({ id, ledger, closedAt: null, hash: HASH, contract, topics, amount });

test('activity: contracts that are not listed and sent something are counted, never shown as money', async () => {
  const events = [
    event('1', 110, C1, ['transfer', G1, WALLET]),
    event('2', 120, C1, ['mint', WALLET]),
    event('3', 130, C2, ['transfer', G1, WALLET], null),          // any event that names the wallet as receiver counts
    event('4', 140, C3, ['transfer', WALLET, G1]),                // out of the wallet: says nothing arrived
    event('5', 150, USDC.contract, ['transfer', G1, WALLET]),     // listed: an activity line as before
    event('6', 160, 'not-an-address', ['transfer', G1, WALLET]),
  ];
  let kept: unknown = null;
  const options = {
    wallet: WALLET, tokens: BUILT_IN, span: 1000,
    port: { range: async () => ({ oldest: 100, latest: 200 }), events: async (_w: string, _t: TokenInfo[], from: number, to: number) => events.filter((e) => e.ledger >= from && e.ledger < to) },
  };
  const first = createActivity({ ...options, onSave: (saved) => { kept = saved; } });
  await first.read();
  assert.deepEqual(first.getState().items.map((item) => item.id), ['5']);
  assert.deepEqual(first.getState().unlisted, [{ contract: C2, events: 1, ledger: 130 }, { contract: C1, events: 2, ledger: 120 }]);

  // A later visit starts from what was kept, and a token that has joined the list since is no stranger.
  const later = createActivity({ ...options, tokens: [...BUILT_IN, added(C2, 'DEF')], saved: JSON.parse(JSON.stringify(kept)) });
  assert.deepEqual(later.getState().unlisted, [{ contract: C1, events: 2, ledger: 120 }]);
  // What was kept is checked like anything from storage.
  const spoiled = { from: 100, to: 201, items: [], unlisted: [{ contract: 'x', events: 1, ledger: 120 }, { contract: C1, events: 0, ledger: 120 }, { contract: C1, events: 1, ledger: 999 }, 'nonsense'] };
  assert.deepEqual(createActivity({ ...options, saved: spoiled }).getState().unlisted, []);
});
