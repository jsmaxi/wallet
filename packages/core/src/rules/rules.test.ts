import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LIMIT_ENTRIES, MAX_RULE_NAME_BYTES, NEW_RULE_ID, checkRuleChange, chooseRule, compareRules, describeWaysIn, isWayIn, limitRuleFor, limitStatus,
  LATER_PASSKEY_RULE_NAME, POST_QUANTUM_RULE_NAME, RECOVERY_CODE_RULE_NAME, isPairRule, keysOf, newLimitRule, newPairRule, newWayInRule, pairRulesOf, periodWords,
  rulesOfKey, sameSigner, signerKind, waysIn,
} from './index.ts';
import type { GuardProblem, RuleChange, RuleSigner, WalletRule } from './index.ts';
import { TESTNET } from '../network/index.ts';
import { OTHER_ACCOUNT, SOME_CONTRACT, XLM } from '../testing/fixtures.ts';

const POLICY = TESTNET.spendingLimitPolicy;
const KINDS = { webauthnVerifier: TESTNET.webauthnVerifier, ed25519Verifier: TESTNET.ed25519Verifier };
const JTEST = (TESTNET.tokens[1] as { contract: string }).contract;

const passkey = (n: number): RuleSigner => ({ type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: n.toString(16).padStart(2, '0').repeat(97) });
const code = (n: number): RuleSigner => ({ type: 'key', verifier: TESTNET.ed25519Verifier, keyHex: n.toString(16).padStart(2, '0').repeat(32) });
const PASSKEY = passkey(1);
const NEW_PASSKEY = passkey(2);
const CODE = code(9);

const open = (id: number, signer: RuleSigner, name = 'way in'): WalletRule =>
  ({ id, scope: { type: 'any' }, name, signers: [signer], policies: [], validUntil: null });
const limit = (id: number, token: string, signers: RuleSigner[] = [PASSKEY]): WalletRule =>
  ({ id, scope: { type: 'contract', contract: token }, name: 'limit', signers, policies: [POLICY], validUntil: null });

/** A new wallet: one rule, the first passkey. As read from the test network. */
const FRESH: WalletRule[] = [open(0, PASSKEY, 'multisig')];
const ask = (fn: string, contract: string, signer: RuleSigner = PASSKEY) => ({ signer, contract, fn, limitPolicy: POLICY, latestLedger: 1_000_000 });

const problem = (rules: WalletRule[], change: RuleChange, held: RuleSigner[] = [PASSKEY]): GuardProblem | 'ok' => {
  const result = checkRuleChange(rules, change, held);
  return result.ok ? 'ok' : result.problem;
};

test('keys are compared by verifier and key, whatever the letter case', () => {
  assert.ok(sameSigner(PASSKEY, { ...PASSKEY, keyHex: PASSKEY.type === 'key' ? PASSKEY.keyHex.toUpperCase() : '' } as RuleSigner));
  assert.ok(!sameSigner(PASSKEY, NEW_PASSKEY));
  // The same bytes under another verifier are another key.
  assert.ok(!sameSigner(code(1), { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: '01'.repeat(32) }));
  assert.ok(!sameSigner({ type: 'address', address: OTHER_ACCOUNT }, PASSKEY));
});

test('a way in is a rule for every call, with one key, no policy and no end', () => {
  assert.ok(isWayIn(open(0, PASSKEY)));
  assert.ok(!isWayIn(limit(1, XLM.contract)));
  assert.ok(!isWayIn({ ...open(0, PASSKEY), signers: [PASSKEY, CODE] }), 'two keys: every signature needs both');
  assert.ok(!isWayIn({ ...open(0, PASSKEY), policies: [SOME_CONTRACT] }));
  assert.ok(!isWayIn({ ...open(0, PASSKEY), validUntil: 2_000_000 }));
  assert.ok(!isWayIn({ ...open(0, PASSKEY), scope: { type: 'contract', contract: XLM.contract } }));
  assert.deepEqual(waysIn([open(0, PASSKEY), limit(1, XLM.contract), open(2, CODE)]).map((rule) => rule.id), [0, 2]);
});

test('a new wallet signs everything under its one rule', () => {
  assert.deepEqual(chooseRule(FRESH, ask('transfer', XLM.contract)), { rule: FRESH[0], limited: false });
  assert.deepEqual(chooseRule(FRESH, ask('add_context_rule', SOME_CONTRACT)), { rule: FRESH[0], limited: false });
});

