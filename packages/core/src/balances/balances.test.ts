import test from 'node:test';
import assert from 'node:assert/strict';
import { createBalances } from './index.ts';
import { TESTNET, nativeToken } from '../network/index.ts';
import type { TokenInfo } from '../network/index.ts';
import type { FaucetPort, LedgerPort } from '../ledger/index.ts';
import { encodeStrKey } from '../address/strkey.ts';

const OWNER = 'CA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUWDA'; // SEP-23 example address
const XLM = nativeToken(TESTNET);
const OTHER: TokenInfo = { contract: TESTNET.webauthnVerifier, symbol: 'TST', name: 'Test token', decimals: 2, native: false };
const noSleep = async () => {};

function setup(options: { balance?: LedgerPort['balance']; fund?: FaucetPort['fund']; tokens?: TokenInfo[] } = {}) {
  const held = new Map<string, bigint>();
  const calls = { balance: 0, fund: [] as string[], fundTokens: [] as string[] };
  let clock = 1000;
  const ledger: LedgerPort = {
    balance: async (token, owner) => {
      calls.balance++;
      if (options.balance) return options.balance(token, owner);
      return held.get(token.contract) ?? 0n;
    },
  };
  const faucet: FaucetPort = {
    fund: async (address, token) => {
      calls.fund.push(address);
      calls.fundTokens.push(token.symbol);
      if (options.fund) return options.fund(address, token);
      held.set(token.contract, (held.get(token.contract) ?? 0n) + 10_000_000_000n);
    },
  };
  const balances = createBalances({
    ledger, faucet, tokens: options.tokens ?? [XLM], owner: OWNER,
    now: () => clock++, sleep: noSleep, confirmAttempts: 3,
  });
  return { balances, calls, held };
}

test('starts loading with nothing to show', () => {
  const { balances } = setup();
  const state = balances.getState();
  assert.equal(state.status, 'loading');
  assert.deepEqual(state.items, []);
  assert.equal(state.updatedAt, null);
});

test('a new wallet reads as zero, which is a real answer and not "loading"', async () => {
  const { balances } = setup();
  await balances.refresh();
  const state = balances.getState();
  assert.equal(state.status, 'ready');
  assert.deepEqual(state.items, [{ token: XLM, units: 0n }]);
  assert.equal(state.updatedAt, 1000);
  assert.equal(state.error, null);
});

test('every token is read, in the configured order', async () => {
  const { balances, held } = setup({ tokens: [XLM, OTHER] });
  held.set(XLM.contract, 5n);
  held.set(OTHER.contract, 7n);
  await balances.refresh();
  assert.deepEqual(balances.getState().items.map((i) => [i.token.symbol, i.units]), [['XLM', 5n], ['TST', 7n]]);
});

test('refreshes that overlap share one read', async () => {
  const { balances, calls } = setup();
  await Promise.all([balances.refresh(), balances.refresh(), balances.refresh()]);
  assert.equal(calls.balance, 1);
  await balances.refresh();
  assert.equal(calls.balance, 2);
});

test('a failed refresh keeps the last known balance and says so', async () => {
  let fail = false;
  const { balances } = setup({ balance: async () => { if (fail) throw new TypeError('Failed to fetch'); return 42n; } });
  await balances.refresh();
  const firstTime = balances.getState().updatedAt;
  fail = true;
  await balances.refresh();
  const state = balances.getState();
  assert.equal(state.status, 'ready');
  assert.equal(state.items[0]?.units, 42n);
  assert.equal(state.updatedAt, firstTime);
  assert.equal(state.error?.kind, 'network');
  assert.equal(state.refreshing, false);
  fail = false;
  await balances.refresh();
  assert.equal(balances.getState().error, null);
});

test('a failed first read stays "loading" with an explanation', async () => {
  const { balances } = setup({ balance: async () => { throw new TypeError('Failed to fetch'); } });
  await balances.refresh();
  assert.equal(balances.getState().status, 'loading');
  assert.equal(balances.getState().error?.kind, 'network');
});

