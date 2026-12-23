import test from 'node:test';
import assert from 'node:assert/strict';
import { createPipeline } from './index.ts';
import type { PipelineOptions, PipelinePhase, PreparedTransfer, RecipientKind, TransferIntent, TransferPort } from './index.ts';
import type { RuleSigner, WalletRule } from '../rules/index.ts';
import { TESTNET } from '../network/index.ts';
import type { FeePayer, HostCall } from '../fees/index.ts';
import type { SimulationRecord } from '../decode/index.ts';
import { ACCOUNT, OTHER_ACCOUNT, WALLET, XLM, recordedTransfer } from '../testing/fixtures.ts';

const UNITS = 125_000_000n;
const INTENT: TransferIntent = { token: XLM, to: ACCOUNT, units: UNITS };
const CALL: HostCall = { func: 'FUNC', auth: ['SIGNED'] };
const cancelled = () => Object.assign(new Error('The operation either timed out or was not allowed.'), { name: 'NotAllowedError' });

type Setup = {
  balance?: bigint;
  recipient?: RecipientKind;
  simulation?: (intent: TransferIntent) => SimulationRecord;
  prepare?: (intent: TransferIntent) => Promise<PreparedTransfer>;
  sign?: (handle: string) => Promise<HostCall>;
  submit?: FeePayer['submit'];
  paidBefore?: boolean;
  rules?: PipelineOptions['rules'];
  paidBeforeFails?: boolean;
};

function setup(options: Setup = {}) {
  const log: string[] = [];
  let clock = 1_000_000;
  let handles = 0;
  /** The rule each preparation was told to name. */
  const ruleIds: (number | null | undefined)[] = [];
  /** Whether each preparation was told to add the second key's signature. */
  const togethers: boolean[] = [];
  const transfers: TransferPort = {
    prepare: async (from, intent, named) => {
      ruleIds.push(named?.ruleId);
      togethers.push(named?.together === true);
      log.push(`prepare ${intent.to === ACCOUNT ? 'account' : 'other'} ${intent.units}`);
      assert.equal(from, WALLET);
      if (options.prepare) return options.prepare(intent);
      return {
        handle: `h${++handles}`,
        simulation: options.simulation ? options.simulation(intent) : recordedTransfer(intent.to, intent.units),
        expiresAtLedger: 6_354_940,
        recipient: options.recipient ?? 'account',
      };
    },
    sign: (handle) => {
      log.push(`sign ${handle}`);
      return options.sign ? options.sign(handle) : Promise.resolve(CALL);
    },
    discard: (handle) => { log.push(`discard ${handle}`); },
  };
  const fees: FeePayer = {
    kind: 'development',
    prepare: async () => {},
    submit: async (call) => {
      log.push('submit');
      return options.submit ? options.submit(call) : { hash: 'HASH', ledger: 6_354_890 };
    },
  };
  const paid: string[] = [];
  const pipeline = createPipeline({
    wallet: WALLET, transfers, fees,
    ledger: { balance: async () => options.balance ?? 20_000_000_000n },
    paidBefore: () => { if (options.paidBeforeFails) throw new Error('storage is broken'); return options.paidBefore ?? true; },
    rules: options.rules,
    onPaid: (address) => { paid.push(address); },
    now: () => clock,
    staleAfterMs: 90_000,
  });
  const phases: PipelinePhase[] = [];
  pipeline.subscribe(() => { const phase = pipeline.getState().phase; if (phases[phases.length - 1] !== phase) phases.push(phase); });
  return { pipeline, log, phases, paid, ruleIds, togethers, advance: (ms: number) => { clock += ms; } };
}

test('prepare produces a review from the preview and opens no prompt', async () => {
  const { pipeline, log, phases } = setup({ paidBefore: false });
  await pipeline.prepare(INTENT);
  const state = pipeline.getState();
  assert.deepEqual(phases, ['preparing', 'ready']);
  assert.deepEqual(log, ['prepare account 125000000']);
  assert.equal(state.prepared?.summary.kind, 'transfer');
  assert.equal(state.prepared?.summary.transfer?.units, UNITS);
  assert.equal(state.prepared?.blocked, false);
  assert.deepEqual(state.prepared?.risks.map((risk) => risk.code), ['first-time']);
  assert.equal(state.prepared?.resourceFee, 833_878n);
  assert.equal(state.prepared?.feePaidBy, 'development');
  assert.equal(state.prepared?.expiresAtLedger, 6_354_940);
  assert.equal(state.prepared?.staleAt, 1_000_000 + 90_000);
  assert.equal(state.prepared?.preparedAt, 1_000_000);
  // Without the wallet's rules, the signing library chooses the rule, as before.
  assert.equal(state.prepared?.rule, null);
});

