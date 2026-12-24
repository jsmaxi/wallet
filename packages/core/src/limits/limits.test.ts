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

// ---------------------------------------------------------------------------------------------
// More cases: what listeners hear, limits of several tokens, rules that do not count, what the
// period lets go of, a key that changes, a store that is closed while it reads.
// ---------------------------------------------------------------------------------------------

const JTEST = TESTNET.tokens.find((token) => token.symbol === 'JTEST') ?? TESTNET.tokens[1]!;
const ruleFor = (id: number, contract: string, extra: Partial<WalletRule> = {}): WalletRule =>
  ({ id, scope: { type: 'contract', contract }, name: 'limit', signers: [PASSKEY], policies: [POLICY], validUntil: null, ...extra });

/** A store over a port that the test shapes: the rules, the ledger, what each rule's limit holds, the key in use, the clock. */
function make(given: { rules: WalletRule[]; latest?: number; data?: (ruleId: number) => LimitData; tokens?: typeof TESTNET.tokens }) {
  const log: string[] = [];
  const world = { rules: given.rules, latest: given.latest ?? LATEST, signer: PASSKEY as RuleSigner | null, clock: 1000, signerBroken: false };
  const port: RulesPort = {
    list: async (wallet) => { log.push(`rules of ${wallet}`); return { rules: world.rules, latestLedger: world.latest }; },
    limit: async (wallet, ruleId) => { log.push(`limit ${ruleId} of ${wallet}`); return { data: (given.data ?? (() => DATA))(ruleId), latestLedger: world.latest }; },
  };
  const limits = createLimits({
    rules: port, wallet: 'THE-WALLET', tokens: given.tokens ?? TESTNET.tokens, limitPolicy: POLICY, now: () => world.clock,
    signer: () => { if (world.signerBroken) throw new Error('the session is gone'); return world.signer; },
  });
  const of = (symbol: string) => limits.getState().items.find((item) => item.token.symbol === symbol);
  return { limits, log, world, of };
}

test('limits: a read is heard twice, once when it starts and once when it ends', async () => {
  const { limits } = make({ rules: [WAY_IN] });
  const heard: string[] = [];
  const before = limits.getState();
  assert.deepEqual(before, { status: 'loading', items: [], updatedAt: null, refreshing: false, error: null });
  limits.subscribe(() => { const state = limits.getState(); heard.push(`${state.status} ${state.refreshing}`); });
  await limits.refresh();
  assert.deepEqual(heard, ['loading true', 'ready false']);
  await limits.refresh();
  assert.deepEqual(heard, ['loading true', 'ready false', 'ready true', 'ready false']);
  // The state that was handed out before is left as it was.
  assert.equal(before.status, 'loading');
  assert.equal(limits.getState(), limits.getState());
});

test('limits: the rules and each limit are asked for this wallet, and a token without a limit rule asks nothing', async () => {
  const { limits, log, of } = make({ rules: [WAY_IN, ruleFor(2, XLM.contract), ruleFor(5, JTEST.contract)] });
  await limits.refresh();
  assert.deepEqual([...log].sort(), ['limit 2 of THE-WALLET', 'limit 5 of THE-WALLET', 'rules of THE-WALLET']);
  assert.equal(log[0], 'rules of THE-WALLET');
  assert.equal(of('XLM')?.ruleId, 2);
  assert.equal(of('JTEST')?.ruleId, 5);
  // Every token has its line, in the order of the token list.
  assert.deepEqual(limits.getState().items.map((item) => item.token), TESTNET.tokens);
  for (const item of limits.getState().items.filter((one) => one.token.symbol !== 'XLM' && one.token.symbol !== 'JTEST')) {
    assert.deepEqual([item.ruleId, item.limit], [null, null]);
  }
});

test('limits: each token gets the figures of its own rule', async () => {
  const data = (ruleId: number): LimitData => (ruleId === 2
    ? { limit: 100n, periodLedgers: LEDGERS_PER_DAY, spent: [] }
    : { limit: 7_000n, periodLedgers: 7 * LEDGERS_PER_DAY, spent: [{ units: 6_999n, ledger: LATEST }] });
  const { limits, of } = make({ rules: [ruleFor(2, XLM.contract), ruleFor(5, JTEST.contract)], data });
  await limits.refresh();
  assert.deepEqual(of('XLM')?.limit, { limit: 100n, periodLedgers: LEDGERS_PER_DAY, spent: 0n, left: 100n, full: false });
  assert.deepEqual(of('JTEST')?.limit, { limit: 7_000n, periodLedgers: 7 * LEDGERS_PER_DAY, spent: 6_999n, left: 1n, full: false });
});

