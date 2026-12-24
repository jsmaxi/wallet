import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlow } from './flow.ts';
import type { FlowSteps, Reviewed } from './flow.ts';

// The payment tests in pipeline.test.ts cover the flow's timing, staleness and failure paths.
// These tests show that the flow itself knows nothing about payments.

type Note = Reviewed<string> & { words: number };

function setup(change: Partial<FlowSteps<string, Note>> = {}) {
  const log: string[] = [];
  let handles = 0;
  const flow = createFlow<string, Note>({
    prepare: async (intent) => {
      const text = intent.trim();
      if (!text) throw Object.assign(new Error('Nothing to sign.'), { name: 'ValidationError' });
      log.push(`prepare ${text}`);
      return { handle: `h${++handles}`, review: { intent: text, blocked: text.includes('forbidden'), words: text.split(' ').length } };
    },
    sign: async (handle) => { log.push(`sign ${handle}`); return { func: 'FUNC', auth: [handle] }; },
    discard: (handle) => { log.push(`discard ${handle}`); },
    submit: async (call) => { log.push(`submit ${call.auth.join()}`); return { hash: 'HASH', ledger: 7 }; },
    ...change,
  }, { now: () => 5000, staleAfterMs: 1000 });
  return { flow, log };
}

test('flow: any kind of request goes through prepare, sign and submit', async () => {
  const done: string[] = [];
  const { flow, log } = setup({ done: (review, result) => { done.push(`${review.intent} in ledger ${result.ledger}`); } });
  await flow.prepare('  add a rule ');
  assert.deepEqual(flow.getState().prepared, { intent: 'add a rule', blocked: false, words: 3, preparedAt: 5000, staleAt: 6000 });
  await flow.confirm();
  assert.equal(flow.getState().phase, 'done');
  assert.deepEqual(flow.getState().result, { hash: 'HASH', ledger: 7 });
  assert.deepEqual(log, ['prepare add a rule', 'sign h1', 'submit h1']);
  assert.deepEqual(done, ['add a rule in ledger 7']);
});

test('flow: a blocked review cannot be confirmed, and its signature is dropped on reset', async () => {
  const { flow, log } = setup();
  await flow.prepare('a forbidden thing');
  await flow.confirm();
  assert.equal(flow.getState().phase, 'ready');
  flow.reset();
  assert.deepEqual(log, ['prepare a forbidden thing', 'discard h1']);
  assert.equal(flow.getState().phase, 'idle');
});

test('flow: a failure after the network confirmed does not change the outcome', async () => {
  const { flow } = setup({ done: () => { throw new Error('could not remember it'); } });
  await flow.prepare('pay');
  await flow.confirm();
  assert.equal(flow.getState().phase, 'done');
  assert.equal(flow.getState().error, null);
});

test('flow: a request that cannot be prepared is explained, with nothing to drop', async () => {
  const { flow, log } = setup();
  await flow.prepare('   ');
  assert.equal(flow.getState().phase, 'failed');
  assert.equal(flow.getState().error?.kind, 'invalid-input');
  assert.deepEqual(log, []);
});

test('flow: a second look runs after the network confirmed and its finding is kept', async () => {
  const seen: string[] = [];
  let release: (finding: string) => void = () => {};
  const flow = createFlow<string, Note, string>({
    prepare: async (intent) => ({ handle: 'h', review: { intent, blocked: false, words: 1 } }),
    sign: async () => ({ func: 'FUNC', auth: [] }),
    discard: () => {},
    submit: async () => ({ hash: 'HASH', ledger: 7 }),
    verify: (review, result) => new Promise<string>((resolve) => { release = (finding) => resolve(`${finding} for ${review.intent} in ${result.ledger}`); }),
  });
  flow.subscribe(() => { const s = flow.getState(); seen.push(`${s.phase}${s.verifying ? ' verifying' : ''}${s.finding ? ' found' : ''}`); });
  await flow.prepare('change');
  const confirmed = flow.confirm();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(flow.getState().phase, 'done');
  assert.equal(flow.getState().verifying, true);
  assert.equal(flow.getState().finding, null);
  release('as promised');
  await confirmed;
  assert.equal(flow.getState().verifying, false);
  assert.equal(flow.getState().finding, 'as promised for change in 7');
  assert.deepEqual(seen.slice(-2), ['done verifying', 'done found']);
  // Starting again clears the finding.
  flow.reset();
  assert.equal(flow.getState().finding, null);
});