test('a transfer of a token with a limit goes under the limit rule, everything else does not', () => {
  const rules = [open(0, PASSKEY), limit(1, XLM.contract)];
  assert.equal(chooseRule(rules, ask('transfer', XLM.contract))?.rule.id, 1);
  assert.equal(chooseRule(rules, ask('transfer', XLM.contract))?.limited, true);
  // Another token has no limit.
  assert.equal(chooseRule(rules, ask('transfer', JTEST))?.rule.id, 0);
  // The limit policy refuses every function but transfer, so those must not be sent its way.
  assert.equal(chooseRule(rules, ask('approve', XLM.contract))?.rule.id, 0);
  assert.equal(chooseRule(rules, ask('burn', XLM.contract))?.limited, false);
});

test('a limit rule counts only for a key that is on it, and only while it is valid', () => {
  const rules = [open(0, PASSKEY), limit(1, XLM.contract), open(2, NEW_PASSKEY)];
  // The second passkey is not on the limit rule: its transfer goes under its own way in.
  assert.equal(chooseRule(rules, ask('transfer', XLM.contract, NEW_PASSKEY))?.rule.id, 2);
  const ended = [open(0, PASSKEY), { ...limit(1, XLM.contract), validUntil: 999_999 }];
  assert.equal(chooseRule(ended, ask('transfer', XLM.contract))?.rule.id, 0);
  const lastLedger = [open(0, PASSKEY), { ...limit(1, XLM.contract), validUntil: 1_000_000 }];
  assert.equal(chooseRule(lastLedger, ask('transfer', XLM.contract))?.rule.id, 1);
  // A rule for the token without the limit policy is not a limit rule.
  const plain = [open(0, PASSKEY), { ...limit(1, XLM.contract), policies: [SOME_CONTRACT] }];
  assert.equal(chooseRule(plain, ask('transfer', XLM.contract))?.rule.id, 0);
});

test('with several candidates the lowest rule number is named, whatever the order', () => {
  const rules = [limit(5, XLM.contract), open(4, PASSKEY), limit(3, XLM.contract), open(0, PASSKEY)];
  assert.equal(chooseRule(rules, ask('transfer', XLM.contract))?.rule.id, 3);
  assert.equal(chooseRule(rules, ask('approve', XLM.contract))?.rule.id, 0);
});

test('a key without a way in of its own cannot approve by itself', () => {
  assert.equal(chooseRule(FRESH, ask('transfer', XLM.contract, CODE)), null);
  // On a rule shared with another key, each signature needs both.
  const shared: WalletRule[] = [{ ...open(0, PASSKEY), signers: [PASSKEY, CODE] }];
  assert.equal(chooseRule(shared, ask('transfer', XLM.contract)), null);
  // A key that is only on a limit rule can pay under it and do nothing else.
  const locked = [open(0, CODE), limit(1, XLM.contract)];
  assert.equal(chooseRule(locked, ask('transfer', XLM.contract))?.rule.id, 1);
  assert.equal(chooseRule(locked, ask('approve', XLM.contract)), null);
});

test('what is left of a limit: payments count for one period after their own ledger', () => {
  const data = { limit: 50_000_000n, periodLedgers: 17_280, spent: [{ units: 20_000_000n, ledger: 100_000 }, { units: 20_000_000n, ledger: 110_000 }] };
  // As measured on the test network: two payments of 2 XLM under a limit of 5.
  assert.deepEqual(limitStatus(data, 110_010), { limit: 50_000_000n, periodLedgers: 17_280, spent: 40_000_000n, left: 10_000_000n, full: false });
  // The policy lets go of a payment once its ledger is at or before "now minus the period".
  assert.equal(limitStatus(data, 100_000 + 17_279).spent, 40_000_000n);
  assert.equal(limitStatus(data, 100_000 + 17_280).spent, 20_000_000n);
  assert.equal(limitStatus(data, 110_000 + 17_280).left, 50_000_000n);
  // Early in a network's life the period reaches back before the first ledger.
  assert.equal(limitStatus({ ...data, spent: [{ units: 1n, ledger: 1 }] }, 100).spent, 1n);
});

test('what is left never goes below zero, and a full history is reported', () => {
  // The limit was lowered below what was already spent.
  const lowered = { limit: 10n, periodLedgers: 100, spent: [{ units: 25n, ledger: 950 }] };
  assert.equal(limitStatus(lowered, 1000).left, 0n);
  assert.equal(limitStatus({ limit: 10n, periodLedgers: 100, spent: [] }, 1000).left, 10n);
  const many = { limit: 10_000n, periodLedgers: 10_000, spent: Array.from({ length: MAX_LIMIT_ENTRIES }, (_, i) => ({ units: 1n, ledger: 5000 + i })) };
  assert.equal(limitStatus(many, 6000).full, true);
  assert.equal(limitStatus({ ...many, spent: many.spent.slice(1) }, 6000).full, false);
});