test('confirm signs, submits and reports the confirmed payment', async () => {
  const { pipeline, log, phases, paid } = setup();
  await pipeline.prepare(INTENT);
  await pipeline.confirm();
  assert.deepEqual(phases, ['preparing', 'ready', 'signing', 'submitting', 'done']);
  assert.deepEqual(log, ['prepare account 125000000', 'sign h1', 'submit']);
  assert.deepEqual(pipeline.getState().result, { hash: 'HASH', ledger: 6_354_890 });
  assert.deepEqual(paid, [ACCOUNT]);
});

test('confirm asks for the signature before it returns: nothing is awaited first', async () => {
  const { pipeline, log } = setup();
  await pipeline.prepare(INTENT);
  const pending = pipeline.confirm();
  // Still inside the same turn as the press.
  assert.deepEqual(log.slice(-1), ['sign h1']);
  assert.equal(pipeline.getState().phase, 'signing');
  await pending;
});

test('a closed prompt sends nothing and gets the payment ready again', async () => {
  let attempts = 0;
  const { pipeline, log, phases, paid } = setup({ sign: () => (++attempts === 1 ? Promise.reject(cancelled()) : Promise.resolve(CALL)) });
  await pipeline.prepare(INTENT);
  await pipeline.confirm();
  let state = pipeline.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(state.error?.kind, 'prompt-cancelled');
  assert.ok(!log.includes('submit'));
  assert.deepEqual(log, ['prepare account 125000000', 'sign h1', 'prepare account 125000000']);
  await pipeline.confirm();
  state = pipeline.getState();
  assert.equal(state.phase, 'done');
  assert.equal(state.error, null);
  assert.deepEqual(log.slice(-2), ['sign h2', 'submit']);
  assert.deepEqual(paid, [ACCOUNT]);
  assert.deepEqual(phases, ['preparing', 'ready', 'signing', 'preparing', 'ready', 'signing', 'submitting', 'done']);
});

test('a signing failure that is not a closed prompt stops, with nothing sent', async () => {
  const { pipeline, log } = setup({ sign: () => Promise.reject(new Error('Existing auth payload uses different context rule IDs')) });
  await pipeline.prepare(INTENT);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'failed');
  assert.equal(pipeline.getState().error?.kind, 'unknown');
  assert.ok(!log.includes('submit'));
});

test('a signer that throws straight away is handled like any other signing failure', async () => {
  const { pipeline } = setup({ sign: () => { throw cancelled(); } });
  await pipeline.prepare(INTENT);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'ready');
  assert.equal(pipeline.getState().error?.kind, 'prompt-cancelled');
});

test('an old review is not signed: confirm prepares again and says so', async () => {
  const { pipeline, log, advance } = setup();
  await pipeline.prepare(INTENT);
  advance(90_000);
  await pipeline.confirm();
  let state = pipeline.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(state.refreshed, true);
  assert.deepEqual(log, ['prepare account 125000000', 'discard h1', 'prepare account 125000000']);
  await pipeline.confirm();
  state = pipeline.getState();
  assert.equal(state.phase, 'done');
  assert.equal(state.refreshed, false);
  assert.deepEqual(log.slice(-2), ['sign h2', 'submit']);
});

test('a review that is one millisecond short of old is still signed', async () => {
  const { pipeline, log, advance } = setup();
  await pipeline.prepare(INTENT);
  advance(89_999);
  await pipeline.confirm();
  assert.deepEqual(log, ['prepare account 125000000', 'sign h1', 'submit']);
});

test('a blocked review cannot be confirmed', async () => {
  const { pipeline, log } = setup({ recipient: 'token' });
  await pipeline.prepare(INTENT);
  assert.equal(pipeline.getState().prepared?.blocked, true);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'ready');
  assert.deepEqual(log, ['prepare account 125000000']);
});

