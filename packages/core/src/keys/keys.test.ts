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