test('guard: a limit rule beside the main rule is accepted and shown as it will be', () => {
  const result = checkRuleChange(FRESH, { type: 'add-rule', rule: { scope: { type: 'contract', contract: XLM.contract }, name: 'limit XLM', signers: [PASSKEY], policies: [POLICY], validUntil: null } }, [PASSKEY]);
  assert.ok(result.ok);
  assert.deepEqual(result.after.map((rule) => rule.id), [0, NEW_RULE_ID]);
  assert.deepEqual(waysIn(result.after).map((rule) => rule.id), [0]);
  // The list handed in is not changed.
  assert.equal(FRESH.length, 1);
});

test('guard: a recovery code gets a rule of its own', () => {
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { scope: { type: 'any' }, name: 'recovery', signers: [CODE], policies: [], validUntil: null } }), 'ok');
});

test('guard: a second key on a rule without a policy is refused, because every signature would need both', () => {
  assert.equal(problem(FRESH, { type: 'add-signer', ruleId: 0, signer: CODE }), 'several-keys-without-policy');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { scope: { type: 'any' }, name: 'both', signers: [NEW_PASSKEY, CODE], policies: [], validUntil: null } }), 'several-keys-without-policy');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { scope: { type: 'contract', contract: XLM.contract }, name: 'both', signers: [PASSKEY, CODE], policies: [], validUntil: null } }), 'several-keys-without-policy');
  // With a policy, one of the keys is enough: a recovered passkey can join a limit rule.
  assert.equal(problem([open(0, PASSKEY), limit(1, XLM.contract), open(2, NEW_PASSKEY)], { type: 'add-signer', ruleId: 1, signer: NEW_PASSKEY }), 'ok');
});

test('guard: a rule for every call takes no policy and no end date', () => {
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { scope: { type: 'any' }, name: 'x', signers: [CODE], policies: [POLICY], validUntil: null } }), 'policy-on-open-rule');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { scope: { type: 'any' }, name: 'x', signers: [CODE], policies: [], validUntil: 2_000_000 } }), 'end-on-open-rule');
});

test('guard: the last way in cannot be removed', () => {
  assert.equal(problem(FRESH, { type: 'remove-rule', id: 0 }), 'last-way-in');
  // A limit rule is not a way in, so it does not save the wallet.
  assert.equal(problem([open(0, PASSKEY), limit(1, XLM.contract)], { type: 'remove-rule', id: 0 }), 'last-way-in');
  assert.equal(problem([open(0, PASSKEY), limit(1, XLM.contract)], { type: 'remove-rule', id: 1 }), 'ok');
});

test('guard: the way in of the key in use cannot be removed while another key is not at hand', () => {
  const rules = [open(0, PASSKEY), open(2, CODE)];
  // The code exists, but it is on paper somewhere: with the passkey gone from the wallet, this browser is locked out.
  assert.equal(problem(rules, { type: 'remove-rule', id: 0 }, [PASSKEY]), 'no-way-in-at-hand');
  // Removing the code's rule with the passkey is fine.
  assert.equal(problem(rules, { type: 'remove-rule', id: 2 }, [PASSKEY]), 'ok');
});

test('guard: recovery removes the lost passkey only after the new one has its own rule', () => {
  const lost = [open(0, PASSKEY), open(2, CODE)];
  // The person holds the code and a new passkey that is not on the wallet yet.
  assert.equal(problem(lost, { type: 'remove-rule', id: 0 }, [CODE, NEW_PASSKEY]), 'ok', 'the code itself still opens the wallet');
  const recovered = [...lost, open(3, NEW_PASSKEY)];
  assert.equal(problem(recovered, { type: 'remove-rule', id: 0 }, [NEW_PASSKEY]), 'ok');
  assert.equal(problem(recovered, { type: 'remove-rule', id: 3 }, [NEW_PASSKEY]), 'no-way-in-at-hand');
});