test('flow: a second look that fails leaves the confirmation standing', async () => {
  const flow = createFlow<string, Note, string>({
    prepare: async (intent) => ({ handle: 'h', review: { intent, blocked: false, words: 1 } }),
    sign: async () => ({ func: 'FUNC', auth: [] }),
    discard: () => {},
    submit: async () => ({ hash: 'HASH', ledger: 7 }),
    verify: async () => { throw new Error('fetch failed'); },
  });
  await flow.prepare('change');
  await flow.confirm();
  const state = flow.getState();
  assert.equal(state.phase, 'done');
  assert.deepEqual(state.result, { hash: 'HASH', ledger: 7 });
  assert.equal(state.error, null);
  assert.equal(state.verifying, false);
  assert.ok(state.verifyError);
});

test('flow: without a second look nothing is said to be verifying', async () => {
  const { flow } = setup();
  await flow.prepare('pay');
  await flow.confirm();
  assert.equal(flow.getState().verifying, false);
  assert.equal(flow.getState().finding, null);
  assert.equal(flow.getState().verifyError, null);
});

// ---------------------------------------------------------------------------------------------
// The flow by itself: what a late answer may still write, what is dropped and when, and what
// a press does in each phase.
// ---------------------------------------------------------------------------------------------

/** A promise that is settled by hand, to hold a step open in the middle. */
function gate<T>(): { promise: Promise<T>; open: (value: T) => void; fail: (error: unknown) => void } {
  let open!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => { open = resolve; fail = reject; });
  return { promise, open, fail };
}

const turn = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });
const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });
const closedPrompt = (): Error => named('PromptCancelled', 'The device prompt was closed');

/** Like `setup`, with a clock that can be moved and a second look. */
function timed(change: Partial<FlowSteps<string, Note, string>> = {}) {
  const log: string[] = [];
  const clock = { at: 5000 };
  let handles = 0;
  const flow = createFlow<string, Note, string>({
    prepare: async (intent) => { log.push(`prepare ${intent}`); return { handle: `h${++handles}`, review: { intent, blocked: intent.includes('forbidden'), words: 1 } }; },
    sign: async (handle) => { log.push(`sign ${handle}`); return { func: 'FUNC', auth: [handle] }; },
    discard: (handle) => { log.push(`discard ${handle}`); },
    submit: async (call) => { log.push(`submit ${call.auth.join()}`); return { hash: 'HASH', ledger: 7 }; },
    ...change,
  }, { now: () => clock.at, staleAfterMs: 1000 });
  return { flow, log, clock };
}

test('flow: before anything was prepared, a press and a reset do nothing wrong', async () => {
  const { flow, log } = setup();
  assert.deepEqual(flow.getState(), { phase: 'idle', prepared: null, result: null, error: null, refreshed: false, verifying: false, finding: null, verifyError: null });
  await flow.confirm();
  flow.reset();
  assert.equal(flow.getState().phase, 'idle');
  assert.deepEqual(log, []);
});

test('flow: a review is current up to the last millisecond, and old from the next one on', async () => {
  const { flow, log, clock } = timed();
  await flow.prepare('pay');
  clock.at = 5999;
  await flow.confirm();
  assert.equal(flow.getState().phase, 'done');
  assert.deepEqual(log, ['prepare pay', 'sign h1', 'submit h1']);

  const late = timed();
  await late.flow.prepare('pay');
  late.clock.at = 6000;
  await late.flow.confirm();
  assert.equal(late.flow.getState().phase, 'ready');
  assert.equal(late.flow.getState().refreshed, true);
  assert.deepEqual(late.flow.getState().prepared, { intent: 'pay', blocked: false, words: 1, preparedAt: 6000, staleAt: 7000 });
  assert.deepEqual(late.log, ['prepare pay', 'discard h1', 'prepare pay']);
  // The second press signs the new one, and "prepared again" is no longer said.
  await late.flow.confirm();
  assert.equal(late.flow.getState().phase, 'done');
  assert.equal(late.flow.getState().refreshed, false);
  assert.deepEqual(late.log.slice(3), ['sign h2', 'submit h2']);
});

test('flow: an old review that is blocked is neither signed nor prepared again', async () => {
  const { flow, log, clock } = timed();
  await flow.prepare('a forbidden thing');
  clock.at = 99_000;
  await flow.confirm();
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(flow.getState().refreshed, false);
  assert.deepEqual(log, ['prepare a forbidden thing']);
});