test('a balance that is not a non-negative whole number is refused', async () => {
  for (const bad of [-1n, 5 as unknown as bigint, '5' as unknown as bigint]) {
    const { balances } = setup({ balance: async () => bad });
    await balances.refresh();
    assert.equal(balances.getState().status, 'loading', String(bad));
    assert.ok(balances.getState().error);
  }
});

test('test funds: asks the faucet for this wallet and reports what actually arrived', async () => {
  const { balances, calls } = setup();
  const seen: string[] = [];
  balances.subscribe(() => { const f = balances.getState().funding; if (seen[seen.length - 1] !== f) seen.push(f); });
  await balances.getTestFunds(XLM);
  assert.deepEqual(calls.fund, [OWNER]);
  assert.deepEqual(calls.fundTokens, ['XLM']);
  assert.deepEqual(seen, ['requesting', 'confirming', 'idle']);
  const state = balances.getState();
  assert.equal(state.items[0]?.units, 10_000_000_000n);
  assert.deepEqual(state.arrived, { symbol: 'XLM', decimals: 7, units: 10_000_000_000n });
  assert.equal(state.fundingError, null);
});

test('test funds of another token: that token is asked for, and only its increase is reported', async () => {
  const { balances, calls, held } = setup({ tokens: [XLM, OTHER] });
  held.set(XLM.contract, 500n);
  const during: (string | null)[] = [];
  balances.subscribe(() => { const t = balances.getState().fundingToken; if (during[during.length - 1] !== t) during.push(t); });
  await balances.getTestFunds(OTHER);
  assert.deepEqual(calls.fundTokens, ['TST']);
  assert.deepEqual(during, [OTHER.contract, null]);
  const state = balances.getState();
  assert.deepEqual(state.items.map((i) => [i.token.symbol, i.units]), [['XLM', 500n], ['TST', 10_000_000_000n]]);
  assert.deepEqual(state.arrived, { symbol: 'TST', decimals: 2, units: 10_000_000_000n });
  assert.equal(state.fundingError, null);
});

test('funds that arrive in a different token than the one asked for are not reported as arrived', async () => {
  const { balances, held } = setup({
    tokens: [XLM, OTHER],
    fund: async () => { held.set(XLM.contract, 77n); },
  });
  await balances.getTestFunds(OTHER);
  const state = balances.getState();
  assert.equal(state.arrived, null);
  assert.equal(state.fundingError?.kind, 'faucet');
  assert.equal(state.fundingToken, null);
});

test('a token that is not on the wallet\'s list is not asked for', async () => {
  const { balances, calls } = setup();
  await balances.getTestFunds(OTHER);
  assert.equal(calls.fund.length, 0);
  assert.equal(balances.getState().funding, 'idle');
});

test('test funds on top of an existing balance report only the increase', async () => {
  const { balances, held } = setup();
  held.set(XLM.contract, 25n);
  await balances.refresh();
  await balances.getTestFunds(XLM);
  assert.equal(balances.getState().items[0]?.units, 10_000_000_025n);
  assert.equal(balances.getState().arrived?.units, 10_000_000_000n);
});

test('funds that show up a little late are waited for', async () => {
  let reads = 0;
  let funded = false;
  const { balances } = setup({
    balance: async () => { reads++; return funded && reads >= 4 ? 100n : 0n; },
    fund: async () => { funded = true; },
  });
  await balances.getTestFunds(XLM);
  assert.equal(balances.getState().arrived?.units, 100n);
  assert.equal(reads, 4); // one before, three after
});

