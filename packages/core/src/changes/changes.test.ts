import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuleChanges, describeRequest } from './index.ts';
import type { RuleChangePort, RuleRequest } from './index.ts';
import type { Invocation, SimulationRecord } from '../decode/index.ts';
import type { FeePayer } from '../fees/index.ts';
import { LEDGERS_PER_DAY, TESTNET } from '../network/index.ts';
import type { KeyKinds, RuleChange, RuleSigner, RulesPort, WalletRule } from '../rules/index.ts';
import { ACCOUNT, WALLET, XLM, transferCall } from '../testing/fixtures.ts';

const POLICY = TESTNET.spendingLimitPolicy;
const KINDS = { webauthnVerifier: TESTNET.webauthnVerifier, ed25519Verifier: TESTNET.ed25519Verifier };
const PASSKEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '01'.repeat(97) };
const OTHER_KEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '02'.repeat(97) };
const WAY_IN: WalletRule = { id: 0, scope: { type: 'any' }, name: 'multisig', signers: [PASSKEY], policies: [], validUntil: null };
const LIMIT: WalletRule = { id: 3, scope: { type: 'contract', contract: XLM.contract }, name: 'limit XLM', signers: [PASSKEY], policies: [POLICY], validUntil: null };

const CODE_KEY: RuleSigner = { type: 'key', verifier: TESTNET.ed25519Verifier, keyHex: 'aa'.repeat(32) };
const CODE_RULE: WalletRule = { id: 5, scope: { type: 'any' }, name: 'recovery code', signers: [CODE_KEY], policies: [], validUntil: null };
const OTHER_WAY_IN: WalletRule = { id: 6, scope: { type: 'any' }, name: 'passkey', signers: [OTHER_KEY], policies: [], validUntil: null };
const OTHER_LIMIT: WalletRule = { ...LIMIT, id: 7, signers: [OTHER_KEY] };

const SET: RuleRequest = { type: 'set-limit', token: XLM, units: 50_000_000n, periodLedgers: LEDGERS_PER_DAY };
const REMOVE: RuleRequest = { type: 'remove-limit', token: XLM };

/** What the network previews for a change: the wallet calls itself and approves exactly that. */
function preview(call: Invocation, change: Partial<SimulationRecord> = {}): SimulationRecord {
  return { call, auth: [{ signer: WALLET, root: call }], moves: [], resourceFee: 1_200_000n, latestLedger: 1_000_000, ...change };
}
const addCall = (): Invocation => ({ contract: WALLET, fn: 'add_context_rule', args: [{ type: 'other', label: 'vec' }, { type: 'text', value: 'limit XLM' }, { type: 'other', label: 'void' }, { type: 'other', label: 'vec' }, { type: 'other', label: 'map' }], sub: [] });
const removeCall = (id: number): Invocation => ({ contract: WALLET, fn: 'remove_context_rule', args: [{ type: 'int', value: BigInt(id) }], sub: [] });

function setup(options: { rules?: WalletRule[][]; simulation?: (change: RuleChange) => SimulationRecord; signer?: RuleSigner | null; kinds?: KeyKinds } = {}) {
  const log: string[] = [];
  // Each read of the rules takes the next list. The last one is repeated.
  const reads = options.rules ?? [[WAY_IN]];
  let read = 0;
  const rules: RulesPort = {
    list: async () => { log.push('read rules'); return { rules: reads[Math.min(read++, reads.length - 1)] as WalletRule[], latestLedger: 1_000_000 }; },
    limit: async () => { throw new Error('not used'); },
  };
  let handles = 0;
  const changes: RuleChangePort = {
    prepare: async (wallet, change, opts) => {
      log.push(`build ${change.type} under rule ${opts.ruleId}${opts.limit ? ` limit ${opts.limit.units}/${opts.limit.periodLedgers}` : ''}`);
      const simulation = options.simulation
        ? options.simulation(change)
        : preview(change.type === 'remove-rule' ? removeCall(change.id) : addCall());
      return { handle: `h${++handles}`, simulation, expiresAtLedger: 1_000_060 };
    },
    sign: async (handle) => { log.push(`sign ${handle}`); return { func: 'FUNC', auth: [handle] }; },
    discard: (handle) => { log.push(`discard ${handle}`); },
  };
  const fees: FeePayer = { kind: 'sponsor', prepare: async () => {}, submit: async () => { log.push('submit'); return { hash: 'HASH', ledger: 1_000_002 }; } };
  let changed = 0;
  const flow = createRuleChanges({
    wallet: WALLET, rules, changes, fees, limitPolicy: POLICY, kinds: options.kinds ?? KINDS, tokens: TESTNET.tokens,
    signer: () => (options.signer === undefined ? PASSKEY : options.signer),
    onChanged: () => { changed++; },
    now: () => 5000, staleAfterMs: 60_000, sleep: async () => { log.push('wait'); }, verifyAttempts: 3,
  });
  return { flow, log, changed: () => changed };
}

