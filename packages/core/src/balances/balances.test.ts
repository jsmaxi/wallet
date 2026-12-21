import test from 'node:test';
import assert from 'node:assert/strict';
import { createBalances } from './index.ts';
import { TESTNET, nativeToken } from '../network/index.ts';
import type { TokenInfo } from '../network/index.ts';
import type { FaucetPort, LedgerPort } from '../ledger/index.ts';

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
