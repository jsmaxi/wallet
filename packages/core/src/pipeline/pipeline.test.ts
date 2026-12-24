import test from 'node:test';
import assert from 'node:assert/strict';
import { createPipeline } from './index.ts';
import type { PipelineOptions, PipelinePhase, PreparedTransfer, RecipientKind, TransferIntent, TransferPort } from './index.ts';
import type { RuleSigner, WalletRule } from '../rules/index.ts';
import { TESTNET } from '../network/index.ts';
import type { FeePayer, HostCall } from '../fees/index.ts';
import type { SimulationRecord } from '../decode/index.ts';
import { ACCOUNT, OTHER_ACCOUNT, OTHER_WALLET, WALLET, XLM, recordedTransfer } from '../testing/fixtures.ts';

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

// ---------------------------------------------------------------------------------------------
// Amounts at their edges, every stop in front of the device prompt, and what the ports are
// given and asked when something on the way does not answer.
// ---------------------------------------------------------------------------------------------

type Parts = {
  balance?: () => Promise<bigint>;
  prepare?: (intent: TransferIntent) => PreparedTransfer;
  sign?: (handle: string) => Promise<HostCall>;
  discard?: (handle: string) => void;
  paysFor?: PipelineOptions['paysFor'];
  paidBefore?: PipelineOptions['paidBefore'];
  onPaid?: PipelineOptions['onPaid'];
  rules?: PipelineOptions['rules'];
  kind?: FeePayer['kind'];
};

/** A pipeline with every option open to a stand-in, and a record of what the network port was given. */
function direct(parts: Parts = {}) {
  const log: string[] = [];
  const given: { from: string; intent: TransferIntent; named: unknown }[] = [];
  let handles = 0;
  let clock = 1_000_000;
  const pipeline = createPipeline({
    wallet: WALLET,
    transfers: {
      prepare: async (from, intent, named) => {
        given.push({ from, intent, named });
        log.push('prepare');
        if (parts.prepare) return parts.prepare(intent);
        return { handle: `h${++handles}`, simulation: recordedTransfer(intent.to, intent.units), expiresAtLedger: 6_354_940, recipient: 'account' };
      },
      sign: (handle) => { log.push(`sign ${handle}`); return parts.sign ? parts.sign(handle) : Promise.resolve(CALL); },
      discard: (handle) => { log.push(`discard ${handle}`); parts.discard?.(handle); },
    },
    fees: { kind: parts.kind ?? 'sponsor', prepare: async () => {}, submit: async () => { log.push('submit'); return { hash: 'HASH', ledger: 6_354_890 }; } },
    ledger: { balance: parts.balance ?? (async () => 20_000_000_000n) },
    paysFor: parts.paysFor, paidBefore: parts.paidBefore ?? (() => true), onPaid: parts.onPaid, rules: parts.rules,
    now: () => clock, staleAfterMs: 90_000,
  });
  const count = (start: string): number => log.filter((line) => line.startsWith(start)).length;
  return { pipeline, log, given, count, advance: (ms: number) => { clock += ms; } };
}

const codesOf = (pipeline: { getState(): { prepared: { risks: { level: string; code: string }[] } | null } }): string[] =>
  (pipeline.getState().prepared?.risks ?? []).map((risk) => `${risk.level}:${risk.code}`);

test('the whole balance can be sent, with a caution, and one unit more than the balance cannot be prepared', async () => {
  const all = setup({ balance: UNITS });
  await all.pipeline.prepare(INTENT);
  assert.equal(all.pipeline.getState().phase, 'ready');
  assert.equal(all.pipeline.getState().prepared?.balance, UNITS);
  assert.deepEqual(codesOf(all.pipeline), ['caution:whole-balance']);
  assert.equal(all.pipeline.getState().prepared?.blocked, false);
  await all.pipeline.confirm();
  assert.equal(all.pipeline.getState().phase, 'done');

  const over = setup({ balance: UNITS });
  await over.pipeline.prepare({ ...INTENT, units: UNITS + 1n });
  assert.equal(over.pipeline.getState().phase, 'failed');
  assert.equal(over.pipeline.getState().error?.kind, 'not-enough-funds');
  assert.deepEqual(over.log, []);

  const empty = setup({ balance: 0n });
  await empty.pipeline.prepare({ ...INTENT, units: 1n });
  assert.equal(empty.pipeline.getState().error?.kind, 'not-enough-funds');
});