test('a request is said in one sentence', () => {
  assert.equal(describeRequest(SET), 'Payments of XLM from this wallet: at most 5 XLM within about a day.');
  assert.match(describeRequest(REMOVE), /spending limit on XLM is removed/);
});

test('setting a limit: guard, build under the key\'s own rule, review, sign, submit, then the rules are compared', async () => {
  const { flow, log, changed } = setup({ rules: [[WAY_IN], [WAY_IN, { ...LIMIT, id: 7 }]] });
  await flow.prepare(SET);
  const review = flow.getState().prepared;
  assert.ok(review);
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(review.blocked, false);
  assert.deepEqual(review.risks, []);
  assert.equal(review.ruleId, 0);
  assert.equal(review.effect, 'Payments of XLM from this wallet: at most 5 XLM within about a day.');
  assert.equal(review.after.length, 2);
  assert.equal(review.waysIn.length, 1);
  assert.equal(review.feePaidBy, 'sponsor');
  assert.equal(review.resourceFee, 1_200_000n);
  assert.deepEqual(review.change.type === 'add-rule' ? review.change.rule : null, { scope: { type: 'contract', contract: XLM.contract }, name: 'limit XLM', signers: [PASSKEY], policies: [POLICY], validUntil: null });

  await flow.confirm();
  // The second look runs after "done" and is awaited by confirm.
  const state = flow.getState();
  assert.equal(state.phase, 'done');
  assert.equal(state.verifying, false);
  assert.deepEqual(state.finding, { ok: true, newRuleId: 7, differences: [] });
  assert.equal(changed(), 1);
  assert.deepEqual(log, ['read rules', 'build add-rule under rule 0 limit 50000000/17280', 'sign h1', 'submit', 'read rules']);
});

test('removing a limit names the rule that holds it', async () => {
  const { flow, log } = setup({ rules: [[WAY_IN, LIMIT], [WAY_IN]] });
  await flow.prepare(REMOVE);
  const review = flow.getState().prepared;
  assert.ok(review);
  assert.deepEqual(review.change, { type: 'remove-rule', id: 3 });
  assert.equal(review.blocked, false);
  assert.deepEqual(review.after.map((rule) => rule.id), [0]);
  await flow.confirm();
  assert.deepEqual(flow.getState().finding, { ok: true, newRuleId: null, differences: [] });
  assert.deepEqual(log, ['read rules', 'build remove-rule under rule 0', 'sign h1', 'submit', 'read rules']);
});

test('a server that is a moment behind is asked again before a difference is believed', async () => {
  const { flow, log } = setup({ rules: [[WAY_IN], [WAY_IN], [WAY_IN], [WAY_IN, { ...LIMIT, id: 4 }]] });
  await flow.prepare(SET);
  await flow.confirm();
  assert.equal(flow.getState().finding?.ok, true);
  assert.deepEqual(log.slice(4), ['read rules', 'wait', 'read rules', 'wait', 'read rules']);
});

