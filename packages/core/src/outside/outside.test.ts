import test from 'node:test';
import assert from 'node:assert/strict';
import { createOutsideCalls, sponsorPaysFor } from './index.ts';
import type { OutsideCallPort } from './index.ts';
import { decodeCall } from '../decode/index.ts';
import type { CallSummary, Invocation, SimulationRecord } from '../decode/index.ts';
import type { FeePayer } from '../fees/index.ts';
import type { PastedFacts } from '../intake/index.ts';
import { LEDGERS_PER_DAY, TESTNET } from '../network/index.ts';
import type { TokenInfo } from '../network/index.ts';
import type { RuleSigner, RulesPort, WalletRule } from '../rules/index.ts';
import { ACCOUNT, OTHER_WALLET, SOME_CONTRACT, WALLET, XLM, approveCall, recordedCall, transferCall } from '../testing/fixtures.ts';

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

// The same stand-ins as above, with more that can be made to go wrong and a note of what each part was asked.
type Rig = {
  facts?: PastedFacts;
  simulation?: SimulationRecord;
  rules?: WalletRule[];
  kind?: FeePayer['kind'];
  signer?: RuleSigner | null;
  tokens?: TokenInfo[];
  clock?: { now: number };
  paidFor?: (summary: CallSummary) => boolean;
  failing?: { preview?: Error; balance?: Error; rules?: Error; arm?: Error; discard?: Error };
};

function rig(call: Invocation, options: Rig = {}) {
  const log: string[] = [];
  const asked = { read: [] as string[], preview: [] as string[], balance: [] as string[], rules: [] as string[] };
  const clock = options.clock ?? { now: 5000 };
  const failing = options.failing ?? {};
  let handles = 0;
  const port: OutsideCallPort = {
    read: (data) => { asked.read.push(data); return options.facts ?? pasted(call); },
    preview: async (wallet, data) => {
      log.push('preview');
      asked.preview.push(`${wallet} ${data}`);
      if (failing.preview) throw failing.preview;
      return { handle: `h${++handles}`, simulation: options.simulation ?? { ...recordedCall(call), latestLedger: LATEST } };
    },
    arm: async (handle, named) => { log.push(`arm ${handle} rule ${named.ruleId}`); if (failing.arm) throw failing.arm; return { expiresAtLedger: LATEST + 60 }; },
    sign: async (handle) => { log.push(`sign ${handle}`); return { func: 'FUNC', auth: [handle] }; },
    discard: (handle) => { log.push(`discard ${handle}`); if (failing.discard) throw failing.discard; },
  };
  const flow = createOutsideCalls({
    wallet: WALLET, port, limitPolicy: POLICY, tokens: options.tokens ?? TESTNET.tokens,
    rules: {
      list: async (wallet) => { log.push('rules'); asked.rules.push(wallet); if (failing.rules) throw failing.rules; return { rules: options.rules ?? [WAY_IN], latestLedger: LATEST }; },
      limit: async () => { throw new Error('not used'); },
    },
    fees: { kind: options.kind ?? 'development', prepare: async () => {}, submit: async () => { log.push('submit'); return { hash: 'HASH', ledger: LATEST + 2 }; } },
    ledger: { balance: async (token, owner) => { log.push('balance'); asked.balance.push(`${token.symbol} ${owner}`); if (failing.balance) throw failing.balance; return 500_000_000n; } },
    signer: () => (options.signer === undefined ? PASSKEY : options.signer),
    paidFor: options.paidFor,
    now: () => clock.now, staleAfterMs: 60_000,
  });
  return { flow, log, asked, clock };
}

test('a failure after the preview drops what was prepared, whichever step it was', async () => {
  const down = new TypeError('Failed to fetch');
  for (const [failing, last] of [
    [{ balance: down }, 'balance'],
    [{ rules: down }, 'rules'],
    [{ arm: down }, 'arm h1 rule 0'],
  ] as const) {
    const { flow, log } = rig(SMALL, { failing });
    await flow.prepare({ data: 'DATA' });
    const state = flow.getState();
    assert.deepEqual([state.phase, state.prepared, state.error?.kind], ['failed', null, 'network'], last);
    assert.deepEqual(log.filter((line) => line.startsWith('discard')), ['discard h1'], last);
    assert.ok(log.includes(last) && !log.some((line) => line.startsWith('sign')), last);
    // Nothing is left to confirm.
    await flow.confirm();
    assert.equal(flow.getState().phase, 'failed');
  }
});

