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

// ---------------------------------------------------------------------------------------------
// What the account provider hands back is checked every time, an open wallet is never replaced
// by accident, and an action that is not allowed right now leaves no trace.
// ---------------------------------------------------------------------------------------------

/** A session with a wallet open, and a count of what the listeners were told. */
async function opened(overrides: Partial<AccountPort> = {}) {
  const { account, calls } = fakeAccount({ restore: async () => WALLET, ...overrides });
  const session = createSession(account);
  await session.start();
  const seen: string[] = [];
  session.subscribe(() => { const s = session.getState(); seen.push(`${s.status}/${s.busy ?? '-'}/${s.error ? s.error.kind : '-'}`); });
  return { session, calls, seen };
}

test('an address the provider returns untidy is kept tidy, and nothing but the address and the passkey is kept', async () => {
  const untidy = { address: ` ${ADDRESS.toLowerCase()}\n`, passkeyId: 'passkey-1', seed: 'something that must not stay', label: 'x' } as Wallet;
  for (const how of ['restore', 'create', 'signIn', 'adopt'] as const) {
    const { account } = fakeAccount(how === 'adopt' ? {} : { [how]: async () => untidy });
    const session = createSession(account);
    await session.start();
    if (how === 'create') await session.create('x');
    if (how === 'signIn') await session.signIn();
    if (how === 'adopt') session.adopt(untidy);
    assert.equal(session.getState().status, 'signed-in', how);
    assert.deepEqual(session.getState().wallet, WALLET, how);
    assert.deepEqual(Object.keys(session.getState().wallet ?? {}), ['address', 'passkeyId'], how);
  }
});

test('a passkey id that is no text is as bad as a bad address, wherever the wallet comes from', async () => {
  for (const passkeyId of [undefined, null, 7, {}, ['passkey-1']]) {
    const bad = { address: ADDRESS, passkeyId } as unknown as Wallet;
    const { account } = fakeAccount({ restore: async () => bad, signIn: async () => bad });
    const session = createSession(account);
    await session.start();
    assert.equal(session.getState().status, 'signed-out', String(passkeyId));
    assert.equal(session.getState().error?.kind, 'unknown');
    await session.signIn();
    assert.equal(session.getState().wallet, null);
    session.adopt(bad);
    assert.equal(session.getState().status, 'signed-out');
    assert.ok(session.getState().error);
  }
});

test('a bad wallet from the provider never takes the place of the open one', async () => {
  const account = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';
  for (const bad of [{ address: account, passkeyId: 'p' }, { address: OTHER_WALLET.slice(0, 55), passkeyId: 'p' }, { address: OTHER_WALLET, passkeyId: '' }, null as unknown as Wallet]) {
    const { session, seen } = await opened({ create: async () => bad, signIn: async () => bad, open: async () => bad });
    await session.createAnother('second');
    assert.deepEqual(session.getState().wallet, WALLET);
    assert.ok(session.getState().error);
    await session.signInAnother();
    assert.deepEqual(session.getState().wallet, WALLET);
    await session.switchTo(OTHER);
    assert.deepEqual(session.getState(), { status: 'signed-in', wallet: WALLET, busy: null, error: session.getState().error });
    assert.ok(session.getState().error);
    assert.ok(seen.every((line) => line.startsWith('signed-in/')));
  }
});

test('while another wallet is being opened nothing else starts, and the earlier wallet stays the open one until it has', async () => {
  const hold = gate<Wallet>();
  const { session, calls } = await opened({ open: () => hold.promise });
  const switching = session.switchTo(OTHER);
  assert.equal(session.getState().busy, 'switching');
  await session.signOut();
  await session.createAnother('third');
  await session.signInAnother();
  await session.switchTo({ address: OTHER_WALLET, passkeyId: 'passkey-9' });
  await session.create('x');
  await session.signIn();
  await session.retryStart();
  session.adopt(OTHER);
  assert.deepEqual(session.getState(), { status: 'signed-in', wallet: WALLET, busy: 'switching', error: null });
  assert.deepEqual([calls.signOut, calls.create.length, calls.signIn, calls.open.length, calls.restore], [0, 0, 0, 1, 1]);
  hold.open(OTHER);
  await switching;
  assert.deepEqual(session.getState(), { status: 'signed-in', wallet: OTHER, busy: null, error: null });
});