test('a preview that is not the payment asked for is blocked', async () => {
  const { pipeline } = setup({ simulation: (intent) => recordedTransfer(OTHER_ACCOUNT, intent.units) });
  await pipeline.prepare(INTENT);
  const prepared = pipeline.getState().prepared;
  assert.equal(prepared?.blocked, true);
  assert.equal(prepared?.risks[0]?.code, 'does-not-match');
});

test('asking for more than the balance fails before the network is asked to preview', async () => {
  const { pipeline, log } = setup({ balance: UNITS - 1n });
  await pipeline.prepare(INTENT);
  assert.equal(pipeline.getState().phase, 'failed');
  assert.equal(pipeline.getState().error?.kind, 'not-enough-funds');
  assert.deepEqual(log, []);
});

test('bad requests are refused without touching the network', async () => {
  const bad: TransferIntent[] = [
    { token: XLM, to: 'not an address', units: UNITS },
    { token: XLM, to: ACCOUNT, units: 0n },
    { token: XLM, to: ACCOUNT, units: -1n },
  ];
  for (const intent of bad) {
    const { pipeline, log } = setup();
    await pipeline.prepare(intent);
    assert.equal(pipeline.getState().phase, 'failed', intent.to);
    assert.equal(pipeline.getState().error?.kind, 'invalid-input');
    assert.deepEqual(log, []);
  }
});

test('paying the wallet\'s own address is refused with its own explanation', async () => {
  for (const to of [WALLET, ` ${WALLET.toLowerCase()} `]) {
    const { pipeline, log } = setup();
    await pipeline.prepare({ token: XLM, to, units: UNITS });
    assert.equal(pipeline.getState().phase, 'failed');
    assert.equal(pipeline.getState().error?.kind, 'own-address');
    assert.match(pipeline.getState().error?.title ?? '', /your own wallet/);
    assert.deepEqual(log, []);
  }
});

test('a typed address is tidied before it is used', async () => {
  const { pipeline } = setup();
  await pipeline.prepare({ token: XLM, to: `  ${ACCOUNT.toLowerCase()} `, units: UNITS });
  assert.equal(pipeline.getState().phase, 'ready');
  assert.equal(pipeline.getState().prepared?.intent.to, ACCOUNT);
  assert.equal(pipeline.getState().prepared?.blocked, false);
});

test('a preview the network says would fail is reported as such', async () => {
  const { pipeline } = setup({ prepare: async () => { throw Object.assign(new Error('HostError: Error(Contract, #10)'), { name: 'SimulationFailed' }); } });
  await pipeline.prepare(INTENT);
  assert.equal(pipeline.getState().phase, 'failed');
  assert.equal(pipeline.getState().error?.kind, 'would-fail');
});

test('submission failures say whether anything can have moved', async () => {
  const failed = setup({ submit: async () => { throw Object.assign(new Error('Transaction abc failed on the network.'), { name: 'TransactionFailed' }); } });
  await failed.pipeline.prepare(INTENT);
  await failed.pipeline.confirm();
  assert.equal(failed.pipeline.getState().phase, 'failed');
  assert.equal(failed.pipeline.getState().error?.kind, 'failed-on-network');
  assert.equal(failed.pipeline.getState().error?.safeToRetry, true);
  assert.deepEqual(failed.paid, []);

  const unknown = setup({ submit: async () => { throw Object.assign(new Error('Transaction abc was not confirmed in time.'), { name: 'OutcomeUnknown' }); } });
  await unknown.pipeline.prepare(INTENT);
  await unknown.pipeline.confirm();
  assert.equal(unknown.pipeline.getState().error?.kind, 'not-confirmed');
  assert.equal(unknown.pipeline.getState().error?.safeToRetry, false);
  assert.deepEqual(unknown.paid, []);
});

