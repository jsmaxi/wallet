import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_GROUPS, codeGroups, createRecovery, groupsToAsk, readCode, sameGroups,
} from './index.ts';
import type { NewPasskey, RecoveryPort } from './index.ts';
import { encodeStrKey } from '../address/strkey.ts';
import type { Invocation, SimulationRecord } from '../decode/index.ts';
import type { FeePayer } from '../fees/index.ts';
import { TESTNET } from '../network/index.ts';
import type { RuleSigner, RulesPort, WalletRule } from '../rules/index.ts';
import { ACCOUNT, OTHER_WALLET, WALLET } from '../testing/fixtures.ts';

const POLICY = TESTNET.spendingLimitPolicy;
const KINDS = { webauthnVerifier: TESTNET.webauthnVerifier, ed25519Verifier: TESTNET.ed25519Verifier };

// No code is written into this file. Each run makes its own from random bytes, and no key on
// any network belongs to it: the tests never derive a public key from it.
const randomBytes = (): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(32));
const CODE = encodeStrKey('secretSeed', randomBytes());
const OTHER_CODE = encodeStrKey('secretSeed', randomBytes());

const OLD_PASSKEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '01'.repeat(97) };
const NEW_PASSKEY: RuleSigner = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '03'.repeat(97) };
const CODE_KEY: RuleSigner = { type: 'key', verifier: TESTNET.ed25519Verifier, keyHex: 'aa'.repeat(32) };
const OTHER_CODE_KEY: RuleSigner = { type: 'key', verifier: TESTNET.ed25519Verifier, keyHex: 'bb'.repeat(32) };

const way = (id: number, name: string, signer: RuleSigner): WalletRule => ({ id, scope: { type: 'any' }, name, signers: [signer], policies: [], validUntil: null });
const FIRST = way(0, 'multisig', OLD_PASSKEY);
const CODE_RULE = way(4, 'recovery code', CODE_KEY);
const ADDED = way(5, 'passkey', NEW_PASSKEY);

const addCall = (): Invocation => ({
  contract: WALLET, fn: 'add_context_rule',
  args: [{ type: 'other', label: 'vec' }, { type: 'text', value: 'passkey' }, { type: 'other', label: 'void' }, { type: 'other', label: 'vec' }, { type: 'other', label: 'map' }],
  sub: [],
});
const preview = (call: Invocation, change: Partial<SimulationRecord> = {}): SimulationRecord =>
  ({ call, auth: [{ signer: WALLET, root: call }], moves: [], resourceFee: 1_700_000n, latestLedger: 1_000_000, ...change });

type Setup = {
  /** Each read of the rules takes the next list. The last one is repeated. */
  rules?: WalletRule[][];
  located?: { createdAtLedger: number } | null;
  makePasskey?: () => Promise<NewPasskey>;
  simulation?: SimulationRecord;
  sign?: () => Promise<{ func: string; auth: string[] }>;
  submit?: () => Promise<{ hash: string; ledger: number }>;
  open?: () => Promise<{ address: string; passkeyId: string }>;
};

function setup(options: Setup = {}) {
  const log: string[] = [];
  const reads = options.rules ?? [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]];
  let read = 0;
  const rules: RulesPort = {
    list: async () => { log.push('read rules'); return { rules: reads[Math.min(read++, reads.length - 1)] as WalletRule[], latestLedger: 1_000_000 }; },
    limit: async () => { throw new Error('not used'); },
  };
  let handles = 0;
  const port: RecoveryPort = {
    keyOf: (code) => { log.push('key of the code'); return code === CODE ? CODE_KEY : OTHER_CODE_KEY; },
    locate: async (wallet) => { log.push(`locate ${wallet === WALLET ? 'the wallet' : 'another address'}`); return options.located === undefined ? { createdAtLedger: 777 } : options.located; },
    makePasskey: (wallet, ledger) => {
      log.push(`make passkey for ledger ${ledger}`);
      return options.makePasskey ? options.makePasskey() : Promise.resolve({ id: 'new-passkey', key: NEW_PASSKEY });
    },
    prepare: async (wallet, rule) => {
      log.push(`build "${rule.name}" with ${rule.signers.length} key, ${rule.policies.length} policies`);
      return { handle: `h${++handles}`, simulation: options.simulation ?? preview(addCall()), expiresAtLedger: 1_000_060 };
    },
    sign: async (handle, code, ruleId) => {
      log.push(`sign ${handle} with ${code === CODE ? 'the code' : 'something else'} under rule ${ruleId}`);
      return options.sign ? options.sign() : { func: 'FUNC', auth: [handle] };
    },
    discard: (handle) => { log.push(`discard ${handle}`); },
    open: async (wallet, passkey, ruleId) => {
      log.push(`open with ${passkey.id} under rule ${ruleId}`);
      return options.open ? options.open() : { address: wallet, passkeyId: passkey.id };
    },
  };
  const fees: FeePayer = {
    kind: 'sponsor', prepare: async () => {},
    submit: async () => { log.push('submit'); return options.submit ? options.submit() : { hash: 'HASH', ledger: 1_000_002 }; },
  };
  const opened: string[] = [];
  const recovery = createRecovery({
    port, rules, fees, limitPolicy: POLICY, kinds: KINDS, tokens: TESTNET.tokens,
    onOpened: (wallet) => { opened.push(wallet.passkeyId); },
    sleep: async () => { log.push('wait'); }, verifyAttempts: 3,
  });
  return { recovery, log, opened };
}

