import test from 'node:test';
import assert from 'node:assert/strict';
import { createActivity, readTokenEvent } from './index.ts';
import type { ActivityPort, ActivitySaved, TokenEvent } from './index.ts';
import { encodeStrKey } from '../address/strkey.ts';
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

// Contracts that are on no list. Made up: byte patterns nobody deployed.
const strangerContract = (n: number) => encodeStrKey('contract', new Uint8Array(32).fill(100 + n));
const stranger = (ledger: number, contract = SOME_CONTRACT, topics: (string | null)[] = ['transfer', ACCOUNT, WALLET]) => event(ledger, topics, 5n, contract);

test('an event of a listed token in a form the wallet does not know is left out', () => {
  assert.equal(readTokenEvent({ ...received(10), id: '' }, WALLET, TOKENS), null);
  assert.equal(readTokenEvent({ ...received(10), ledger: 10.5 }, WALLET, TOKENS), null);
  assert.equal(readTokenEvent({ ...received(10), ledger: -3 }, WALLET, TOKENS), null);
  assert.equal(readTokenEvent({ ...received(10), hash: hashOf(10).toUpperCase() }, WALLET, TOKENS), null);
  assert.equal(readTokenEvent({ ...received(10), hash: `${hashOf(10)}0` }, WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(11, []), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(12, ['transfer', WALLET]), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(13, ['transfer', WALLET, 'not an address']), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(14, ['burn', OTHER_WALLET]), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(15, ['Transfer', ACCOUNT, WALLET]), WALLET, TOKENS), null);
  assert.equal(readTokenEvent(event(16, [null, ACCOUNT, WALLET]), WALLET, TOKENS), null);
  // Without a list there is no token an event could belong to.
  assert.equal(readTokenEvent(received(17), WALLET, []), null);
});

test('an amount of nothing, a missing closing time and a payment to the wallet itself are still read', () => {
  const nothing = readTokenEvent(received(20, 0n), WALLET, TOKENS);
  assert.deepEqual(nothing && [nothing.kind, nothing.units], ['received', 0n]);
  for (const closedAt of [null, Number.NaN, Number.POSITIVE_INFINITY]) {
    const undated = readTokenEvent({ ...sent(21), closedAt }, WALLET, TOKENS);
    assert.deepEqual(undated && [undated.kind, undated.at], ['sent', null]);
  }
  // Paid from the wallet to the wallet: it left the wallet first, so it reads as sent.
  const toItself = readTokenEvent(event(22, ['transfer', WALLET, WALLET]), WALLET, TOKENS);
  assert.deepEqual(toItself && [toItself.kind, toItself.other], ['sent', WALLET]);
  // Another wallet's contract as the sender is as good as an account.
  const fromWallet = readTokenEvent(event(23, ['transfer', OTHER_WALLET, WALLET]), WALLET, TOKENS);
  assert.deepEqual(fromWallet && [fromWallet.kind, fromWallet.other], ['received', OTHER_WALLET]);
  // Further topics change nothing.
  const made = readTokenEvent(event(24, ['mint', WALLET, 'extra', null]), WALLET, TOKENS);
  assert.deepEqual(made && [made.kind, made.other], ['made', null]);
});

test('what an unlisted contract writes about others, about funds leaving, or in an unknown form is not noted', async () => {
  const odd: TokenEvent[] = [
    stranger(1100, SOME_CONTRACT, ['transfer', WALLET, ACCOUNT]),
    stranger(1101, SOME_CONTRACT, ['transfer', WALLET, WALLET]),
    stranger(1102, SOME_CONTRACT, ['transfer', ACCOUNT, OTHER_WALLET]),
    stranger(1103, SOME_CONTRACT, ['mint', OTHER_WALLET]),
    stranger(1104, SOME_CONTRACT, ['mint', ACCOUNT, WALLET]),
    stranger(1105, SOME_CONTRACT, ['burn', WALLET]),
    stranger(1106, SOME_CONTRACT, ['approve', ACCOUNT, WALLET]),
    stranger(1107, SOME_CONTRACT, [null, ACCOUNT, WALLET]),
    stranger(1108, ACCOUNT),
    stranger(1109, 'not a contract'),
    stranger(1110, SOME_CONTRACT.toLowerCase()),
    { ...stranger(1111), id: '' },
    { ...stranger(1112), ledger: 0 },
    { ...stranger(1113), ledger: 1113.5 },
  ];
  const { port } = setup([]);
  port.events = async () => odd;
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000 });
  await activity.read();
  assert.deepEqual([activity.getState().unlisted, activity.getState().items, activity.getState().error], [[], [], null]);
});

