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

// ---------------------------------------------------------------------------------------------
// The code as typed in less tidy ways, the checks before the network, and a recovery that is
// interrupted, pressed twice or left half way.
// ---------------------------------------------------------------------------------------------

/** A promise that is settled by hand, to hold a step open in the middle. */
function gate<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open!: (value: T) => void;
  const promise = new Promise<T>((resolve) => { open = resolve; });
  return { promise, open };
}

type Custom = Partial<RecoveryPort> & {
  /** Each read of the rules takes the next list. The last one is repeated. */
  lists?: WalletRule[][];
  listFails?: () => boolean;
  submit?: () => Promise<{ hash: string; ledger: number }>;
};

/** Like `setup`, with every port function open to a stand-in, and a record of what each one was given. */
function custom(parts: Custom = {}) {
  const log: string[] = [];
  const given = { located: [] as string[], listed: [] as string[], passkeyFor: [] as [string, number][], built: [] as Omit<WalletRule, 'id'>[], signedWith: [] as [string, number][], opened: [] as [string, NewPasskey, number][] };
  const lists = parts.lists ?? [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]];
  let read = 0;
  let handles = 0;
  const port: RecoveryPort = {
    keyOf: (code) => { log.push('key of the code'); return parts.keyOf ? parts.keyOf(code) : code === CODE ? CODE_KEY : OTHER_CODE_KEY; },
    locate: async (wallet) => { log.push('locate'); given.located.push(wallet); return parts.locate ? parts.locate(wallet) : { createdAtLedger: 777 }; },
    makePasskey: (wallet, ledger) => { log.push('make passkey'); given.passkeyFor.push([wallet, ledger]); return parts.makePasskey ? parts.makePasskey(wallet, ledger) : Promise.resolve({ id: 'new-passkey', key: NEW_PASSKEY }); },
    prepare: async (wallet, rule) => { log.push('build'); given.built.push(rule); return parts.prepare ? parts.prepare(wallet, rule) : { handle: `h${++handles}`, simulation: preview(addCall()), expiresAtLedger: 1_000_060 }; },
    sign: async (handle, code, ruleId) => { log.push(`sign ${handle}`); given.signedWith.push([code, ruleId]); return parts.sign ? parts.sign(handle, code, ruleId) : { func: 'FUNC', auth: [handle] }; },
    discard: (handle) => { log.push(`discard ${handle}`); },
    open: async (wallet, passkey, ruleId) => { log.push(`open under rule ${ruleId}`); given.opened.push([wallet, passkey, ruleId]); return parts.open ? parts.open(wallet, passkey, ruleId) : { address: wallet, passkeyId: passkey.id }; },
  };
  const rules: RulesPort = {
    list: async (wallet) => {
      log.push('read rules');
      given.listed.push(wallet);
      if (parts.listFails?.()) throw new TypeError('Failed to fetch');
      return { rules: lists[Math.min(read++, lists.length - 1)] as WalletRule[], latestLedger: 1_000_000 };
    },
    limit: async () => { throw new Error('not used'); },
  };
  const fees: FeePayer = { kind: 'sponsor', prepare: async () => {}, submit: async () => { log.push('submit'); return parts.submit ? parts.submit() : { hash: 'HASH', ledger: 1_000_002 }; } };
  let openedTimes = 0;
  const recovery = createRecovery({
    port, rules, fees, limitPolicy: POLICY, kinds: KINDS, tokens: TESTNET.tokens,
    onOpened: () => { openedTimes++; }, sleep: async () => { log.push('wait'); }, verifyAttempts: 3,
  });
  const count = (start: string): number => log.filter((line) => line.startsWith(start)).length;
  return { recovery, log, given, count, openedTimes: () => openedTimes };
}

const kindOf = (text: string): string => { const result = readCode(text); return result.ok ? 'ok' : result.problem; };

test('a code pasted with tabs, line breaks of any kind or mixed dashes is the same code', () => {
  const groups = codeGroups(CODE);
  assert.deepEqual(readCode(groups.join('\t')), { ok: true, code: CODE });
  assert.deepEqual(readCode(groups.join('\r\n')), { ok: true, code: CODE });
  assert.deepEqual(readCode(groups.join('\u00a0')), { ok: true, code: CODE });
  assert.deepEqual(readCode(groups.join(' - ')), { ok: true, code: CODE });
  assert.deepEqual(readCode(`--${groups.slice(0, 3).join('')}-${groups.slice(3).join('  ')}--`), { ok: true, code: CODE });
  assert.deepEqual(readCode(CODE.toLowerCase()), { ok: true, code: CODE });
});

