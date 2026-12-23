import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from './index.ts';
import type { AccountPort, Wallet } from '../account/index.ts';
import { OTHER_WALLET } from '../testing/fixtures.ts';

// Contract address from the SEP-23 specification's examples.
const ADDRESS = 'CA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUWDA';
const WALLET: Wallet = { address: ADDRESS, passkeyId: 'passkey-1' };

type Calls = { restore: number; create: string[]; signIn: number; signOut: number; only: (Wallet | undefined)[]; open: Wallet[] };

function fakeAccount(overrides: Partial<AccountPort> = {}): { account: AccountPort; calls: Calls } {
  const calls: Calls = { restore: 0, create: [], signIn: 0, signOut: 0, only: [], open: [] };
  const account: AccountPort = {
    restore: async () => { calls.restore++; return overrides.restore ? overrides.restore() : null; },
    create: async (label) => { calls.create.push(label); return overrides.create ? overrides.create(label) : WALLET; },
    signIn: async (only) => { calls.signIn++; calls.only.push(only); return overrides.signIn ? overrides.signIn(only) : WALLET; },
    open: async (wallet) => { calls.open.push(wallet); return overrides.open ? overrides.open(wallet) : wallet; },
    signOut: async () => { calls.signOut++; if (overrides.signOut) await overrides.signOut(); },
  };
  return { account, calls };
}

const cancelled = () => Object.assign(new Error('The operation either timed out or was not allowed.'), { name: 'NotAllowedError' });

/** A promise that is settled by hand, to hold an action open in the middle. */
function gate<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open!: (value: T) => void;
  const promise = new Promise<T>((resolve) => { open = resolve; });
  return { promise, open };
}

test('starts as "starting" and becomes signed out when there is nothing to restore', async () => {
  const { account } = fakeAccount();
  const session = createSession(account);
  assert.deepEqual(session.getState(), { status: 'starting', wallet: null, busy: null, error: null });
  await session.start();
  assert.deepEqual(session.getState(), { status: 'signed-out', wallet: null, busy: null, error: null });
});

test('a remembered wallet is reopened without any action', async () => {
  const { account } = fakeAccount({ restore: async () => WALLET });
  const session = createSession(account);
  await session.start();
  assert.equal(session.getState().status, 'signed-in');
  assert.deepEqual(session.getState().wallet, WALLET);
});

test('start runs once, however often it is called', async () => {
  const { account, calls } = fakeAccount();
  const session = createSession(account);
  await Promise.all([session.start(), session.start(), session.start()]);
  await session.start();
  assert.equal(calls.restore, 1);
});

test('a failed start leaves the wallet signed out with an explanation, and can be retried', async () => {
  let fail = true;
  const { account, calls } = fakeAccount({
    restore: async () => { if (fail) throw new TypeError('Failed to fetch'); return WALLET; },
  });
  const session = createSession(account);
  await session.start();
  assert.equal(session.getState().status, 'signed-out');
  assert.equal(session.getState().error?.kind, 'network');
  fail = false;
  await session.retryStart();
  assert.equal(calls.restore, 2);
  assert.equal(session.getState().status, 'signed-in');
  assert.equal(session.getState().error, null);
});

test('creating a wallet signs in and passes the label on', async () => {
  const { account, calls } = fakeAccount();
  const session = createSession(account);
  await session.start();
  const seen: (string | null)[] = [];
  session.subscribe(() => seen.push(session.getState().busy));
  await session.create('Testnet wallet');
  assert.deepEqual(calls.create, ['Testnet wallet']);
  assert.deepEqual(seen, ['creating', null]);
  assert.equal(session.getState().status, 'signed-in');
  assert.deepEqual(session.getState().wallet, WALLET);
});

test('a cancelled passkey prompt leaves everything as it was, with a calm explanation', async () => {
  const { account } = fakeAccount({ create: async () => { throw cancelled(); }, signIn: async () => { throw cancelled(); } });
  const session = createSession(account);
  await session.start();
  await session.create('x');
  assert.equal(session.getState().status, 'signed-out');
  assert.equal(session.getState().busy, null);
  assert.equal(session.getState().error?.kind, 'prompt-cancelled');
  assert.equal(session.getState().error?.safeToRetry, true);
  await session.signIn();
  assert.equal(session.getState().error?.kind, 'prompt-cancelled');
  session.clearError();
  assert.equal(session.getState().error, null);
});