test('a preview the network refuses ends the review with the network\'s reason, and there is nothing to drop', async () => {
  const { flow, log } = rig(SMALL, { failing: { preview: Object.assign(new Error('HostError: Error(Contract, #10)'), { name: 'SimulationFailed' }) } });
  await flow.prepare({ data: 'DATA' });
  assert.deepEqual([flow.getState().phase, flow.getState().error?.kind], ['failed', 'would-fail']);
  assert.match(flow.getState().error?.detail ?? '', /#10/);
  assert.deepEqual(log, ['preview']);
});

test('a preview without a call, with another argument, or on another contract is not a preview of what was pasted', async () => {
  const record = (call: Invocation | null): SimulationRecord => ({ ...recordedCall(SMALL), call, latestLedger: LATEST });
  const oneMore = approveCall(WALLET, ACCOUNT, 10_000_001n, LATEST + LEDGERS_PER_DAY);
  const later = approveCall(WALLET, ACCOUNT, 10_000_000n, LATEST + LEDGERS_PER_DAY + 1);
  const elsewhere = approveCall(WALLET, ACCOUNT, 10_000_000n, LATEST + LEDGERS_PER_DAY, SOME_CONTRACT);
  const toAnother = approveCall(WALLET, OTHER_WALLET, 10_000_000n, LATEST + LEDGERS_PER_DAY);
  const shorter = { ...SMALL, args: SMALL.args.slice(0, 3) };
  const renamed = { ...SMALL, fn: 'increase_allowance' };
  for (const call of [null, oneMore, later, elsewhere, toAnother, shorter, renamed]) {
    const { flow, log } = rig(SMALL, { simulation: record(call) });
    await flow.prepare({ data: 'DATA' });
    assert.deepEqual([flow.getState().phase, flow.getState().error?.kind], ['failed', 'not-a-transaction'], call ? call.fn : 'none');
    assert.match(flow.getState().error?.detail ?? '', /different call/);
    assert.deepEqual(log, ['preview', 'discard h1']);
  }
});

test('a handle that cannot be dropped does not hide why the review failed', async () => {
  const { flow, log } = rig(SMALL, { failing: { rules: new TypeError('Failed to fetch'), discard: new Error('no such handle') } });
  await flow.prepare({ data: 'DATA' });
  assert.deepEqual([flow.getState().phase, flow.getState().error?.kind], ['failed', 'network']);
  assert.ok(log.includes('discard h1'));
});

test('the review carries what the preview said, and the parts are asked about this wallet and this data', async () => {
  const intent = { data: 'PASTED-DATA' };
  const { flow, asked } = rig(SMALL, { kind: 'sponsor', facts: pasted(SMALL, { form: 'operation', hasSource: true }), clock: { now: 7000 } });
  await flow.prepare(intent);
  const review = flow.getState().prepared;
  assert.ok(review);
  assert.equal(review.intent, intent);
  assert.deepEqual([review.form, review.resourceFee, review.feePaidBy, review.latestLedger, review.expiresAtLedger], ['operation', 100_000n, 'sponsor', LATEST, LATEST + 60]);
  assert.deepEqual([review.preparedAt, review.staleAt], [7000, 67_000]);
  // Without notes from reading the text there are only the notes about what was left behind.
  assert.equal(review.notes.length, 1);
  assert.match(review.notes[0] ?? '', /sender of its own/);
  assert.deepEqual(asked, { read: ['PASTED-DATA'], preview: [`${WALLET} PASTED-DATA`], balance: [`XLM ${WALLET}`], rules: [WALLET] });

  // The other form, and the balance of the token the permission is about when it is not the first one.
  const second = TESTNET.tokens[1] ?? XLM;
  const call = approveCall(WALLET, ACCOUNT, 10n, LATEST + LEDGERS_PER_DAY, second.contract);
  const bare = rig(call, { facts: pasted(call, { form: 'call' }) });
  await bare.flow.prepare({ data: 'D', notes: ['One.', 'Two.'] });
  assert.deepEqual([bare.flow.getState().prepared?.form, bare.flow.getState().prepared?.notes], ['call', ['One.', 'Two.']]);
  assert.deepEqual(bare.asked.balance, [`${second.symbol} ${WALLET}`]);
});

test('whoever pays is asked once, about the call as the network previewed it', async () => {
  const seen: CallSummary[] = [];
  const paid = rig(SMALL, { kind: 'sponsor', paidFor: (summary) => { seen.push(summary); return true; } });
  await paid.flow.prepare({ data: 'DATA' });
  assert.equal(seen.length, 1);
  assert.deepEqual([seen[0]?.kind, seen[0]?.call?.fn, seen[0]?.approve?.token?.symbol], ['approve', 'approve', 'XLM']);
  assert.equal(paid.flow.getState().prepared?.blocked, false);
  assert.ok(paid.log.includes('arm h1 rule 0'));
  // The app's own copy of the sponsor's list gives the same answer here, and refuses a call it does not know.
  const known = rig(SMALL, { kind: 'sponsor', paidFor: (summary) => sponsorPaysFor(summary) });
  await known.flow.prepare({ data: 'DATA' });
  assert.equal(known.flow.getState().prepared?.blocked, false);
  const unknown = rig(UNKNOWN, { kind: 'sponsor', paidFor: (summary) => sponsorPaysFor(summary) });
  await unknown.flow.prepare({ data: 'DATA' });
  assert.ok(codes(unknown.flow).includes('block:not-paid-for'));
  assert.equal(unknown.flow.getState().prepared?.expiresAtLedger, null);
});

test('a key without a way in of its own leaves the choice of rule to the signing library', async () => {
  const none = rig(SMALL, { rules: [] });
  await none.flow.prepare({ data: 'DATA' });
  assert.equal(none.flow.getState().prepared?.ruleId, null);
  assert.ok(none.log.includes('arm h1 rule null'));
  // Only a limit rule: a permission is no transfer, so the limit rule is not the one to sign under.
  const limited = rig(SMALL, { rules: [LIMIT] });
  await limited.flow.prepare({ data: 'DATA' });
  assert.equal(limited.flow.getState().prepared?.ruleId, null);
  assert.ok(codes(limited.flow).includes('caution:approval-outside-limit'));
  // A way in that belongs to another key is not this key's.
  const other: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '02'.repeat(97) };
  const foreign = rig(SMALL, { rules: [{ ...WAY_IN, signers: [other] }] });
  await foreign.flow.prepare({ data: 'DATA' });
  assert.ok(foreign.log.includes('arm h1 rule null'));
});

