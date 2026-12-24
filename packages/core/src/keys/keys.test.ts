import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeys } from './index.ts';
import { TESTNET } from '../network/index.ts';
import type { RuleSigner, RulesPort, WalletRule } from '../rules/index.ts';

const KINDS = { webauthnVerifier: TESTNET.webauthnVerifier, ed25519Verifier: TESTNET.ed25519Verifier };
const PASSKEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '01'.repeat(97) };
const CODE: RuleSigner = { type: 'key', verifier: TESTNET.ed25519Verifier, keyHex: 'aa'.repeat(32) };
const way = (id: number, signer: RuleSigner): WalletRule => ({ id, scope: { type: 'any' }, name: 'way in', signers: [signer], policies: [], validUntil: null });

function setup(lists: WalletRule[][], signer: RuleSigner | null = PASSKEY) {
  let read = 0;
  let fail = false;
  const port: RulesPort = {
    list: async () => { if (fail) { fail = false; throw new TypeError('Failed to fetch'); } return { rules: lists[Math.min(read++, lists.length - 1)] as WalletRule[], latestLedger: 1 }; },
    limit: async () => { throw new Error('not used'); },
  };
  const keys = createKeys({ rules: port, wallet: 'W', tokens: TESTNET.tokens, signer: () => signer, limitPolicy: TESTNET.spendingLimitPolicy, kinds: KINDS });
  return { keys, reads: () => read, failNext: () => { fail = true; } };
}

test('the keys are read from the rules: who can open the wallet, and whether a code is among them', async () => {
  const { keys } = setup([[way(0, PASSKEY), way(3, CODE)]]);
  assert.equal(keys.getState().status, 'loading');
  await keys.refresh();
  const state = keys.getState();
  assert.equal(state.status, 'ready');
  assert.deepEqual(state.keys.map((key) => key.label), ['This passkey', 'A recovery code']);
  assert.equal(state.hasCode, true);
  assert.equal(state.waysIn, 2);
});

test('without a known key in use nothing is called "this passkey"', async () => {
  const { keys } = setup([[way(0, PASSKEY)]], null);
  await keys.refresh();
  assert.deepEqual(keys.getState().keys.map((key) => [key.label, key.mine]), [['Another passkey', false]]);
  assert.equal(keys.getState().hasCode, false);
});

test('a failed read keeps the last list and says so, and a refresh during a read is followed by one more', async () => {
  const { keys, reads, failNext } = setup([[way(0, PASSKEY)], [way(0, PASSKEY), way(3, CODE)]]);
  await keys.refresh();
  failNext();
  await keys.refresh();
  assert.equal(keys.getState().error?.kind, 'network');
  assert.equal(keys.getState().keys.length, 1);
  const before = reads();
  const first = keys.refresh();
  const second = keys.refresh();
  await Promise.all([first, second]);
  assert.equal(reads() - before, 2);
  assert.equal(keys.getState().error, null);
  assert.equal(keys.getState().hasCode, true);
});

// ---------------------------------------------------------------------------------------------
// More cases: what listeners hear, a first read that fails, a key that changes between reads,
// keys that cannot open the wallet, a store that is closed while it reads.
// ---------------------------------------------------------------------------------------------

const OTHER_PASSKEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '02'.repeat(97) };
const XLM_CONTRACT = (TESTNET.tokens.find((token) => token.native) ?? TESTNET.tokens[0]!).contract;
const limitOn = (id: number, signer: RuleSigner): WalletRule =>
  ({ id, scope: { type: 'contract', contract: XLM_CONTRACT }, name: 'limit XLM', signers: [signer], policies: [TESTNET.spendingLimitPolicy], validUntil: null });

/** A port whose answers are given by the test, one at a time, so that a read can be caught half way. */
function held() {
  const waiting: { wallet: string; answer: (rules: WalletRule[]) => void; fail: (error: Error) => void }[] = [];
  let limitAsked = 0;
  const port: RulesPort = {
    list: (wallet) => new Promise((resolve, reject) => {
      waiting.push({ wallet, answer: (rules) => resolve({ rules, latestLedger: 1 }), fail: reject });
    }),
    limit: async () => { limitAsked += 1; throw new Error('not used'); },
  };
  let signer: RuleSigner | null = PASSKEY;
  let signerAsked = 0;
  const keys = createKeys({
    rules: port, wallet: 'THE-WALLET', tokens: TESTNET.tokens, limitPolicy: TESTNET.spendingLimitPolicy, kinds: KINDS,
    signer: () => { signerAsked += 1; return signer; },
  });
  /** Lets everything that is already due run. */
  const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  return { keys, waiting, settle, setSigner: (next: RuleSigner | null) => { signer = next; }, signerAsked: () => signerAsked, limitAsked: () => limitAsked };
}

