import test from 'node:test';
import assert from 'node:assert/strict';
import { createOutsideCalls, sponsorPaysFor } from './index.ts';
import type { OutsideCallPort } from './index.ts';
import { decodeCall } from '../decode/index.ts';
import type { Invocation, SimulationRecord } from '../decode/index.ts';
import type { FeePayer } from '../fees/index.ts';
import type { PastedFacts } from '../intake/index.ts';
import { LEDGERS_PER_DAY, TESTNET } from '../network/index.ts';
import type { RuleSigner, RulesPort, WalletRule } from '../rules/index.ts';
import { ACCOUNT, SOME_CONTRACT, WALLET, XLM, approveCall, recordedCall, transferCall } from '../testing/fixtures.ts';

const POLICY = TESTNET.spendingLimitPolicy;
const PASSKEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '01'.repeat(97) };
const WAY_IN: WalletRule = { id: 0, scope: { type: 'any' }, name: 'multisig', signers: [PASSKEY], policies: [], validUntil: null };
const LIMIT: WalletRule = { id: 3, scope: { type: 'contract', contract: XLM.contract }, name: 'limit XLM', signers: [PASSKEY], policies: [POLICY], validUntil: null };
const LATEST = 1_000_000;

const SMALL = approveCall(WALLET, ACCOUNT, 10_000_000n, LATEST + LEDGERS_PER_DAY);
const HUGE = approveCall(WALLET, ACCOUNT, (1n << 127n) - 1n, LATEST + LEDGERS_PER_DAY);
const ADD_KEY: Invocation = { contract: WALLET, fn: 'add_signer', args: [{ type: 'int', value: 0n }, { type: 'other', label: 'vec' }], sub: [] };
const UNKNOWN: Invocation = { contract: SOME_CONTRACT, fn: 'deposit', args: [{ type: 'address', value: WALLET }, { type: 'int', value: 5n }], sub: [] };

const pasted = (call: Invocation | null, change: Partial<Extract<PastedFacts, { readable: true }>> = {}): PastedFacts => ({
  readable: true, form: 'envelope', operations: 1, operation: 'contract-call', operationName: 'invokeHostFunction',
  call, hasMemo: false, carriedApprovals: 0, signatures: 0, ...change,
});

type Setup = {
  facts?: PastedFacts;
  simulation?: SimulationRecord;
  rules?: WalletRule[];
  kind?: FeePayer['kind'];
  paidFor?: boolean;
  signer?: RuleSigner | null;
  sign?: () => Promise<{ func: string; auth: string[] }>;
};

function setup(call: Invocation, options: Setup = {}) {
  const log: string[] = [];
  let handles = 0;
  const port: OutsideCallPort = {
    read: () => options.facts ?? pasted(call),
    preview: async () => { log.push('preview'); return { handle: `h${++handles}`, simulation: options.simulation ?? { ...recordedCall(call), latestLedger: LATEST } }; },
    arm: async (handle, named) => { log.push(`arm ${handle} rule ${named.ruleId}`); return { expiresAtLedger: LATEST + 60 }; },
    sign: (handle) => { log.push(`sign ${handle}`); return options.sign ? options.sign() : Promise.resolve({ func: 'FUNC', auth: [handle] }); },
    discard: (handle) => { log.push(`discard ${handle}`); },
  };
  const rules: RulesPort = {
    list: async () => { log.push('rules'); return { rules: options.rules ?? [WAY_IN], latestLedger: LATEST }; },
    limit: async () => { throw new Error('not used'); },
  };
  const flow = createOutsideCalls({
    wallet: WALLET, port, rules, limitPolicy: POLICY, tokens: TESTNET.tokens,
    fees: { kind: options.kind ?? 'development', prepare: async () => {}, submit: async () => { log.push('submit'); return { hash: 'HASH', ledger: LATEST + 2 }; } },
    ledger: { balance: async () => { log.push('balance'); return 500_000_000n; } },
    signer: () => (options.signer === undefined ? PASSKEY : options.signer),
    paidFor: options.paidFor === undefined ? undefined : () => options.paidFor as boolean,
    now: () => 5000, staleAfterMs: 60_000,
  });
  return { flow, log };
}