test('a code that is almost one: groups in the wrong order, digits that no code has, one letter, the code twice', () => {
  const groups = codeGroups(CODE);
  const swapped = [...groups];
  [swapped[5], swapped[6]] = [groups[6] as string, groups[5] as string];
  assert.equal(kindOf(swapped.join(' ')), groups[5] === groups[6] ? 'ok' : 'mistyped');
  for (const digit of ['0', '1', '8', '9']) assert.equal(kindOf(CODE.slice(0, 30) + digit + CODE.slice(31)), 'not-a-code', digit);
  assert.equal(kindOf('S'), 'wrong-length');
  assert.equal(kindOf(`${CODE} ${CODE}`), 'wrong-length');
  assert.equal(kindOf(CODE.slice(1)), CODE[1] === 'S' ? 'wrong-length' : 'not-a-code');
  // An address in groups, a dash by itself, and a code with a letter that is no letter of a code.
  assert.equal(kindOf(codeGroups(WALLET).join(' ')), 'not-a-code');
  assert.equal(kindOf(' - - '), 'empty');
  assert.equal(kindOf(CODE.slice(0, 55) + 'é'), 'not-a-code');
});

test('a code of the wrong length is told its own length and the right one', () => {
  const short = readCode(CODE.slice(0, 52));
  assert.equal(short.ok, false);
  if (!short.ok) {
    assert.match(short.message, /A code has 56 characters: 14 groups of four\. This has 52\./);
    assert.ok(!short.message.includes(CODE.slice(0, 8)));
  }
  const long = readCode(`${CODE}ABCD`);
  if (!long.ok) assert.match(long.message, /This has 60\./);
  assert.equal(long.ok, false);
});

test('a code is put into its groups however it was typed, and a text that is short keeps its last part', () => {
  const groups = codeGroups(CODE);
  assert.ok(groups.every((group) => group.length === 4));
  assert.equal(groups.join(''), CODE);
  assert.deepEqual(codeGroups(groups.join('-').toLowerCase()), groups);
  assert.deepEqual(codeGroups('sabc d'), ['SABC', 'D']);
  assert.deepEqual(codeGroups(''), []);
});

test('the groups to ask back: any number of them, each once, never the first, never more than there are', () => {
  assert.deepEqual(groupsToAsk(() => 0.5, 0), []);
  for (const count of [1, 5, 13, 20]) {
    const asked = groupsToAsk(() => 0.42, count);
    assert.equal(asked.length, Math.min(count, CODE_GROUPS - 1));
    assert.equal(new Set(asked).size, asked.length);
    assert.ok(asked.every((position) => position >= 1 && position < CODE_GROUPS));
    assert.deepEqual(asked, [...asked].sort((a, b) => a - b));
  }
  assert.deepEqual(groupsToAsk(() => 0.5, 13), Array.from({ length: 13 }, (_, i) => i + 1));
  // The same answer twice still gives two different groups.
  assert.deepEqual(groupsToAsk(() => 0), [1, 2]);
  assert.deepEqual(groupsToAsk(() => 0.999), [12, 13]);
  const answers = [0.5, 0.5];
  assert.deepEqual(groupsToAsk(() => answers.shift() ?? 0), [7, 8]);
  // A source that returns no number at all.
  assert.deepEqual(groupsToAsk(() => Number.NaN), [1, 2]);
});

test('typed-back groups: places that do not exist, too many groups and more than a group are all wrong', () => {
  const groups = codeGroups(CODE);
  const [a, b] = [groups[3] as string, groups[9] as string];
  assert.equal(sameGroups(CODE, [0, 13], [groups[0] as string, groups[13] as string]), true);
  assert.equal(sameGroups(CODE, [3, 9], [`${a.slice(0, 2)}-${a.slice(2)}`, b]), true);
  assert.equal(sameGroups(codeGroups(CODE).join(' ').toLowerCase(), [3, 9], [a, b]), true);
  assert.equal(sameGroups(CODE, [-1, 9], [a, b]), false);
  assert.equal(sameGroups(CODE, [3, 14], [a, b]), false);
  assert.equal(sameGroups(CODE, [3, 9], [a, b, b]), false);
  assert.equal(sameGroups(CODE, [3], [a + b]), false);
  assert.equal(sameGroups(CODE, [3], [a.slice(0, 3)]), false);
  assert.equal(sameGroups(CODE, [3], [CODE]), false);
});