test('a code is read as typed from paper: spaces, dashes and lower case do not matter', () => {
  const groups = codeGroups(CODE);
  assert.equal(groups.length, CODE_GROUPS);
  assert.deepEqual(readCode(groups.join(' ')), { ok: true, code: CODE });
  assert.deepEqual(readCode(groups.join('-').toLowerCase()), { ok: true, code: CODE });
  assert.deepEqual(readCode(`  ${groups.slice(0, 7).join(' ')}\n${groups.slice(7).join(' ')}  `), { ok: true, code: CODE });
});

test('what is not a code is told apart from a code with a typing mistake', () => {
  const read = (text: string) => { const result = readCode(text); return result.ok ? 'ok' : result.problem; };
  assert.equal(read(''), 'empty');
  assert.equal(read('   '), 'empty');
  assert.equal(read('hello'), 'not-a-code');
  assert.equal(read(WALLET), 'not-a-code');   // an address is not a code
  assert.equal(read(ACCOUNT), 'not-a-code');
  assert.equal(read(CODE.slice(0, 55)), 'wrong-length');
  assert.equal(read(CODE.slice(0, 52)), 'wrong-length');
  assert.equal(read(`${CODE}${CODE.slice(4, 8)}`), 'wrong-length');
  assert.equal(read(`${CODE.slice(0, 30)}!${CODE.slice(31)}`), 'not-a-code');
  // One character changed: the checksum notices.
  const last = CODE[20] === 'A' ? 'B' : 'A';
  assert.equal(read(CODE.slice(0, 20) + last + CODE.slice(21)), 'mistyped');
});

test('no message about a code repeats the code', () => {
  const wrong = CODE.slice(0, 20) + (CODE[20] === 'A' ? 'B' : 'A') + CODE.slice(21);
  for (const text of [wrong, CODE.slice(0, 40), `${CODE}A`]) {
    const result = readCode(text);
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(!result.message.includes(text.slice(0, 8)));
  }
});

test('the groups to type back are two different ones, in order, never the first', () => {
  for (const pick of [0, 0.01, 0.37, 0.5, 0.93, 0.999999]) {
    const asked = groupsToAsk(() => pick);
    assert.equal(asked.length, 2);
    assert.ok((asked[0] as number) >= 1 && (asked[1] as number) < CODE_GROUPS && (asked[0] as number) < (asked[1] as number), `pick ${pick}: ${asked}`);
  }
  // A source that misbehaves cannot lead outside the code.
  assert.deepEqual(groupsToAsk(() => 1), [12, 13]);
  assert.deepEqual(groupsToAsk(() => -3), [1, 2]);
});

test('typed-back groups must be the code\'s own groups at the asked places', () => {
  const groups = codeGroups(CODE);
  assert.equal(sameGroups(CODE, [3, 9], [groups[3] as string, groups[9] as string]), true);
  assert.equal(sameGroups(CODE, [3, 9], [` ${(groups[3] as string).toLowerCase()} `, groups[9] as string]), true);
  assert.equal(sameGroups(CODE, [3, 9], [groups[9] as string, groups[3] as string]), groups[3] === groups[9]);
  assert.equal(sameGroups(CODE, [3, 9], [groups[3] as string]), false);
  assert.equal(sameGroups(CODE, [3, 9], [groups[3] as string, '']), false);
  assert.equal(sameGroups(CODE, [], []), false);
  assert.equal(sameGroups(CODE, [3, 99], [groups[3] as string, '']), false);
});

test('checking a code reads the wallet and makes nothing', async () => {
  const { recovery, log } = setup();
  await recovery.check(WALLET, codeGroups(CODE).join(' '));
  const state = recovery.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(state.review?.wallet, WALLET);
  assert.equal(state.review?.codeRuleId, 4);
  assert.deepEqual(state.review?.waysInNow, ['Another passkey', 'The recovery code you entered']);
  assert.deepEqual(state.review?.waysInAfter, ['Another passkey', 'The recovery code you entered', 'A new passkey on this device']);
  assert.equal(state.review?.feePaidBy, 'sponsor');
  assert.deepEqual(log, ['key of the code', 'locate the wallet', 'read rules']);
});