test('guard: a rule must keep a key, and keys are added and removed once', () => {
  assert.equal(problem(FRESH, { type: 'remove-signer', ruleId: 0, signer: PASSKEY }), 'no-key');
  assert.equal(problem(FRESH, { type: 'remove-signer', ruleId: 0, signer: CODE }), 'key-not-there');
  const rules = [open(0, PASSKEY), limit(1, XLM.contract, [PASSKEY, NEW_PASSKEY])];
  assert.equal(problem(rules, { type: 'add-signer', ruleId: 1, signer: NEW_PASSKEY }), 'key-already-there');
  assert.equal(problem(rules, { type: 'remove-signer', ruleId: 1, signer: PASSKEY }), 'ok');
  assert.equal(problem(rules, { type: 'add-signer', ruleId: 7, signer: CODE }), 'unknown-rule');
  assert.equal(problem(rules, { type: 'remove-rule', id: 7 }), 'unknown-rule');
});

test('guard: the contract\'s own limits are checked before anything is built', () => {
  const base = { scope: { type: 'contract', contract: XLM.contract } as const, name: 'limit', signers: [PASSKEY], policies: [POLICY], validUntil: null };
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { ...base, name: 'x'.repeat(21) } }), 'name-too-long');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { ...base, name: 'x'.repeat(20) } }), 'ok');
  // Bytes count, not characters: seven letters of three bytes each are too long.
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { ...base, name: '€'.repeat(7) } }), 'name-too-long');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { ...base, signers: [] } }), 'no-key');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { ...base, signers: [PASSKEY, PASSKEY] } }), 'key-twice');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { ...base, signers: Array.from({ length: 16 }, (_, i) => passkey(i + 10)) } }), 'too-many-keys');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { ...base, policies: Array.from({ length: 6 }, () => POLICY) } }), 'too-many-policies');
  assert.equal(problem(FRESH, { type: 'add-rule', rule: { ...base, scope: { type: 'other', label: 'createcontract' } } }), 'scope-not-supported');
});

test('guard: every refusal comes with a sentence', () => {
  const result = checkRuleChange(FRESH, { type: 'remove-rule', id: 0 }, [PASSKEY]);
  assert.ok(!result.ok);
  assert.match(result.message, /locked for good/);
});

test('after a change, the rules on the network are compared with what was promised', () => {
  const added = checkRuleChange(FRESH, { type: 'add-rule', rule: { scope: { type: 'contract', contract: XLM.contract }, name: 'limit XLM', signers: [PASSKEY], policies: [POLICY], validUntil: null } }, [PASSKEY]);
  assert.ok(added.ok);
  const onNetwork = [open(0, PASSKEY, 'multisig'), { ...limit(4, XLM.contract), name: 'limit XLM' }];
  assert.deepEqual(compareRules(added.after, onNetwork), { ok: true, newRuleId: 4, differences: [] });
  // Still as before: the change did not happen.
  assert.deepEqual(compareRules(added.after, FRESH), { ok: false, newRuleId: null, differences: ['The new rule "limit XLM" is not there.'] });
  // Something else was added as well.
  const more = compareRules(added.after, [...onNetwork, open(5, CODE, 'surprise')]);
  assert.equal(more.ok, false);
  assert.match(more.differences.join(' '), /not expected: 5 \("surprise"\)/);
  // The new rule is there, but with another key.
  assert.equal(compareRules(added.after, [onNetwork[0] as WalletRule, { ...limit(4, XLM.contract, [CODE]), name: 'limit XLM' }]).ok, false);
});

test('a removed rule that is still there, or a changed one, is reported', () => {
  const rules = [open(0, PASSKEY), limit(1, XLM.contract), open(2, CODE)];
  const removed = checkRuleChange(rules, { type: 'remove-rule', id: 1 }, [PASSKEY]);
  assert.ok(removed.ok);
  assert.equal(compareRules(removed.after, [rules[0] as WalletRule, rules[2] as WalletRule]).ok, true);
  assert.match(compareRules(removed.after, rules).differences.join(' '), /not expected: 1/);
  assert.match(compareRules(removed.after, [rules[0] as WalletRule]).differences.join(' '), /Rule 2 .* is missing/);
  assert.match(compareRules(removed.after, [rules[0] as WalletRule, { ...open(2, CODE), validUntil: 5 }]).differences.join(' '), /Rule 2 .* not as expected/);
  // The order of keys and of rules does not matter.
  const two = [open(0, PASSKEY), limit(1, XLM.contract, [PASSKEY, NEW_PASSKEY])];
  assert.equal(compareRules(two, [limit(1, XLM.contract, [NEW_PASSKEY, PASSKEY]), open(0, PASSKEY)]).ok, true);
});