test('while signing out, no wallet is switched to, created or adopted', async () => {
  const hold = gate<void>();
  const { session, calls } = await opened({ signOut: () => hold.promise });
  const leaving = session.signOut();
  assert.equal(session.getState().busy, 'signing-out');
  assert.deepEqual(session.getState().wallet, WALLET);
  await session.switchTo(OTHER);
  await session.createAnother('second');
  await session.signOut();
  session.adopt(OTHER);
  assert.deepEqual([calls.open.length, calls.create.length, calls.signOut], [0, 0, 1]);
  hold.open();
  await leaving;
  assert.deepEqual(session.getState(), { status: 'signed-out', wallet: null, busy: null, error: null });
});

test('a wallet is not adopted over an open one, nor while one is being created', async () => {
  const { session } = await opened();
  session.adopt(OTHER);
  assert.deepEqual(session.getState().wallet, WALLET);

  const hold = gate<Wallet>();
  const { account } = fakeAccount({ create: () => hold.promise });
  const fresh = createSession(account);
  await fresh.start();
  const creating = fresh.create('x');
  fresh.adopt(OTHER);
  assert.equal(fresh.getState().status, 'signed-out');
  assert.equal(fresh.getState().wallet, null);
  hold.open(WALLET);
  await creating;
  assert.deepEqual(fresh.getState().wallet, WALLET);
});

test('an action that does nothing tells no listener and leaves the very same state', async () => {
  const { session, seen } = await opened();
  const before = session.getState();
  await session.create('already in');
  await session.signIn();
  await session.retryStart();
  await session.start();
  await session.switchTo(WALLET);
  session.adopt(OTHER);
  session.clearError();
  assert.equal(session.getState(), before);
  assert.deepEqual(seen, []);
});

test('each action says what is running while it runs, and clears the error of the one before', async () => {
  let fail = true;
  const { session, seen } = await opened({ open: async (wallet) => { if (fail) throw new TypeError('Failed to fetch'); return wallet; } });
  await session.switchTo(OTHER);
  assert.deepEqual(seen, ['signed-in/switching/-', 'signed-in/-/network']);
  fail = false;
  await session.switchTo(OTHER);
  assert.deepEqual(seen.slice(2), ['signed-in/switching/-', 'signed-in/-/-']);
  await session.signInAnother();
  await session.createAnother('second');
  await session.signOut();
  assert.deepEqual(seen.slice(4), ['signed-in/signing-in/-', 'signed-in/-/-', 'signed-in/creating/-', 'signed-in/-/-', 'signed-in/signing-out/-', 'signed-out/-/-']);
  await session.signIn();
  assert.deepEqual(seen.slice(10), ['signed-out/signing-in/-', 'signed-in/-/-']);
});

test('the error of a failed sign-out is cleared by the next try, which then closes the wallet', async () => {
  let fail = true;
  const { session, calls } = await opened({ signOut: async () => { if (fail) throw new Error('storage is unavailable'); } });
  await session.signOut();
  assert.equal(session.getState().busy, null);
  assert.ok(session.getState().error);
  // The wallet is still usable in between.
  await session.switchTo(OTHER);
  assert.deepEqual(session.getState().wallet, OTHER);
  assert.equal(session.getState().error, null);
  fail = false;
  await session.signOut();
  assert.equal(calls.signOut, 2);
  assert.deepEqual(session.getState(), { status: 'signed-out', wallet: null, busy: null, error: null });
});