test('the next action clears the previous error', async () => {
  let first = true;
  const { account } = fakeAccount({ signIn: async () => { if (first) { first = false; throw cancelled(); } return WALLET; } });
  const session = createSession(account);
  await session.start();
  await session.signIn();
  assert.ok(session.getState().error);
  await session.signIn();
  assert.equal(session.getState().error, null);
  assert.equal(session.getState().status, 'signed-in');
});

test('only one thing runs at a time', async () => {
  const hold = gate<Wallet>();
  const { account, calls } = fakeAccount({ create: () => hold.promise });
  const session = createSession(account);
  await session.start();
  const creating = session.create('a');
  await session.create('b');
  await session.signIn();
  await session.signOut();
  assert.deepEqual(calls.create, ['a']);
  assert.equal(calls.signIn, 0);
  assert.equal(calls.signOut, 0);
  assert.equal(session.getState().busy, 'creating');
  hold.open(WALLET);
  await creating;
  assert.equal(session.getState().status, 'signed-in');
});

test('actions that make no sense in the current state do nothing', async () => {
  const { account, calls } = fakeAccount({ restore: async () => WALLET });
  const session = createSession(account);
  await session.create('too early');
  await session.signIn();
  assert.deepEqual(calls.create, []);
  await session.start();
  await session.create('already in');
  await session.signIn();
  await session.retryStart();
  assert.deepEqual(calls.create, []);
  assert.equal(calls.signIn, 0);
  assert.equal(calls.restore, 1);
});

test('signing out closes the wallet, signing in opens it again', async () => {
  const { account, calls } = fakeAccount({ restore: async () => WALLET });
  const session = createSession(account);
  await session.start();
  await session.signOut();
  assert.equal(calls.signOut, 1);
  assert.deepEqual(session.getState(), { status: 'signed-out', wallet: null, busy: null, error: null });
  await session.signOut();
  assert.equal(calls.signOut, 1);
  await session.signIn();
  assert.equal(session.getState().status, 'signed-in');
});

test('a failed sign-out keeps the wallet open and says why', async () => {
  const { account } = fakeAccount({ restore: async () => WALLET, signOut: async () => { throw new Error('storage is unavailable'); } });
  const session = createSession(account);
  await session.start();
  await session.signOut();
  assert.equal(session.getState().status, 'signed-in');
  assert.equal(session.getState().error?.kind, 'unknown');
});