test('a code that is not a key of the wallet is refused before anything is made', async () => {
  const { recovery, log } = setup();
  await recovery.check(WALLET, OTHER_CODE);
  assert.equal(recovery.getState().phase, 'idle');
  assert.equal(recovery.getState().error?.kind, 'code-does-not-open');
  assert.ok(!log.some((line) => line.startsWith('make passkey')));
  // Nothing is left to confirm.
  await recovery.confirm();
  assert.ok(!log.some((line) => line.startsWith('make passkey')));
});

test('a code that only sits on a rule with a policy, or beside another key, does not open the wallet', async () => {
  const limited: WalletRule = { id: 4, scope: { type: 'contract', contract: TESTNET.tokens[0]?.contract ?? '' }, name: 'limit', signers: [CODE_KEY], policies: [POLICY], validUntil: null };
  const shared: WalletRule = { ...CODE_RULE, signers: [CODE_KEY, OLD_PASSKEY] };
  const ended: WalletRule = { ...CODE_RULE, validUntil: 999_999 };
  for (const rule of [limited, shared, ended]) {
    const { recovery } = setup({ rules: [[FIRST, rule]] });
    await recovery.check(WALLET, CODE);
    assert.equal(recovery.getState().error?.kind, 'code-does-not-open', rule.name);
  }
});

test('an address with no wallet, an account address and a mistyped code are told apart', async () => {
  const none = setup({ located: null });
  await none.recovery.check(WALLET, CODE);
  assert.equal(none.recovery.getState().error?.kind, 'not-a-wallet');
  assert.ok(!none.log.includes('read rules'));

  const account = setup();
  await account.recovery.check(ACCOUNT, CODE);
  assert.equal(account.recovery.getState().error?.kind, 'not-a-wallet');
  assert.deepEqual(account.log, []);

  const typo = setup();
  await typo.recovery.check(WALLET, CODE.slice(0, 20) + (CODE[20] === 'A' ? 'B' : 'A') + CODE.slice(21));
  assert.equal(typo.recovery.getState().error?.kind, 'code-does-not-open');
  assert.match(typo.recovery.getState().error?.detail ?? '', /does not check out/);
  assert.deepEqual(typo.log, []);
});

test('the whole way back: passkey first, then guard, preview, the code\'s signature, a second look, open', async () => {
  const { recovery, log, opened } = setup();
  await recovery.check(WALLET, CODE);
  log.length = 0;
  await recovery.confirm();
  assert.deepEqual(log, [
    'make passkey for ledger 777',
    'read rules',
    'build "passkey" with 1 key, 0 policies',
    'sign h1 with the code under rule 4',
    'submit',
    'read rules',
    'open with new-passkey under rule 5',
  ]);
  const state = recovery.getState();
  assert.equal(state.phase, 'done');
  assert.deepEqual(state.wallet, { address: WALLET, passkeyId: 'new-passkey' });
  assert.equal(state.result?.hash, 'HASH');
  assert.equal(state.outcome?.ok, true);
  assert.equal(state.outcome?.newRuleId, 5);
  assert.deepEqual(opened, ['new-passkey']);
});

test('the device prompt is asked for inside the press, before anything is awaited', async () => {
  const { recovery, log } = setup();
  await recovery.check(WALLET, CODE);
  log.length = 0;
  const running = recovery.confirm();
  // Nothing was awaited yet: the request is already out and the state says so.
  assert.deepEqual(log, ['make passkey for ledger 777']);
  assert.equal(recovery.getState().phase, 'working');
  assert.equal(recovery.getState().step, 'passkey');
  await running;
});

test('a closed prompt changes nothing, and the next press asks again', async () => {
  let first = true;
  const { recovery, log } = setup({
    makePasskey: async () => {
      if (first) { first = false; throw Object.assign(new Error('The device prompt was closed'), { name: 'PromptCancelled' }); }
      return { id: 'new-passkey', key: NEW_PASSKEY };
    },
  });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().error?.kind, 'prompt-cancelled');
  assert.equal(recovery.getState().passkeyMade, false);
  assert.ok(!log.includes('submit'));
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(log.filter((line) => line.startsWith('make passkey')).length, 2);
});

test('after a failure the same passkey is used again: no second prompt', async () => {
  let fail = true;
  const { recovery, log } = setup({
    rules: [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]],
    submit: async () => { if (fail) { fail = false; throw Object.assign(new Error('The fee sponsor could not be reached.'), { name: 'SponsorUnavailable' }); } return { hash: 'HASH', ledger: 9 }; },
  });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().error?.kind, 'sponsor-unavailable');
  assert.equal(recovery.getState().passkeyMade, true);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(log.filter((line) => line.startsWith('make passkey')).length, 1);
  assert.equal(log.filter((line) => line === 'submit').length, 2);
});