test('a faucet that fails leaves the balance alone and can be retried', async () => {
  let fail = true;
  const { balances, calls } = setup({ fund: async () => { if (fail) throw new Error('The test faucet answered 429.'); } });
  await balances.getTestFunds(XLM);
  let state = balances.getState();
  assert.equal(state.funding, 'idle');
  assert.equal(state.fundingError?.kind, 'faucet');
  assert.equal(state.fundingError?.safeToRetry, true);
  assert.equal(state.fundingToken, null);
  assert.equal(state.arrived, null);
  fail = false;
  await balances.getTestFunds(XLM);
  state = balances.getState();
  assert.equal(calls.fund.length, 2);
  // This fake faucet adds nothing, so nothing may be claimed to have arrived.
  assert.equal(state.arrived, null);
  assert.equal(state.fundingError?.kind, 'faucet');
});

test('one faucet request at a time', async () => {
  const { balances, calls } = setup();
  await Promise.all([balances.getTestFunds(XLM), balances.getTestFunds(XLM), balances.getTestFunds(XLM)]);
  assert.equal(calls.fund.length, 1);
});

test('messages can be cleared without touching the balance', async () => {
  const { balances } = setup();
  await balances.getTestFunds(XLM);
  assert.ok(balances.getState().arrived);
  balances.clearMessages();
  assert.equal(balances.getState().arrived, null);
  assert.equal(balances.getState().items[0]?.units, 10_000_000_000n);
});

test('after dispose nothing changes and nobody is told', async () => {
  let release!: (value: bigint) => void;
  const { balances, calls } = setup({ balance: () => new Promise<bigint>((resolve) => { release = resolve; }) });
  let notified = 0;
  balances.subscribe(() => { notified++; });
  const reading = balances.refresh();
  const before = notified;
  balances.dispose();
  release(999n);
  await reading;
  assert.equal(notified, before);
  assert.equal(balances.getState().status, 'loading');
  await balances.refresh();
  await balances.getTestFunds(XLM);
  assert.equal(calls.fund.length, 0);
});

// A token the person added to their own list. Its contract is made up.
const ADDED: TokenInfo = {
  contract: encodeStrKey('contract', new Uint8Array(32).fill(0x61)), symbol: 'ADD', name: 'Added token', decimals: 7, native: false,
  added: { kind: 'contract', source: 'address', at: 1 },
};
const numbered = (n: number): TokenInfo => ({ contract: encodeStrKey('contract', new Uint8Array(32).fill(0x70 + n)), symbol: `T${n}`, name: `Token ${n}`, decimals: 7, native: false });

test('an added token that answers with something that is no balance is marked as not read', async () => {
  for (const bad of [-1n, 5, '5', null, undefined, Number.NaN]) {
    const { balances } = setup({ tokens: [XLM, ADDED], balance: async (token) => (token === ADDED ? bad as unknown as bigint : 3n) });
    await balances.refresh();
    const state = balances.getState();
    assert.deepEqual(state.items.map((item) => item.token.symbol), ['XLM'], String(bad));
    assert.deepEqual([state.unread, state.status, state.error], [[ADDED.contract], 'ready', null], String(bad));
  }
});

test('a built-in token with an answer that is no balance says what was wrong', async () => {
  for (const bad of [null, undefined, Number.NaN, 1.5]) {
    const { balances } = setup({ balance: async () => bad as unknown as bigint });
    await balances.refresh();
    const state = balances.getState();
    assert.equal(state.status, 'loading', String(bad));
    assert.match(state.error?.detail ?? '', /balance that is not valid/);
    assert.deepEqual([state.items, state.updatedAt], [[], null]);
  }
});

test('a token that could not be read comes back in its place once it answers', async () => {
  let answers = false;
  const { balances } = setup({
    tokens: [XLM, ADDED, OTHER],
    balance: async (token) => { if (token === ADDED && !answers) throw new Error('no answer'); return 4n; },
  });
  await balances.refresh();
  assert.deepEqual(balances.getState().unread, [ADDED.contract]);
  answers = true;
  await balances.refresh();
  const state = balances.getState();
  assert.deepEqual(state.items.map((item) => item.token.symbol), ['XLM', 'ADD', 'TST']);
  assert.deepEqual([state.unread, state.updatedAt], [[], 1001]);
});