test('a difference that stays is reported, and the transaction stays confirmed', async () => {
  const { flow } = setup({ rules: [[WAY_IN], [WAY_IN, { ...LIMIT, id: 4, signers: [PASSKEY, OTHER_KEY] }]] });
  await flow.prepare(SET);
  await flow.confirm();
  const state = flow.getState();
  assert.equal(state.phase, 'done');
  assert.deepEqual(state.result, { hash: 'HASH', ledger: 1_000_002 });
  assert.equal(state.finding?.ok, false);
  assert.ok((state.finding?.differences.length ?? 0) > 0);
});

test('rules that cannot be read afterwards: the confirmation stands and the reason is kept', async () => {
  // The first read, for the review, works. Every read after that fails.
  let reads = 0;
  const flow2 = createRuleChanges({
    wallet: WALLET, limitPolicy: POLICY, kinds: KINDS, tokens: TESTNET.tokens, signer: () => PASSKEY,
    rules: { list: async () => { if (reads++ > 0) throw new Error('fetch failed'); return { rules: [WAY_IN], latestLedger: 1_000_000 }; }, limit: async () => { throw new Error('not used'); } },
    changes: { prepare: async () => ({ handle: 'h', simulation: preview(addCall()), expiresAtLedger: 1 }), sign: async () => ({ func: 'F', auth: [] }), discard: () => {} },
    fees: { kind: 'development', prepare: async () => {}, submit: async () => ({ hash: 'HASH', ledger: 9 }) },
    sleep: async () => {},
  });
  await flow2.prepare(SET);
  await flow2.confirm();
  assert.equal(flow2.getState().phase, 'done');
  assert.equal(flow2.getState().finding, null);
  assert.ok(flow2.getState().verifyError);
});

test('a second limit for the same token is not built', async () => {
  const { flow, log } = setup({ rules: [[WAY_IN, LIMIT]] });
  await flow.prepare(SET);
  assert.equal(flow.getState().phase, 'failed');
  assert.equal(flow.getState().error?.kind, 'change-not-possible');
  assert.match(flow.getState().error?.detail ?? '', /already has a spending limit/);
  assert.deepEqual(log, ['read rules']);
});

test('removing a limit that is not there is not built', async () => {
  const { flow, log } = setup();
  await flow.prepare(REMOVE);
  assert.equal(flow.getState().error?.kind, 'change-not-possible');
  assert.deepEqual(log, ['read rules']);
});

test('amounts and periods that make no limit are refused before anything is read', async () => {
  for (const request of [{ ...SET, units: 0n }, { ...SET, units: -1n }, { ...SET, periodLedgers: 0 }, { ...SET, periodLedgers: 1.5 }] as RuleRequest[]) {
    const { flow, log } = setup();
    await flow.prepare(request);
    assert.equal(flow.getState().error?.kind, 'change-not-possible');
    assert.deepEqual(log, []);
  }
});

test('without a known key nothing is built', async () => {
  const { flow, log } = setup({ signer: null });
  await flow.prepare(SET);
  assert.equal(flow.getState().error?.kind, 'change-not-possible');
  assert.deepEqual(log, []);
});

test('a key that has no way in of its own cannot change the wallet', async () => {
  // The wallet is opened by another key. This key is only on a limit rule.
  const { flow, log } = setup({ rules: [[{ ...WAY_IN, signers: [OTHER_KEY] }]] });
  await flow.prepare(SET);
  assert.equal(flow.getState().phase, 'failed');
  assert.match(flow.getState().error?.kind ?? '', /would-lock-wallet|change-not-possible/);
  assert.ok(!log.some((line) => line.startsWith('build')));
});