test('the address is tidied before anything is asked, and every question names the tidied address', async () => {
  const { recovery, given } = custom();
  await recovery.check(`  ${codeGroups(WALLET).join(' ').toLowerCase()}\n`, CODE);
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().review?.wallet, WALLET);
  assert.deepEqual(given.located, [WALLET]);
  assert.deepEqual(given.listed, [WALLET]);
});

test('an address that is empty, mistyped or a secret key is refused before the code is even read', async () => {
  const mistyped = WALLET.slice(0, 20) + (WALLET[20] === 'A' ? 'B' : 'A') + WALLET.slice(21);
  for (const address of ['', '   ', mistyped, WALLET.slice(0, 40), CODE]) {
    const { recovery, log } = custom();
    await recovery.check(address, CODE);
    const state = recovery.getState();
    assert.equal(state.phase, 'idle');
    assert.equal(state.review, null);
    assert.equal(state.error?.kind, 'not-a-wallet');
    assert.deepEqual(log, []);
    assert.ok(!JSON.stringify(state).includes(CODE));
  }
});

test('a code whose key has another form than a code\'s is refused before the network is asked', async () => {
  for (const key of [OLD_PASSKEY, { type: 'address', address: ACCOUNT } as RuleSigner]) {
    const { recovery, log } = custom({ keyOf: () => key });
    await recovery.check(WALLET, CODE);
    assert.equal(recovery.getState().error?.kind, 'code-does-not-open');
    assert.match(recovery.getState().error?.detail ?? '', /a form this wallet does not use/);
    assert.deepEqual(log, ['key of the code']);
  }
});

test('a network that does not answer the check leaves nothing to confirm, and the check can be made again', async () => {
  let down = true;
  const atLocate = custom({ locate: async () => { if (down) throw new TypeError('Failed to fetch'); return { createdAtLedger: 777 }; } });
  await atLocate.recovery.check(WALLET, CODE);
  assert.equal(atLocate.recovery.getState().phase, 'idle');
  assert.equal(atLocate.recovery.getState().error?.kind, 'network');
  await atLocate.recovery.confirm();
  assert.equal(atLocate.count('make passkey'), 0);
  down = false;
  await atLocate.recovery.check(WALLET, CODE);
  assert.equal(atLocate.recovery.getState().phase, 'ready');
  assert.equal(atLocate.recovery.getState().error, null);

  const atRules = custom({ listFails: () => true });
  await atRules.recovery.check(WALLET, CODE);
  assert.equal(atRules.recovery.getState().phase, 'idle');
  assert.equal(atRules.recovery.getState().error?.kind, 'network');
  assert.equal(atRules.recovery.getState().review, null);
});

test('a second check while one is under way is not started', async () => {
  const hold = gate<{ createdAtLedger: number }>();
  const { recovery, count } = custom({ locate: () => hold.promise });
  const first = recovery.check(WALLET, CODE);
  assert.equal(recovery.getState().phase, 'checking');
  await recovery.check(OTHER_WALLET, OTHER_CODE);
  await recovery.confirm();
  assert.equal(count('locate'), 1);
  assert.equal(count('make passkey'), 0);
  hold.open({ createdAtLedger: 777 });
  await first;
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().review?.wallet, WALLET);
});

test('starting over while the check is under way: the late answer writes nothing', async () => {
  const hold = gate<{ createdAtLedger: number }>();
  const { recovery, count } = custom({ locate: () => hold.promise });
  const checking = recovery.check(WALLET, CODE);
  recovery.reset();
  assert.equal(recovery.getState().phase, 'idle');
  hold.open({ createdAtLedger: 777 });
  await checking;
  assert.deepEqual(recovery.getState(), { phase: 'idle', step: null, review: null, passkeyMade: false, result: null, outcome: null, wallet: null, error: null });
  assert.equal(count('read rules'), 0);
  await recovery.confirm();
  assert.equal(count('make passkey'), 0);
});