test('a read that fails leaves the marks of unread tokens as the last good read set them', async () => {
  let added = false;
  let down = false;
  const { balances } = setup({
    tokens: [ADDED, XLM],
    balance: async (token) => {
      if (token === ADDED && !added) throw new Error('no answer');
      if (token === XLM && down) throw new TypeError('Failed to fetch');
      return 9n;
    },
  });
  await balances.refresh();
  const before = balances.getState();
  assert.deepEqual([before.items.map((item) => item.token.symbol), before.unread], [['XLM'], [ADDED.contract]]);
  // The added token would answer now, but a built-in one does not: nothing of this read is shown.
  added = true;
  down = true;
  await balances.refresh();
  const after = balances.getState();
  assert.equal(after.error?.kind, 'network');
  assert.deepEqual([after.items, after.unread, after.updatedAt, after.status], [before.items, [ADDED.contract], before.updatedAt, 'ready']);
});

test('tokens are read a few at a time, and the list keeps its order whatever answers first', async () => {
  const tokens = [0, 1, 2, 3, 4, 5].map(numbered);
  const busiest = async (parallel: number | undefined) => {
    let active = 0;
    let most = 0;
    const ledger: LedgerPort = {
      balance: async (token) => {
        active += 1;
        most = Math.max(most, active);
        // The earlier a token is in the list, the later its answer comes.
        for (let turn = tokens.length - tokens.indexOf(token); turn > 0; turn--) await Promise.resolve();
        active -= 1;
        return BigInt(tokens.indexOf(token));
      },
    };
    const balances = createBalances({ ledger, faucet: { fund: async () => {} }, tokens, owner: OWNER, now: () => 1, sleep: noSleep, parallel });
    await balances.refresh();
    assert.deepEqual(balances.getState().items.map((item) => item.units), [0n, 1n, 2n, 3n, 4n, 5n]);
    return most;
  };
  assert.equal(await busiest(2), 2);
  assert.equal(await busiest(undefined), 4);
  assert.equal(await busiest(100), 6);
  // Fewer than one at a time is one at a time.
  assert.equal(await busiest(0), 1);
});

test('a read that fails part of the way changes none of the values shown', async () => {
  const held = new Map<string, bigint>([[XLM.contract, 5n], [OTHER.contract, 7n]]);
  let fail = false;
  const ledger: LedgerPort = {
    balance: async (token) => { if (fail && token === OTHER) throw new Error('queue full; retry later'); return held.get(token.contract) ?? 0n; },
  };
  const balances = createBalances({ ledger, faucet: { fund: async () => {} }, tokens: [XLM, OTHER], owner: OWNER, now: () => 1, sleep: noSleep, parallel: 1 });
  await balances.refresh();
  held.set(XLM.contract, 500n);
  fail = true;
  await balances.refresh();
  assert.deepEqual(balances.getState().items.map((item) => item.units), [5n, 7n]);
  assert.equal(balances.getState().error?.kind, 'network-busy');
  fail = false;
  await balances.refresh();
  assert.deepEqual(balances.getState().items.map((item) => item.units), [500n, 7n]);
});

test('whoever listens hears a read start and end, until they stop listening', async () => {
  const { balances } = setup();
  const heard: [boolean, string][] = [];
  const stop = balances.subscribe(() => { heard.push([balances.getState().refreshing, balances.getState().status]); });
  await balances.refresh();
  assert.deepEqual(heard, [[true, 'loading'], [false, 'ready']]);
  stop();
  await balances.refresh();
  assert.equal(heard.length, 2);
});

