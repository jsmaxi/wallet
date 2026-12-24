import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTNET } from '../network/index.ts';
import type { TokenInfo } from '../network/index.ts';
import { createBalances } from '../balances/index.ts';
import { createActivity } from '../activity/index.ts';
import type { TokenEvent } from '../activity/index.ts';
import {
  ADDED_TOKENS_MAX, IGNORED_MAX, LIST_ENTRIES_MAX, checkToken, createTokens, readTokenAsk, readTokenList, readTokens, searchTokenList, sponsorPaysToken, tokenOrigin, tokenKind,
} from './index.ts';
import type { ListEntry, TokenCandidate, TokenFacts, TokensSaved } from './index.ts';
import { encodeStrKey } from '../address/strkey.ts';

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

// As many different contract addresses as a test needs. Made up: byte patterns nobody deployed.
const numbered = (n: number): string => {
  const bytes = new Uint8Array(32).fill(0xa5);
  bytes[30] = n >> 8;
  bytes[31] = n & 255;
  return encodeStrKey('contract', bytes);
};
const short = (text: string) => `${text.slice(0, 4)}…${text.slice(-4)}`;
const entriesOf = (assets: unknown[]): { entries: ListEntry[]; leftOut: number } => {
  const read = readTokenList({ assets }, 'testnet');
  assert.ok(read.ok);
  return { entries: read.list.entries, leftOut: read.list.leftOut };
};

test('a list longer than the wallet takes is cut at its end, and the rest is counted', () => {
  const assets = Array.from({ length: LIST_ENTRIES_MAX + 1 }, (_, n) => ({ contract: numbered(n) }));
  const exact = entriesOf(assets.slice(0, LIST_ENTRIES_MAX));
  assert.deepEqual([exact.entries.length, exact.leftOut], [LIST_ENTRIES_MAX, 0]);
  const over = entriesOf(assets);
  assert.deepEqual([over.entries.length, over.leftOut], [LIST_ENTRIES_MAX, 1]);
  assert.equal(over.entries[LIST_ENTRIES_MAX - 1]?.contract, numbered(LIST_ENTRIES_MAX - 1));
  // Entries that are left out for another reason do not use up the room.
  const mixed = entriesOf([...Array.from({ length: 10 }, () => 'nonsense'), ...assets]);
  assert.deepEqual([mixed.entries.length, mixed.leftOut], [LIST_ENTRIES_MAX, 11]);
});

test('list entries at the edges: decimals, the network\'s own token, codes and issuers that are not what they should be', () => {
  const { entries, leftOut } = entriesOf([
    { contract: numbered(1), decimals: 0 },
    { contract: numbered(2), decimals: 18 },
    { contract: numbered(3), decimals: 19 },
    { contract: numbered(4), decimals: -1 },
    { contract: numbered(5), decimals: 1.5 },
    { contract: numbered(6), decimals: '7' },
    { contract: numbered(7), decimals: null, code: null, issuer: null },
    { contract: numbered(8), code: 'native' },                      // the network's own token, which is built in
    { contract: numbered(9), code: 'native', issuer: G1 },          // someone's asset with that code
    { contract: numbered(10), code: 7 },
    { contract: numbered(11), code: '' },
    { contract: numbered(12), code: 'ABCDEFGHIJKL' },               // twelve: the longest code
    { contract: numbered(13), code: 'ABCDEFGHIJKLM' },
    { contract: numbered(14), code: 'ABC', issuer: C1 },            // a contract where an account belongs
    { contract: numbered(15), code: 'ABC', issuer: '' },
    { contract: numbered(16), code: 'ABC', issuer: `${G1.slice(0, 55)}G` },   // a mistyped issuer
    null, [], 7,
  ]);
  assert.deepEqual(entries.map((entry) => [entry.contract, entry.code, entry.issuer, entry.decimals]), [
    [numbered(1), null, null, 0],
    [numbered(2), null, null, 18],
    [numbered(7), null, null, null],
    [numbered(9), 'native', G1, null],
    [numbered(12), 'ABCDEFGHIJKL', null, null],
  ]);
  assert.equal(leftOut, 14);
});