test('the steps of a recovery are told in their order, and listeners can stop listening', async () => {
  const { recovery, openedTimes } = custom();
  await recovery.check(WALLET, CODE);
  const seen: string[] = [];
  const stop = recovery.subscribe(() => {
    const now = `${recovery.getState().phase}:${recovery.getState().step}`;
    if (seen[seen.length - 1] !== now) seen.push(now);
  });
  await recovery.confirm();
  assert.deepEqual(seen, ['working:passkey', 'working:preparing', 'working:sending', 'working:looking-again', 'working:opening', 'done:null']);
  assert.equal(openedTimes(), 1);
  stop();
  recovery.reset();
  assert.equal(seen.length, 6);
});

test('each port is given exactly what it needs: the address, the ledger, the one rule, the code as it is', async () => {
  const { recovery, given } = custom({ locate: async () => ({ createdAtLedger: 123_456 }) });
  await recovery.check(WALLET, codeGroups(CODE).join('-').toLowerCase());
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.deepEqual(given.passkeyFor, [[WALLET, 123_456]]);
  assert.deepEqual(given.built, [{ scope: { type: 'any' }, name: 'passkey', signers: [NEW_PASSKEY], policies: [], validUntil: null }]);
  assert.equal(given.signedWith.length, 1);
  assert.ok(given.signedWith[0]?.[0] === CODE, 'the code reaches the signing step tidied');
  assert.equal(given.signedWith[0]?.[1], 4);
  assert.deepEqual(given.opened, [[WALLET, { id: 'new-passkey', key: NEW_PASSKEY }, 5]]);
  assert.deepEqual(given.listed, [WALLET, WALLET, WALLET]);
});

test('a second press while the recovery is working does nothing: one passkey, one change', async () => {
  const hold = gate<NewPasskey>();
  const { recovery, count } = custom({ makePasskey: () => hold.promise });
  await recovery.check(WALLET, CODE);
  const running = recovery.confirm();
  await recovery.confirm();
  await recovery.confirm();
  // Neither starting over nor another check gets in the way of a running recovery.
  recovery.reset();
  await recovery.check(OTHER_WALLET, OTHER_CODE);
  assert.equal(recovery.getState().phase, 'working');
  assert.equal(count('make passkey'), 1);
  assert.equal(count('locate'), 1);
  hold.open({ id: 'new-passkey', key: NEW_PASSKEY });
  await running;
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(count('submit'), 1);
});

test('once the wallet is open, nothing more can be pressed', async () => {
  const { recovery, log } = custom();
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  const done = recovery.getState();
  const before = log.length;
  await recovery.confirm();
  recovery.reset();
  await recovery.check(WALLET, CODE);
  assert.equal(recovery.getState(), done);
  assert.equal(log.length, before);
});

test('a preview the network refuses leaves the passkey made and nothing to drop, and the next press goes on from there', async () => {
  let refuse = true;
  let handles = 0;
  const { recovery, log, count } = custom({
    lists: [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]],
    prepare: async () => {
      if (refuse) { refuse = false; throw Object.assign(new Error('HostError: Error(Auth, InvalidAction)'), { name: 'SimulationFailed' }); }
      return { handle: `h${++handles}`, simulation: preview(addCall()), expiresAtLedger: 1_000_060 };
    },
  });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  const state = recovery.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(state.step, null);
  assert.equal(state.error?.kind, 'would-fail');
  assert.equal(state.passkeyMade, true);
  assert.equal(state.result, null);
  assert.equal(count('discard'), 0);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(recovery.getState().error, null);
  assert.equal(count('make passkey'), 1);
  assert.deepEqual(log.filter((line) => line.startsWith('sign') || line === 'submit'), ['sign h1', 'submit']);
});

test('a signature that fails drops the prepared call and sends nothing, and the next press builds a new one', async () => {
  let fail = true;
  const { recovery, log, count } = custom({
    lists: [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]],
    sign: async (handle) => { if (fail) { fail = false; throw new Error('the signing step broke'); } return { func: 'FUNC', auth: [handle] }; },
  });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().error?.kind, 'unknown');
  assert.equal(recovery.getState().result, null);
  assert.deepEqual(log.slice(-2), ['sign h1', 'discard h1']);
  assert.equal(count('submit'), 0);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.ok(log.includes('sign h2'));
  assert.equal(count('submit'), 1);
});