test('no tokens to read is a read with nothing in it, not an error', async () => {
  const { balances, calls } = setup({ tokens: [] });
  await balances.refresh();
  const state = balances.getState();
  assert.deepEqual([state.status, state.items, state.unread, state.error, state.updatedAt, calls.balance], ['ready', [], [], null, 1000, 0]);
});

test('funds that never show are looked for a set number of times, with a pause before each further look', async () => {
  const run = async (confirmAttempts: number | undefined, confirmDelayMs: number | undefined) => {
    const pauses: number[] = [];
    let reads = 0;
    const balances = createBalances({
      ledger: { balance: async () => { reads += 1; return 25n; } },
      faucet: { fund: async () => {} },
      tokens: [XLM], owner: OWNER, now: () => 1,
      sleep: async (ms) => { pauses.push(ms); },
      confirmAttempts, confirmDelayMs,
    });
    await balances.getTestFunds(XLM);
    const state = balances.getState();
    assert.deepEqual([state.funding, state.fundingToken, state.arrived, state.fundingError?.kind], ['idle', null, null, 'faucet']);
    assert.match(state.fundingError?.detail ?? '', /do not show yet/);
    assert.equal(state.items[0]?.units, 25n);
    return { pauses, reads };
  };
  assert.deepEqual(await run(3, 250), { pauses: [250, 250], reads: 4 });
  assert.deepEqual(await run(1, 250), { pauses: [], reads: 2 });
  // Left to itself: six looks, a second and a half apart.
  assert.deepEqual(await run(undefined, undefined), { pauses: [1500, 1500, 1500, 1500, 1500], reads: 7 });
});

test('while test funds are on their way, a request for another token is not made either', async () => {
  const { balances, calls } = setup({ tokens: [XLM, OTHER] });
  await Promise.all([balances.getTestFunds(XLM), balances.getTestFunds(OTHER)]);
  assert.deepEqual(calls.fundTokens, ['XLM']);
  assert.equal(balances.getState().arrived?.symbol, 'XLM');
  // Once it is over, the other token can be asked for.
  await balances.getTestFunds(OTHER);
  assert.deepEqual(calls.fundTokens, ['XLM', 'TST']);
  assert.equal(balances.getState().arrived?.symbol, 'TST');
});

test('a new request for test funds takes away what the one before left on the screen', async () => {
  let fail = true;
  const during: unknown[] = [];
  const { balances, held } = setup({
    fund: async (_address, token) => {
      const state = balances.getState();
      during.push([state.funding, state.fundingToken, state.fundingError, state.arrived]);
      if (fail) throw new Error('The test faucet answered 429.');
      held.set(token.contract, (held.get(token.contract) ?? 0n) + 10n);
    },
  });
  await balances.getTestFunds(XLM);
  assert.equal(balances.getState().fundingError?.kind, 'faucet');
  fail = false;
  await balances.getTestFunds(XLM);
  assert.equal(balances.getState().arrived?.units, 10n);
  await balances.getTestFunds(XLM);
  assert.deepEqual(during, [
    ['requesting', XLM.contract, null, null],
    ['requesting', XLM.contract, null, null],
    ['requesting', XLM.contract, null, null],
  ]);
});

test('clearing messages when there are none tells nobody, and clearing a read error keeps the values', async () => {
  let fail = false;
  const { balances } = setup({ balance: async () => { if (fail) throw new TypeError('Failed to fetch'); return 42n; } });
  await balances.refresh();
  let told = 0;
  balances.subscribe(() => { told += 1; });
  balances.clearMessages();
  assert.equal(told, 0);
  fail = true;
  await balances.refresh();
  told = 0;
  const before = balances.getState();
  balances.clearMessages();
  const after = balances.getState();
  assert.equal(told, 1);
  assert.deepEqual([after.error, after.items, after.updatedAt, after.status], [null, before.items, before.updatedAt, 'ready']);
});