test('limits: of two limit rules for one token the lower number is shown, whatever order they are listed in', async () => {
  const { limits, log, of } = make({ rules: [ruleFor(9, XLM.contract), ruleFor(4, XLM.contract), ruleFor(6, XLM.contract)] });
  await limits.refresh();
  assert.equal(of('XLM')?.ruleId, 4);
  assert.deepEqual(log.filter((line) => line.startsWith('limit')), ['limit 4 of THE-WALLET']);
});

test('limits: a rule that has ended, that has no limit policy or that is for another contract is no limit', async () => {
  const other = TESTNET.spendingLimitPolicy === TESTNET.webauthnVerifier ? TESTNET.ed25519Verifier : TESTNET.webauthnVerifier;
  const { limits, log, of, world } = make({
    rules: [
      ruleFor(1, XLM.contract, { validUntil: LATEST - 1 }),                       // ended one ledger ago
      ruleFor(2, XLM.contract, { policies: [] }),                                 // a rule for the token, without a policy
      ruleFor(3, XLM.contract, { policies: [other] }),                            // another policy
      ruleFor(4, TESTNET.spendingLimitPolicy),                                    // a contract that is no token
      { ...WAY_IN, id: 5, policies: [POLICY] },                                   // the policy on a rule for every call
    ],
  });
  await limits.refresh();
  assert.equal(limits.getState().status, 'ready');
  assert.ok(limits.getState().items.every((item) => item.ruleId === null && item.limit === null));
  assert.deepEqual(log, ['rules of THE-WALLET']);
  // A rule that ends at this very ledger still counts, and so does the policy among several.
  world.rules = [ruleFor(1, XLM.contract, { validUntil: LATEST }), ruleFor(2, JTEST.contract, { policies: [other, POLICY] })];
  await limits.refresh();
  assert.equal(of('XLM')?.ruleId, 1);
  assert.equal(of('JTEST')?.ruleId, 2);
});

test('limits: a limit rule that this key shares with another key is still this key\'s limit', async () => {
  const { limits, of } = make({ rules: [ruleFor(3, XLM.contract, { signers: [OTHER_KEY, PASSKEY] })] });
  await limits.refresh();
  assert.equal(of('XLM')?.ruleId, 3);
});

test('limits: what was spent longer ago than the period is let go of, and what is left never goes below zero', async () => {
  const period = LEDGERS_PER_DAY;
  const spent = [
    { units: 10n, ledger: LATEST - period - 1 },      // out
    { units: 20n, ledger: LATEST - period },          // exactly a period ago: out
    { units: 30n, ledger: LATEST - period + 1 },      // in
    { units: 40n, ledger: LATEST },                   // in
  ];
  const { limits, of, world } = make({ rules: [ruleFor(2, XLM.contract)], data: () => ({ limit: 100n, periodLedgers: period, spent }) });
  await limits.refresh();
  assert.deepEqual([of('XLM')?.limit?.spent, of('XLM')?.limit?.left], [70n, 30n]);
  // One ledger on, the oldest counted payment is let go of.
  world.latest = LATEST + 1;
  await limits.refresh();
  assert.deepEqual([of('XLM')?.limit?.spent, of('XLM')?.limit?.left], [40n, 60n]);

  const over = make({ rules: [ruleFor(2, XLM.contract)], data: () => ({ limit: 50n, periodLedgers: period, spent: [{ units: 30n, ledger: LATEST }, { units: 30n, ledger: LATEST }] }) });
  await over.limits.refresh();
  assert.deepEqual([over.of('XLM')?.limit?.spent, over.of('XLM')?.limit?.left], [60n, 0n]);
  const exact = make({ rules: [ruleFor(2, XLM.contract)], data: () => ({ limit: 60n, periodLedgers: period, spent: [{ units: 60n, ledger: LATEST }] }) });
  await exact.limits.refresh();
  assert.deepEqual([exact.of('XLM')?.limit?.left, exact.of('XLM')?.limit?.full], [0n, false]);
});

test('limits: the time of the last good read is kept, a failed read does not move it', async () => {
  const { limits, world } = make({ rules: [WAY_IN] });
  await limits.refresh();
  assert.equal(limits.getState().updatedAt, 1000);
  world.clock = 2000;
  await limits.refresh();
  assert.equal(limits.getState().updatedAt, 2000);
  world.clock = 3000;
  world.signerBroken = true;
  await limits.refresh();
  assert.ok(limits.getState().error);
  assert.equal(limits.getState().updatedAt, 2000);
  world.signerBroken = false;
  await limits.refresh();
  assert.equal(limits.getState().error, null);
  assert.equal(limits.getState().updatedAt, 3000);
});