test('flow: an old review that comes back blocked, or not at all, cannot be confirmed afterwards', async () => {
  let times = 0;
  const blocked = timed({ prepare: async (intent) => ({ handle: `h${++times}`, review: { intent, blocked: times > 1, words: 1 } }) });
  await blocked.flow.prepare('pay');
  blocked.clock.at = 6000;
  await blocked.flow.confirm();
  assert.equal(blocked.flow.getState().prepared?.blocked, true);
  await blocked.flow.confirm();
  assert.equal(blocked.flow.getState().phase, 'ready');
  assert.deepEqual(blocked.log, ['discard h1']);

  let first = true;
  const gone = timed({ prepare: async (intent) => { if (!first) throw named('SimulationFailed', 'HostError'); first = false; return { handle: 'h1', review: { intent, blocked: false, words: 1 } }; } });
  await gone.flow.prepare('pay');
  gone.clock.at = 6000;
  await gone.flow.confirm();
  assert.equal(gone.flow.getState().phase, 'failed');
  assert.equal(gone.flow.getState().error?.kind, 'would-fail');
  assert.equal(gone.flow.getState().prepared, null);
  assert.equal(gone.flow.getState().refreshed, true);
  await gone.flow.confirm();
  assert.deepEqual(gone.log, ['discard h1']);
});

test('flow: two presses in the same turn open one prompt and send one transaction', async () => {
  const { flow, log } = timed();
  await flow.prepare('pay');
  const first = flow.confirm();
  const second = flow.confirm();
  await Promise.all([first, second]);
  assert.equal(flow.getState().phase, 'done');
  assert.deepEqual(log, ['prepare pay', 'sign h1', 'submit h1']);
  // A press on a finished payment does not send it again.
  await flow.confirm();
  assert.equal(log.length, 3);
});

test('flow: the prompt is asked for inside the press, before the phase is told to anyone', async () => {
  const order: string[] = [];
  const hold = gate<{ func: string; auth: string[] }>();
  const { flow } = timed({ sign: () => { order.push('sign'); return hold.promise; } });
  await flow.prepare('pay');
  flow.subscribe(() => { order.push(flow.getState().phase); });
  const confirmed = flow.confirm();
  assert.deepEqual(order, ['sign', 'signing']);
  hold.open({ func: 'FUNC', auth: [] });
  await confirmed;
  assert.deepEqual(order, ['sign', 'signing', 'submitting', 'done']);
});

test('flow: when preparing again after a closed prompt fails, that failure is what is shown', async () => {
  let first = true;
  const { flow, log } = timed({
    prepare: async (intent) => { if (!first) throw new TypeError('Failed to fetch'); first = false; return { handle: 'h1', review: { intent, blocked: false, words: 1 } }; },
    sign: async () => { throw closedPrompt(); },
  });
  await flow.prepare('pay');
  await flow.confirm();
  const state = flow.getState();
  assert.equal(state.phase, 'failed');
  assert.equal(state.error?.kind, 'network');
  assert.equal(state.prepared, null);
  await flow.confirm();
  assert.deepEqual(log, []);
});

test('flow: a prompt closed several times in a row prepares anew each time, one handle per prompt', async () => {
  let closes = 2;
  const { flow, log } = timed({ sign: async (handle) => { if (closes-- > 0) throw closedPrompt(); return { func: 'FUNC', auth: [handle] }; } });
  await flow.prepare('pay');
  await flow.confirm();
  assert.equal(flow.getState().error?.kind, 'prompt-cancelled');
  await flow.confirm();
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(flow.getState().error?.kind, 'prompt-cancelled');
  await flow.confirm();
  assert.equal(flow.getState().phase, 'done');
  assert.equal(flow.getState().error, null);
  // A signed handle is never dropped: it is used up.
  assert.deepEqual(log, ['prepare pay', 'prepare pay', 'prepare pay', 'submit h3']);
});

test('flow: a failed signature that is not a closed prompt ends it, with nothing left to press or to drop', async () => {
  const { flow, log } = timed({ sign: async () => { throw new Error('the device gave no usable answer'); } });
  await flow.prepare('pay');
  await flow.confirm();
  assert.equal(flow.getState().phase, 'failed');
  assert.equal(flow.getState().error?.kind, 'unknown');
  assert.equal(flow.getState().error?.safeToRetry, false);
  assert.equal(flow.getState().prepared, null);
  await flow.confirm();
  flow.reset();
  assert.deepEqual(log, ['prepare pay']);
  assert.equal(flow.getState().error, null);
});