test('a wallet that is closed while the faucet works is not read again', async () => {
  const pauses: number[] = [];
  let reads = 0;
  const balances = createBalances({
    ledger: { balance: async () => { reads += 1; return 0n; } },
    faucet: { fund: async () => { balances.dispose(); } },
    tokens: [XLM], owner: OWNER, now: () => 1, sleep: async (ms) => { pauses.push(ms); }, confirmAttempts: 5,
  });
  await balances.getTestFunds(XLM);
  assert.deepEqual([reads, pauses], [1, []]);
  // What was on the screen when it closed stays as it was.
  assert.deepEqual([balances.getState().funding, balances.getState().fundingToken], ['requesting', XLM.contract]);
});

test('test funds: without a starting balance nothing is asked for and nothing is reported as arrived', async () => {
  // The first read fails. What the wallet already holds must not be counted as arrived.
  let reads = 0;
  const { balances, calls } = setup({
    balance: async () => { reads += 1; if (reads <= 2) throw new TypeError('Failed to fetch'); return 25n; },
    fund: async () => {},
  });
  await balances.refresh();
  assert.equal(balances.getState().status, 'loading');
  await balances.getTestFunds(XLM);
  const state = balances.getState();
  assert.deepEqual(calls.fund, [], 'the faucet was not asked');
  assert.equal(state.arrived, null);
  assert.equal(state.funding, 'idle');
  assert.equal(state.fundingToken, null);
  assert.equal(state.fundingError?.kind, 'network');
  assert.equal(state.fundingError?.safeToRetry, true);
});

test('test funds: after such a refusal the next request measures from what the wallet holds', async () => {
  let reads = 0;
  let onChain = 25n;
  const { balances, calls } = setup({
    balance: async () => { reads += 1; if (reads === 1) throw new TypeError('Failed to fetch'); return onChain; },
    fund: async () => { onChain += 40n; },
  });
  await balances.getTestFunds(XLM);
  assert.deepEqual(calls.fund, []);
  assert.equal(balances.getState().fundingError?.kind, 'network');
  // The second request reads again, and this time there is a starting point.
  await balances.getTestFunds(XLM);
  const state = balances.getState();
  assert.equal(calls.fund.length, 1);
  assert.deepEqual(state.arrived, { symbol: 'XLM', decimals: 7, units: 40n }, 'only what the faucet added, not the 25 held before');
  assert.equal(state.fundingError, null);
});

test('test funds: a failed first read followed by a good one inside the request still measures rightly', async () => {
  // The read at the start of the wallet fails, the request reads again itself and that works.
  let reads = 0;
  let onChain = 25n;
  const { balances, calls } = setup({
    balance: async () => { reads += 1; if (reads === 1) throw new TypeError('Failed to fetch'); return onChain; },
    fund: async () => { onChain += 7n; },
  });
  await balances.refresh();
  assert.equal(balances.getState().status, 'loading');
  await balances.getTestFunds(XLM);
  assert.equal(calls.fund.length, 1);
  assert.deepEqual(balances.getState().arrived, { symbol: 'XLM', decimals: 7, units: 7n });
});

test('test funds: a token whose balance cannot be read has no starting point either', async () => {
  const { balances, calls } = setup({
    tokens: [XLM, ADDED],
    balance: async (token) => { if (token.contract === ADDED.contract) throw new Error('no answer'); return 5n; },
    fund: async () => {},
  });
  await balances.refresh();
  assert.equal(balances.getState().status, 'ready');
  assert.deepEqual(balances.getState().unread, [ADDED.contract]);
  await balances.getTestFunds(ADDED);
  const state = balances.getState();
  assert.deepEqual(calls.fund, []);
  assert.equal(state.arrived, null);
  assert.ok(state.fundingError);
  assert.match(state.fundingError?.detail ?? '', /could not be read/);
  // The other token is not held back by it.
  await balances.getTestFunds(XLM);
  assert.equal(calls.fund.length, 1);
});