test('a preview that is not exactly the expected call blocks the review', async () => {
  const wrong: [string, (change: RuleChange) => SimulationRecord][] = [
    ['another function', () => preview({ ...addCall(), fn: 'add_signer' })],
    ['another contract', () => preview(transferCall(WALLET, ACCOUNT, 1n))],
    ['a call beneath it', () => { const call = addCall(); return preview(call, { auth: [{ signer: WALLET, root: { ...call, sub: [transferCall(WALLET, ACCOUNT, 1n)] } }] }); }],
    ['a second approval', () => { const call = addCall(); return preview(call, { auth: [{ signer: WALLET, root: call }, { signer: WALLET, root: transferCall(WALLET, ACCOUNT, 1n) }] }); }],
    ['someone else signs', () => { const call = addCall(); return preview(call, { auth: [{ signer: WALLET, root: call }, { signer: ACCOUNT, root: call }] }); }],
    ['funds leave', () => preview(addCall(), { moves: [{ token: XLM.contract, from: WALLET, to: ACCOUNT, units: 5n }] })],
    ['no approval', () => preview(addCall(), { auth: [] })],
  ];
  for (const [what, simulation] of wrong) {
    const { flow, log } = setup({ simulation });
    await flow.prepare(SET);
    const review = flow.getState().prepared;
    assert.ok(review, what);
    assert.equal(review.blocked, true, what);
    assert.equal(review.risks[0]?.code, 'does-not-match', what);
    await flow.confirm();
    assert.equal(flow.getState().phase, 'ready', what);
    assert.ok(!log.some((line) => line.startsWith('sign')), what);
  }
});

test('a removal whose preview names another rule blocks the review', async () => {
  const { flow } = setup({ rules: [[WAY_IN, LIMIT]], simulation: () => preview(removeCall(0)) });
  await flow.prepare(REMOVE);
  assert.equal(flow.getState().prepared?.blocked, true);
  assert.equal(flow.getState().prepared?.risks[0]?.code, 'does-not-match');
});

test('a closed device prompt prepares the same change again', async () => {
  let first = true;
  const closing = createRuleChanges({
    wallet: WALLET, limitPolicy: POLICY, kinds: KINDS, tokens: TESTNET.tokens, signer: () => PASSKEY,
    rules: { list: async () => ({ rules: [WAY_IN], latestLedger: 1_000_000 }), limit: async () => { throw new Error('not used'); } },
    changes: {
      prepare: async () => ({ handle: 'h', simulation: preview(addCall()), expiresAtLedger: 1 }),
      sign: async () => { if (first) { first = false; throw Object.assign(new Error('The device prompt was closed'), { name: 'PromptCancelled' }); } return { func: 'F', auth: [] }; },
      discard: () => {},
    },
    fees: { kind: 'development', prepare: async () => {}, submit: async () => ({ hash: 'HASH', ledger: 9 }) },
    sleep: async () => {},
  });
  await closing.prepare(SET);
  await closing.confirm();
  assert.equal(closing.getState().phase, 'ready');
  assert.equal(closing.getState().error?.kind, 'prompt-cancelled');
});

// ---------------------------------------------------------------------------------------------
// Keys: adding a recovery code, removing a rule.
// ---------------------------------------------------------------------------------------------