test('the smallest amount there is can be sent, and an amount that is no whole number of units cannot', async () => {
  const least = setup();
  await least.pipeline.prepare({ ...INTENT, units: 1n });
  assert.equal(least.pipeline.getState().phase, 'ready');
  assert.equal(least.pipeline.getState().prepared?.summary.transfer?.units, 1n);
  for (const units of [5, 5.5, '5', Number.NaN, null, undefined]) {
    const { pipeline, log } = setup();
    await pipeline.prepare({ ...INTENT, units: units as unknown as bigint });
    assert.equal(pipeline.getState().phase, 'failed', String(units));
    assert.equal(pipeline.getState().error?.kind, 'invalid-input', String(units));
    assert.deepEqual(log, []);
  }
});

test('an address that is almost one is refused before the balance is even read', async () => {
  const mistyped = ACCOUNT.slice(0, 30) + (ACCOUNT[30] === 'A' ? 'B' : 'A') + ACCOUNT.slice(31);
  for (const to of ['', '   ', mistyped, ACCOUNT.slice(0, 55), `${ACCOUNT}A`, `${ACCOUNT} ${ACCOUNT}`]) {
    let reads = 0;
    const { pipeline, log } = direct({ balance: async () => { reads++; return 20_000_000_000n; } });
    await pipeline.prepare({ token: XLM, to, units: UNITS });
    assert.equal(pipeline.getState().phase, 'failed', to);
    assert.equal(pipeline.getState().error?.kind, 'invalid-input', to);
    assert.equal(reads, 0);
    assert.deepEqual(log, []);
  }
});

test('the network port is given the wallet, the tidied request and the rule, and nothing about a second key unless one signs', async () => {
  const { pipeline, given } = direct();
  await pipeline.prepare({ token: XLM, to: ` ${ACCOUNT.toLowerCase()}\n`, units: UNITS });
  assert.deepEqual(given, [{ from: WALLET, intent: { token: XLM, to: ACCOUNT, units: UNITS }, named: { ruleId: null } }]);

  const ruled = direct({ rules: withRules([MAIN, LIMIT], [20_000_000n]).option });
  await ruled.pipeline.prepare({ ...INTENT, units: 5n, pastLimit: false });
  assert.deepEqual(ruled.given[0]?.named, { ruleId: 4 });
  assert.equal(ruled.given[0]?.intent.pastLimit, false);

  const paired = direct({ rules: { ...withRules([MAIN, PAIR]).option, partner: () => PQ_KEY, kinds: PQ_KINDS } });
  await paired.pipeline.prepare(INTENT);
  assert.deepEqual(paired.given[0]?.named, { ruleId: 6, together: true });
});

test('a contract can be paid as well, and what the preview says is at the address is carried into the review', async () => {
  const { pipeline } = direct({ kind: 'development', prepare: (intent) => ({ handle: 'h1', simulation: recordedTransfer(intent.to, intent.units), expiresAtLedger: 77, recipient: 'wallet' }) });
  await pipeline.prepare({ token: XLM, to: OTHER_WALLET, units: UNITS });
  const prepared = pipeline.getState().prepared;
  assert.equal(prepared?.intent.to, OTHER_WALLET);
  assert.equal(prepared?.recipient, 'wallet');
  assert.equal(prepared?.expiresAtLedger, 77);
  assert.equal(prepared?.feePaidBy, 'development');
  assert.deepEqual(prepared?.risks, []);
  assert.equal(prepared?.blocked, false);
});