test('an event that is delivered twice is shown once and counted once', async () => {
  const { port } = setup([stranger(1500), stranger(1500), received(1600), received(1600)]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000 });
  await activity.read();
  assert.deepEqual(activity.getState().items.map((item) => item.ledger), [1600]);
  assert.deepEqual(activity.getState().unlisted, [{ contract: SOME_CONTRACT, events: 1, ledger: 1500 }]);

  // Also when a stretch is asked for again after its neighbour was too large.
  const uneven = setup([stranger(1010), received(1020), sent(1240)], { oldest: 1000, latest: 1249 }, 100);
  const again = createActivity({ port: uneven.port, wallet: WALLET, tokens: TOKENS, span: 200, minSpan: 50, parallel: 2 });
  await again.read();
  const state = again.getState();
  assert.deepEqual([state.complete, state.error, state.covered], [true, null, 1]);
  assert.deepEqual(state.items.map((item) => item.ledger), [1240, 1020]);
  assert.deepEqual(state.unlisted, [{ contract: SOME_CONTRACT, events: 1, ledger: 1010 }]);
});

test('unlisted contracts are kept with the rest, taken back on the next visit and counted on from there', async () => {
  const all = [stranger(1500), stranger(1900)];
  const { port, state } = setup(all);
  let kept: ActivitySaved | null = null;
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000, onSave: (saved) => { kept = saved; } });
  await activity.read();
  const saved = JSON.parse(JSON.stringify(kept)) as ActivitySaved;
  assert.deepEqual(saved.unlisted, [{ contract: SOME_CONTRACT, events: 2, ledger: 1900 }]);

  const again = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000, saved });
  assert.deepEqual(again.getState().unlisted, [{ contract: SOME_CONTRACT, events: 2, ledger: 1900 }]);
  state.range = { oldest: 1040, latest: 2039 };
  all.push(stranger(2030));
  await again.read();
  assert.deepEqual(again.getState().unlisted, [{ contract: SOME_CONTRACT, events: 3, ledger: 2030 }]);
});

test('unlisted contracts from storage are checked one by one', () => {
  const good = { contract: SOME_CONTRACT, events: 2, ledger: 1500 };
  const saved = {
    from: 1200, to: 1800, items: [],
    unlisted: [
      good,
      { ...good, events: 9 },                             // the same contract a second time
      { ...good, contract: XLM.contract },                // a listed token is not a stranger
      { ...good, contract: ACCOUNT },                     // an account is not a contract
      { ...good, contract: 'https://example.test' },
      { ...good, contract: strangerContract(1).toLowerCase() },
      { ...good, contract: 7 },
      { ...good, contract: strangerContract(2), events: 0 },
      { ...good, contract: strangerContract(3), events: 1.5 },
      { ...good, contract: strangerContract(4), events: '2' },
      { ...good, contract: strangerContract(5), ledger: 1800 },  // one past the stretch that was read
      { ...good, contract: strangerContract(6), ledger: 1199 },
      { ...good, contract: strangerContract(7), ledger: '1500' },
      { contract: strangerContract(8), events: 1, ledger: 1200 },  // the first ledger of the stretch
      { contract: strangerContract(9), events: 1, ledger: 1799 },  // the last one
      null, 'text', 5,
    ],
  };
  const { port } = setup([]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, saved });
  assert.deepEqual(activity.getState().unlisted, [
    { contract: strangerContract(9), events: 1, ledger: 1799 },
    good,
    { contract: strangerContract(8), events: 1, ledger: 1200 },
  ]);
  // A list of strangers that is no list does not cost the items that came with it.
  const item = { id: 'a', kind: 'sent', token: XLM.contract, units: '5', other: ACCOUNT, ledger: 1500, at: 1, hash: hashOf(1500) };
  for (const unlisted of ['text', 7, null, { 0: good }]) {
    const kept = createActivity({ port, wallet: WALLET, tokens: TOKENS, saved: { from: 1200, to: 1800, items: [item], unlisted } }).getState();
    assert.deepEqual([kept.items.map((entry) => entry.id), kept.unlisted], [['a'], []]);
  }
});

test('at most fifty unlisted contracts are kept, the latest ones', async () => {
  const many = Array.from({ length: 55 }, (_, n) => stranger(1100 + n, strangerContract(n)));
  const { port } = setup(many);
  let kept: ActivitySaved | null = null;
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000, onSave: (saved) => { kept = saved; } });
  await activity.read();
  const shown = activity.getState().unlisted;
  assert.equal(shown.length, 50);
  assert.deepEqual([shown[0]?.ledger, shown[49]?.ledger], [1154, 1105]);
  assert.equal((kept as ActivitySaved | null)?.unlisted?.length, 50);

  // From storage: no more than fifty are taken, however many are there.
  const stored = Array.from({ length: 60 }, (_, n) => ({ contract: strangerContract(n), events: 1, ledger: 1200 + n }));
  const restored = createActivity({ port, wallet: WALLET, tokens: TOKENS, saved: { from: 1200, to: 1800, items: [], unlisted: stored } });
  assert.equal(restored.getState().unlisted.length, 50);
});