test('ways in are named by the kind of key and by whether it is the one in use', () => {
  assert.equal(signerKind(PASSKEY, KINDS), 'passkey');
  assert.equal(signerKind(CODE, KINDS), 'code');
  assert.equal(signerKind({ type: 'key', verifier: SOME_CONTRACT, keyHex: 'aa' }, KINDS), 'other');
  assert.equal(signerKind({ type: 'address', address: OTHER_ACCOUNT }, KINDS), 'other');
  const rules = [open(3, NEW_PASSKEY), limit(1, XLM.contract), open(2, CODE), open(0, PASSKEY), open(4, { type: 'address', address: OTHER_ACCOUNT })];
  assert.deepEqual(describeWaysIn(rules, [PASSKEY], KINDS), [
    'The passkey you are using now', 'A recovery code', 'Another passkey', `The account or contract ${OTHER_ACCOUNT.slice(0, 4)}…${OTHER_ACCOUNT.slice(-4)}`,
  ]);
  assert.deepEqual(describeWaysIn(rules.slice(1, 4), [CODE, NEW_PASSKEY], KINDS), ['Another passkey', 'The recovery code you entered']);
});

test('the limit rule of a token is found for the key it binds, and only for that key', () => {
  const rules = [...FRESH, limit(2, XLM.contract), limit(5, XLM.contract)];
  assert.equal(limitRuleFor(rules, XLM.contract, PASSKEY, POLICY, 1_000_000)?.id, 2);
  assert.equal(limitRuleFor(rules, JTEST, PASSKEY, POLICY, 1_000_000), null);
  assert.equal(limitRuleFor(rules, XLM.contract, NEW_PASSKEY, POLICY, 1_000_000), null);
  assert.equal(limitRuleFor(FRESH, XLM.contract, PASSKEY, POLICY, 1_000_000), null);
});

test('a new limit rule passes the guard and its name fits the contract\'s limit', () => {
  const rule = newLimitRule(XLM, PASSKEY, POLICY);
  assert.deepEqual(rule, { scope: { type: 'contract', contract: XLM.contract }, name: 'limit XLM', signers: [PASSKEY], policies: [POLICY], validUntil: null });
  assert.equal(problem(FRESH, { type: 'add-rule', rule }), 'ok');
  const long = newLimitRule({ ...XLM, symbol: 'AVERYLONGTOKENSYMBOLNAME' }, PASSKEY, POLICY);
  assert.ok(new TextEncoder().encode(long.name).length <= MAX_RULE_NAME_BYTES);
});

test('a period is said in plain words', () => {
  assert.equal(periodWords(17_280), 'about a day');
  assert.equal(periodWords(7 * 17_280), 'about 7 days');
  assert.equal(periodWords(720), 'about an hour');
  assert.equal(periodWords(4_320), 'about 6 hours');
  assert.equal(periodWords(10), 'less than an hour');
});

// ---------------------------------------------------------------------------------------------
// Keys: the wallet's rules seen as "who holds what".
// ---------------------------------------------------------------------------------------------

const CONTEXT = { tokens: TESTNET.tokens, limitPolicy: POLICY };

test('a new way in is one key, every call, no policy, no end, and passes the guard', () => {
  for (const [signer, name] of [[CODE, RECOVERY_CODE_RULE_NAME], [NEW_PASSKEY, LATER_PASSKEY_RULE_NAME]] as const) {
    const rule = newWayInRule(signer, name);
    assert.equal(isWayIn({ ...rule, id: 7 }), true);
    assert.ok(new TextEncoder().encode(rule.name).length <= MAX_RULE_NAME_BYTES);
    const result = checkRuleChange(FRESH, { type: 'add-rule', rule }, [PASSKEY]);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(waysIn(result.after).length, 2);
  }
});

test('every key is listed with everything it can do, the key in use first', () => {
  const rules = [open(0, PASSKEY, 'multisig'), limit(4, XLM.contract, [PASSKEY]), open(5, CODE, 'recovery code'), open(6, NEW_PASSKEY, 'passkey'), limit(7, JTEST, [NEW_PASSKEY])];
  const keys = keysOf(rules, [NEW_PASSKEY], KINDS, CONTEXT);
  assert.deepEqual(keys.map((key) => [key.label, key.kind, key.mine, key.opens, key.can]), [
    ['This passkey', 'passkey', true, true, ['can open the wallet (rule 6)', 'spending limit on JTEST (rule 7)']],
    ['Another passkey', 'passkey', false, true, ['can open the wallet (rule 0)', 'spending limit on XLM (rule 4)']],
    ['A recovery code', 'code', false, true, ['can open the wallet (rule 5)']],
  ]);
});