test('flow: the step after confirmation gets the review as it was shown, and is not run when sending fails', async () => {
  const seen: unknown[] = [];
  const good = timed({ done: (review, result) => { seen.push(review, result); } });
  await good.flow.prepare('pay');
  await good.flow.confirm();
  assert.deepEqual(seen, [{ intent: 'pay', blocked: false, words: 1, preparedAt: 5000, staleAt: 6000 }, { hash: 'HASH', ledger: 7 }]);

  let ran = 0;
  const bad = timed({ submit: async () => { throw named('OutcomeUnknown', 'Transaction abc was not confirmed in time.'); }, done: () => { ran++; }, verify: async () => { ran++; return 'looked'; } });
  await bad.flow.prepare('pay');
  await bad.flow.confirm();
  assert.equal(bad.flow.getState().phase, 'failed');
  assert.equal(bad.flow.getState().error?.kind, 'not-confirmed');
  assert.equal(bad.flow.getState().verifying, false);
  assert.equal(ran, 0);
});

test('flow: while signing or sending, neither a new request nor starting over gets in', async () => {
  const signing = gate<{ func: string; auth: string[] }>();
  const sending = gate<{ hash: string; ledger: number }>();
  const { flow, log } = timed({ sign: () => signing.promise, submit: () => sending.promise });
  await flow.prepare('pay');
  const confirmed = flow.confirm();
  assert.equal(flow.getState().phase, 'signing');
  await flow.prepare('something else');
  flow.reset();
  await flow.confirm();
  assert.equal(flow.getState().phase, 'signing');
  signing.open({ func: 'FUNC', auth: [] });
  await turn();
  assert.equal(flow.getState().phase, 'submitting');
  await flow.prepare('something else');
  flow.reset();
  await flow.confirm();
  assert.equal(flow.getState().phase, 'submitting');
  assert.equal(flow.getState().prepared?.intent, 'pay');
  sending.open({ hash: 'HASH', ledger: 7 });
  await confirmed;
  assert.equal(flow.getState().phase, 'done');
  assert.deepEqual(log, ['prepare pay']);
});

test('flow: of two requests the later one is kept, whichever answer arrives first, and the other signature is dropped', async () => {
  const slow = gate<{ handle: string; review: Note }>();
  const { flow, log } = timed({
    prepare: (intent) => intent === 'slow' ? slow.promise : Promise.resolve({ handle: 'fast-handle', review: { intent, blocked: false, words: 1 } }),
  });
  const first = flow.prepare('slow');
  await flow.prepare('fast');
  assert.equal(flow.getState().prepared?.intent, 'fast');
  slow.open({ handle: 'slow-handle', review: { intent: 'slow', blocked: false, words: 1 } });
  await first;
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(flow.getState().prepared?.intent, 'fast');
  assert.deepEqual(log, ['discard slow-handle']);
  await flow.confirm();
  assert.deepEqual(log, ['discard slow-handle', 'sign fast-handle', 'submit fast-handle']);
});

test('flow: a request that was overtaken and then fails does not put its failure over the newer review', async () => {
  const slow = gate<{ handle: string; review: Note }>();
  const { flow } = timed({
    prepare: (intent) => intent === 'slow' ? slow.promise : Promise.resolve({ handle: 'h', review: { intent, blocked: false, words: 1 } }),
  });
  const first = flow.prepare('slow');
  await flow.prepare('fast');
  slow.fail(new TypeError('Failed to fetch'));
  await first;
  assert.equal(flow.getState().phase, 'ready');
  assert.equal(flow.getState().error, null);
  assert.equal(flow.getState().prepared?.intent, 'fast');
});

test('flow: starting over while preparing: the late answer is dropped and writes nothing', async () => {
  const slow = gate<{ handle: string; review: Note }>();
  const { flow, log } = timed({ prepare: () => slow.promise });
  const preparing = flow.prepare('pay');
  assert.equal(flow.getState().phase, 'preparing');
  await flow.confirm();
  flow.reset();
  slow.open({ handle: 'late', review: { intent: 'pay', blocked: false, words: 1 } });
  await preparing;
  assert.equal(flow.getState().phase, 'idle');
  assert.equal(flow.getState().prepared, null);
  assert.deepEqual(log, ['discard late']);
  await flow.confirm();
  assert.deepEqual(log, ['discard late']);
});

test('flow: a new request drops the review that was waiting, and clears an old failure', async () => {
  const { flow, log } = timed({ prepare: async (intent) => { if (intent === 'bad') throw named('ValidationError', 'no'); return { handle: `for ${intent}`, review: { intent, blocked: false, words: 1 } }; } });
  await flow.prepare('bad');
  assert.equal(flow.getState().error?.kind, 'invalid-input');
  await flow.prepare('one');
  assert.equal(flow.getState().error, null);
  await flow.prepare('two');
  assert.deepEqual(log, ['discard for one']);
  await flow.confirm();
  assert.deepEqual(log, ['discard for one', 'sign for two', 'submit for two']);
});