test('a contract address in small letters is the same contract', () => {
  const { entries, leftOut } = entriesOf([
    { contract: C1.toLowerCase(), code: 'abc', issuer: G1.toLowerCase() },
    { contract: C1 },
    { contract: ` ${C2} ` },
  ]);
  // The addresses are kept in their one written form. A code is kept as it was written: codes tell large and small letters apart.
  assert.deepEqual(entries.map((entry) => [entry.contract, entry.code, entry.issuer]), [[C1, 'abc', G1], [C2, null, null]]);
  assert.equal(leftOut, 1);
});

test('the names and the site of a list are kept only in a plain form, and only so long', () => {
  const longest = `${'a.'.repeat(126)}a`;
  const site = (domain: unknown) => entriesOf([{ contract: C1, domain }]).entries[0]?.site;
  assert.equal(site('Sub.Example-Site.ORG'), 'sub.example-site.org');
  assert.equal(longest.length, 253);
  assert.equal(site(longest), longest);
  assert.equal(site(`${longest}a`), null);
  for (const bad of ['localhost', 'exa mple.org', 'https://example.org', 'example.org/win', '-bad.org', 'bad-.org', 'example.org.', '.example.org', 'ex_ample.org', 'exаmple.org', '', 7, null]) {
    assert.equal(site(bad), null, String(bad));
  }
  const name = (text: unknown) => entriesOf([{ contract: C1, name: text }]).entries[0]?.name;
  assert.equal(name('A'.repeat(40)), 'A'.repeat(32));
  assert.equal(name('  many   spaces\n and\ttabs '), 'many spaces and tabs');
  assert.equal(name('Tether\u200bUSD'), 'Tether USD');
  assert.equal(name(`${'A'.repeat(31)} B`), 'A'.repeat(31));
  for (const nothing of ['', '   ', '<<<>>>', '¡¿', 7, null, ['Alpha']]) assert.equal(name(nothing), null, String(nothing));

  const bare = readTokenList({ assets: [] }, 'testnet');
  assert.ok(bare.ok);
  assert.deepEqual([bare.list.name, bare.list.provider, bare.list.description, bare.list.entries, bare.list.leftOut], ['A list without a name', 'not named', null, [], 0]);
  const wordy = readTokenList({ name: 'N'.repeat(31), provider: 'P'.repeat(51), description: 'D'.repeat(151), assets: [] }, 'testnet');
  assert.ok(wordy.ok);
  assert.deepEqual([wordy.list.name.length, wordy.list.provider.length, wordy.list.description?.length], [30, 50, 150]);
  const signs = readTokenList({ name: '***', provider: 7, description: '!!!', assets: [] }, 'testnet');
  assert.ok(signs.ok);
  assert.deepEqual([signs.list.name, signs.list.provider, signs.list.description], ['A list without a name', 'not named', null]);
});

test('a list that names its network must name this one, letter for letter', () => {
  for (const network of ['TESTNET', 'testnet ', 'public', '', null, 7, ['testnet']]) {
    const read = readTokenList({ network, assets: [{ contract: C1 }] }, 'testnet');
    assert.ok(!read.ok && read.problem === 'other-network', String(network));
  }
  assert.ok(readTokenList({ network: 'public', assets: [] }, 'public').ok);
  // What is no list at all is said to be that, whatever network it names.
  const neither = readTokenList({ network: 'public', assets: 'many' }, 'testnet');
  assert.ok(!neither.ok && neither.problem === 'not-a-list');
});

test('search: a code or a name matches anywhere, an address only from its start', () => {
  const { entries } = entriesOf([
    { code: 'ABC', issuer: G1, contract: C1, name: 'Alpha Coin' },
    { code: 'XYZ', issuer: G2, contract: C2, name: 'Other' },
    { contract: C3 },
  ]);
  assert.deepEqual(searchTokenList(entries, 'B').map((entry) => entry.code), ['ABC']);
  assert.deepEqual(searchTokenList(entries, 'COIN').map((entry) => entry.code), ['ABC']);
  assert.deepEqual(searchTokenList(entries, C2.slice(8, 20)), []);
  assert.deepEqual(searchTokenList(entries, G2.slice(8, 20)), []);
  assert.deepEqual(searchTokenList(entries, C3).map((entry) => entry.contract), [C3]);
  assert.deepEqual(searchTokenList(entries, `${C3}A`), []);
  // Only spaces is nothing typed: the list as it is.
  assert.equal(searchTokenList(entries, '  \t '), entries);
  assert.deepEqual(searchTokenList([], 'abc'), []);
});