test('whether the address was paid before is asked with the tidied address, and the same one is remembered afterwards', async () => {
  const asked: string[] = [];
  const paid: string[] = [];
  const { pipeline } = direct({ paidBefore: (address) => { asked.push(address); return false; }, onPaid: (address) => { paid.push(address); } });
  await pipeline.prepare({ token: XLM, to: `  ${ACCOUNT.toLowerCase()}`, units: UNITS });
  assert.deepEqual(asked, [ACCOUNT]);
  assert.deepEqual(codesOf(pipeline), ['info:first-time']);
  assert.deepEqual(paid, []);
  await pipeline.confirm();
  assert.deepEqual(paid, [ACCOUNT]);
});

test('a payment that is confirmed stays confirmed when remembering the address fails', async () => {
  const { pipeline } = direct({ onPaid: () => { throw new Error('storage is full'); } });
  await pipeline.prepare(INTENT);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'done');
  assert.equal(pipeline.getState().error, null);
  assert.deepEqual(pipeline.getState().result, { hash: 'HASH', ledger: 6_354_890 });
});

test('a token the fee payer will not pay for is stopped at the review, and the question is about that token', async () => {
  const asked: string[] = [];
  const { pipeline, count } = direct({ paysFor: (token) => { asked.push(token.symbol); return false; } });
  await pipeline.prepare(INTENT);
  assert.deepEqual(asked, ['XLM']);
  assert.equal(pipeline.getState().phase, 'ready');
  assert.equal(pipeline.getState().prepared?.blocked, true);
  assert.deepEqual(codesOf(pipeline), ['block:not-paid-for']);
  await pipeline.confirm();
  assert.equal(count('sign'), 0);

  const paidFor = direct({ paysFor: () => true });
  await paidFor.pipeline.prepare(INTENT);
  assert.equal(paidFor.pipeline.getState().prepared?.blocked, false);
});

test('a review with a stop is never signed, whatever the stop is, pressed once, twice or after it grew old', async () => {
  const jtest = TESTNET.tokens[1]!;
  const full = Array.from({ length: 815 }, () => 1n);
  const stops: [string, Parts, TransferIntent][] = [
    ['recipient-is-token', { prepare: (intent) => ({ handle: 'h1', simulation: recordedTransfer(intent.to, intent.units), expiresAtLedger: 1, recipient: 'token' }) }, INTENT],
    ['recipient-needs-memo', { prepare: (intent) => ({ handle: 'h1', simulation: recordedTransfer(intent.to, intent.units), expiresAtLedger: 1, recipient: 'memo-account' }) }, INTENT],
    ['does-not-match', { prepare: (intent) => ({ handle: 'h1', simulation: recordedTransfer(intent.to, intent.units + 1n), expiresAtLedger: 1, recipient: 'account' }) }, INTENT],
    ['does-not-match', { prepare: (intent) => ({ handle: 'h1', simulation: recordedTransfer(intent.to, intent.units), expiresAtLedger: 1, recipient: 'account' }) }, { ...INTENT, token: jtest }],
    ['unverified', { prepare: (intent) => ({ handle: 'h1', simulation: { ...recordedTransfer(intent.to, intent.units), auth: [] }, expiresAtLedger: 1, recipient: 'account' }) }, INTENT],
    ['unverified', { prepare: (intent) => ({ handle: 'h1', simulation: { ...recordedTransfer(intent.to, intent.units), moves: [] }, expiresAtLedger: 1, recipient: 'account' }) }, INTENT],
    ['not-paid-for', { paysFor: () => false }, INTENT],
    ['over-limit', { rules: withRules([MAIN, LIMIT], [20_000_000n]).option }, { ...INTENT, units: 30_000_001n }],
    ['limit-full', { rules: withRules([MAIN, LIMIT], full).option }, { ...INTENT, units: 1n }],
  ];
  for (const [code, parts, intent] of stops) {
    const { pipeline, count, advance } = direct(parts);
    await pipeline.prepare(intent);
    const prepared = pipeline.getState().prepared;
    assert.equal(pipeline.getState().phase, 'ready', code);
    assert.equal(prepared?.blocked, true, code);
    assert.ok(prepared?.risks.some((risk) => risk.code === code && risk.level === 'block'), code);
    await pipeline.confirm();
    await pipeline.confirm();
    advance(90_000);
    await pipeline.confirm();
    assert.equal(pipeline.getState().phase, 'ready', code);
    assert.equal(pipeline.getState().prepared, prepared, code);
    assert.equal(count('sign'), 0, code);
    assert.equal(count('submit'), 0, code);
    assert.equal(count('prepare'), 1, code);
    // The signature that waited is dropped when the review is left.
    pipeline.reset();
    assert.equal(count('discard'), 1, code);
  }
});