test('removing a key means removing every rule it is on: limits first, the way in last', () => {
  const rules = [open(0, PASSKEY, 'multisig'), limit(4, XLM.contract, [PASSKEY]), limit(2, JTEST, [PASSKEY]), open(6, NEW_PASSKEY, 'passkey')];
  const old = keysOf(rules, [NEW_PASSKEY], KINDS, CONTEXT).find((key) => !key.mine);
  assert.deepEqual(old?.removal, [2, 4, 0]);
  assert.deepEqual(rulesOfKey(rules, PASSKEY).map((rule) => rule.id), [0, 2, 4]);
});

test('a key that lost its way in but kept a limit rule is still listed: it can still pay', () => {
  const rules = [limit(4, XLM.contract, [PASSKEY]), open(6, NEW_PASSKEY, 'passkey')];
  const keys = keysOf(rules, [NEW_PASSKEY], KINDS, CONTEXT);
  assert.deepEqual(keys.map((key) => [key.label, key.opens, key.can, key.removal]), [
    ['This passkey', true, ['can open the wallet (rule 6)'], [6]],
    ['Another passkey', false, ['spending limit on XLM (rule 4)'], [4]],
  ]);
});

test('a key that shares a rule is shown as such and is not offered for removal', () => {
  const shared: WalletRule = { id: 3, scope: { type: 'contract', contract: SOME_CONTRACT }, name: 'both', signers: [PASSKEY, NEW_PASSKEY], policies: [SOME_CONTRACT], validUntil: null };
  const keys = keysOf([open(0, PASSKEY, 'multisig'), shared], [PASSKEY], KINDS, CONTEXT);
  assert.deepEqual(keys.map((key) => [key.label, key.removal, key.can]), [
    ['This passkey', null, ['can open the wallet (rule 0)', 'signs under rule 3 together with 1 other key']],
    ['Another passkey', null, ['signs under rule 3 together with 1 other key']],
  ]);
});

test('keys of other kinds and rules this app did not make are described, not hidden', () => {
  const odd: WalletRule = { id: 2, scope: { type: 'contract', contract: SOME_CONTRACT }, name: 'odd', signers: [{ type: 'address', address: OTHER_ACCOUNT }], policies: [], validUntil: null };
  const unknown: WalletRule = { id: 3, scope: { type: 'any' }, name: 'x', signers: [{ type: 'key', verifier: SOME_CONTRACT, keyHex: 'ff' }], policies: [], validUntil: null };
  const keys = keysOf([open(0, PASSKEY, 'multisig'), odd, unknown], [], KINDS, CONTEXT);
  assert.equal(keys[0]?.label, 'Another passkey');   // nobody is signed in: no key is "this passkey"
  assert.match(keys[1]?.label ?? '', /^The account or contract G/);
  assert.deepEqual(keys[1]?.can, ['signs under rule 2 ("odd")']);
  assert.match(keys[2]?.label ?? '', /does not know/);
  assert.equal(keys[2]?.opens, true);
});

test('the guard during a recovery: the keys at hand are the code and the new passkey', () => {
  const rules = [open(0, PASSKEY, 'multisig'), open(5, CODE, 'recovery code')];
  const add: RuleChange = { type: 'add-rule', rule: newWayInRule(NEW_PASSKEY, LATER_PASSKEY_RULE_NAME) };
  assert.equal(problem(rules, add, [CODE, NEW_PASSKEY]), 'ok');
  // Putting the new passkey onto the code's rule instead would make every signature need both.
  assert.equal(problem(rules, { type: 'add-signer', ruleId: 5, signer: NEW_PASSKEY }, [CODE, NEW_PASSKEY]), 'several-keys-without-policy');
});

test('the key in use cannot lose its way in, whatever other keys exist', () => {
  const rules = [open(0, PASSKEY, 'multisig'), open(5, CODE, 'recovery code'), open(6, NEW_PASSKEY, 'passkey')];
  assert.equal(problem(rules, { type: 'remove-rule', id: 6 }, [NEW_PASSKEY]), 'no-way-in-at-hand');
  assert.equal(problem(rules, { type: 'remove-rule', id: 0 }, [NEW_PASSKEY]), 'ok');
  assert.equal(problem(rules, { type: 'remove-rule', id: 5 }, [NEW_PASSKEY]), 'ok');
});