test('a transfer of a token that is not listed is signed under the limit rule its contract has, when there is one', async () => {
  const call = transferCall(WALLET, ACCOUNT, 5n, SOME_CONTRACT);
  const limit: WalletRule = { id: 7, scope: { type: 'contract', contract: SOME_CONTRACT }, name: 'limit', signers: [PASSKEY], policies: [POLICY], validUntil: null };
  const { flow, log } = rig(call, { rules: [WAY_IN, LIMIT, limit] });
  await flow.prepare({ data: 'DATA' });
  assert.equal(flow.getState().prepared?.ruleId, 7);
  assert.ok(log.includes('arm h1 rule 7'));
  // A limit rule that has ended counts for nothing: back to the key's own way in.
  const ended = rig(call, { rules: [WAY_IN, { ...limit, validUntil: LATEST - 1 }] });
  await ended.flow.prepare({ data: 'DATA' });
  assert.equal(ended.flow.getState().prepared?.ruleId, 0);
});

test('no balance is read for a token that is not listed, and no limit is looked for without a known key', async () => {
  const unlisted = rig(approveCall(WALLET, ACCOUNT, 5n, LATEST + 10, SOME_CONTRACT));
  await unlisted.flow.prepare({ data: 'DATA' });
  assert.deepEqual([unlisted.flow.getState().prepared?.balance, unlisted.asked.balance], [null, []]);
  assert.equal(unlisted.flow.getState().phase, 'ready');
  const keyless = rig(SMALL, { rules: [WAY_IN, LIMIT], signer: null });
  await keyless.flow.prepare({ data: 'DATA' });
  assert.deepEqual(codes(keyless.flow), ['caution:approval']);
  assert.equal(keyless.flow.getState().prepared?.balance, 500_000_000n);
});