test('rules: one unit more than the limit leaves is stopped, and "anyway" must be said as exactly that', async () => {
  const limited = () => withRules([MAIN, LIMIT], [20_000_000n]).option;
  const fits = direct({ rules: limited() });
  await fits.pipeline.prepare({ ...INTENT, units: 30_000_000n });
  assert.equal(fits.pipeline.getState().prepared?.blocked, false);
  const over = direct({ rules: limited() });
  await over.pipeline.prepare({ ...INTENT, units: 30_000_001n });
  assert.deepEqual(codesOf(over.pipeline), ['block:over-limit']);
  // Anything but the plain yes does not open it.
  for (const pastLimit of [1, 'true', {}, false, undefined]) {
    const { pipeline } = direct({ rules: limited() });
    await pipeline.prepare({ ...INTENT, units: 30_000_001n, pastLimit: pastLimit as unknown as boolean });
    assert.equal(pipeline.getState().prepared?.blocked, true, String(pastLimit));
  }
  const onPurpose = direct({ rules: limited() });
  await onPurpose.pipeline.prepare({ ...INTENT, units: 30_000_001n, pastLimit: true });
  assert.deepEqual(codesOf(onPurpose.pipeline), ['caution:over-limit-on-purpose']);
});

test('rules: a limit whose list of payments is full stops a payment that would fit, and "anyway" does not open it', async () => {
  const full = Array.from({ length: 815 }, () => 1n);
  const { pipeline, count } = direct({ rules: withRules([MAIN, LIMIT], full).option });
  await pipeline.prepare({ ...INTENT, units: 1n, pastLimit: true });
  const rule = pipeline.getState().prepared?.rule;
  assert.equal(rule?.limit?.full, true);
  assert.equal(rule?.limit?.left, 50_000_000n - 815n);
  assert.deepEqual(codesOf(pipeline), ['block:limit-full']);
  await pipeline.confirm();
  assert.equal(count('sign'), 0);
  // One entry fewer and it goes through.
  const room = direct({ rules: withRules([MAIN, LIMIT], full.slice(1)).option });
  await room.pipeline.prepare({ ...INTENT, units: 1n });
  assert.equal(room.pipeline.getState().prepared?.blocked, false);
});

test('rules: when the limit cannot be read, or the balance, nothing is previewed', async () => {
  const { option } = withRules([MAIN, LIMIT]);
  const unread = direct({ rules: { ...option, port: { list: option.port.list, limit: async () => { throw new TypeError('Failed to fetch'); } } } });
  await unread.pipeline.prepare(INTENT);
  assert.equal(unread.pipeline.getState().phase, 'failed');
  assert.equal(unread.pipeline.getState().error?.kind, 'network');
  assert.equal(unread.pipeline.getState().prepared, null);
  assert.deepEqual(unread.log, []);

  const noBalance = direct({ balance: async () => { throw new TypeError('Failed to fetch'); }, rules: withRules([MAIN]).option });
  await noBalance.pipeline.prepare(INTENT);
  assert.equal(noBalance.pipeline.getState().error?.kind, 'network');
  assert.deepEqual(noBalance.log, []);
});