test('once the network confirmed, trying again never sends a second change', async () => {
  let fail = true;
  const { recovery, log } = setup({
    open: async () => { if (fail) { fail = false; throw new Error('Smart account contract not found on-chain'); } return { address: WALLET, passkeyId: 'new-passkey' }; },
  });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().result?.hash, 'HASH');
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(log.filter((line) => line === 'submit').length, 1);
  assert.equal(log.filter((line) => line.startsWith('sign')).length, 1);
  assert.equal(log.filter((line) => line.startsWith('make passkey')).length, 1);
});

test('a server that is a moment behind is asked again before the passkey counts as missing', async () => {
  const { recovery, log } = setup({ rules: [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]] });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(log.filter((line) => line === 'wait').length, 1);
});

test('a change that never shows up is reported as not visible yet, and a later try finds it without sending again', async () => {
  const lists = [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]];
  const { recovery, log } = setup({ rules: lists });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().error?.kind, 'not-visible-yet');
  assert.equal(recovery.getState().error?.safeToRetry, true);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(log.filter((line) => line === 'submit').length, 1);
});

test('a passkey rule that an earlier, lost try already added is used, not added twice', async () => {
  const { recovery, log } = setup({ rules: [[FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]] });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.ok(!log.includes('submit'));
  assert.ok(!log.some((line) => line.startsWith('sign')));
  assert.ok(log.includes('open with new-passkey under rule 5'));
});

test('a preview that is not exactly the one call is never signed', async () => {
  const add = addCall();
  const transfer: Invocation = { contract: TESTNET.tokens[0]?.contract ?? '', fn: 'transfer', args: [], sub: [] };
  const cases: [string, SimulationRecord][] = [
    ['another function', preview({ ...add, fn: 'add_signer' })],
    ['a call beneath it', preview(add, { auth: [{ signer: WALLET, root: { ...add, sub: [transfer] } }] })],
    ['someone else must approve', preview(add, { auth: [{ signer: WALLET, root: add }, { signer: ACCOUNT, root: add }] })],
    ['no approval asked', preview(add, { auth: [] })],
    ['a call on another wallet', preview({ ...add, contract: OTHER_WALLET }, { auth: [{ signer: WALLET, root: { ...add, contract: OTHER_WALLET } }] })],
    ['funds move', preview(add, { moves: [{ token: TESTNET.tokens[0]?.contract ?? '', from: WALLET, to: ACCOUNT, units: 5n }] })],
  ];
  for (const [what, simulation] of cases) {
    const { recovery, log } = setup({ simulation });
    await recovery.check(WALLET, CODE);
    await recovery.confirm();
    assert.equal(recovery.getState().phase, 'ready', what);
    assert.ok(recovery.getState().error, what);
    assert.ok(!log.some((line) => line.startsWith('sign')), what);
    assert.ok(!log.includes('submit'), what);
    assert.ok(log.includes('discard h1'), what);
  }
});

test('a code that was removed between the check and the press stops before anything is built', async () => {
  const { recovery, log } = setup({ rules: [[FIRST, CODE_RULE], [FIRST]] });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().error?.kind, 'code-does-not-open');
  assert.ok(!log.some((line) => line.startsWith('build')));
});

test('a wallet whose first rule is gone is recovered the same way', async () => {
  const other = way(2, 'passkey', OLD_PASSKEY);
  const { recovery } = setup({ rules: [[CODE_RULE, other], [CODE_RULE, other], [CODE_RULE, other, ADDED]] });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
});

test('starting over forgets the code: there is nothing left to confirm', async () => {
  const { recovery, log } = setup();
  await recovery.check(WALLET, CODE);
  recovery.reset();
  assert.equal(recovery.getState().phase, 'idle');
  assert.equal(recovery.getState().review, null);
  await recovery.confirm();
  assert.ok(!log.some((line) => line.startsWith('make passkey')));
});

test('no state and no error of a recovery ever holds the code', async () => {
  const leaking = setup({ sign: async () => { throw new Error(`could not sign with ${CODE}`); } });
  await leaking.recovery.check(WALLET, CODE);
  assert.ok(!JSON.stringify(leaking.recovery.getState()).includes(CODE));
  await leaking.recovery.confirm();
  const after = JSON.stringify(leaking.recovery.getState(), (_, value) => (typeof value === 'bigint' ? String(value) : value));
  assert.ok(!after.includes(CODE));
  assert.match(leaking.recovery.getState().error?.detail ?? '', /secret key removed/);
});