test('a newer prepare wins over an older one that answers late', async () => {
  const releases: (() => void)[] = [];
  let made = 0;
  const { pipeline, log } = setup({
    prepare: (intent) => new Promise<PreparedTransfer>((resolve) => {
      const handle = `h${++made}`;
      releases.push(() => resolve({ handle, simulation: recordedTransfer(intent.to, intent.units), expiresAtLedger: 1, recipient: 'account' }));
    }),
  });
  const first = pipeline.prepare(INTENT);
  await new Promise((resolve) => { setImmediate(resolve); });
  const second = pipeline.prepare({ ...INTENT, units: 5n });
  await new Promise((resolve) => { setImmediate(resolve); });
  releases[1]?.();
  await second;
  releases[0]?.();
  await first;
  assert.equal(pipeline.getState().prepared?.intent.units, 5n);
  assert.ok(log.includes('discard h1'), 'the late answer is dropped');
  await pipeline.confirm();
  assert.ok(log.includes('sign h2'));
});

test('start over drops what was prepared', async () => {
  const { pipeline, log } = setup();
  await pipeline.prepare(INTENT);
  pipeline.reset();
  assert.equal(pipeline.getState().phase, 'idle');
  assert.equal(pipeline.getState().prepared, null);
  assert.deepEqual(log.slice(-1), ['discard h1']);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'idle');
});

test('nothing can be started or reset while a payment is being signed or sent', async () => {
  let finish!: (call: HostCall) => void;
  const { pipeline, log } = setup({ sign: () => new Promise<HostCall>((resolve) => { finish = resolve; }) });
  await pipeline.prepare(INTENT);
  const confirming = pipeline.confirm();
  await pipeline.prepare({ ...INTENT, units: 1n });
  pipeline.reset();
  void pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'signing');
  finish(CALL);
  await confirming;
  assert.equal(pipeline.getState().phase, 'done');
  assert.equal(log.filter((line) => line.startsWith('sign')).length, 1);
  assert.equal(log.filter((line) => line === 'submit').length, 1);
});

test('dispose drops the prepared payment and silences the store', async () => {
  const { pipeline, log } = setup();
  await pipeline.prepare(INTENT);
  let told = 0;
  pipeline.subscribe(() => { told++; });
  pipeline.dispose();
  assert.deepEqual(log.slice(-1), ['discard h1']);
  await pipeline.prepare(INTENT);
  await pipeline.confirm();
  assert.equal(told, 0);
  assert.equal(log.filter((line) => line.startsWith('sign')).length, 0);
});

// --- the wallet's rules ---

const PASSKEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '01'.repeat(97) };
const MAIN: WalletRule = { id: 0, scope: { type: 'any' }, name: 'multisig', signers: [PASSKEY], policies: [], validUntil: null };
const LIMIT: WalletRule = { id: 4, scope: { type: 'contract', contract: XLM.contract }, name: 'limit XLM', signers: [PASSKEY], policies: [TESTNET.spendingLimitPolicy], validUntil: null };

function withRules(rules: WalletRule[], spent: bigint[] = [], change: { signer?: RuleSigner | null; listFails?: boolean } = {}) {
  const reads: string[] = [];
  const option: NonNullable<PipelineOptions['rules']> = {
    limitPolicy: TESTNET.spendingLimitPolicy,
    signer: () => (change.signer === undefined ? PASSKEY : change.signer),
    port: {
      list: async (wallet) => {
        reads.push(`list ${wallet === WALLET ? 'wallet' : wallet}`);
        if (change.listFails) throw new TypeError('Failed to fetch');
        return { rules, latestLedger: 6_354_880 };
      },
      limit: async (wallet, ruleId) => {
        reads.push(`limit ${ruleId}`);
        assert.equal(wallet, WALLET);
        return { data: { limit: 50_000_000n, periodLedgers: 17_280, spent: spent.map((units, i) => ({ units, ledger: 6_354_000 + i })) }, latestLedger: 6_354_880 };
      },
    },
  };
  return { option, reads };
}

test('rules: a new wallet\'s payment names its one rule, and no limit is read', async () => {
  const { option, reads } = withRules([MAIN]);
  const { pipeline, ruleIds } = setup({ rules: option });
  await pipeline.prepare(INTENT);
  assert.deepEqual(ruleIds, [0]);
  assert.deepEqual(reads, ['list wallet']);
  assert.deepEqual(pipeline.getState().prepared?.rule, { id: 0, limit: null });
  assert.equal(pipeline.getState().prepared?.blocked, false);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'done');
});