test('keys: a read is heard twice, once when it starts and once when it ends, and the list is asked for this wallet only', async () => {
  const { keys, waiting, settle, limitAsked } = held();
  const heard: string[] = [];
  keys.subscribe(() => { const state = keys.getState(); heard.push(`${state.status} ${state.refreshing}`); });
  const before = keys.getState();
  assert.deepEqual(before, { status: 'loading', keys: [], hasCode: false, waysIn: 0, refreshing: false, error: null });
  const done = keys.refresh();
  await settle();
  assert.deepEqual(heard, ['loading true']);
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0]!.wallet, 'THE-WALLET');
  waiting[0]!.answer([way(0, PASSKEY)]);
  await done;
  assert.deepEqual(heard, ['loading true', 'ready false']);
  assert.equal(limitAsked(), 0);
  // The state that was handed out before is left as it was.
  assert.equal(before.status, 'loading');
  assert.notEqual(keys.getState(), before);
  assert.equal(keys.getState(), keys.getState());
});

test('keys: a first read that fails leaves the list empty and loading, with the reason, and the next good read clears it', async () => {
  const { keys, failNext } = setup([[way(0, PASSKEY)]]);
  failNext();
  await keys.refresh();
  const failed = keys.getState();
  assert.equal(failed.status, 'loading');
  assert.equal(failed.refreshing, false);
  assert.deepEqual(failed.keys, []);
  assert.equal(failed.waysIn, 0);
  assert.equal(failed.error?.kind, 'network');
  await keys.refresh();
  assert.equal(keys.getState().status, 'ready');
  assert.equal(keys.getState().error, null);
  assert.equal(keys.getState().waysIn, 1);
});

test('keys: the key in use is asked for at every read, so a change of it shows at the next one', async () => {
  const { keys, waiting, setSigner, signerAsked } = held();
  let done = keys.refresh();
  waiting[0]!.answer([way(0, PASSKEY), way(1, OTHER_PASSKEY)]);
  await done;
  assert.deepEqual(keys.getState().keys.map((key) => [key.label, key.mine]), [['This passkey', true], ['Another passkey', false]]);
  setSigner(OTHER_PASSKEY);
  done = keys.refresh();
  waiting[1]!.answer([way(0, PASSKEY), way(1, OTHER_PASSKEY)]);
  await done;
  // The person's own key comes first.
  assert.deepEqual(keys.getState().keys.map((key) => [key.label, key.signer]), [['This passkey', OTHER_PASSKEY], ['Another passkey', PASSKEY]]);
  setSigner(null);
  done = keys.refresh();
  waiting[2]!.answer([way(0, PASSKEY), way(1, OTHER_PASSKEY)]);
  await done;
  assert.deepEqual(keys.getState().keys.map((key) => key.mine), [false, false]);
  assert.equal(signerAsked(), 3);
});

test('keys: a key in use that cannot be told is an error like any other, and the last list stays', async () => {
  let broken = false;
  let read = 0;
  const port: RulesPort = {
    list: async () => { read += 1; return { rules: [way(0, PASSKEY)], latestLedger: 1 }; },
    limit: async () => { throw new Error('not used'); },
  };
  const keys = createKeys({
    rules: port, wallet: 'W', tokens: TESTNET.tokens, limitPolicy: TESTNET.spendingLimitPolicy, kinds: KINDS,
    signer: () => { if (broken) throw new Error('the session is gone'); return PASSKEY; },
  });
  await keys.refresh();
  broken = true;
  await keys.refresh();
  const state = keys.getState();
  assert.ok(state.error);
  assert.equal(state.refreshing, false);
  assert.equal(state.status, 'ready');
  assert.equal(state.keys.length, 1);
  assert.equal(read, 1);
});

test('keys: a key that only pays under a limit is listed, but it is no way in and its code is no recovery code', async () => {
  const { keys } = setup([[way(0, PASSKEY), limitOn(1, PASSKEY), limitOn(2, CODE), limitOn(3, OTHER_PASSKEY)]]);
  await keys.refresh();
  const state = keys.getState();
  assert.deepEqual(state.keys.map((key) => [key.label, key.opens]), [['This passkey', true], ['A recovery code', false], ['Another passkey', false]]);
  assert.equal(state.waysIn, 1);
  assert.equal(state.hasCode, false);
  assert.deepEqual(state.keys[0]?.rules.map((rule) => rule.id), [0, 1]);
});

test('keys: a way in with an end, with a policy or with two keys does not count as a way in', async () => {
  const ending: WalletRule = { ...way(1, CODE), validUntil: 5_000_000 };
  const guarded: WalletRule = { ...way(2, OTHER_PASSKEY), policies: [TESTNET.spendingLimitPolicy] };
  const shared: WalletRule = { ...way(3, PASSKEY), signers: [PASSKEY, OTHER_PASSKEY] };
  const { keys } = setup([[ending, guarded, shared]]);
  await keys.refresh();
  const state = keys.getState();
  assert.equal(state.status, 'ready');
  assert.equal(state.keys.length, 3);
  assert.equal(state.waysIn, 0);
  assert.equal(state.hasCode, false);
  assert.ok(state.keys.every((key) => key.opens === false));
});

