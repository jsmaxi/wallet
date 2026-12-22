import test from 'node:test';
import assert from 'node:assert/strict';
import { createActivity, readTokenEvent } from './index.ts';
import type { ActivityPort, ActivitySaved, TokenEvent } from './index.ts';
import { TESTNET } from '../network/index.ts';
import { ACCOUNT, OTHER_ACCOUNT, OTHER_WALLET, SOME_CONTRACT, WALLET, XLM } from '../testing/fixtures.ts';

const TOKENS = TESTNET.tokens;
const SECOND = TOKENS[1] ?? XLM;
const hashOf = (ledger: number) => ledger.toString(16).padStart(64, '0');

function event(ledger: number, topics: (string | null)[], amount: bigint | null = 10_000_000n, contract = XLM.contract): TokenEvent {
  return { id: `${String(ledger).padStart(10, '0')}-0`, ledger, closedAt: ledger * 5000, hash: hashOf(ledger), contract, topics, amount };
}
const received = (ledger: number, units = 10_000_000n) => event(ledger, ['transfer', ACCOUNT, WALLET, 'native'], units);
const sent = (ledger: number, units = 10_000_000n) => event(ledger, ['transfer', WALLET, OTHER_ACCOUNT, 'native'], units);

test('a token event is read as received, sent, made or destroyed', () => {
  const got = readTokenEvent(received(500, 25n), WALLET, TOKENS);
  assert.deepEqual(got && [got.kind, got.other, got.units, got.token.symbol, got.ledger, got.at, got.hash], ['received', ACCOUNT, 25n, 'XLM', 500, 2_500_000, hashOf(500)]);
  const paid = readTokenEvent(sent(501), WALLET, TOKENS);
  assert.deepEqual(paid && [paid.kind, paid.other], ['sent', OTHER_ACCOUNT]);
  const made = readTokenEvent(event(502, ['mint', WALLET], 7n, SECOND.contract), WALLET, TOKENS);
  assert.deepEqual(made && [made.kind, made.other, made.token.symbol], ['made', null, SECOND.symbol]);
  const gone = readTokenEvent(event(503, ['burn', WALLET], 7n, SECOND.contract), WALLET, TOKENS);
  assert.deepEqual(gone && [gone.kind, gone.other], ['destroyed', null]);
});

test('an event that says nothing about this wallet\'s money is left out', () => {
  // Any contract can write an event that names any address.
  assert.equal(readTokenEvent(event(1, ['transfer', ACCOUNT, WALLET], 5n, SOME_CONTRACT), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(2, ['transfer', ACCOUNT, OTHER_WALLET]), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(3, ['mint', OTHER_WALLET]), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(4, ['approve', WALLET, ACCOUNT]), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(5, ['transfer', ACCOUNT, WALLET], null), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(6, ['transfer', ACCOUNT, WALLET], -1n), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(7, ['transfer', null, WALLET]), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(8, ['transfer', 'not an address', WALLET]), WALLET, TOKENS), null);
  assert.equal(readTokenEvent({ ...received(9), hash: 'abc' }, WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(0, ['transfer', ACCOUNT, WALLET]), WALLET, TOKENS), null);
});

function setup(events: TokenEvent[], range = { oldest: 1000, latest: 1999 }, most = Infinity) {
  const asked: [number, number][] = [];
  const state = { range, fail: null as Error | null, most };
  const port: ActivityPort = {
    range: async () => state.range,
    async events(wallet, tokens, from, to) {
      assert.equal(wallet, WALLET);
      assert.equal(tokens, TOKENS);
      asked.push([from, to]);
      if (state.fail) throw state.fail;
      if (to - from > state.most) throw Object.assign(new Error('too much'), { name: 'TooMuchToRead' });
      return events.filter((item) => item.ledger >= from && item.ledger < to);
    },
  };
  return { port, asked, state };
}