test('flow: a signature that cannot be dropped does not stop the flow', async () => {
  const { flow } = timed({ discard: () => { throw new Error('already gone'); } });
  await flow.prepare('one');
  await flow.prepare('two');
  assert.equal(flow.getState().prepared?.intent, 'two');
  flow.reset();
  assert.equal(flow.getState().phase, 'idle');
  await flow.prepare('three');
  flow.dispose();
  assert.equal(flow.getState().prepared?.intent, 'three');
});

test('flow: a second look that arrives after starting over, or after a new request, is not written', async () => {
  const look = gate<string>();
  const { flow } = timed({ verify: () => look.promise });
  await flow.prepare('pay');
  const confirmed = flow.confirm();
  await turn();
  assert.equal(flow.getState().verifying, true);
  // A finished payment can be left while it is still looked at.
  flow.reset();
  assert.equal(flow.getState().verifying, false);
  look.open('as promised');
  await confirmed;
  assert.equal(flow.getState().phase, 'idle');
  assert.equal(flow.getState().finding, null);

  const again = gate<string>();
  const next = timed({ verify: () => again.promise });
  await next.flow.prepare('pay');
  const sent = next.flow.confirm();
  await turn();
  await next.flow.prepare('another');
  again.fail(new TypeError('Failed to fetch'));
  await sent;
  assert.equal(next.flow.getState().phase, 'ready');
  assert.equal(next.flow.getState().prepared?.intent, 'another');
  assert.equal(next.flow.getState().result, null);
  assert.equal(next.flow.getState().verifyError, null);
});

test('flow: closed while the prompt is open: the signature is not sent', async () => {
  const signing = gate<{ func: string; auth: string[] }>();
  const { flow, log } = timed({ sign: () => signing.promise });
  await flow.prepare('pay');
  let told = 0;
  flow.subscribe(() => { told++; });
  const confirmed = flow.confirm();
  assert.equal(told, 1);
  flow.dispose();
  signing.open({ func: 'FUNC', auth: ['h1'] });
  await confirmed;
  assert.deepEqual(log, ['prepare pay']);
  assert.equal(flow.getState().phase, 'signing');
  assert.equal(told, 1);
});

test('flow: closed while sending: the outcome is told to nobody and nothing runs after it', async () => {
  const sending = gate<{ hash: string; ledger: number }>();
  let after = 0;
  const { flow } = timed({ submit: () => sending.promise, done: () => { after++; }, verify: async () => { after++; return 'looked'; } });
  await flow.prepare('pay');
  const confirmed = flow.confirm();
  await turn();
  assert.equal(flow.getState().phase, 'submitting');
  flow.dispose();
  sending.open({ hash: 'HASH', ledger: 7 });
  await confirmed;
  assert.equal(flow.getState().phase, 'submitting');
  assert.equal(flow.getState().result, null);
  assert.equal(after, 0);
});

test('flow: closed with a review waiting: its signature is dropped once, and nothing can be started again', async () => {
  const { flow, log } = timed();
  await flow.prepare('pay');
  flow.dispose();
  flow.dispose();
  await flow.confirm();
  await flow.prepare('again');
  flow.reset();
  assert.deepEqual(log, ['prepare pay', 'discard h1']);
  assert.equal(flow.getState().phase, 'ready');
});

test('flow: a listener may stop listening, or add another, while it is being told', async () => {
  const { flow } = timed();
  const seen: string[] = [];
  const stop = flow.subscribe(() => { seen.push(`first ${flow.getState().phase}`); stop(); flow.subscribe(() => { seen.push(`late ${flow.getState().phase}`); }); });
  flow.subscribe(() => { seen.push(`second ${flow.getState().phase}`); });
  await flow.prepare('pay');
  assert.deepEqual(seen, ['first preparing', 'second preparing', 'second ready', 'late ready']);
});

test('flow: without a clock of its own a review stays current for a minute and a half', async () => {
  const flow = createFlow<string, Note>({
    prepare: async (intent) => ({ handle: 'h', review: { intent, blocked: false, words: 1 } }),
    sign: async () => ({ func: 'FUNC', auth: [] }), discard: () => {}, submit: async () => ({ hash: 'HASH', ledger: 7 }),
  });
  const before = Date.now();
  await flow.prepare('pay');
  const prepared = flow.getState().prepared;
  assert.ok(prepared && prepared.preparedAt >= before && prepared.preparedAt <= Date.now());
  assert.equal((prepared?.staleAt ?? 0) - (prepared?.preparedAt ?? 0), 90_000);
});