test('rules: a payment under a limit names the limit rule and shows what is left', async () => {
  const { option, reads } = withRules([MAIN, LIMIT], [20_000_000n]);
  const { pipeline, ruleIds } = setup({ rules: option });
  await pipeline.prepare({ ...INTENT, units: 30_000_000n });
  const prepared = pipeline.getState().prepared;
  assert.deepEqual(ruleIds, [4]);
  assert.deepEqual(reads, ['list wallet', 'limit 4']);
  assert.deepEqual(prepared?.rule, { id: 4, limit: { limit: 50_000_000n, periodLedgers: 17_280, spent: 20_000_000n, left: 30_000_000n, full: false } });
  assert.equal(prepared?.blocked, false);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'done');
});

test('rules: a payment over the limit is stopped at the review, before any device prompt', async () => {
  const { option } = withRules([MAIN, LIMIT], [20_000_000n, 20_000_000n]);
  const { pipeline, log } = setup({ rules: option });
  await pipeline.prepare({ ...INTENT, units: 40_000_000n });
  const prepared = pipeline.getState().prepared;
  assert.equal(pipeline.getState().phase, 'ready');
  assert.equal(prepared?.blocked, true);
  assert.deepEqual(prepared?.risks.map((risk) => risk.code), ['over-limit']);
  await pipeline.confirm();
  assert.ok(!log.some((line) => line.startsWith('sign')));
  assert.equal(pipeline.getState().phase, 'ready');
});

test('rules: a token without a limit rule is paid under the main rule', async () => {
  const jtest = TESTNET.tokens[1]!;
  const { option, reads } = withRules([MAIN, LIMIT]);
  const { pipeline, ruleIds } = setup({ rules: option, simulation: (intent) => ({
    ...recordedTransfer(intent.to, intent.units),
    call: { ...recordedTransfer(intent.to, intent.units).call!, contract: jtest.contract },
    auth: [{ signer: WALLET, root: { ...recordedTransfer(intent.to, intent.units).call!, contract: jtest.contract } }],
    moves: [{ token: jtest.contract, from: WALLET, to: intent.to, units: intent.units }],
  }) });
  await pipeline.prepare({ ...INTENT, token: jtest });
  assert.deepEqual(ruleIds, [0]);
  assert.deepEqual(reads, ['list wallet']);
  assert.equal(pipeline.getState().prepared?.blocked, false);
});

test('rules: when the rules cannot be read, nothing is previewed and nothing is signed', async () => {
  const { option } = withRules([MAIN], [], { listFails: true });
  const { pipeline, log } = setup({ rules: option });
  await pipeline.prepare(INTENT);
  assert.equal(pipeline.getState().phase, 'failed');
  assert.equal(pipeline.getState().error?.kind, 'network');
  assert.deepEqual(log, []);
});

test('rules: with no rule this key can use by itself, or no known key, the signing library chooses', async () => {
  const shared: WalletRule = { ...MAIN, signers: [PASSKEY, { type: 'key', verifier: TESTNET.ed25519Verifier, keyHex: '09'.repeat(32) }] };
  const first = setup({ rules: withRules([shared]).option });
  await first.pipeline.prepare(INTENT);
  assert.deepEqual(first.ruleIds, [null]);
  assert.equal(first.pipeline.getState().prepared?.rule, null);
  const unknown = withRules([MAIN], [], { signer: null });
  const second = setup({ rules: unknown.option });
  await second.pipeline.prepare(INTENT);
  assert.deepEqual(second.ruleIds, [null]);
  assert.deepEqual(unknown.reads, [], 'no key to look for, so the rules are not read');
});

test('rules: preparing again reads the rules again', async () => {
  const { option, reads } = withRules([MAIN, LIMIT], [10_000_000n]);
  const { pipeline, advance, ruleIds } = setup({ rules: option });
  await pipeline.prepare({ ...INTENT, units: 10_000_000n });
  advance(90_000);
  await pipeline.confirm();
  assert.equal(pipeline.getState().refreshed, true);
  assert.deepEqual(reads, ['list wallet', 'limit 4', 'list wallet', 'limit 4']);
  assert.deepEqual(ruleIds, [4, 4]);
});