// --- a passkey and a post-quantum key together ---

const PQ_VERIFIER = (TESTNET.postQuantum as { verifier: string }).verifier;
const PQ_KINDS = { ...KINDS, postQuantumVerifier: PQ_VERIFIER };
const pq = (n: number): RuleSigner => ({ type: 'key', verifier: PQ_VERIFIER, keyHex: n.toString(16).padStart(2, '0').repeat(32) });
const PQ = pq(7);
const pair = (id: number, first: RuleSigner = PASSKEY, second: RuleSigner = PQ): WalletRule => ({ ...newPairRule(first, second), id });

test('a post-quantum key is told by its verifier, and only when that verifier is named', () => {
  assert.equal(signerKind(PQ, PQ_KINDS), 'post-quantum');
  assert.equal(signerKind(PQ, KINDS), 'other');
  assert.equal(signerKind(PASSKEY, PQ_KINDS), 'passkey');
});

test('a pair rule is a rule for every call with exactly one passkey and one post-quantum key', () => {
  assert.equal(POST_QUANTUM_RULE_NAME, 'post-quantum');
  assert.ok(isPairRule(pair(3), PQ_KINDS));
  assert.ok(isPairRule({ ...pair(3), signers: [PQ, PASSKEY] }, PQ_KINDS), 'the order of the keys does not matter');
  assert.ok(!isPairRule(pair(3), KINDS), 'without the verifier named, it is two keys of which one is unknown');
  assert.ok(!isPairRule({ ...pair(3), signers: [PASSKEY, NEW_PASSKEY] }, PQ_KINDS));
  assert.ok(!isPairRule({ ...pair(3), signers: [PASSKEY, CODE] }, PQ_KINDS));
  assert.ok(!isPairRule({ ...pair(3), signers: [PASSKEY, PQ, pq(8)] }, PQ_KINDS));
  assert.ok(!isPairRule({ ...pair(3), policies: [POLICY] }, PQ_KINDS));
  assert.ok(!isPairRule({ ...pair(3), validUntil: 2_000_000 }, PQ_KINDS));
  assert.ok(!isPairRule({ ...pair(3), scope: { type: 'contract', contract: XLM.contract } }, PQ_KINDS));
  assert.ok(!isPairRule(open(0, PASSKEY), PQ_KINDS));
  // It is never a way in: neither key can use it alone.
  assert.ok(!isWayIn(pair(3)));
});

test('the guard lets a pair rule through only when the caller asks for one', () => {
  const add: RuleChange = { type: 'add-rule', rule: newPairRule(PASSKEY, PQ) };
  assert.equal(problem(FRESH, add), 'several-keys-without-policy');
  const allowed = checkRuleChange(FRESH, add, [PASSKEY], { pairs: PQ_KINDS });
  assert.ok(allowed.ok);
  assert.deepEqual(allowed.ok ? allowed.after.map((rule) => [rule.id, rule.signers.length]) : null, [[0, 1], [NEW_RULE_ID, 2]]);
  // Naming the verifiers opens the door for that one shape and for nothing else.
  const two: RuleChange = { type: 'add-rule', rule: { ...newPairRule(PASSKEY, PQ), signers: [PASSKEY, NEW_PASSKEY] } };
  assert.equal(checkRuleChange(FRESH, two, [PASSKEY], { pairs: PQ_KINDS }).ok, false);
  const three: RuleChange = { type: 'add-rule', rule: { ...newPairRule(PASSKEY, PQ), signers: [PASSKEY, PQ, CODE] } };
  assert.equal(checkRuleChange(FRESH, three, [PASSKEY], { pairs: PQ_KINDS }).ok, false);
  assert.equal(checkRuleChange(FRESH, { type: 'add-signer', ruleId: 0, signer: PQ }, [PASSKEY]).ok, false, 'a second key on the way in is still refused');
});

test('a pair rule never stands in for a way in: the lock-out guard counts as before', () => {
  const rules = [open(0, PASSKEY, 'multisig'), pair(3)];
  const gone = checkRuleChange(rules, { type: 'remove-rule', id: 0 }, [PASSKEY], { pairs: PQ_KINDS });
  assert.equal(gone.ok ? 'ok' : gone.problem, 'last-way-in');
  assert.equal(problem(rules, { type: 'remove-rule', id: 3 }), 'ok');
  // With a second way in, the first passkey's way in could go, but not by that passkey itself.
  const more = [...rules, open(5, CODE, 'recovery code')];
  assert.equal(problem(more, { type: 'remove-rule', id: 0 }), 'no-way-in-at-hand');
});

