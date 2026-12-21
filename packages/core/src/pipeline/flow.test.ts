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