test('"add by address" forgives spacing and small letters, and nothing else', () => {
  assert.deepEqual(readTokenAsk(`${C1.slice(0, 20)}\n${C1.slice(20, 40)} ${C1.slice(40)}`), { ok: true, ask: { kind: 'contract', contract: C1 } });
  assert.deepEqual(readTokenAsk(C1.toLowerCase()), { ok: true, ask: { kind: 'contract', contract: C1 } });
  assert.deepEqual(readTokenAsk(`usdc : ${G1.toLowerCase()}`), { ok: true, ask: { kind: 'asset', code: 'usdc', issuer: G1 } });
  assert.deepEqual(readTokenAsk(`ABCDEFGHIJKL:${G1}`), { ok: true, ask: { kind: 'asset', code: 'ABCDEFGHIJKL', issuer: G1 } });
  const problems = (text: string) => { const read = readTokenAsk(text); return read.ok ? 'ok' : read.problem; };
  assert.equal(problems(' \n\t '), 'empty');
  assert.equal(problems(`ABCDEFGHIJKLM:${G1}`), 'not-a-token');
  assert.equal(problems(`:${G1}`), 'not-a-token');
  assert.equal(problems(`A-B-${G1}`), 'not-a-token');
  assert.equal(problems(`ABC/${G1}`), 'not-a-token');
  assert.equal(problems(`ABC:${G1.slice(0, 55)}G`), 'not-a-token');
  assert.equal(problems(`${C1.slice(0, 55)}${C1.endsWith('A') ? 'B' : 'A'}`), 'not-a-token');
  assert.equal(problems(C1.slice(0, 55)), 'not-a-token');
  assert.equal(problems('ab'.repeat(32)), 'not-a-token');
  assert.equal(problems(G1.toLowerCase()), 'account');
});

test('a secret key typed into "add by address" is named as one in any spelling, and never repeated', () => {
  const key = `S${'A'.repeat(55)}`;
  for (const typed of [key.toLowerCase(), (key.match(/.{4}/g) as string[]).join(' '), ` ${key}\n`, `S${'a'.repeat(27)}\n${'A'.repeat(28)}`]) {
    const read = readTokenAsk(typed);
    assert.ok(!read.ok && read.problem === 'secret-key', typed.slice(0, 6));
    assert.ok(!/AAAA/i.test(read.message));
  }
  // One sign too few or too many is not that shape.
  for (const typed of [key.slice(0, 55), `${key}A`]) {
    const read = readTokenAsk(typed);
    assert.ok(!read.ok && read.problem === 'not-a-token');
    assert.ok(!/AAAA/i.test(read.message));
  }
  // After a code it is refused as an issuer, and not repeated either.
  const after = readTokenAsk(`USDC:${key}`);
  assert.ok(!after.ok && after.problem === 'not-a-token' && !/AAAA/i.test(after.message));
});

test('room on the list is looked at after the token is known not to be on it, and before the network\'s answer', () => {
  const nineteen = Array.from({ length: ADDED_TOKENS_MAX - 1 }, (_, n) => added(numbered(n), `T${n}`));
  const twenty = [...nineteen, added(numbered(99), 'T99')];
  const problem = (c: TokenCandidate, f: TokenFacts, listed: TokenInfo[]) => { const check = checkToken(c, f, context(listed)); return check.ok ? 'ok' : check.problem; };
  assert.equal(problem(candidate(), custom('NEW'), [...BUILT_IN, ...nineteen]), 'ok');
  assert.equal(problem(candidate(), custom('NEW'), [...BUILT_IN, ...twenty]), 'full');
  assert.equal(problem(candidate({ contract: numbered(3) }), custom('NEW'), [...BUILT_IN, ...twenty]), 'already-listed');
  assert.equal(problem(candidate(), { kind: 'unknown', decimals: null, symbol: null, name: null, assetContract: null }, [...BUILT_IN, ...twenty]), 'full');
  // Built-in tokens take none of the room.
  assert.equal(problem(candidate(), custom('NEW'), [...BUILT_IN, ...BUILT_IN.map((token, n) => ({ ...token, contract: numbered(200 + n) })), ...nineteen]), 'ok');
  const full = checkToken(candidate(), custom('NEW'), context([...BUILT_IN, ...twenty]));
  assert.ok(!full.ok && full.message.includes(String(ADDED_TOKENS_MAX)));
});