test('rules: a limit that was set while the review lay open is found when it is prepared again', async () => {
  const rules: WalletRule[] = [MAIN];
  const { option } = withRules(rules, [20_000_000n]);
  const { pipeline, given, count, advance } = direct({ rules: option });
  await pipeline.prepare({ ...INTENT, units: 40_000_000n });
  assert.deepEqual(pipeline.getState().prepared?.rule, { id: 0, limit: null });
  assert.equal(pipeline.getState().prepared?.blocked, false);
  rules.push(LIMIT);
  advance(90_000);
  await pipeline.confirm();
  assert.equal(pipeline.getState().refreshed, true);
  assert.equal(pipeline.getState().prepared?.rule?.id, 4);
  assert.deepEqual(codesOf(pipeline), ['block:over-limit']);
  assert.deepEqual(given.map((one) => one.named), [{ ruleId: 0 }, { ruleId: 4 }]);
  await pipeline.confirm();
  assert.equal(count('sign'), 0);
});

test('after a closed prompt the balance is read again: funds that are gone by then end the payment', async () => {
  let balance = 20_000_000_000n;
  let reads = 0;
  const { pipeline, count } = direct({ balance: async () => { reads++; return balance; }, sign: () => Promise.reject(cancelled()) });
  await pipeline.prepare(INTENT);
  balance = UNITS - 1n;
  await pipeline.confirm();
  assert.equal(reads, 2);
  assert.equal(pipeline.getState().phase, 'failed');
  assert.equal(pipeline.getState().error?.kind, 'not-enough-funds');
  assert.equal(pipeline.getState().prepared, null);
  assert.equal(count('prepare'), 1);
  assert.equal(count('submit'), 0);
});

test('a prompt the browser refused to open is treated like a closed one: nothing sent, ready for the next press', async () => {
  let first = true;
  const refused = () => Object.assign(new Error('The device prompt was refused by the browser'), { name: 'PromptBlocked' });
  const { pipeline, log } = direct({ sign: () => { if (first) { first = false; return Promise.reject(refused()); } return Promise.resolve(CALL); } });
  await pipeline.prepare(INTENT);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'ready');
  assert.equal(pipeline.getState().error?.kind, 'prompt-blocked');
  assert.deepEqual(log, ['prepare', 'sign h1', 'prepare']);
  await pipeline.confirm();
  assert.equal(pipeline.getState().phase, 'done');
  assert.deepEqual(log.slice(3), ['sign h2', 'submit']);
});

test('a preview that cannot be read at all fails with its own reason, also when the signature cannot be dropped', async () => {
  const broken = { ...recordedTransfer(), auth: undefined } as unknown as SimulationRecord;
  const { pipeline, log } = direct({
    prepare: () => ({ handle: 'h1', simulation: broken, expiresAtLedger: 1, recipient: 'account' }),
    discard: () => { throw new Error('already gone'); },
  });
  await pipeline.prepare(INTENT);
  assert.equal(pipeline.getState().phase, 'failed');
  assert.equal(pipeline.getState().prepared, null);
  assert.doesNotMatch(pipeline.getState().error?.detail ?? '', /already gone/);
  assert.deepEqual(log, ['prepare', 'discard h1']);
  await pipeline.confirm();
  assert.deepEqual(log, ['prepare', 'discard h1']);
});

test('a failed payment leaves nothing to press: the next one is prepared from the start', async () => {
  const { pipeline, log, paid } = setup({ submit: async () => { throw Object.assign(new Error('403 not-covered'), { name: 'SponsorRefused' }); } });
  await pipeline.prepare(INTENT);
  await pipeline.confirm();
  assert.equal(pipeline.getState().error?.kind, 'sponsor-refused');
  assert.equal(pipeline.getState().prepared, null);
  await pipeline.confirm();
  assert.deepEqual(log, ['prepare account 125000000', 'sign h1', 'submit']);
  await pipeline.prepare({ ...INTENT, to: OTHER_ACCOUNT });
  assert.equal(pipeline.getState().phase, 'ready');
  assert.equal(pipeline.getState().error, null);
  assert.equal(pipeline.getState().result, null);
  assert.deepEqual(paid, []);
});