test('limits: a first read that fails leaves nothing shown but the reason, and a later good read clears it', async () => {
  const { limits, failNext } = setup([WAY_IN, limitRule(4)]);
  failNext();
  await limits.refresh();
  const state = limits.getState();
  assert.equal(state.status, 'loading');
  assert.deepEqual(state.items, []);
  assert.equal(state.updatedAt, null);
  assert.equal(state.refreshing, false);
  assert.ok(state.error && state.error.title.length > 0);

  const later = make({ rules: [WAY_IN] });
  later.world.signer = null;
  await later.limits.refresh();
  assert.equal(later.limits.getState().status, 'loading');
  assert.ok(later.limits.getState().error);
  later.world.signer = PASSKEY;
  await later.limits.refresh();
  assert.equal(later.limits.getState().status, 'ready');
  assert.equal(later.limits.getState().error, null);
});

test('limits: the key in use is asked for at every read, so another key shows its own limits at the next one', async () => {
  const { limits, of, world } = make({ rules: [ruleFor(2, XLM.contract), ruleFor(3, XLM.contract, { signers: [OTHER_KEY] }), ruleFor(4, JTEST.contract, { signers: [OTHER_KEY] })] });
  await limits.refresh();
  assert.deepEqual([of('XLM')?.ruleId, of('JTEST')?.ruleId], [2, null]);
  world.signer = OTHER_KEY;
  await limits.refresh();
  assert.deepEqual([of('XLM')?.ruleId, of('JTEST')?.ruleId], [3, 4]);
  // A key that is no longer known: the last figures stay, with the reason beside them.
  world.signer = null;
  await limits.refresh();
  assert.deepEqual([of('XLM')?.ruleId, of('JTEST')?.ruleId], [3, 4]);
  assert.ok(limits.getState().error);
});

test('limits: a limit that was removed is gone from the next read, and one that was set shows up', async () => {
  const { limits, of, world } = make({ rules: [WAY_IN, ruleFor(2, XLM.contract)] });
  await limits.refresh();
  assert.equal(of('XLM')?.ruleId, 2);
  world.rules = [WAY_IN];
  await limits.refresh();
  assert.deepEqual([of('XLM')?.ruleId, of('XLM')?.limit], [null, null]);
  world.rules = [WAY_IN, ruleFor(7, JTEST.contract)];
  await limits.refresh();
  assert.equal(of('JTEST')?.ruleId, 7);
});

test('limits: only the tokens the store was given are listed, and a store without tokens is ready with nothing', async () => {
  const one = make({ rules: [ruleFor(2, XLM.contract), ruleFor(5, JTEST.contract)], tokens: [JTEST] });
  await one.limits.refresh();
  assert.deepEqual(one.limits.getState().items.map((item) => [item.token.symbol, item.ruleId]), [['JTEST', 5]]);
  assert.deepEqual(one.log, ['rules of THE-WALLET', 'limit 5 of THE-WALLET']);
  const none = make({ rules: [ruleFor(2, XLM.contract)], tokens: [] });
  await none.limits.refresh();
  assert.equal(none.limits.getState().status, 'ready');
  assert.deepEqual(none.limits.getState().items, []);
});

test('limits: a listener that stopped hears no more, and a closed store keeps what it showed', async () => {
  const { limits, log } = make({ rules: [WAY_IN, ruleFor(2, XLM.contract)] });
  let heard = 0;
  let other = 0;
  const stop = limits.subscribe(() => { heard += 1; });
  limits.subscribe(() => { other += 1; });
  await limits.refresh();
  stop();
  stop();
  await limits.refresh();
  assert.deepEqual([heard, other], [2, 4]);
  const shown = limits.getState();
  const asked = log.length;
  limits.dispose();
  limits.dispose();
  await limits.refresh();
  assert.equal(log.length, asked);
  assert.equal(other, 4);
  assert.equal(limits.getState(), shown);
});

test('limits: closing while a read is on its way lets the read end, shows nothing of it and starts no further one', async () => {
  let release: (() => void) | null = null;
  let asked = 0;
  const port: RulesPort = {
    list: () => new Promise((resolve) => { asked += 1; release = () => resolve({ rules: [WAY_IN, limitRule(4)], latestLedger: LATEST }); }),
    limit: async () => ({ data: DATA, latestLedger: LATEST }),
  };
  const limits = createLimits({ rules: port, wallet: 'W', tokens: TESTNET.tokens, signer: () => PASSKEY, limitPolicy: POLICY, now: () => 42 });
  let heard = 0;
  limits.subscribe(() => { heard += 1; });
  const done = limits.refresh();
  void limits.refresh();                                 // asks for one more read after this one
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(asked, 1);
  assert.equal(heard, 1);
  limits.dispose();
  (release as unknown as () => void)();
  await done;
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(asked, 1);
  assert.equal(heard, 1);
  assert.equal(limits.getState().status, 'loading');
  assert.deepEqual(limits.getState().items, []);
  assert.equal(limits.getState().updatedAt, null);
});