test('a built-in asset contract that does not name itself as a code and an issuer is not added', () => {
  const problem = (f: Partial<TokenFacts>, c: Partial<TokenCandidate> = {}) => {
    const check = checkToken(candidate(c), { ...asset('ABC', G1), ...f }, context());
    return check.ok ? 'ok' : check.problem;
  };
  assert.equal(problem({}), 'ok');
  for (const name of ['native', 'ABC', `ABC:${G1.toLowerCase()}`, `ABC:${C1}`, `ABCDEFGHIJKLM:${G1}`, `:${G1}`, `A B:${G1}`, `ABC:${G1} `, `ABC-${G1}`, '', null]) {
    assert.equal(problem({ name }), 'does-not-match', String(name));
  }
  // The name is right, but the address the network derives from it is another one, or none was derived.
  assert.equal(problem({ assetContract: null }), 'does-not-match');
  assert.equal(problem({ assetContract: C1.toLowerCase() }), 'does-not-match');
  // A code in other letters is another asset.
  assert.equal(problem({}, { code: 'abc', issuer: G1 }), 'does-not-match');
  assert.equal(problem({}, { code: 'ABC' }), 'ok');
  assert.equal(problem({}, { issuer: G1 }), 'ok');
  // The refusal says which asset the contract does belong to, with the issuer shortened.
  const other = checkToken(candidate({ code: 'XYZ', issuer: G1 }), asset('ABC', G1), context());
  assert.ok(!other.ok && other.message.includes('ABC') && other.message.includes(short(G1)) && !other.message.includes(G1));
  // The decimals a list gives are compared before anything else is believed.
  const decimals = checkToken(candidate({ decimals: 6 }), asset('ABC', G1), context());
  assert.ok(!decimals.ok && /6 decimals/.test(decimals.message) && /says 7/.test(decimals.message));
});

test('a custom contract at the edges: decimals, a code of twelve, letters of another script, a name of nothing', () => {
  const check = (f: TokenFacts, c: Partial<TokenCandidate> = {}) => checkToken(candidate(c), f, context());
  const problem = (f: TokenFacts, c: Partial<TokenCandidate> = {}) => { const result = check(f, c); return result.ok ? 'ok' : result.problem; };
  assert.equal(problem(custom('OWN', 'Own', 0)), 'ok');
  assert.equal(problem(custom('OWN', 'Own', 18)), 'ok');
  assert.equal(problem(custom('OWN', 'Own', -1)), 'not-a-token');
  assert.equal(problem(custom('OWN', 'Own', 1.5)), 'not-a-token');
  assert.equal(problem({ ...custom('OWN'), decimals: '7' as unknown as number }), 'not-a-token');
  assert.equal(problem(custom('ABCDEFGHIJKL')), 'ok');
  assert.equal(problem(custom('ABCDEFGHIJKLM')), 'symbol-unusable');
  assert.equal(problem(custom('USDС')), 'symbol-unusable');           // the last letter is Cyrillic
  assert.equal(problem(custom('US DC')), 'symbol-unusable');
  assert.equal(problem(custom(' USDT')), 'symbol-unusable');
  assert.equal(problem({ ...custom('OWN'), symbol: null }), 'symbol-unusable');
  // What a list says is held against what the contract says, letter for letter.
  assert.equal(problem(custom('Own'), { code: 'OWN' }), 'does-not-match');
  assert.equal(problem(custom('OWN'), { code: 'OWN', decimals: 7 }), 'ok');
  assert.equal(problem(custom('OWN', 'Own', 6), { code: 'OWN', decimals: 7 }), 'does-not-match');
  // A name that is nothing, or nothing once the signs are gone, is replaced by the code. The list's name is never used.
  for (const name of [null, '', '<<<>>>', '   ']) {
    const result = check({ ...custom('OWN'), name }, { name: 'What The List Calls It' });
    assert.ok(result.ok && result.token.name === 'OWN', String(name));
  }
  const long = check(custom('OWN', 'N'.repeat(40)));
  assert.ok(long.ok && long.token.name === 'N'.repeat(32));
});