const codes = (flow: ReturnType<typeof setup>['flow']): string[] => (flow.getState().prepared?.risks ?? []).map((risk) => `${risk.level}:${risk.code}`);

test('a small permission to spend: previewed, explained, signed under the key\'s own rule and sent', async () => {
  const { flow, log } = setup(SMALL);
  await flow.prepare({ data: 'DATA', notes: ['From a link.'] });
  const review = flow.getState().prepared;
  assert.ok(review);
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(review.summary.kind, 'approve');
  assert.equal(review.blocked, false);
  assert.deepEqual(codes(flow), ['caution:approval']);
  assert.equal(review.balance, 500_000_000n);
  assert.equal(review.ruleId, 0);
  assert.equal(review.expiresAtLedger, LATEST + 60);
  assert.equal(review.form, 'envelope');
  assert.equal(review.notes[0], 'From a link.');
  assert.ok(review.notes.length >= 2);
  await flow.confirm();
  assert.equal(flow.getState().phase, 'done');
  assert.deepEqual(log, ['preview', 'balance', 'rules', 'arm h1 rule 0', 'sign h1', 'submit']);
});

test('an unlimited permission is blocked and never gets a signature prepared', async () => {
  const { flow, log } = setup(HUGE);
  await flow.prepare({ data: 'DATA' });
  const review = flow.getState().prepared;
  assert.equal(review?.blocked, true);
  assert.ok(codes(flow).includes('block:approval-unlimited'));
  assert.equal(review?.expiresAtLedger, null);
  assert.equal(review?.ruleId, null);
  await flow.confirm();
  assert.equal(flow.getState().phase, 'ready');
  assert.ok(!log.some((line) => line.startsWith('arm') || line.startsWith('sign')));
  assert.ok(log.includes('discard h1'));
});

test('a call that changes the wallet itself is blocked, whatever the fee payer', async () => {
  for (const kind of ['development', 'sponsor'] as const) {
    const { flow, log } = setup(ADD_KEY, { kind });
    await flow.prepare({ data: 'DATA' });
    assert.equal(flow.getState().prepared?.blocked, true);
    assert.ok(codes(flow).includes('block:changes-wallet'));
    assert.ok(!log.some((line) => line.startsWith('arm')));
  }
});

test('a wallet call hidden beneath another call is blocked as well', async () => {
  const simulation: SimulationRecord = { ...recordedCall(UNKNOWN), latestLedger: LATEST, auth: [{ signer: WALLET, root: { ...UNKNOWN, sub: [ADD_KEY] } }] };
  const { flow, log } = setup(UNKNOWN, { simulation });
  await flow.prepare({ data: 'DATA' });
  assert.ok(codes(flow).includes('block:changes-wallet'));
  assert.ok(!log.some((line) => line.startsWith('arm')));
});

test('a call the wallet cannot explain is a caution where the test fee account pays', async () => {
  const { flow, log } = setup(UNKNOWN);
  await flow.prepare({ data: 'DATA' });
  assert.equal(flow.getState().prepared?.blocked, false);
  assert.deepEqual(codes(flow), ['caution:cannot-explain']);
  // No token is involved, so no balance is read.
  assert.deepEqual(log, ['preview', 'rules', 'arm h1 rule 0']);
});

test('a call the fee sponsor does not pay for is blocked before any prompt', async () => {
  const { flow, log } = setup(UNKNOWN, { kind: 'sponsor', paidFor: false });
  await flow.prepare({ data: 'DATA' });
  assert.equal(flow.getState().prepared?.blocked, true);
  assert.ok(codes(flow).includes('block:not-paid-for'));
  assert.ok(!log.some((line) => line.startsWith('arm')));
});