test('a failure while the review is put together drops the prepared signature', async () => {
  const { pipeline, log } = setup({ paidBeforeFails: true });
  await pipeline.prepare(INTENT);
  assert.equal(pipeline.getState().phase, 'failed');
  assert.deepEqual(log, ['prepare account 125000000', 'discard h1']);
});

test('rules: a payment over the limit can be sent on purpose, to let the contract refuse it', async () => {
  const { option } = withRules([MAIN, LIMIT], [20_000_000n, 20_000_000n]);
  const refuse = Object.assign(new Error('The wallet\'s contract refused it: over the spending limit.'), { name: 'OverLimit' });
  const { pipeline, log } = setup({ rules: option, submit: async () => { throw refuse; } });
  await pipeline.prepare({ ...INTENT, units: 40_000_000n, pastLimit: true });
  const prepared = pipeline.getState().prepared;
  assert.equal(prepared?.blocked, false);
  assert.deepEqual(prepared?.risks.map((risk) => `${risk.level}:${risk.code}`), ['caution:over-limit-on-purpose']);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'failed');
  assert.equal(pipeline.getState().error?.kind, 'over-limit');
  assert.ok(log.some((line) => line.startsWith('sign')));
});

// --- a post-quantum key beside the passkey ---

const PQ_VERIFIER = (TESTNET.postQuantum as { verifier: string }).verifier;
const PQ_KINDS = { webauthnVerifier: TESTNET.webauthnVerifier, ed25519Verifier: TESTNET.ed25519Verifier, postQuantumVerifier: PQ_VERIFIER };
const PQ_KEY: RuleSigner = { type: 'key', verifier: PQ_VERIFIER, keyHex: '07'.repeat(32) };
const PAIR: WalletRule = { id: 6, scope: { type: 'any' }, name: 'post-quantum', signers: [PASSKEY, PQ_KEY], policies: [], validUntil: null };

test('rules: with this browser\'s post-quantum key, a payment is signed under the rule that needs both keys', async () => {
  const { option, reads } = withRules([MAIN, PAIR]);
  const { pipeline, ruleIds, togethers } = setup({ rules: { ...option, partner: async () => PQ_KEY, kinds: PQ_KINDS } });
  await pipeline.prepare(INTENT);
  assert.deepEqual(ruleIds, [6]);
  assert.deepEqual(togethers, [true]);
  assert.deepEqual(reads, ['list wallet']);
  assert.deepEqual(pipeline.getState().prepared?.rule, { id: 6, limit: null, together: true });
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'done');
});

test('rules: without the key, with the key switched off or unreadable, the passkey signs alone as before', async () => {
  for (const partner of [undefined, () => null, async () => null, async () => { throw new Error('storage is broken'); }]) {
    const { option } = withRules([MAIN, PAIR]);
    const { pipeline, ruleIds, togethers } = setup({ rules: { ...option, partner, kinds: PQ_KINDS } });
    await pipeline.prepare(INTENT);
    assert.deepEqual(ruleIds, [0]);
    assert.deepEqual(togethers, [false]);
    assert.deepEqual(pipeline.getState().prepared?.rule, { id: 0, limit: null });
  }
  // The key is here but the wallet has no rule for it (removed, or never confirmed).
  const { option } = withRules([MAIN]);
  const bare = setup({ rules: { ...option, partner: () => PQ_KEY, kinds: PQ_KINDS } });
  await bare.pipeline.prepare(INTENT);
  assert.deepEqual(bare.ruleIds, [0]);
  assert.deepEqual(bare.togethers, [false]);
});

test('rules: a token with a spending limit is paid under the limit, by the passkey alone', async () => {
  const { option, reads } = withRules([MAIN, LIMIT, PAIR], [20_000_000n]);
  const { pipeline, ruleIds, togethers } = setup({ rules: { ...option, partner: () => PQ_KEY, kinds: PQ_KINDS } });
  await pipeline.prepare({ ...INTENT, units: 30_000_000n });
  assert.deepEqual(ruleIds, [4]);
  assert.deepEqual(togethers, [false]);
  assert.deepEqual(reads, ['list wallet', 'limit 4']);
  assert.equal(pipeline.getState().prepared?.rule?.together, undefined);
});