test('an outcome that is not known is looked up before anything is sent a second time', async () => {
  let first = true;
  const { recovery, count } = custom({
    lists: [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]],
    submit: async () => { if (first) { first = false; throw Object.assign(new Error('Transaction abc was not confirmed in time.'), { name: 'OutcomeUnknown' }); } return { hash: 'SECOND', ledger: 9 }; },
  });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().error?.kind, 'not-confirmed');
  assert.equal(recovery.getState().result, null);
  // It did go through. The next press finds the passkey's rule and only opens the wallet.
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(count('submit'), 1);
  assert.equal(count('sign'), 1);
  assert.equal(count('make passkey'), 1);
  assert.equal(recovery.getState().result, null);
});

test('when something else changed as well, every try is used, the wallet still opens and the difference is kept', async () => {
  const surprise = way(8, 'surprise', OTHER_CODE_KEY);
  const { recovery, log, count } = custom({ lists: [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED, surprise]] });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  const state = recovery.getState();
  assert.equal(state.phase, 'done');
  assert.equal(state.outcome?.ok, false);
  assert.equal(state.outcome?.newRuleId, 5);
  assert.match(state.outcome?.differences.join(' ') ?? '', /not expected: 8 \("surprise"\)/);
  assert.equal(count('wait'), 2);
  assert.deepEqual(log.slice(-1), ['open under rule 5']);
});

test('a new passkey that shows up without a way in of its own does not count as there', async () => {
  const limited: WalletRule = { id: 5, scope: { type: 'contract', contract: TESTNET.tokens[0]?.contract ?? '' }, name: 'passkey', signers: [NEW_PASSKEY], policies: [POLICY], validUntil: null };
  const { recovery, count } = custom({ lists: [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, limited]] });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'ready');
  assert.equal(recovery.getState().error?.kind, 'not-visible-yet');
  assert.equal(recovery.getState().outcome?.ok, false);
  assert.equal(recovery.getState().result?.hash, 'HASH');
  assert.equal(count('open'), 0);
});

test('starting over after a failed try forgets the passkey that was made: a new check asks the device again', async () => {
  let fail = true;
  const { recovery, count } = custom({
    lists: [[FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE], [FIRST, CODE_RULE, ADDED]],
    submit: async () => { if (fail) { fail = false; throw Object.assign(new Error('The fee sponsor could not be reached.'), { name: 'SponsorUnavailable' }); } return { hash: 'HASH', ledger: 9 }; },
  });
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().passkeyMade, true);
  recovery.reset();
  assert.equal(recovery.getState().passkeyMade, false);
  assert.equal(recovery.getState().error, null);
  await recovery.confirm();
  assert.equal(count('make passkey'), 1);
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(recovery.getState().phase, 'done');
  assert.equal(count('make passkey'), 2);
});

test('a recovery that is closed half way signs nothing, drops what was prepared and tells nobody', async () => {
  const hold = gate<{ handle: string; simulation: SimulationRecord; expiresAtLedger: number }>();
  const { recovery, log, count, openedTimes } = custom({ prepare: () => hold.promise });
  await recovery.check(WALLET, CODE);
  let told = 0;
  recovery.subscribe(() => { told++; });
  const running = recovery.confirm();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(recovery.getState().step, 'preparing');
  const toldBefore = told;
  const stateBefore = recovery.getState();
  recovery.dispose();
  hold.open({ handle: 'h1', simulation: preview(addCall()), expiresAtLedger: 1_000_060 });
  await running;
  assert.deepEqual(log.slice(-2), ['build', 'discard h1']);
  assert.equal(count('sign'), 0);
  assert.equal(count('submit'), 0);
  assert.equal(told, toldBefore);
  assert.equal(recovery.getState(), stateBefore);
  assert.equal(openedTimes(), 0);
  // Closed for good.
  await recovery.check(WALLET, CODE);
  await recovery.confirm();
  assert.equal(count('make passkey'), 1);
});