test('keys: a wallet with no rules at all reads as ready, with no key and no way in', async () => {
  const { keys } = setup([[]]);
  await keys.refresh();
  assert.deepEqual(keys.getState(), { status: 'ready', keys: [], hasCode: false, waysIn: 0, refreshing: false, error: null });
});

test('keys: several recovery codes and passkeys are all counted', async () => {
  const secondCode: RuleSigner = { type: 'key', verifier: TESTNET.ed25519Verifier, keyHex: 'bb'.repeat(32) };
  const { keys } = setup([[way(0, PASSKEY), way(2, CODE), way(5, secondCode), way(7, OTHER_PASSKEY)]]);
  await keys.refresh();
  const state = keys.getState();
  assert.equal(state.waysIn, 4);
  assert.equal(state.hasCode, true);
  assert.deepEqual(state.keys.map((key) => key.kind), ['passkey', 'code', 'code', 'passkey']);
});

test('keys: the list that is shown follows the newest read, also when a key is gone', async () => {
  const { keys } = setup([[way(0, PASSKEY), way(3, CODE)], [way(0, PASSKEY)], [way(4, OTHER_PASSKEY)]]);
  await keys.refresh();
  assert.deepEqual([keys.getState().waysIn, keys.getState().hasCode], [2, true]);
  await keys.refresh();
  assert.deepEqual([keys.getState().waysIn, keys.getState().hasCode], [1, false]);
  await keys.refresh();
  assert.deepEqual(keys.getState().keys.map((key) => key.label), ['Another passkey']);
});

test('keys: calls made while a read runs share it, and all of them together bring one more read, not one each', async () => {
  const { keys, waiting, settle } = held();
  const first = keys.refresh();
  const second = keys.refresh();
  const third = keys.refresh();
  const fourth = keys.refresh();
  assert.equal(second, first);
  assert.equal(third, first);
  assert.equal(fourth, first);
  await settle();
  assert.equal(waiting.length, 1);
  waiting[0]!.answer([way(0, PASSKEY)]);
  await settle();
  // The read that follows has started, and the first answer already shows.
  assert.equal(waiting.length, 2);
  assert.equal(keys.getState().waysIn, 1);
  let ended = false;
  void first.then(() => { ended = true; });
  await settle();
  assert.equal(ended, false);
  waiting[1]!.answer([way(0, PASSKEY), way(3, CODE)]);
  await first;
  assert.equal(keys.getState().waysIn, 2);
  await settle();
  assert.equal(waiting.length, 2);
  // Once it has ended, a new call starts a read of its own.
  const later = keys.refresh();
  assert.notEqual(later, first);
  await settle();
  assert.equal(waiting.length, 3);
  waiting[2]!.answer([]);
  await later;
});

test('keys: when the read that fails is followed by one that works, no error is left', async () => {
  const { keys, waiting, settle } = held();
  const both = keys.refresh();
  void keys.refresh();
  await settle();
  waiting[0]!.fail(new TypeError('Failed to fetch'));
  await settle();
  assert.equal(keys.getState().error?.kind, 'network');
  assert.equal(waiting.length, 2);
  waiting[1]!.answer([way(0, PASSKEY)]);
  await both;
  assert.equal(keys.getState().error, null);
  assert.equal(keys.getState().status, 'ready');
});

test('keys: a listener that stopped hears no more, and one added twice hears once', async () => {
  const { keys } = setup([[way(0, PASSKEY)]]);
  let heard = 0;
  let other = 0;
  const listener = () => { heard += 1; };
  const stop = keys.subscribe(listener);
  keys.subscribe(listener);
  keys.subscribe(() => { other += 1; });
  await keys.refresh();
  assert.deepEqual([heard, other], [2, 2]);
  stop();
  stop();
  await keys.refresh();
  assert.deepEqual([heard, other], [2, 4]);
});

test('keys: a closed store reads nothing, tells nobody and keeps what it showed', async () => {
  const { keys, reads } = setup([[way(0, PASSKEY)], [way(0, PASSKEY), way(3, CODE)]]);
  let heard = 0;
  keys.subscribe(() => { heard += 1; });
  await keys.refresh();
  const shown = keys.getState();
  keys.dispose();
  keys.dispose();
  await keys.refresh();
  assert.equal(reads(), 1);
  assert.equal(heard, 2);
  assert.equal(keys.getState(), shown);
  // Listening to a closed store is harmless.
  keys.subscribe(() => { heard += 1; })();
  assert.equal(heard, 2);
});

test('keys: closing while a read is on its way lets the read end, shows nothing of it and starts no further one', async () => {
  const { keys, waiting, settle } = held();
  let heard = 0;
  keys.subscribe(() => { heard += 1; });
  const done = keys.refresh();
  void keys.refresh();                                   // asks for one more read after this one
  await settle();
  assert.equal(heard, 1);
  keys.dispose();
  waiting[0]!.answer([way(0, PASSKEY), way(3, CODE)]);
  await done;
  await settle();
  assert.equal(waiting.length, 1);
  assert.equal(heard, 1);
  assert.equal(keys.getState().status, 'loading');
  assert.deepEqual(keys.getState().keys, []);
});