test('the caution about a second token with the same code looks at added tokens too, and says where this one comes from', () => {
  const listed = [...BUILT_IN, added(C2, 'Mine', 'contract')];
  const own = checkToken(candidate(), custom('MINE'), context(listed));
  assert.ok(own.ok);
  assert.deepEqual(own.cautions.map((caution) => caution.code), ['same-code', 'custom-contract']);
  assert.equal(own.cautions[0]?.title, 'Another Mine is on your list already.');
  assert.ok(own.cautions[0]?.detail.includes(short(C1)) && /custom contract/.test(own.cautions[0]?.detail ?? ''));
  const issued = checkToken(candidate(), asset('JTEST', G1), context(listed));
  assert.ok(issued.ok);
  assert.deepEqual(issued.cautions.map((caution) => caution.code), ['same-code']);
  assert.ok(issued.cautions[0]?.detail.includes(short(G1)) && !issued.cautions[0]?.detail.includes(G1));
  // A code that only starts the same is another code.
  const longer = checkToken(candidate(), custom('MINE2'), context(listed));
  assert.ok(longer.ok);
  assert.deepEqual(longer.cautions.map((caution) => caution.code), ['custom-contract']);
});

test('a saved list has an end: twenty added tokens, two hundred ignored contracts', () => {
  const many = Array.from({ length: ADDED_TOKENS_MAX + 5 }, (_, n) => ({ contract: numbered(n), symbol: `T${n}`, name: 'x', decimals: 7, issuer: null, kind: 'contract', source: 'typed', at: 1 }));
  const ignored = Array.from({ length: IGNORED_MAX + 5 }, (_, n) => numbered(1000 + n));
  const read = readTokens({ added: many, hidden: [numbered(0), numbered(ADDED_TOKENS_MAX - 1), numbered(ADDED_TOKENS_MAX)], ignored: [numbered(3), ...ignored] }, BUILT_IN);
  assert.deepEqual(read.added.map((token) => token.symbol), Array.from({ length: ADDED_TOKENS_MAX }, (_, n) => `T${n}`));
  // A hidden mark on a token that did not fit is dropped with it, and a listed token is not ignored.
  assert.deepEqual(read.hidden, [numbered(0), numbered(ADDED_TOKENS_MAX - 1)]);
  assert.equal(read.ignored.length, IGNORED_MAX);
  assert.deepEqual([read.ignored[0], read.ignored[IGNORED_MAX - 1]], [numbered(1000), numbered(1000 + IGNORED_MAX - 1)]);
  // Entries that do not pass use up none of the room.
  const spoiled = readTokens({ added: [...Array.from({ length: 30 }, () => 'nonsense'), ...many] }, BUILT_IN);
  assert.equal(spoiled.added.length, ADDED_TOKENS_MAX);
});

test('a saved token brings nothing with it but what the list holds', () => {
  const base = { contract: C1, symbol: 'ABC', name: 'ABC', decimals: 7, issuer: G1, kind: 'asset', source: 'Top 50', at: 9 };
  const one = (patch: object) => readTokens({ added: [{ ...base, ...patch }] }, BUILT_IN).added[0];
  // No price name, no faucet link, and never the network's own mark.
  assert.deepEqual(one({ priceTicker: 'USDC', faucetUrl: 'https://example.test', native: true, extra: 1 }), {
    contract: C1, symbol: 'ABC', name: 'ABC', decimals: 7, native: false, issuer: G1, added: { kind: 'asset', source: 'Top 50', at: 9 },
  });
  assert.equal(one({ contract: C1.toLowerCase(), issuer: G1.toLowerCase() })?.contract, C1);
  assert.equal(one({ contract: C1.toLowerCase(), issuer: G1.toLowerCase() })?.issuer, G1);
  assert.equal(one({ name: 'N'.repeat(40) })?.name, 'N'.repeat(32));
  assert.equal(one({ name: 7 })?.name, 'ABC');
  assert.equal(one({ source: `${'S'.repeat(60)}` })?.added?.source, 'S'.repeat(50));
  assert.equal(one({ source: '<script>' })?.added?.source, 'script');
  assert.equal(one({ at: -5 })?.added?.at, -5);
  assert.equal(one({ at: null })?.added?.at, 0);
  assert.equal(one({ decimals: 0 })?.decimals, 0);
  assert.equal(one({ decimals: 18 })?.decimals, 18);
  for (const bad of [{ decimals: 19 }, { decimals: -1 }, { decimals: '7' }, { symbol: 'ABCDEFGHIJKLM' }, { symbol: '' }, { symbol: 7 }, { kind: 'native' }, { kind: undefined }, { issuer: C2 }, { issuer: 'GNOT' }, { contract: `${C1}A` }, { contract: null }]) {
    assert.equal(one(bad), undefined, JSON.stringify(bad));
  }
  // A contract of someone's own may leave the issuer out altogether.
  const own = readTokens({ added: [{ contract: C2, symbol: 'OWN', name: 'Own', decimals: 7, kind: 'contract', source: 'typed', at: 1 }] }, BUILT_IN).added[0];
  assert.deepEqual([own?.symbol, own?.issuer, own?.added?.kind], ['OWN', undefined, 'contract']);
});