/** Every ledger from `from` up to `to` was asked for exactly once. */
function coversOnce(asked: [number, number][], from: number, to: number): void {
  const sorted = [...asked].sort((a, b) => a[0] - b[0]);
  let at = from;
  for (const [start, end] of sorted) {
    assert.equal(start, at);
    assert.ok(end > start);
    at = end;
  }
  assert.equal(at, to);
}

test('everything the network keeps is read, newest first, in one piece', async () => {
  const { port, asked } = setup([received(1005), sent(1500), received(1998), event(1700, ['transfer', ACCOUNT, OTHER_WALLET])]);
  const seen: number[] = [];
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 300, parallel: 2 });
  activity.subscribe(() => { seen.push(activity.getState().covered); });
  assert.equal(activity.getState().status, 'idle');
  await activity.read();
  const state = activity.getState();
  assert.deepEqual(state.items.map((item) => [item.ledger, item.kind]), [[1998, 'received'], [1500, 'sent'], [1005, 'received']]);
  assert.deepEqual([state.status, state.complete, state.covered, state.error], ['ready', true, 1, null]);
  assert.deepEqual(asked.slice(0, 2), [[1700, 2000], [1400, 1700]]);
  coversOnce(asked, 1000, 2000);
  assert.ok(seen.some((share) => share > 0 && share < 1)); // the screen hears how far it is
});

test('a stretch the service calls too large is tried again at half the size', async () => {
  const { port, asked } = setup([received(1005), sent(1990)], undefined, 100);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 400, minSpan: 50, parallel: 1 });
  await activity.read();
  const state = activity.getState();
  assert.deepEqual([state.complete, state.error, state.items.length], [true, null, 2]);
  assert.deepEqual(asked.slice(0, 3), [[1600, 2000], [1800, 2000], [1900, 2000]]);
  coversOnce(asked.filter(([from, to]) => to - from <= 100), 1000, 2000);
});

test('too large at the smallest size ends the read with what was found', async () => {
  const { port } = setup([sent(1990)], undefined, 10);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 100, minSpan: 50, parallel: 1 });
  await activity.read();
  const state = activity.getState();
  assert.equal(state.status, 'ready');
  assert.equal(state.complete, false);
  assert.ok(state.error);
});

test('a failed read keeps what was found, and the next one goes on from there', async () => {
  const { port, asked, state } = setup([received(1100), sent(1950)]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 250, parallel: 1 });
  let calls = 0;
  const events = port.events;
  port.events = async (...args) => {
    calls += 1;
    if (calls === 3) state.fail = new Error('The network did not answer.');
    return events(...args);
  };
  await activity.read();
  const first = activity.getState();
  assert.deepEqual(first.items.map((item) => item.ledger), [1950]);
  assert.deepEqual([first.complete, first.covered], [false, 0.5]);
  assert.ok(first.error);

  state.fail = null;
  asked.length = 0;
  await activity.read();
  const second = activity.getState();
  assert.deepEqual(second.items.map((item) => item.ledger), [1950, 1100]);
  assert.deepEqual([second.complete, second.error], [true, null]);
  coversOnce(asked, 1000, 1500); // nothing is read twice
});

test('a later read asks only for what is new', async () => {
  const all = [received(1100), sent(1950)];
  const { port, asked, state } = setup(all);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 500 });
  await activity.read();
  asked.length = 0;
  state.range = { oldest: 1040, latest: 2039 };
  all.push(received(2030));
  await activity.read();
  assert.deepEqual(asked, [[2000, 2040]]);
  assert.deepEqual(activity.getState().items.map((item) => item.ledger), [2030, 1950, 1100]);
  assert.equal(activity.getState().complete, true);

  // What the network no longer keeps leaves the list as well.
  asked.length = 0;
  state.range = { oldest: 1200, latest: 2039 };
  await activity.read();
  assert.deepEqual(asked, []);
  assert.deepEqual(activity.getState().items.map((item) => item.ledger), [2030, 1950]);
});