test('adding a recovery code: a second way in under its own rule, with a caution to tick', async () => {
  const { flow, log } = setup({ rules: [[WAY_IN], [WAY_IN, CODE_RULE]] });
  await flow.prepare({ type: 'add-code', key: CODE_KEY });
  const review = flow.getState().prepared;
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(review?.blocked, false);
  assert.deepEqual(review?.change, { type: 'add-rule', rule: { scope: { type: 'any' }, name: 'recovery code', signers: [CODE_KEY], policies: [], validUntil: null } });
  assert.deepEqual(review?.waysIn, ['The passkey you are using now', 'A recovery code']);
  assert.deepEqual(review?.risks.map((risk) => [risk.code, risk.level]), [['adds-way-in', 'caution']]);
  assert.match(review?.effect ?? '', /recovery code/);
  assert.deepEqual(log, ['read rules', 'build add-rule under rule 0']);
  await flow.confirm();
  for (let i = 0; i < 20 && flow.getState().verifying; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(flow.getState().phase, 'done');
  assert.equal(flow.getState().finding?.ok, true);
  assert.equal(flow.getState().finding?.newRuleId, 5);
});

test('one recovery code at a time, and only the key of a code', async () => {
  const second = setup({ rules: [[WAY_IN, CODE_RULE]] });
  await second.flow.prepare({ type: 'add-code', key: { ...CODE_KEY, keyHex: 'bb'.repeat(32) } });
  assert.equal(second.flow.getState().error?.kind, 'change-not-possible');
  assert.match(second.flow.getState().error?.detail ?? '', /already has a recovery code/);

  const same = setup({ rules: [[WAY_IN, { ...LIMIT, signers: [CODE_KEY] }]] });
  await same.flow.prepare({ type: 'add-code', key: CODE_KEY });
  assert.match(same.flow.getState().error?.detail ?? '', /already a key of this wallet/);

  for (const key of [OTHER_KEY, { type: 'address', address: ACCOUNT } as RuleSigner]) {
    const wrong = setup();
    await wrong.flow.prepare({ type: 'add-code', key });
    assert.equal(wrong.flow.getState().error?.kind, 'change-not-possible');
    assert.ok(!wrong.log.some((line) => line.startsWith('build')));
  }
});

test('removing the recovery code is allowed, with a caution that one key is left', async () => {
  const { flow, log } = setup({ rules: [[WAY_IN, CODE_RULE], [WAY_IN]] });
  await flow.prepare({ type: 'remove-rule', ruleId: 5 });
  const review = flow.getState().prepared;
  assert.equal(review?.blocked, false);
  assert.match(review?.effect ?? '', /^Removes the recovery code \(rule 5\)/);
  assert.deepEqual(review?.waysIn, ['The passkey you are using now']);
  assert.deepEqual(review?.risks.map((risk) => risk.code), ['one-way-in-left']);
  assert.ok(log.includes('build remove-rule under rule 0'));
});

test('removing another passkey: its way in with a caution, its limit rule with a plain sentence', async () => {
  const all = [WAY_IN, CODE_RULE, OTHER_WAY_IN, OTHER_LIMIT];
  const limitFirst = setup({ rules: [all] });
  await limitFirst.flow.prepare({ type: 'remove-rule', ruleId: 7 });
  const first = limitFirst.flow.getState().prepared;
  assert.match(first?.effect ?? '', /lets another passkey pay XLM within a spending limit \(rule 7\)/);
  assert.match(first?.effect ?? '', /does not pass to any other key/);
  assert.deepEqual(first?.risks, []);

  const wayIn = setup({ rules: [all] });
  await wayIn.flow.prepare({ type: 'remove-rule', ruleId: 6 });
  const second = wayIn.flow.getState().prepared;
  assert.match(second?.effect ?? '', /^Removes another passkey as a way into this wallet \(rule 6\)/);
  assert.deepEqual(second?.risks.map((risk) => risk.code), ['removes-way-in']);
  assert.deepEqual(second?.waysIn, ['The passkey you are using now', 'A recovery code']);
});

test('the way in of the key in use is never removed, even when a code exists', async () => {
  const { flow, log } = setup({ rules: [[WAY_IN, CODE_RULE, OTHER_WAY_IN]] });
  await flow.prepare({ type: 'remove-rule', ruleId: 0 });
  assert.equal(flow.getState().phase, 'failed');
  assert.equal(flow.getState().error?.kind, 'would-lock-wallet');
  assert.ok(!log.some((line) => line.startsWith('build')));
});

test('a rule that is already gone is reported, not built', async () => {
  const { flow, log } = setup({ rules: [[WAY_IN]] });
  await flow.prepare({ type: 'remove-rule', ruleId: 9 });
  assert.equal(flow.getState().error?.kind, 'change-not-possible');
  assert.ok(!log.some((line) => line.startsWith('build')));
});

test('removing one\'s own limit rule by its number reads like removing the limit', async () => {
  const { flow } = setup({ rules: [[WAY_IN, LIMIT]] });
  await flow.prepare({ type: 'remove-rule', ruleId: 3 });
  assert.equal(flow.getState().prepared?.effect, describeRequest(REMOVE));
});

test('adding another passkey: its own rule beside the first, with a caution to tick', async () => {
  const { flow, log } = setup({ rules: [[WAY_IN, CODE_RULE], [WAY_IN, CODE_RULE, OTHER_WAY_IN]] });
  await flow.prepare({ type: 'add-passkey', key: OTHER_KEY });
  const review = flow.getState().prepared;
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(review?.blocked, false);
  // A rule of its own. The first passkey's rule is not touched: two keys on one rule would both be needed for every signature.
  assert.deepEqual(review?.change, { type: 'add-rule', rule: { scope: { type: 'any' }, name: 'passkey', signers: [OTHER_KEY], policies: [], validUntil: null } });
  assert.deepEqual(review?.waysIn, ['The passkey you are using now', 'A recovery code', 'Another passkey']);
  assert.deepEqual(review?.risks.map((risk) => [risk.code, risk.level]), [['adds-way-in', 'caution']]);
  assert.match(review?.risks[0]?.detail ?? '', /no spending limits/);
  assert.match(review?.effect ?? '', /^Adds a passkey/);
  assert.deepEqual(log, ['read rules', 'build add-rule under rule 0']);
  await flow.confirm();
  for (let i = 0; i < 20 && flow.getState().verifying; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(flow.getState().phase, 'done');
  assert.equal(flow.getState().finding?.ok, true);
  assert.equal(flow.getState().finding?.newRuleId, 6);
});

test('only a passkey that is not on the wallet yet is added', async () => {
  // The passkey in use, a passkey that is there already, and one that is left on a limit rule only.
  for (const rules of [[WAY_IN], [WAY_IN, OTHER_WAY_IN], [WAY_IN, OTHER_LIMIT]]) {
    const again = setup({ rules: [rules] });
    await again.flow.prepare({ type: 'add-passkey', key: rules.length === 1 ? PASSKEY : OTHER_KEY });
    assert.equal(again.flow.getState().error?.kind, 'change-not-possible');
    assert.match(again.flow.getState().error?.detail ?? '', /already a key of this wallet/);
    assert.ok(!again.log.some((line) => line.startsWith('build')));
  }
  // A recovery code's key and an account are not passkeys.
  for (const key of [CODE_KEY, { type: 'address', address: ACCOUNT } as RuleSigner]) {
    const wrong = setup();
    await wrong.flow.prepare({ type: 'add-passkey', key });
    assert.equal(wrong.flow.getState().error?.kind, 'change-not-possible');
    assert.match(wrong.flow.getState().error?.detail ?? '', /not the key of a passkey/);
    assert.ok(!wrong.log.some((line) => line.startsWith('build')));
  }
});

test('a passkey can be added however many keys the wallet has', async () => {
  const { flow } = setup({ rules: [[WAY_IN, LIMIT, CODE_RULE, OTHER_WAY_IN]] });
  const third: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '03'.repeat(97) };
  await flow.prepare({ type: 'add-passkey', key: third });
  assert.equal(flow.getState().phase, 'ready');
  assert.deepEqual(flow.getState().prepared?.waysIn, ['The passkey you are using now', 'A recovery code', 'Another passkey', 'Another passkey']);
});

// --- a post-quantum key beside the passkey ---

const PQ_VERIFIER = (TESTNET.postQuantum as { verifier: string }).verifier;
const PQ_KINDS: KeyKinds = { ...KINDS, postQuantumVerifier: PQ_VERIFIER };
const PQ_KEY: RuleSigner = { type: 'key', verifier: PQ_VERIFIER, keyHex: '07'.repeat(32) };
const PAIR: WalletRule = { id: 8, scope: { type: 'any' }, name: 'post-quantum', signers: [PASSKEY, PQ_KEY], policies: [], validUntil: null };

test('adding a post-quantum key: a rule for both keys beside the passkey\'s own, with a note and nothing to tick', async () => {
  const { flow, log } = setup({ kinds: PQ_KINDS, rules: [[WAY_IN, CODE_RULE], [WAY_IN, CODE_RULE, PAIR]] });
  await flow.prepare({ type: 'add-post-quantum', key: PQ_KEY });
  const review = flow.getState().prepared;
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(review?.blocked, false);
  assert.deepEqual(review?.change, { type: 'add-rule', rule: { scope: { type: 'any' }, name: 'post-quantum', signers: [PASSKEY, PQ_KEY], policies: [], validUntil: null } });
  // Who can open the wallet does not change: the new rule is no way in.
  assert.deepEqual(review?.waysIn, ['The passkey you are using now', 'A recovery code']);
  assert.deepEqual(review?.risks.map((risk) => [risk.code, risk.level]), [['adds-pair-rule', 'info']]);
  assert.match(review?.risks[0]?.detail ?? '', /does not yet protect/);
  assert.match(review?.effect ?? '', /^Adds a post-quantum key/);
  // Signed by the passkey alone, under its own way in.
  assert.deepEqual(log, ['read rules', 'build add-rule under rule 0']);
  await flow.confirm();
  for (let i = 0; i < 20 && flow.getState().verifying; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(flow.getState().phase, 'done');
  assert.equal(flow.getState().finding?.ok, true);
  assert.equal(flow.getState().finding?.newRuleId, 8);
});

test('a post-quantum key is added only once, only as such a key, and only beside a passkey that opens the wallet', async () => {
  const cases: [WalletRule[], RuleSigner, RuleSigner | undefined, RegExp][] = [
    [[WAY_IN, PAIR], PQ_KEY, undefined, /already a key of this wallet/],
    [[WAY_IN], OTHER_KEY, undefined, /not a post-quantum key/],
    [[WAY_IN], CODE_KEY, undefined, /not a post-quantum key/],
    [[WAY_IN, CODE_RULE], PQ_KEY, CODE_KEY, /beside a passkey/],
    [[WAY_IN, OTHER_LIMIT], PQ_KEY, OTHER_KEY, /cannot open this wallet by itself/],
  ];
  for (const [rules, key, signer, words] of cases) {
    const made = setup({ kinds: PQ_KINDS, rules: [rules], signer });
    await made.flow.prepare({ type: 'add-post-quantum', key });
    assert.equal(made.flow.getState().error?.kind, 'change-not-possible');
    assert.match(made.flow.getState().error?.detail ?? '', words);
    assert.ok(!made.log.some((line) => line.startsWith('build')));
  }
  // Where the build does not name the verifier, such a key is of an unknown kind and nothing is built.
  const plain = setup({ rules: [[WAY_IN]] });
  await plain.flow.prepare({ type: 'add-post-quantum', key: PQ_KEY });
  assert.equal(plain.flow.getState().error?.kind, 'change-not-possible');
});

test('removing the rule for both keys is said plainly and needs no tick', async () => {
  const { flow } = setup({ kinds: PQ_KINDS, rules: [[WAY_IN, PAIR], [WAY_IN]], simulation: () => preview(removeCall(8)) });
  await flow.prepare({ type: 'remove-rule', ruleId: 8 });
  const review = flow.getState().prepared;
  assert.equal(flow.getState().phase, 'ready');
  assert.match(review?.effect ?? '', /this passkey and a post-quantum key sign together \(rule 8\)/);
  assert.match(review?.effect ?? '', /The passkey stays as it is/);
  assert.deepEqual(review?.risks, []);
  assert.deepEqual(review?.waysIn, ['The passkey you are using now']);
});

test('with a rule for both keys on the wallet, the passkey\'s own way in still cannot be removed by it', async () => {
  const { flow, log } = setup({ kinds: PQ_KINDS, rules: [[WAY_IN, PAIR]] });
  await flow.prepare({ type: 'remove-rule', ruleId: 0 });
  assert.equal(flow.getState().error?.kind, 'would-lock-wallet');
  assert.ok(!log.some((line) => line.startsWith('build')));
});