test('an unlisted contract whose events the network no longer keeps leaves the list', async () => {
  const { port, state } = setup([stranger(1500), stranger(1900, strangerContract(1))]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000 });
  await activity.read();
  assert.equal(activity.getState().unlisted.length, 2);
  state.range = { oldest: 1600, latest: 1999 };
  await activity.read();
  assert.deepEqual(activity.getState().unlisted, [{ contract: strangerContract(1), events: 1, ledger: 1900 }]);
});

test('storage that refuses to keep anything does not stop the read', async () => {
  const { port } = setup([received(1100), sent(1950)]);
  let tried = 0;
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 500, onSave: () => { tried += 1; throw new Error('The storage is full.'); } });
  await activity.read();
  const state = activity.getState();
  assert.ok(tried > 0);
  assert.deepEqual([state.status, state.complete, state.error, state.items.length], ['ready', true, null, 2]);
});

test('a range of ledgers that makes no sense ends the read before anything is asked for', async () => {
  for (const range of [{ oldest: 0, latest: 10 }, { oldest: 10, latest: 9 }, { oldest: 1.5, latest: 10 }, { oldest: 5, latest: Number.NaN }, { oldest: -4, latest: -2 }]) {
    const { port, asked } = setup([], range);
    const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS });
    await activity.read();
    const state = activity.getState();
    assert.deepEqual([state.status, state.complete, state.covered, asked.length], ['ready', false, 0, 0]);
    assert.match(state.error?.detail ?? '', /range of ledgers/);
  }
  // One single ledger is a range.
  const { port, asked } = setup([sent(5)], { oldest: 5, latest: 5 });
  const single = createActivity({ port, wallet: WALLET, tokens: TOKENS });
  await single.read();
  assert.deepEqual(asked, [[5, 6]]);
  assert.deepEqual([single.getState().complete, single.getState().covered, single.getState().items.length], [true, 1, 1]);
});

test('a network that cannot be reached leaves what storage had, says why, and the next read starts clean', async () => {
  const saved = { from: 1200, to: 1800, items: [{ id: 'a', kind: 'sent', token: XLM.contract, units: '5', other: ACCOUNT, ledger: 1500, at: 1, hash: hashOf(1500) }] };
  const { port, asked } = setup([]);
  const range = port.range;
  port.range = async () => { throw new TypeError('Failed to fetch'); };
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000, saved });
  const heard: [string, string | null][] = [];
  const stop = activity.subscribe(() => { heard.push([activity.getState().status, activity.getState().error?.kind ?? null]); });
  await activity.read();
  assert.deepEqual(heard, [['reading', null], ['ready', 'network']]);
  assert.equal(activity.getState().error?.safeToRetry, true);
  assert.deepEqual(activity.getState().items.map((item) => item.id), ['a']);
  assert.equal(asked.length, 0);

  port.range = range;
  heard.length = 0;
  await activity.read();
  assert.deepEqual(heard[0], ['reading', null]); // the old reason is gone as soon as reading starts again
  assert.deepEqual([activity.getState().error, activity.getState().complete], [null, true]);
  assert.deepEqual(asked, [[1800, 2000], [1000, 1200]]);

  // Someone who stopped listening hears nothing more.
  stop();
  heard.length = 0;
  await activity.read();
  assert.deepEqual(heard, []);
});

test('the service\'s own words for "too much" halve the stretch as well, and the smallest size is never above the first', async () => {
  const worded = setup([received(1005), sent(1990)]);
  const events = worded.port.events;
  worded.port.events = async (wallet, tokens, from, to) => {
    if (to - from > 250) { worded.asked.push([from, to]); throw new Error('request exceeded processing limit threshold'); }
    return events(wallet, tokens, from, to);
  };
  const activity = createActivity({ port: worded.port, wallet: WALLET, tokens: TOKENS, span: 1000, minSpan: 100, parallel: 1 });
  await activity.read();
  assert.deepEqual([activity.getState().complete, activity.getState().error, activity.getState().items.length], [true, null, 2]);
  assert.deepEqual(worded.asked.slice(0, 3), [[1000, 2000], [1500, 2000], [1750, 2000]]);

  // With a first size below the usual smallest one there is nothing to halve to.
  const small = setup([sent(1990)], undefined, 60);
  const stuck = createActivity({ port: small.port, wallet: WALLET, tokens: TOKENS, span: 100, parallel: 1 });
  await stuck.read();
  assert.deepEqual(small.asked, [[1900, 2000]]);
  assert.ok(stuck.getState().error);
});