test('the sponsor\'s list as the app knows it: payments and permissions on listed tokens, asked exactly once', () => {
  const summary = (call: Invocation, record: Partial<SimulationRecord> = {}) => decodeCall({ ...recordedCall(call), ...record }, { wallet: WALLET, tokens: TESTNET.tokens });
  assert.equal(sponsorPaysFor(summary(SMALL)), true);
  assert.equal(sponsorPaysFor(summary(transferCall(WALLET, ACCOUNT, 5n))), true);
  assert.equal(sponsorPaysFor(summary(UNKNOWN)), false);
  assert.equal(sponsorPaysFor(summary(ADD_KEY)), false);
  assert.equal(sponsorPaysFor(summary(approveCall(WALLET, ACCOUNT, 5n, LATEST + 10, SOME_CONTRACT))), false);
  assert.equal(sponsorPaysFor(summary(SMALL, { auth: [{ signer: WALLET, root: { ...SMALL, sub: [UNKNOWN] } }] })), false);
  assert.equal(sponsorPaysFor(summary(SMALL, { auth: [{ signer: WALLET, root: SMALL }, { signer: ACCOUNT, root: SMALL }] })), false);
  assert.equal(sponsorPaysFor(summary(SMALL, { auth: [] })), false);
});

test('the sponsor\'s list as the app knows it: a trade on a known pool, approved for that call alone', () => {
  const summary = (call: Invocation, record: Partial<SimulationRecord> = {}) => decodeCall({ ...recordedCall(call), ...record }, { wallet: WALLET, tokens: TESTNET.tokens });
  const swap: Invocation = {
    contract: SOME_CONTRACT, fn: 'swap', sub: [],
    args: [{ type: 'address', value: WALLET }, { type: 'address', value: XLM.contract }, { type: 'int', value: 100_000_000n }, { type: 'int', value: 990_000_000n }],
  };
  const pools = [SOME_CONTRACT];
  assert.equal(sponsorPaysFor(summary(swap), pools), true);
  // The same call on a contract that is not a known pool, or with no pool known at all.
  assert.equal(sponsorPaysFor(summary(swap), [XLM.contract]), false);
  assert.equal(sponsorPaysFor(summary(swap)), false);
  // Another function of the pool, or another shape.
  assert.equal(sponsorPaysFor(summary({ ...swap, fn: 'drain' }), pools), false);
  assert.equal(sponsorPaysFor(summary({ ...swap, args: swap.args.slice(0, 3) }), pools), false);
  assert.equal(sponsorPaysFor(summary({ ...swap, args: [{ type: 'int', value: 1n }, ...swap.args.slice(1)] }), pools), false);
  // An approval that also covers a transfer is not the swap alone.
  const transfer = transferCall(WALLET, SOME_CONTRACT, 100_000_000n);
  assert.equal(sponsorPaysFor(summary(swap, { auth: [{ signer: WALLET, root: { ...swap, sub: [transfer] } }] }), pools), false);
  assert.equal(sponsorPaysFor(summary(swap, { auth: [{ signer: WALLET, root: swap }, { signer: ACCOUNT, root: swap }] }), pools), false);
});

test('a permission on a token that has a spending limit says that the limit does not count it', async () => {
  const { flow, log } = setup(SMALL, { rules: [WAY_IN, LIMIT] });
  await flow.prepare({ data: 'DATA' });
  assert.deepEqual(codes(flow), ['caution:approval-outside-limit', 'caution:approval']);
  // A permission is not a transfer: it is signed under the key's own rule, not under the limit rule.
  assert.ok(log.includes('arm h1 rule 0'));
});

test('someone else\'s signature, or nothing to approve, blocks', async () => {
  const other: SimulationRecord = { ...recordedCall(SMALL), latestLedger: LATEST, auth: [{ signer: WALLET, root: SMALL }, { signer: ACCOUNT, root: SMALL }] };
  const first = setup(SMALL, { simulation: other });
  await first.flow.prepare({ data: 'DATA' });
  assert.ok(codes(first.flow).includes('block:needs-other-signature'));
  const nothing = setup(UNKNOWN, { simulation: { ...recordedCall(UNKNOWN), latestLedger: LATEST, auth: [] } });
  await nothing.flow.prepare({ data: 'DATA' });
  assert.ok(codes(nothing.flow).includes('block:nothing-to-approve'));
});