test('calls made while a read is running share it', async () => {
  const { port, asked } = setup([sent(1500)]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000 });
  await Promise.all([activity.read(), activity.read(), activity.read()]);
  assert.equal(asked.length, 1);
});

test('what was read is handed over for keeping and taken back on the next visit', async () => {
  const { port, asked } = setup([received(1100), sent(1950), event(1960, ['mint', WALLET], 7n, SECOND.contract)]);
  let kept: ActivitySaved | null = null;
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 500, onSave: (saved) => { kept = saved; } });
  await activity.read();
  const saved = JSON.parse(JSON.stringify(kept)) as ActivitySaved; // it must survive being stored as text
  assert.deepEqual([saved.from, saved.to, saved.items.length], [1000, 2000, 3]);

  asked.length = 0;
  const again = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 500, saved });
  assert.deepEqual(again.getState().items.map((item) => [item.ledger, item.kind, item.units]), [[1960, 'made', 7n], [1950, 'sent', 10_000_000n], [1100, 'received', 10_000_000n]]);
  await again.read();
  assert.deepEqual(asked, []);
  assert.equal(again.getState().complete, true);
});

test('what comes back from storage is checked before it is shown', async () => {
  const good = { id: 'a', kind: 'sent', token: XLM.contract, units: '5', other: ACCOUNT, ledger: 1500, at: 1, hash: hashOf(1500) };
  const saved = {
    from: 1200, to: 1800,
    items: [
      good,
      { ...good, id: 'b', kind: 'stolen' },
      { ...good, id: 'c', token: SOME_CONTRACT },
      { ...good, id: 'd', units: '-5' },
      { ...good, id: 'e', units: 5 },
      { ...good, id: 'f', other: 'https://example.test' },
      { ...good, id: 'g', hash: '../../x' },
      { ...good, id: 'h', ledger: 2500 },
      { ...good, id: 'i', other: null },
      { ...good, id: 'j', kind: 'made' },
      null, 'text',
    ],
  };
  const { port, asked } = setup([]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000, saved });
  assert.deepEqual(activity.getState().items.map((item) => item.id), ['a']);
  await activity.read();
  assert.deepEqual(asked, [[1800, 2000], [1000, 1200]]);

  for (const nonsense of [null, 'text', 7, [], { from: 5 }, { from: 9, to: 3, items: [] }, { from: 1, to: 2, items: 'x' }]) {
    assert.deepEqual(createActivity({ port, wallet: WALLET, tokens: TOKENS, saved: nonsense }).getState().items, []);
  }
});

test('a visit from too long ago is dropped and everything is read afresh', async () => {
  const saved = { from: 100, to: 900, items: [{ id: 'a', kind: 'sent', token: XLM.contract, units: '5', other: ACCOUNT, ledger: 500, at: 1, hash: hashOf(500) }] };
  const { port, asked } = setup([sent(1500)]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000, saved });
  await activity.read();
  assert.deepEqual(activity.getState().items.map((item) => item.ledger), [1500]);
  coversOnce(asked, 1000, 2000);

  // The same when the network started over and its ledgers are below what was read.
  const ahead = { from: 5000, to: 6000, items: [] };
  const fresh = setup([sent(1500)]);
  const restarted = createActivity({ port: fresh.port, wallet: WALLET, tokens: TOKENS, span: 1000, saved: ahead });
  await restarted.read();
  coversOnce(fresh.asked, 1000, 2000);
});

test('only the newest items are kept', async () => {
  const { port } = setup([sent(1100), sent(1200), sent(1300), sent(1400)]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000, keep: 2 });
  await activity.read();
  assert.deepEqual(activity.getState().items.map((item) => item.ledger), [1400, 1300]);
});

test('after dispose nothing is reported', async () => {
  const { port } = setup([sent(1500)]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 100 });
  let heard = 0;
  activity.subscribe(() => { heard += 1; });
  const reading = activity.read();
  activity.dispose();
  await reading;
  assert.equal(heard, 1); // the "reading" that was set before
  assert.deepEqual(activity.getState().items, []);
});