test('a review that has grown old is previewed again from the same data, and signed only on the next press', async () => {
  const { flow, log, asked, clock } = rig(SMALL);
  await flow.prepare({ data: 'DATA' });
  clock.now += 60_000;
  await flow.confirm();
  let state = flow.getState();
  assert.deepEqual([state.phase, state.refreshed, state.prepared?.preparedAt], ['ready', true, 65_000]);
  assert.deepEqual(log, ['preview', 'balance', 'rules', 'arm h1 rule 0', 'discard h1', 'preview', 'balance', 'rules', 'arm h2 rule 0']);
  assert.deepEqual(asked.preview, [`${WALLET} DATA`, `${WALLET} DATA`]);
  // One millisecond before it is old, the press signs.
  clock.now += 59_999;
  await flow.confirm();
  state = flow.getState();
  assert.deepEqual([state.phase, state.refreshed, state.result?.hash], ['done', false, 'HASH']);
  assert.deepEqual(log.slice(-2), ['sign h2', 'submit']);
});

test('starting over drops the signature that was waiting', async () => {
  const { flow, log } = rig(SMALL);
  let told = 0;
  flow.subscribe(() => { told += 1; });
  await flow.prepare({ data: 'DATA' });
  assert.ok(told >= 2);
  flow.reset();
  assert.deepEqual([flow.getState().phase, flow.getState().prepared, flow.getState().error], ['idle', null, null]);
  assert.equal(log[log.length - 1], 'discard h1');
  await flow.confirm();
  assert.ok(!log.some((line) => line.startsWith('sign')));
});

test('the sponsor\'s list as the app knows it: of a token the person added, only sending a classic asset', () => {
  const asset: TokenInfo = { contract: OTHER_WALLET, symbol: 'ABC', name: 'ABC', decimals: 7, native: false, issuer: ACCOUNT, added: { kind: 'asset', source: 'typed', at: 1 } };
  const own: TokenInfo = { contract: SOME_CONTRACT, symbol: 'OWN', name: 'Own', decimals: 7, native: false, added: { kind: 'contract', source: 'typed', at: 1 } };
  const tokens = [...TESTNET.tokens, asset, own];
  const summary = (call: Invocation, record: Partial<SimulationRecord> = {}) => decodeCall({ ...recordedCall(call), ...record }, { wallet: WALLET, tokens });
  const send = transferCall(WALLET, ACCOUNT, 5n, asset.contract);
  assert.equal(sponsorPaysFor(summary(send)), true);
  assert.equal(sponsorPaysFor(summary(approveCall(WALLET, ACCOUNT, 5n, LATEST + 10, asset.contract))), false);
  assert.equal(sponsorPaysFor(summary(transferCall(WALLET, ACCOUNT, 5n, own.contract))), false);
  assert.equal(sponsorPaysFor(summary(approveCall(WALLET, ACCOUNT, 5n, LATEST + 10, own.contract))), false);
  // Also for an added asset the approval has to be for that call alone.
  assert.equal(sponsorPaysFor(summary(send, { auth: [{ signer: WALLET, root: { ...send, sub: [UNKNOWN] } }] })), false);
  assert.equal(sponsorPaysFor(summary(send, { auth: [] })), false);
  // A custom contract the person added is no pool because it has a function called swap.
  const swap: Invocation = { contract: own.contract, fn: 'swap', sub: [], args: [{ type: 'address', value: WALLET }, { type: 'address', value: XLM.contract }, { type: 'int', value: 1n }, { type: 'int', value: 1n }] };
  assert.equal(sponsorPaysFor(summary(swap), []), false);
  assert.equal(sponsorPaysFor(summary(swap, { auth: [] }), [own.contract]), false);
});