test('the twenty-first token is refused until one is removed, and a refusal changes nothing', () => {
  const tokens = createTokens({ builtIn: BUILT_IN });
  for (let n = 0; n < ADDED_TOKENS_MAX; n++) assert.deepEqual(tokens.add(added(numbered(n), `T${n}`)), { ok: true });
  let told = 0;
  tokens.subscribe(() => { told += 1; });
  const before = tokens.getState();
  const over = tokens.add(added(numbered(500), 'OVER'));
  assert.ok(!over.ok && over.problem === 'full');
  // A token that is on the list is said to be on it, also when the list is full.
  const twice = tokens.add(added(numbered(3), 'T3'));
  assert.ok(!twice.ok && twice.problem === 'already-listed');
  assert.equal(tokens.getState(), before);
  assert.equal(told, 0);
  assert.deepEqual(tokens.remove(numbered(0)), { ok: true });
  assert.deepEqual(tokens.add(added(numbered(500), 'OVER')), { ok: true });
  assert.equal(tokens.getState().added.length, ADDED_TOKENS_MAX);
  assert.equal(tokens.getState().all[tokens.getState().all.length - 1]?.symbol, 'OVER');
  assert.equal(told, 2);
});

test('a token joins the list in the form it would be read back in: no price name, plain words, one written address', () => {
  const kept: TokensSaved[] = [];
  const tokens = createTokens({ builtIn: BUILT_IN, onSave: (saved) => kept.push(saved) });
  const dressed = { ...added(C1.toLowerCase(), 'USDC'), name: 'USD <b>Coin</b>', priceTicker: 'USDC', faucetUrl: 'https://example.test', native: true };
  assert.deepEqual(tokens.add(dressed), { ok: true });
  assert.deepEqual(tokens.getState().added, [{ contract: C1, symbol: 'USDC', name: 'USD b Coin b', decimals: 7, native: false, issuer: G1, added: { kind: 'asset', source: 'typed', at: 5 } }]);
  assert.deepEqual(kept[0]?.added, [{ contract: C1, symbol: 'USDC', name: 'USD b Coin b', decimals: 7, issuer: G1, kind: 'asset', source: 'typed', at: 5 }]);
  // The same contract in its usual spelling is on the list now.
  const again = tokens.add(added(C1, 'USDC'));
  assert.ok(!again.ok && again.problem === 'already-listed');
  // An asset without an issuer, a contract with one, decimals out of range: none of them joins.
  for (const odd of [{ ...added(C2, 'ABC'), issuer: undefined }, { ...added(C2, 'ABC', 'contract'), issuer: G1 }, { ...added(C2, 'ABC'), decimals: 19 }, { ...added(G1, 'ABC') }]) {
    const refused = tokens.add(odd as TokenInfo);
    assert.ok(!refused.ok && refused.problem === 'not-valid');
  }
  assert.equal(tokens.getState().added.length, 1);
});