test('with a post-quantum key at hand, a call goes under the rule that needs both keys', () => {
  const rules = [open(0, PASSKEY, 'multisig'), pair(3)];
  const both = { ...ask('transfer', XLM.contract), partner: PQ, kinds: PQ_KINDS };
  assert.deepEqual(chooseRule(rules, both), { rule: rules[1], limited: false, together: true });
  // Not offered, another key offered, or the verifiers not named: the passkey's own way in, as always.
  assert.deepEqual(chooseRule(rules, ask('transfer', XLM.contract)), { rule: rules[0], limited: false });
  assert.deepEqual(chooseRule(rules, { ...both, partner: null }), { rule: rules[0], limited: false });
  assert.deepEqual(chooseRule(rules, { ...both, partner: pq(8) }), { rule: rules[0], limited: false });
  assert.deepEqual(chooseRule(rules, { ...ask('transfer', XLM.contract), partner: PQ }), { rule: rules[0], limited: false });
  // The pair rule of another passkey is not this passkey's.
  assert.equal(chooseRule([open(0, PASSKEY), open(2, NEW_PASSKEY), pair(3, NEW_PASSKEY)], both)?.rule.id, 0);
  // Several: the lowest number.
  assert.equal(chooseRule([open(0, PASSKEY), pair(6), pair(4)], both)?.rule.id, 4);
});

test('a spending limit comes before the pair rule, so that the limit keeps counting', () => {
  const rules = [open(0, PASSKEY, 'multisig'), limit(1, XLM.contract), pair(3)];
  const both = (fn: string, contract: string) => ({ ...ask(fn, contract), partner: PQ, kinds: PQ_KINDS });
  assert.deepEqual(chooseRule(rules, both('transfer', XLM.contract)), { rule: rules[1], limited: true });
  assert.equal(chooseRule(rules, both('transfer', JTEST))?.together, true);
  assert.equal(chooseRule(rules, both('approve', XLM.contract))?.together, true);
});

test('pair rules are listed with whose passkey and whose post-quantum key they hold', () => {
  const rules = [open(0, PASSKEY, 'multisig'), open(2, NEW_PASSKEY), pair(5, NEW_PASSKEY, pq(8)), pair(3)];
  const found = pairRulesOf(rules, PASSKEY, PQ, PQ_KINDS);
  assert.deepEqual(found.map((item) => [item.rule.id, item.mine, item.here]), [[3, true, true], [5, false, false]]);
  assert.ok(sameSigner(found[0]?.postQuantum as RuleSigner, PQ));
  assert.ok(sameSigner(found[1]?.passkey as RuleSigner, NEW_PASSKEY));
  assert.deepEqual(pairRulesOf(rules, PASSKEY, null, PQ_KINDS).map((item) => item.here), [false, false]);
  assert.deepEqual(pairRulesOf(rules, null, null, PQ_KINDS).map((item) => item.mine), [false, false]);
  assert.deepEqual(pairRulesOf(rules, PASSKEY, PQ, KINDS), []);
});

test('keys: a post-quantum key is named, said to sign only together, and goes with its rule', () => {
  const rules = [open(0, PASSKEY, 'multisig'), limit(1, XLM.contract), pair(3), open(6, NEW_PASSKEY), pair(7, NEW_PASSKEY, pq(8))];
  const keys = keysOf(rules, [PASSKEY], PQ_KINDS, CONTEXT);
  assert.deepEqual(keys.map((key) => [key.label, key.kind, key.opens, key.removal]), [
    ['This passkey', 'passkey', true, [3, 1, 0]],
    ['A post-quantum key', 'post-quantum', false, [3]],
    ['Another passkey', 'passkey', true, [7, 6]],
    ['A post-quantum key', 'post-quantum', false, [7]],
  ]);
  assert.deepEqual(keys[0]?.can, ['can open the wallet (rule 0)', 'spending limit on XLM (rule 1)', 'signs together with a post-quantum key (rule 3)']);
  assert.deepEqual(keys[1]?.can, ['signs together with a passkey, never by itself (rule 3)']);
  // A rule shared in any other way is still not taken apart.
  const odd = keysOf([open(0, PASSKEY), { ...pair(3), signers: [PASSKEY, NEW_PASSKEY] }], [PASSKEY], PQ_KINDS, CONTEXT);
  assert.equal(odd[0]?.removal, null);
});