test('data the wallet cannot take is refused before anything is asked of the network', async () => {
  for (const facts of [{ readable: false } as PastedFacts, pasted(SMALL, { operations: 2 }), pasted(null, { operation: 'other', operationName: 'payment' })]) {
    const { flow, log } = setup(SMALL, { facts });
    await flow.prepare({ data: 'DATA' });
    assert.equal(flow.getState().phase, 'failed');
    assert.equal(flow.getState().error?.kind, 'not-a-transaction');
    assert.deepEqual(log, []);
  }
});

test('a plain payment is not taken here: it belongs to the payment review', async () => {
  const { flow, log } = setup(transferCall(WALLET, ACCOUNT, 5_000_000n));
  await flow.prepare({ data: 'DATA' });
  assert.equal(flow.getState().error?.kind, 'not-a-transaction');
  assert.match(flow.getState().error?.detail ?? '', /reviewed as a payment/);
  assert.deepEqual(log, []);
});

test('a transfer of a token that is not listed is reviewed here, with a caution about the token', async () => {
  const call = transferCall(WALLET, ACCOUNT, 5n, SOME_CONTRACT);
  const { flow } = setup(call);
  await flow.prepare({ data: 'DATA' });
  assert.ok(codes(flow).includes('caution:token-not-listed'));
  assert.equal(flow.getState().prepared?.blocked, false);
});

test('a preview of another call than the pasted one is refused and its handle dropped', async () => {
  const { flow, log } = setup(SMALL, { simulation: { ...recordedCall(HUGE), latestLedger: LATEST } });
  await flow.prepare({ data: 'DATA' });
  assert.equal(flow.getState().phase, 'failed');
  assert.equal(flow.getState().error?.kind, 'not-a-transaction');
  assert.deepEqual(log, ['preview', 'discard h1']);
});

test('without a known key the signing library chooses the rule', async () => {
  const { flow, log } = setup(SMALL, { signer: null });
  await flow.prepare({ data: 'DATA' });
  assert.equal(flow.getState().prepared?.ruleId, null);
  assert.ok(log.includes('arm h1 rule null'));
});

test('a closed device prompt prepares the same call again', async () => {
  let first = true;
  const { flow, log } = setup(SMALL, {
    sign: async () => {
      if (first) { first = false; throw Object.assign(new Error('The device prompt was closed'), { name: 'PromptCancelled' }); }
      return { func: 'FUNC', auth: [] };
    },
  });
  await flow.prepare({ data: 'DATA' });
  await flow.confirm();
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(flow.getState().error?.kind, 'prompt-cancelled');
  assert.ok(log.includes('arm h2 rule 0'));
  await flow.confirm();
  assert.equal(flow.getState().phase, 'done');
});

test('a call a site asked for names the site in the review, and is judged by the same rules', async () => {
  const small = setup(SMALL);
  await small.flow.prepare({ data: 'DATA', askedBy: 'https://site.example' });
  // The worst comes first, so the note about the site follows the warning.
  assert.deepEqual(codes(small.flow), ['caution:approval', 'info:asked-by-site']);
  assert.match(small.flow.getState().prepared?.risks.find((risk) => risk.code === 'asked-by-site')?.title ?? '', /https:\/\/site\.example/);
  assert.equal(small.flow.getState().prepared?.blocked, false);

  const huge = setup(HUGE);
  await huge.flow.prepare({ data: 'DATA', askedBy: 'https://site.example' });
  assert.equal(huge.flow.getState().prepared?.blocked, true);
  assert.ok(codes(huge.flow).includes('info:asked-by-site'));
  assert.ok(!huge.log.some((line) => line.startsWith('arm')));

  const pasted = setup(SMALL);
  await pasted.flow.prepare({ data: 'DATA' });
  assert.ok(!codes(pasted.flow).includes('info:asked-by-site'));
});