test('the wallet to switch to is checked and tidied before the provider is asked', async () => {
  const { session, calls } = await opened();
  await session.switchTo({ address: `  ${OTHER_WALLET.toLowerCase()} `, passkeyId: 'passkey-2', extra: 'dropped' } as Wallet);
  assert.deepEqual(calls.open, [OTHER]);
  assert.deepEqual(session.getState().wallet, OTHER);

  const refused = await opened();
  for (const bad of [{ address: OTHER_WALLET, passkeyId: '' }, { address: OTHER_WALLET.slice(1), passkeyId: 'p' }, { address: '', passkeyId: 'p' }]) {
    await refused.session.switchTo(bad);
    assert.deepEqual(refused.session.getState().wallet, WALLET);
    assert.equal(refused.session.getState().error?.kind, 'unknown');
  }
  assert.deepEqual(refused.calls.open, []);
});

test('the start check can be run again from signed out, shows "starting" meanwhile and lets nothing else in', async () => {
  const hold = gate<Wallet | null>();
  let checks = 0;
  const { account, calls } = fakeAccount({ restore: () => (++checks === 1 ? Promise.resolve(null) : hold.promise) });
  const session = createSession(account);
  await session.start();
  assert.equal(session.getState().status, 'signed-out');
  // No failure is needed: a wallet may have been opened elsewhere in the meantime.
  const again = session.retryStart();
  assert.deepEqual(session.getState(), { status: 'starting', wallet: null, busy: null, error: null });
  await session.create('x');
  await session.signIn();
  session.adopt(OTHER);
  const third = session.retryStart();
  const started = session.start();
  assert.deepEqual([calls.create.length, calls.signIn, calls.restore], [0, 0, 2]);
  hold.open(WALLET);
  await Promise.all([again, third, started]);
  assert.deepEqual(session.getState(), { status: 'signed-in', wallet: WALLET, busy: null, error: null });
  assert.equal(calls.restore, 2);
});

test('the start check is not run again while a wallet is being created', async () => {
  const hold = gate<Wallet>();
  const { account, calls } = fakeAccount({ create: () => hold.promise });
  const session = createSession(account);
  await session.start();
  const creating = session.create('x');
  await session.retryStart();
  assert.equal(session.getState().status, 'signed-out');
  assert.equal(session.getState().busy, 'creating');
  assert.equal(calls.restore, 1);
  hold.open(WALLET);
  await creating;
  assert.equal(session.getState().status, 'signed-in');
});

test('a start check that fails a second time says so again, and a wallet can still be opened by hand', async () => {
  const { account, calls } = fakeAccount({ restore: async () => { throw new TypeError('Failed to fetch'); } });
  const session = createSession(account);
  await session.start();
  session.clearError();
  await session.retryStart();
  assert.equal(calls.restore, 2);
  assert.equal(session.getState().status, 'signed-out');
  assert.equal(session.getState().error?.kind, 'network');
  await session.signIn();
  assert.deepEqual(session.getState(), { status: 'signed-in', wallet: WALLET, busy: null, error: null });
});

test('clearing an error tells the listeners once, and a listener may act on what it is told', async () => {
  const { account } = fakeAccount({ signIn: async () => { throw cancelled(); } });
  const session = createSession(account);
  await session.start();
  let told = 0;
  session.subscribe(() => { told++; });
  await session.signIn();
  assert.equal(told, 2);
  session.clearError();
  session.clearError();
  assert.equal(told, 3);
  // A listener that clears every error as it comes: the state settles without one.
  const stop = session.subscribe(() => { if (session.getState().error) session.clearError(); });
  await session.signIn();
  assert.equal(session.getState().error, null);
  assert.equal(session.getState().busy, null);
  stop();
});