test('ignored contracts: the latest two hundred are kept, and only a real change is told and kept', () => {
  const kept: TokensSaved[] = [];
  const tokens = createTokens({ builtIn: BUILT_IN, onSave: (saved) => kept.push(saved) });
  tokens.add(added(C1, 'ABC'));
  let told = 0;
  tokens.subscribe(() => { told += 1; });
  const before = kept.length;
  for (const nothing of ['nonsense', '', G1, C1, USDC.contract, `${C2}A`]) tokens.ignore(nothing);
  assert.deepEqual([told, kept.length - before, tokens.getState().ignored], [0, 0, []]);
  tokens.ignore(C2.toLowerCase());
  tokens.ignore(C2);
  tokens.ignore(` ${C2} `);
  assert.deepEqual([told, kept.length - before, tokens.getState().ignored], [1, 1, [C2]]);
  for (let n = 0; n < IGNORED_MAX; n++) tokens.ignore(numbered(n));
  const { ignored } = tokens.getState();
  // The oldest one made room for the newest.
  assert.equal(ignored.length, IGNORED_MAX);
  assert.deepEqual([ignored[0], ignored[IGNORED_MAX - 1], ignored.includes(C2)], [numbered(0), numbered(IGNORED_MAX - 1), false]);
  assert.equal(told, 1 + IGNORED_MAX);
  // Taking a token off the list does not put it among the ignored ones.
  tokens.remove(C1);
  assert.equal(tokens.getState().ignored.includes(C1), false);
});

test('storage that refuses to keep the list does not undo the change, and everyone is still told', () => {
  let tried = 0;
  const tokens = createTokens({ builtIn: BUILT_IN, onSave: () => { tried += 1; throw new Error('The storage is full.'); } });
  let told = 0;
  tokens.subscribe(() => { told += 1; });
  assert.deepEqual(tokens.add(added(C1, 'ABC')), { ok: true });
  assert.deepEqual(tokens.setHidden(C1, true), { ok: true });
  tokens.ignore(C2);
  tokens.setAllHidden(false);
  assert.deepEqual(tokens.remove(C1), { ok: true });
  assert.deepEqual([tried, told], [5, 5]);
  assert.deepEqual([tokens.getState().added, tokens.getState().hidden, tokens.getState().ignored], [[], [], [C2]]);
});

test('hiding what is not there, showing what always shows, and a list with nothing to hide', () => {
  const tokens = createTokens({ builtIn: BUILT_IN });
  let told = 0;
  tokens.subscribe(() => { told += 1; });
  for (const absent of [C1, 'nonsense', '', USDC.contract.toLowerCase()]) {
    const hide = tokens.setHidden(absent, true);
    const show = tokens.setHidden(absent, false);
    assert.ok(!hide.ok && hide.problem === 'not-found' && !show.ok && show.problem === 'not-found', absent);
  }
  // Showing the network's own token is no change, and no refusal either.
  assert.deepEqual(tokens.setHidden((BUILT_IN[0] as TokenInfo).contract, false), { ok: true });
  assert.equal(told, 0);
  assert.deepEqual(tokens.setHidden(USDC.contract, true), { ok: true });
  assert.deepEqual(tokens.setHidden(USDC.contract, true), { ok: true });
  assert.equal(told, 1);

  const alone = createTokens({ builtIn: [BUILT_IN[0] as TokenInfo] });
  let heard = 0;
  alone.subscribe(() => { heard += 1; });
  alone.setAllHidden(true);
  alone.setAllHidden(false);
  assert.deepEqual([heard, alone.getState().hidden, alone.getState().shown.length], [0, [], 1]);
});

test('where a token comes from, and who pays: letters large or small are one code, and nothing is paid on a custom contract', () => {
  const builtInOwn = BUILT_IN[1] as TokenInfo;   // the test token: a contract, no issuer
  const twin = added(C1, builtInOwn.symbol.toLowerCase(), 'contract');
  assert.equal(tokenOrigin(builtInOwn, BUILT_IN), null);
  assert.equal(tokenOrigin(builtInOwn, [...BUILT_IN, twin]), short(builtInOwn.contract));
  assert.equal(tokenOrigin(twin, [twin]), short(C1));
  // The same token twice in a list is not its own twin.
  assert.equal(tokenOrigin(USDC, [USDC, USDC]), null);
  assert.equal(sponsorPaysToken(added(C1, 'OWN', 'contract'), 'approve'), false);
  assert.equal(sponsorPaysToken(BUILT_IN[0] as TokenInfo, 'transfer'), true);
  assert.equal(sponsorPaysToken(builtInOwn, 'approve'), true);
});
