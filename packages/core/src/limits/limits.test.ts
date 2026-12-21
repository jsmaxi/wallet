import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimits } from './index.ts';
import { LEDGERS_PER_DAY, TESTNET } from '../network/index.ts';
import type { LimitData, RuleSigner, RulesPort, WalletRule } from '../rules/index.ts';
import { XLM } from '../testing/fixtures.ts';

const POLICY = TESTNET.spendingLimitPolicy;
const PASSKEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '01'.repeat(97) };
const OTHER_KEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '02'.repeat(97) };
const WAY_IN: WalletRule = { id: 0, scope: { type: 'any' }, name: 'multisig', signers: [PASSKEY], policies: [], validUntil: null };
const limitRule = (id: number, signers: RuleSigner[] = [PASSKEY]): WalletRule =>
  ({ id, scope: { type: 'contract', contract: XLM.contract }, name: 'limit XLM', signers, policies: [POLICY], validUntil: null });
const DATA: LimitData = { limit: 50_000_000n, periodLedgers: LEDGERS_PER_DAY, spent: [{ units: 20_000_000n, ledger: 999_000 }] };
const LATEST = 1_000_000;

function setup(rules: WalletRule[], signer: RuleSigner | null = PASSKEY) {
  const log: string[] = [];
  let fail = false;
  const state = { rules, limitGone: 0 };
  const port: RulesPort = {
    list: async () => { log.push('rules'); if (fail) throw new Error('fetch failed'); return { rules: state.rules, latestLedger: LATEST }; },
    limit: async (_wallet, ruleId) => {
      log.push(`limit ${ruleId}`);
      if (state.limitGone > 0) { state.limitGone--; throw new Error('HostError: Error(Contract, #3220)'); }
      return { data: DATA, latestLedger: LATEST };
    },
  };
  const limits = createLimits({ rules: port, wallet: 'W', tokens: TESTNET.tokens, signer: () => signer, limitPolicy: POLICY, now: () => 42 });
  return { limits, log, state, failNext: () => { fail = true; } };
}

test('a wallet without limit rules: every token is listed as not limited, and no policy is asked', async () => {
  const { limits, log } = setup([WAY_IN]);
  assert.equal(limits.getState().status, 'loading');
  await limits.refresh();
  const state = limits.getState();
  assert.equal(state.status, 'ready');
  assert.equal(state.updatedAt, 42);
  assert.deepEqual(state.items.map((item) => [item.token.symbol, item.ruleId, item.limit]), TESTNET.tokens.map((token) => [token.symbol, null, null]));
  assert.deepEqual(log, ['rules']);
});

test('a token with a limit shows what is left of it', async () => {
  const { limits, log } = setup([WAY_IN, limitRule(4)]);
  await limits.refresh();
  const xlm = limits.getState().items[0];
  assert.equal(xlm?.ruleId, 4);
  assert.equal(xlm?.limit?.limit, 50_000_000n);
  assert.equal(xlm?.limit?.spent, 20_000_000n);
  assert.equal(xlm?.limit?.left, 30_000_000n);
  assert.equal(limits.getState().items[1]?.limit, null);
  assert.deepEqual(log, ['rules', 'limit 4']);
});

test('a limit that binds another key is not shown as this key\'s limit', async () => {
  const { limits } = setup([WAY_IN, limitRule(4, [OTHER_KEY])]);
  await limits.refresh();
  assert.equal(limits.getState().items[0]?.limit, null);
});

test('a failed refresh keeps the last values and says why', async () => {
  const { limits, failNext } = setup([WAY_IN, limitRule(4)]);
  await limits.refresh();
  failNext();
  await limits.refresh();
  const state = limits.getState();
  assert.equal(state.status, 'ready');
  assert.equal(state.items[0]?.ruleId, 4);
  assert.ok(state.error);
  assert.equal(state.refreshing, false);
});

test('a limit that is removed between the two reads is read once more from the list, with no error shown', async () => {
  const { limits, log, state } = setup([WAY_IN, limitRule(4)]);
  // The list still names rule 4, the policy has already dropped it. The second list no longer names it.
  state.limitGone = 1;
  const listed = state.rules;
  let lists = 0;
  Object.defineProperty(state, 'rules', { get: () => (++lists === 1 ? listed : [WAY_IN]) });
  await limits.refresh();
  assert.equal(limits.getState().error, null);
  assert.equal(limits.getState().items[0]?.limit, null);
  assert.deepEqual(log, ['rules', 'limit 4', 'rules']);
});

test('a limit that cannot be read twice in a row is an error', async () => {
  const { limits, log, state } = setup([WAY_IN, limitRule(4)]);
  state.limitGone = 2;
  await limits.refresh();
  assert.ok(limits.getState().error);
  assert.deepEqual(log, ['rules', 'limit 4', 'rules', 'limit 4']);
});

test('without a known key nothing is read and the reason is given', async () => {
  const { limits, log } = setup([WAY_IN], null);
  await limits.refresh();
  assert.equal(limits.getState().status, 'loading');
  assert.ok(limits.getState().error);
  assert.deepEqual(log, []);
});

test('a call made while a read is running gets one more read after it, never a second one beside it', async () => {
  const { limits, log, state } = setup([WAY_IN]);
  let heard = 0;
  const stop = limits.subscribe(() => { heard++; });
  const first = limits.refresh();
  // Something changes while the first read is on its way. Whoever knows asks again, twice.
  state.rules = [WAY_IN, limitRule(4)];
  await Promise.all([first, limits.refresh(), limits.refresh()]);
  assert.deepEqual(log, ['rules', 'rules', 'limit 4']);
  assert.equal(limits.getState().items[0]?.ruleId, 4);
  assert.ok(heard >= 2);
  // A later call starts a read of its own.
  await limits.refresh();
  assert.equal(log.filter((line) => line === 'rules').length, 3);
  stop();
  limits.dispose();
  await limits.refresh();
  assert.equal(log.filter((line) => line === 'rules').length, 3);
});