test('sign-in to a named wallet: another wallet opening is refused and closed again', async () => {
  const { account, calls } = fakeAccount({ signIn: async () => OTHER });
  const session = createSession(account);
  await session.start();
  await session.signIn(WALLET);
  const state = session.getState();
  assert.equal(state.status, 'signed-out');
  assert.equal(state.wallet, null);
  assert.equal(state.busy, null);
  assert.match(state.error?.detail ?? '', /Another wallet opened than the one that was chosen/);
  assert.equal(calls.signOut, 1, 'what the provider opened is closed, so a reload does not find it');
});

test('sign-in to a named wallet: a provider that cannot close the wrong one still leaves the session signed out', async () => {
  const { account } = fakeAccount({ signIn: async () => OTHER, signOut: async () => { throw new Error('storage is gone'); } });
  const session = createSession(account);
  await session.start();
  await session.signIn(WALLET);
  assert.equal(session.getState().status, 'signed-out');
  assert.match(session.getState().error?.detail ?? '', /Another wallet opened/);
});

test('sign-in to a named wallet: the right wallet opens, however the provider spells its address', async () => {
  for (const spelled of [ADDRESS, ADDRESS.toLowerCase(), ` ${ADDRESS} `]) {
    const { account, calls } = fakeAccount({ signIn: async () => ({ address: spelled, passkeyId: 'passkey-1' }) });
    const session = createSession(account);
    await session.start();
    await session.signIn(WALLET);
    if (session.getState().status === 'signed-in') {
      assert.deepEqual(session.getState().wallet, WALLET);
      assert.equal(calls.signOut, 0);
    } else {
      // A spelling the address reader does not take is refused as not valid, never opened as written.
      assert.match(session.getState().error?.detail ?? '', /not valid/);
    }
  }
  // Lower case is a spelling the reader takes.
  const { account } = fakeAccount({ signIn: async () => ({ address: ADDRESS.toLowerCase(), passkeyId: 'passkey-1' }) });
  const session = createSession(account);
  await session.start();
  await session.signIn(WALLET);
  assert.deepEqual(session.getState().wallet, WALLET);
});

test('sign-in to a named wallet: a wallet that is not valid is never handed to the provider', async () => {
  const { account, calls } = fakeAccount();
  const session = createSession(account);
  await session.start();
  await session.signIn({ address: 'not an address', passkeyId: 'passkey-1' });
  assert.equal(calls.signIn, 0);
  assert.equal(session.getState().status, 'signed-out');
  assert.match(session.getState().error?.detail ?? '', /not valid/);
  // The provider gets the tidy form of the one that is.
  await session.signIn({ address: ADDRESS.toLowerCase(), passkeyId: 'passkey-1' });
  assert.deepEqual(calls.only, [WALLET]);
});

test('sign-in without a named wallet takes whichever the person picked', async () => {
  const { account, calls } = fakeAccount({ signIn: async () => OTHER });
  const session = createSession(account);
  await session.start();
  await session.signIn();
  assert.deepEqual(session.getState().wallet, OTHER);
  assert.deepEqual(calls.only, [undefined]);
  assert.equal(calls.signOut, 0);
});

test('switching: the open wallet named in another spelling is already open', async () => {
  const { account, calls } = fakeAccount();
  const session = createSession(account);
  await session.start();
  await session.signIn();
  const before = session.getState();
  await session.switchTo({ address: ADDRESS.toLowerCase(), passkeyId: 'passkey-1' });
  assert.deepEqual(calls.open, [], 'the provider is not asked');
  assert.equal(session.getState(), before);
});

test('switching: the chosen wallet opens when the provider spells its address in lower case', async () => {
  const { account } = fakeAccount({ open: async (wallet) => ({ address: wallet.address.toLowerCase(), passkeyId: wallet.passkeyId }) });
  const session = createSession(account);
  await session.start();
  await session.signIn();
  await session.switchTo(OTHER);
  assert.equal(session.getState().error, null);
  assert.deepEqual(session.getState().wallet, OTHER);
});