test('a wallet with a bad address is never opened', async () => {
  for (const bad of [
    { address: 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ', passkeyId: 'p' }, // an account, not a contract
    { address: ADDRESS.slice(0, 55) + 'B', passkeyId: 'p' },                                 // damaged
    { address: '', passkeyId: 'p' },
    { address: ADDRESS, passkeyId: '' },
  ]) {
    const { account } = fakeAccount({ create: async () => bad, restore: async () => bad });
    const session = createSession(account);
    await session.start();
    assert.equal(session.getState().status, 'signed-out', JSON.stringify(bad));
    assert.ok(session.getState().error);
    await session.create('x');
    assert.equal(session.getState().status, 'signed-out');
    assert.equal(session.getState().wallet, null);
  }
});

test('listeners are told about every change and can stop listening', async () => {
  const { account } = fakeAccount();
  const session = createSession(account);
  let count = 0;
  const stop = session.subscribe(() => { count++; });
  await session.start();
  assert.equal(count, 1);
  await session.signIn();
  assert.equal(count, 3);
  stop();
  await session.signOut();
  assert.equal(count, 3);
});

test('a wallet opened by a recovery is taken as signed in, after the same address check', () => {
  const { account } = fakeAccount();
  const session = createSession(account);
  // Not before the start check has finished: only a signed-out session takes a wallet.
  session.adopt(WALLET);
  assert.equal(session.getState().status, 'starting');
  return session.start().then(() => {
    session.adopt({ address: 'not an address', passkeyId: 'p' });
    assert.equal(session.getState().status, 'signed-out');
    assert.ok(session.getState().error);
    session.adopt(WALLET);
    assert.deepEqual(session.getState().wallet, WALLET);
    assert.equal(session.getState().status, 'signed-in');
    assert.equal(session.getState().error, null);
  });
});

// A second wallet, with its own passkey.
const OTHER: Wallet = { address: OTHER_WALLET, passkeyId: 'passkey-2' };

test('a wallet this browser knows takes the place of the open one, without a sign-in', async () => {
  const { account, calls } = fakeAccount({ restore: async () => WALLET });
  const session = createSession(account);
  await session.start();
  const going = session.switchTo(OTHER);
  assert.equal(session.getState().busy, 'switching');
  assert.deepEqual(session.getState().wallet, WALLET);
  await going;
  assert.deepEqual(session.getState(), { status: 'signed-in', wallet: OTHER, busy: null, error: null });
  assert.deepEqual(calls.open, [OTHER]);
  assert.equal(calls.signIn, 0);
});

test('switching to the wallet that is open does nothing, and so does switching while signed out', async () => {
  const { account, calls } = fakeAccount();
  const session = createSession(account);
  await session.start();
  await session.switchTo(OTHER);
  await session.createAnother('no wallet is open');
  await session.signInAnother();
  assert.equal(session.getState().status, 'signed-out');
  await session.signIn();
  await session.switchTo(WALLET);
  assert.deepEqual(calls.open, []);
  assert.deepEqual(calls.create, []);
  assert.equal(calls.signIn, 1);
});

test('a switch that fails leaves the earlier wallet open and says why', async () => {
  const { account } = fakeAccount({ restore: async () => WALLET, open: async () => { throw new TypeError('Failed to fetch'); } });
  const session = createSession(account);
  await session.start();
  await session.switchTo(OTHER);
  const state = session.getState();
  assert.equal(state.status, 'signed-in');
  assert.deepEqual(state.wallet, WALLET);
  assert.equal(state.busy, null);
  assert.equal(state.error?.kind, 'network');
});

test('a switch never ends in another wallet than the one chosen, or in one with a bad address', async () => {
  const wrong = fakeAccount({ restore: async () => WALLET, open: async () => WALLET });
  const session = createSession(wrong.account);
  await session.start();
  await session.switchTo(OTHER);
  assert.deepEqual(session.getState().wallet, WALLET);
  assert.notEqual(session.getState().error, null);
  await session.switchTo({ address: 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ', passkeyId: 'passkey-3' });
  assert.deepEqual(session.getState().wallet, WALLET);
  assert.deepEqual(wrong.calls.open, [OTHER]);
});

test('another wallet is created or opened with a passkey while one is open', async () => {
  const { account, calls } = fakeAccount({ restore: async () => WALLET, create: async () => OTHER });
  const session = createSession(account);
  await session.start();
  const making = session.createAnother('second');
  assert.equal(session.getState().busy, 'creating');
  assert.equal(session.getState().status, 'signed-in');
  await making;
  assert.deepEqual(session.getState().wallet, OTHER);
  assert.deepEqual(calls.create, ['second']);
  await session.signInAnother();
  assert.deepEqual(session.getState().wallet, WALLET);
  assert.deepEqual(calls.only, [undefined]);
});

test('a closed device prompt while adding a wallet keeps the open wallet', async () => {
  const { account } = fakeAccount({ restore: async () => WALLET, create: async () => { throw cancelled(); }, signIn: async () => { throw cancelled(); } });
  const session = createSession(account);
  await session.start();
  await session.createAnother('second');
  assert.deepEqual(session.getState().wallet, WALLET);
  assert.equal(session.getState().error?.kind, 'prompt-cancelled');
  await session.signInAnother();
  assert.deepEqual(session.getState().wallet, WALLET);
  assert.equal(session.getState().status, 'signed-in');
});

test('signing in can name the one wallet whose passkey is asked for', async () => {
  const { account, calls } = fakeAccount();
  const session = createSession(account);
  await session.start();
  await session.signIn(OTHER);
  assert.deepEqual(calls.only, [OTHER]);
});