test('a stretch from storage that reaches back past what the network keeps is cut to it', async () => {
  const item = { id: 'a', kind: 'sent', token: XLM.contract, units: '5', other: ACCOUNT, ledger: 950, at: 1, hash: hashOf(950) };
  const saved = { from: 900, to: 1500, items: [item, { ...item, id: 'b', ledger: 1400, hash: hashOf(1400) }], unlisted: [{ contract: SOME_CONTRACT, events: 1, ledger: 940 }] };
  const { port, asked } = setup([]);
  let kept: ActivitySaved | null = null;
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000, saved, onSave: (next) => { kept = next; } });
  assert.deepEqual(activity.getState().items.map((entry) => entry.id), ['b', 'a']);
  await activity.read();
  assert.deepEqual(asked, [[1500, 2000]]);
  const state = activity.getState();
  assert.deepEqual([state.items.map((entry) => entry.id), state.unlisted, state.complete, state.covered], [['b'], [], true, 1]);
  const last = kept as ActivitySaved | null;
  assert.deepEqual([last?.from, last?.to, last?.items.map((entry) => entry.id)], [1000, 2000, ['b']]);
});

test('items from storage at the edges of what is allowed', () => {
  const good = { id: 'a', kind: 'sent', token: XLM.contract, units: '5', other: ACCOUNT, ledger: 1500, at: 1, hash: hashOf(1500) };
  const saved = {
    from: 1200, to: 1800,
    items: [
      { ...good, id: 'first', ledger: 1200 },
      { ...good, id: 'last', ledger: 1799 },
      { ...good, id: 'past', ledger: 1800 },
      { ...good, id: 'before', ledger: 1199 },
      { ...good, id: 'half', ledger: 1500.5 },
      { ...good, id: 'zero', units: '0' },
      { ...good, id: 'long', units: '9'.repeat(39) },
      { ...good, id: 'longer', units: '9'.repeat(40) },
      { ...good, id: 'none', units: '' },
      { ...good, id: 'spaced', units: ' 5' },
      { ...good, id: 'undated', at: 'yesterday' },
      { ...good, id: 'to-itself', other: WALLET },
      { ...good, id: 'from-itself', kind: 'received', other: WALLET },
      { ...good, id: 'made', kind: 'made', other: null },
      { ...good, id: 'destroyed-by', kind: 'destroyed' },
      { ...good, id: '' },
      { ...good, id: 7 },
    ],
  };
  const { port } = setup([]);
  const items = createActivity({ port, wallet: WALLET, tokens: TOKENS, saved }).getState().items;
  assert.deepEqual(items.map((item) => item.id).sort(), ['first', 'last', 'long', 'made', 'to-itself', 'undated', 'zero']);
  assert.equal(items.find((item) => item.id === 'long')?.units, 10n ** 39n - 1n);
  assert.equal(items.find((item) => item.id === 'undated')?.at, null);

  // The stretch itself: it starts above nothing, in whole ledgers, and does not end before it starts.
  for (const stretch of [{ from: 0, to: 1800 }, { from: -5, to: 1800 }, { from: 1200.5, to: 1800 }, { from: 1200, to: 1800.5 }, { from: '1200', to: 1800 }, { from: 1801, to: 1800 }]) {
    assert.deepEqual(createActivity({ port, wallet: WALLET, tokens: TOKENS, saved: { ...saved, ...stretch } }).getState().items, []);
  }
});

test('within one ledger the later event comes first, and an event seen again replaces itself', async () => {
  const at = (id: string, units: bigint): TokenEvent => ({ ...received(1500, units), id });
  const { port } = setup([at('0000001500-1', 1n), at('0000001500-3', 3n), at('0000001500-2', 2n), sent(1400), at('0000001500-1', 1n)]);
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000 });
  await activity.read();
  assert.deepEqual(activity.getState().items.map((item) => item.units), [3n, 2n, 1n, 10_000_000n]);
});

test('a closed wallet asks the network for nothing', async () => {
  const { port, asked } = setup([sent(1500)]);
  let ranges = 0;
  const range = port.range;
  port.range = async () => { ranges += 1; return range(); };
  const activity = createActivity({ port, wallet: WALLET, tokens: TOKENS, span: 1000 });
  activity.dispose();
  await activity.read();
  assert.deepEqual([ranges, asked.length, activity.getState().status], [0, 0, 'idle']);
});
