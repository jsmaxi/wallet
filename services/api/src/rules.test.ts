import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_APPROVALS, MAX_APPROVAL_CHARS, MAX_CALL_CHARS,
  checkCall, checkFee, checkRequestSize, checkWalletCode, createWindowLimiter, listSetting, needsTokenLook, stroopsSetting,
} from './rules.ts';
import type { ApproveFacts, AuthFacts, CallFacts, ClaimFacts, CreateWalletFacts, SponsorPolicy, SwapFacts, TransferFacts, WalletRuleFacts } from './rules.ts';

// Made-up values in the right shapes. None of them exists on any network.
const WALLET = 'C' + 'A'.repeat(55);
const OTHER_WALLET = 'C' + 'B'.repeat(55);
const TOKEN = 'C' + 'T'.repeat(55);
const OTHER_TOKEN = 'C' + 'U'.repeat(55);
const TEST_TOKEN = 'C' + 'J'.repeat(55);
const VERIFIER = 'C' + 'V'.repeat(55);
const DEPLOYER = 'G' + 'D'.repeat(55);
const CODE = 'ab'.repeat(32);
const LIMIT_POLICY = 'C' + 'L'.repeat(55);
const OTHER_POLICY = 'C' + 'M'.repeat(55);
const POOL = 'C' + 'P'.repeat(55);
const OTHER_POOL = 'C' + 'Q'.repeat(55);

const policy: SponsorPolicy = {
  accountCodes: [CODE],
  deployer: DEPLOYER,
  verifier: VERIFIER,
  tokens: [TOKEN, TEST_TOKEN],
  classicAssets: true,
  claimTokens: [TEST_TOKEN],
  limitPolicies: [LIMIT_POLICY],
  swapPools: [POOL],
  maxFeeStroops: 5_000_000n,
};

const auth = (changes: Partial<AuthFacts> = {}): AuthFacts => ({
  credentials: 'address-v2', address: WALLET, coversExactlyTheCall: true, subInvocations: 0, ...changes,
});
const transfer = (changes: Partial<TransferFacts> = {}): CallFacts => ({
  kind: 'transfer', token: TOKEN, from: WALLET, argCount: 3, auth: [auth()], ...changes,
});
const claim = (changes: Partial<ClaimFacts> = {}): CallFacts => ({
  kind: 'claim', token: TEST_TOKEN, to: WALLET, argCount: 1, auth: [], ...changes,
});
const create = (changes: Partial<CreateWalletFacts> = {}): CallFacts => ({
  kind: 'create-wallet', code: CODE, deployer: DEPLOYER, onePasskeySigner: true, verifier: VERIFIER,
  saltMatchesPasskey: true, policies: 0, auth: [auth({ credentials: 'address', address: DEPLOYER })], ...changes,
});
const addRule = (changes: Partial<WalletRuleFacts> = {}): CallFacts => ({
  kind: 'wallet-rule', wallet: WALLET, functionName: 'add_context_rule', argCount: 5, policies: [LIMIT_POLICY], auth: [auth()], ...changes,
});
const removeRule = (changes: Partial<WalletRuleFacts> = {}): CallFacts => ({
  kind: 'wallet-rule', wallet: WALLET, functionName: 'remove_context_rule', argCount: 1, policies: [], auth: [auth()], ...changes,
});
const approve = (changes: Partial<ApproveFacts> = {}): CallFacts => ({
  kind: 'approve', token: TOKEN, owner: WALLET, argCount: 4, auth: [auth()], ...changes,
});
const swap = (changes: Partial<SwapFacts> = {}): CallFacts => ({
  kind: 'swap', pool: POOL, user: WALLET, argCount: 4, auth: [auth()], ...changes,
});
const refusal = (facts: CallFacts): string => {
  const decision = checkCall(facts, policy);
  assert.equal(decision.ok, false, 'expected a refusal');
  return decision.ok ? '' : decision.code;
};

test('a plain transfer out of a wallet, authorized by that wallet, is paid for', () => {
  assert.deepEqual(checkCall(transfer(), policy), { ok: true });
  assert.deepEqual(checkCall(transfer({ auth: [auth({ credentials: 'address' })] }), policy), { ok: true });
});

test('an authorization by the sending account is never accepted', () => {
  // This is the request that would spend the sponsor's own funds.
  assert.equal(refusal(transfer({ auth: [auth({ credentials: 'source-account', address: null })] })), 'authorization-not-accepted');
  assert.equal(refusal(create({ auth: [auth({ credentials: 'source-account', address: null })] })), 'authorization-not-accepted');
  assert.equal(refusal(transfer({ auth: [auth({ credentials: 'other', address: WALLET })] })), 'authorization-not-accepted');
});

test('a transfer needs exactly one authorization, by the paying wallet, for exactly that call', () => {
  assert.equal(refusal(transfer({ auth: [] })), 'authorization-not-accepted');
  assert.equal(refusal(transfer({ auth: [auth(), auth()] })), 'authorization-not-accepted');
  assert.equal(refusal(transfer({ auth: [auth({ address: OTHER_WALLET })] })), 'authorization-not-accepted');
  assert.equal(refusal(transfer({ auth: [auth({ address: null })] })), 'authorization-not-accepted');
  assert.equal(refusal(transfer({ auth: [auth({ coversExactlyTheCall: false })] })), 'authorization-not-accepted');
  assert.equal(refusal(transfer({ auth: [auth({ subInvocations: 1 })] })), 'authorization-not-accepted');
});

test('transfers of other tokens, from non-wallets or in another shape are refused', () => {
  assert.equal(refusal(transfer({ token: OTHER_TOKEN })), 'token-not-covered');
  assert.equal(refusal(transfer({ from: null })), 'not-covered');
  assert.equal(refusal(transfer({ argCount: 4 })), 'not-covered');
  assert.equal(refusal(transfer({ argCount: 2 })), 'not-covered');
});

test('a transfer of a token that is not listed is paid for only when it is a classic asset', () => {
  const unlisted = transfer({ token: OTHER_TOKEN });
  // Nothing read from the network: refused.
  assert.equal(refusal(unlisted), 'token-not-covered');
  assert.equal(needsTokenLook(unlisted, policy), true);
  assert.deepEqual(checkCall(unlisted, policy, { classicAsset: true }), { ok: true });
  // Someone's own contract at that address: refused.
  const custom = checkCall(unlisted, policy, { classicAsset: false });
  assert.ok(!custom.ok && custom.code === 'token-not-covered');
  // The other rules for a transfer hold as for a listed token.
  const stranger = checkCall(transfer({ token: OTHER_TOKEN, auth: [auth({ address: OTHER_WALLET })] }), policy, { classicAsset: true });
  assert.ok(!stranger.ok && stranger.code === 'authorization-not-accepted');
  const fromNobody = checkCall(transfer({ token: OTHER_TOKEN, from: null }), policy, { classicAsset: true });
  assert.ok(!fromNobody.ok && fromNobody.code === 'not-covered');
  // Switched off, a classic asset that is not listed is refused, and the network is not asked.
  const strict = { ...policy, classicAssets: false };
  assert.equal(needsTokenLook(unlisted, strict), false);
  const off = checkCall(unlisted, strict, { classicAsset: true });
  assert.ok(!off.ok && off.code === 'token-not-covered');
  // A listed token needs no look. Neither does anything that is not a transfer.
  assert.equal(needsTokenLook(transfer(), policy), false);
  assert.equal(needsTokenLook(approve({ token: OTHER_TOKEN }), policy), false);
  assert.equal(needsTokenLook(claim({ token: OTHER_TOKEN }), policy), false);
});

test('a permission or a claim on a token that is not listed is refused, classic asset or not', () => {
  const permission = checkCall(approve({ token: OTHER_TOKEN }), policy, { classicAsset: true });
  assert.ok(!permission.ok && permission.code === 'token-not-covered');
  const claimed = checkCall(claim({ token: OTHER_TOKEN }), policy, { classicAsset: true });
  assert.ok(!claimed.ok && claimed.code === 'token-not-covered');
});

test('a claim of the test token for a wallet, with no authorization, is paid for', () => {
  assert.deepEqual(checkCall(claim(), policy), { ok: true });
  // Transfers of the test token are paid for like any listed token.
  assert.deepEqual(checkCall(transfer({ token: TEST_TOKEN }), policy), { ok: true });
});

test('a claim that carries any authorization is refused', () => {
  assert.equal(refusal(claim({ auth: [auth()] })), 'authorization-not-accepted');
  // This is the one that would be an approval by the sponsor's own account.
  assert.equal(refusal(claim({ auth: [auth({ credentials: 'source-account', address: null })] })), 'authorization-not-accepted');
  assert.equal(refusal(claim({ auth: [auth(), auth()] })), 'authorization-not-accepted');
});

test('claims on other tokens, for non-wallets or in another shape are refused', () => {
  // A token whose transfers are paid for is not thereby a token whose claim is paid for.
  assert.equal(refusal(claim({ token: TOKEN })), 'token-not-covered');
  assert.equal(refusal(claim({ token: OTHER_TOKEN })), 'token-not-covered');
  assert.equal(refusal(claim({ to: null })), 'not-covered');
  assert.equal(refusal(claim({ argCount: 0 })), 'not-covered');
  assert.equal(refusal(claim({ argCount: 2 })), 'not-covered');
  // A claim token that is missing from the token list is not paid for either.
  const odd: SponsorPolicy = { ...policy, tokens: [TOKEN] };
  const decision = checkCall(claim(), odd);
  assert.ok(!decision.ok && decision.code === 'token-not-covered');
});

test('a wallet adding or removing one of its own rules, approved by that wallet, is paid for', () => {
  assert.deepEqual(checkCall(addRule(), policy), { ok: true });
  assert.deepEqual(checkCall(removeRule(), policy), { ok: true });
  // A rule without any policy, for example a second way in.
  assert.deepEqual(checkCall(addRule({ policies: [] }), policy), { ok: true });
  assert.deepEqual(checkCall(addRule({ auth: [auth({ credentials: 'address' })] }), policy), { ok: true });
});

test('a rule change must be approved once, by the wallet it changes, for exactly that call', () => {
  for (const make of [addRule, removeRule]) {
    assert.equal(refusal(make({ auth: [] })), 'authorization-not-accepted');
    assert.equal(refusal(make({ auth: [auth(), auth()] })), 'authorization-not-accepted');
    assert.equal(refusal(make({ auth: [auth({ address: OTHER_WALLET })] })), 'authorization-not-accepted');
    assert.equal(refusal(make({ auth: [auth({ credentials: 'source-account', address: null })] })), 'authorization-not-accepted');
    assert.equal(refusal(make({ auth: [auth({ coversExactlyTheCall: false })] })), 'authorization-not-accepted');
    assert.equal(refusal(make({ auth: [auth({ subInvocations: 1 })] })), 'authorization-not-accepted');
  }
});

test('rule changes in another shape, or with a policy that is not approved, are refused', () => {
  assert.equal(refusal(addRule({ argCount: 4 })), 'not-covered');
  assert.equal(refusal(removeRule({ argCount: 2 })), 'not-covered');
  assert.equal(refusal(addRule({ policies: [OTHER_POLICY] })), 'not-covered');
  assert.equal(refusal(addRule({ policies: [LIMIT_POLICY, OTHER_POLICY] })), 'not-covered');
  // Policies that could not be read count as not approved.
  assert.equal(refusal(addRule({ policies: null })), 'not-covered');
  assert.equal(refusal(removeRule({ policies: null })), 'not-covered');
});

test('a permission to spend a listed token, given by a wallet and approved by it, is paid for', () => {
  assert.deepEqual(checkCall(approve(), policy), { ok: true });
  assert.deepEqual(checkCall(approve({ token: TEST_TOKEN }), policy), { ok: true });
});

test('permissions on other tokens, from non-wallets, in another shape or without the wallet\'s exact approval are refused', () => {
  assert.equal(refusal(approve({ token: OTHER_TOKEN })), 'token-not-covered');
  assert.equal(refusal(approve({ owner: null })), 'not-covered');
  assert.equal(refusal(approve({ argCount: 3 })), 'not-covered');
  assert.equal(refusal(approve({ auth: [] })), 'authorization-not-accepted');
  assert.equal(refusal(approve({ auth: [auth({ address: OTHER_WALLET })] })), 'authorization-not-accepted');
  assert.equal(refusal(approve({ auth: [auth({ credentials: 'source-account', address: null })] })), 'authorization-not-accepted');
  assert.equal(refusal(approve({ auth: [auth({ coversExactlyTheCall: false })] })), 'authorization-not-accepted');
  assert.equal(refusal(approve({ auth: [auth({ subInvocations: 1 })] })), 'authorization-not-accepted');
  assert.equal(refusal(approve({ auth: [auth(), auth()] })), 'authorization-not-accepted');
});

test('a swap on a listed pool, by a wallet and approved by it alone, is paid for', () => {
  assert.deepEqual(checkCall(swap(), policy), { ok: true });
});

test('a swap is refused on another contract, in another shape, or with an approval that covers more', () => {
  // A function named "swap" on a contract that is not a listed pool could run anything.
  assert.equal(refusal(swap({ pool: OTHER_POOL })), 'not-covered');
  assert.equal(refusal(swap({ pool: TOKEN })), 'not-covered');
  assert.equal(refusal(swap({ argCount: 3 })), 'not-covered');
  assert.equal(refusal(swap({ argCount: 5 })), 'not-covered');
  assert.equal(refusal(swap({ user: null })), 'not-covered');
  assert.equal(refusal(swap({ auth: [] })), 'authorization-not-accepted');
  assert.equal(refusal(swap({ auth: [auth(), auth()] })), 'authorization-not-accepted');
  assert.equal(refusal(swap({ auth: [auth({ address: OTHER_WALLET })] })), 'authorization-not-accepted');
  assert.equal(refusal(swap({ auth: [auth({ coversExactlyTheCall: false })] })), 'authorization-not-accepted');
  // The pool takes its payment in its own name. An approval that also covers a transfer is not that.
  assert.equal(refusal(swap({ auth: [auth({ subInvocations: 1 })] })), 'authorization-not-accepted');
  assert.equal(refusal(swap({ auth: [auth({ credentials: 'source-account', address: null })] })), 'authorization-not-accepted');
});

test('any other call or request kind is refused', () => {
  assert.equal(refusal({ kind: 'other-call', contract: TOKEN, functionName: 'burn' }), 'not-covered');
  assert.equal(refusal({ kind: 'other-call', contract: WALLET, functionName: 'add_signer' }), 'not-covered');
  assert.equal(refusal({ kind: 'other-call', contract: null, functionName: 'x'.repeat(500) }), 'not-covered');
  assert.equal(refusal({ kind: 'unsupported', what: 'upload code' }), 'not-covered');
  const long = checkCall({ kind: 'other-call', contract: null, functionName: 'x'.repeat(500) }, policy);
  assert.ok(!long.ok && long.message.length < 80, 'a long name is cut in the answer');
});

test('creating a wallet the way the app does is paid for', () => {
  assert.deepEqual(checkCall(create(), policy), { ok: true });
  assert.deepEqual(checkCall(create({ code: CODE.toUpperCase() }), policy), { ok: true });
});

test('creating anything else is refused', () => {
  assert.equal(refusal(create({ code: 'cd'.repeat(32) })), 'wallet-code-not-covered');
  assert.equal(refusal(create({ code: null })), 'wallet-code-not-covered');
  assert.equal(refusal(create({ deployer: 'G' + 'E'.repeat(55) })), 'not-covered');
  assert.equal(refusal(create({ deployer: null })), 'not-covered');
  assert.equal(refusal(create({ onePasskeySigner: false })), 'not-covered');
  assert.equal(refusal(create({ verifier: OTHER_WALLET })), 'not-covered');
  assert.equal(refusal(create({ verifier: null })), 'not-covered');
  assert.equal(refusal(create({ saltMatchesPasskey: false })), 'not-covered');
  assert.equal(refusal(create({ policies: 1 })), 'not-covered');
  // Authorized by someone other than the deployer, or for more than the creation.
  assert.equal(refusal(create({ auth: [auth({ credentials: 'address', address: WALLET })] })), 'authorization-not-accepted');
  assert.equal(refusal(create({ auth: [auth({ credentials: 'address', address: DEPLOYER, subInvocations: 2 })] })), 'authorization-not-accepted');
  assert.equal(refusal(create({ auth: [] })), 'authorization-not-accepted');
});

test('with nothing approved, nothing is paid for', () => {
  const empty: SponsorPolicy = { accountCodes: [], deployer: '', verifier: '', tokens: [], classicAssets: false, claimTokens: [], limitPolicies: [], swapPools: [], maxFeeStroops: 0n };
  assert.equal(checkCall(swap(), empty).ok, false);
  assert.equal(checkCall(transfer(), empty).ok, false);
  assert.equal(checkCall(claim(), empty).ok, false);
  assert.equal(checkCall(create(), empty).ok, false);
  assert.equal(checkCall(create({ deployer: '', verifier: '' }), empty).ok, false);
  assert.equal(checkCall(addRule(), empty).ok, false);
  assert.equal(checkCall(approve(), empty).ok, false);
  // Removing a rule names no policy. It is stopped by the check of the wallet's code, like every call for a wallet.
  assert.equal(checkWalletCode(CODE, empty).ok, false);
  assert.equal(checkFee(1n, empty).ok, false);
});

test('the paying wallet must run approved code', () => {
  assert.deepEqual(checkWalletCode(CODE, policy), { ok: true });
  assert.deepEqual(checkWalletCode(CODE.toUpperCase(), policy), { ok: true });
  assert.equal(checkWalletCode('cd'.repeat(32), policy).ok, false);
  assert.equal(checkWalletCode(null, policy).ok, false);
});

test('the fee limit is inclusive and refuses anything above it', () => {
  assert.deepEqual(checkFee(0n, policy), { ok: true });
  assert.deepEqual(checkFee(5_000_000n, policy), { ok: true });
  const over = checkFee(5_000_001n, policy);
  assert.ok(!over.ok && over.code === 'fee-too-high');
  assert.equal(checkFee(-1n, policy).ok, false);
});

test('a request fits when its call and each approval are text within their limits', () => {
  const approval = (chars: number) => 'A'.repeat(chars);
  assert.equal(checkRequestSize('AAAA', []), 'ok');
  // Measured on the test network: an approval by a passkey alone, and by a passkey with
  // an ML-DSA-44, ML-DSA-65 or ML-DSA-87 signature beside it.
  for (const chars of [1_104, 6_240, 8_284, 10_892]) {
    assert.equal(checkRequestSize('AAAA', [approval(chars)]), 'ok');
  }
  assert.equal(checkRequestSize('AAAA', [approval(MAX_APPROVAL_CHARS)]), 'ok');
  assert.equal(checkRequestSize('AAAA', [approval(MAX_APPROVAL_CHARS + 1)]), 'auth');
  assert.equal(checkRequestSize(approval(MAX_CALL_CHARS), []), 'ok');
  assert.equal(checkRequestSize(approval(MAX_CALL_CHARS + 1), []), 'func');
});

test('a request with a missing, empty or wrongly shaped part does not fit', () => {
  assert.equal(checkRequestSize(undefined, []), 'func');
  assert.equal(checkRequestSize('', []), 'func');
  assert.equal(checkRequestSize(7, []), 'func');
  assert.equal(checkRequestSize('AAAA', undefined), 'auth');
  assert.equal(checkRequestSize('AAAA', 'AAAA'), 'auth');
  assert.equal(checkRequestSize('AAAA', ['AAAA', '']), 'auth');
  assert.equal(checkRequestSize('AAAA', ['AAAA', 7]), 'auth');
  assert.equal(checkRequestSize('AAAA', Array.from({ length: MAX_APPROVALS }, () => 'AAAA')), 'ok');
  assert.equal(checkRequestSize('AAAA', Array.from({ length: MAX_APPROVALS + 1 }, () => 'AAAA')), 'auth');
});

test('the limiter counts per client and overall, and starts again each window', () => {
  let time = 1_000;
  const limiter = createWindowLimiter({ perClient: 2, overall: 3, windowMs: 60_000, now: () => time });
  assert.equal(limiter.take('a'), true);
  assert.equal(limiter.take('a'), true);
  assert.equal(limiter.take('a'), false, 'third request by one client');
  assert.equal(limiter.take('b'), true);
  assert.equal(limiter.take('c'), false, 'fourth request overall');
  time += 59_999;
  assert.equal(limiter.take('b'), false, 'still the same window');
  time += 1;
  assert.equal(limiter.take('a'), true, 'a new window');
  assert.equal(limiter.take('c'), true);
});

test('a refused request does not use up the allowance', () => {
  const limiter = createWindowLimiter({ perClient: 1, overall: 2, windowMs: 1_000, now: () => 0 });
  assert.equal(limiter.take('a'), true);
  for (let i = 0; i < 5; i++) assert.equal(limiter.take('a'), false);
  assert.equal(limiter.take('b'), true, 'refusals of "a" did not count against the total');
});

test('settings: lists are trimmed, limits must be whole numbers', () => {
  assert.deepEqual(listSetting(' a , b,,c '), ['a', 'b', 'c']);
  assert.deepEqual(listSetting(undefined), []);
  assert.deepEqual(listSetting(''), []);
  assert.equal(stroopsSetting(undefined, 7n, 'X'), 7n);
  assert.equal(stroopsSetting('  ', 7n, 'X'), 7n);
  assert.equal(stroopsSetting('2500000', 7n, 'X'), 2_500_000n);
  assert.equal(stroopsSetting('0', 7n, 'X'), 0n);
  for (const bad of ['-1', '1.5', '1e6', 'abc', '0x10', '9'.repeat(16)]) {
    assert.throws(() => stroopsSetting(bad, 7n, 'MAX_FEE_STROOPS'), /MAX_FEE_STROOPS/);
  }
});

// ---------------------------------------------------------------------------------------------
// More on the rules: what is checked first, what an answer may say, and the edges of the limits
// ---------------------------------------------------------------------------------------------

const PAID: Array<[string, () => CallFacts, (auth: AuthFacts[]) => CallFacts]> = [
  ['transfer', transfer, (list) => transfer({ auth: list })],
  ['approve', approve, (list) => approve({ auth: list })],
  ['swap', swap, (list) => swap({ auth: list })],
  ['add rule', addRule, (list) => addRule({ auth: list })],
  ['remove rule', removeRule, (list) => removeRule({ auth: list })],
];

test('both ways of naming an address are accepted for every paid call that a wallet approves', () => {
  for (const [name, , withAuth] of PAID) {
    assert.deepEqual(checkCall(withAuth([auth({ credentials: 'address' })]), policy), { ok: true }, name);
    assert.deepEqual(checkCall(withAuth([auth({ credentials: 'address-v2' })]), policy), { ok: true }, name);
    assert.equal(refusal(withAuth([auth({ credentials: 'other' })])), 'authorization-not-accepted', name);
  }
});

test('a second authorization is refused even when both are by the wallet and exact', () => {
  for (const [name, , withAuth] of PAID) {
    assert.equal(refusal(withAuth([auth(), auth({ credentials: 'address' })])), 'authorization-not-accepted', name);
  }
  const twice = create({ auth: [auth({ credentials: 'address', address: DEPLOYER }), auth({ credentials: 'address', address: DEPLOYER })] });
  assert.equal(refusal(twice), 'authorization-not-accepted');
});

test('creating a wallet needs the deployer\'s approval of exactly that creation', () => {
  assert.equal(refusal(create({ auth: [auth({ credentials: 'address', address: DEPLOYER, coversExactlyTheCall: false })] })), 'authorization-not-accepted');
  assert.equal(refusal(create({ auth: [auth({ credentials: 'address', address: null })] })), 'authorization-not-accepted');
  assert.equal(refusal(create({ auth: [auth({ credentials: 'other', address: DEPLOYER })] })), 'authorization-not-accepted');
  // The newer way of naming the address is accepted here too.
  assert.deepEqual(checkCall(create({ auth: [auth({ credentials: 'address-v2', address: DEPLOYER })] }), policy), { ok: true });
});

test('the shape and the lists are checked before the authorization', () => {
  const bad = [auth({ credentials: 'source-account', address: null })];
  assert.equal(refusal(transfer({ argCount: 2, auth: bad })), 'not-covered');
  assert.equal(refusal(transfer({ token: OTHER_TOKEN, auth: bad })), 'token-not-covered');
  assert.equal(refusal(approve({ token: OTHER_TOKEN, auth: bad })), 'token-not-covered');
  assert.equal(refusal(swap({ pool: OTHER_POOL, auth: bad })), 'not-covered');
  assert.equal(refusal(addRule({ policies: [OTHER_POLICY], auth: bad })), 'not-covered');
  assert.equal(refusal(create({ code: null, auth: bad })), 'wallet-code-not-covered');
  // With everything else right, the authorization is what refuses.
  assert.equal(refusal(transfer({ auth: bad })), 'authorization-not-accepted');
});

test('a new wallet is refused for the first thing that is wrong, the code before all else', () => {
  assert.equal(refusal(create({ code: 'cd'.repeat(32), deployer: null, verifier: null, onePasskeySigner: false })), 'wallet-code-not-covered');
  assert.equal(refusal(create({ deployer: null, verifier: null })), 'not-covered');
  assert.equal(refusal(create({ policies: 2 })), 'not-covered');
  assert.equal(refusal(create({ policies: -1 })), 'not-covered');
  // An empty code is not a code.
  assert.equal(refusal(create({ code: '' })), 'wallet-code-not-covered');
});

test('a transfer in the wrong shape is refused before the network is asked about its token', () => {
  // The sponsor first checks as if the token were a classic asset. Only a request that passes costs a read.
  const seen = { classicAsset: true };
  const shapes: CallFacts[] = [
    transfer({ token: OTHER_TOKEN, argCount: 2 }),
    transfer({ token: OTHER_TOKEN, from: null }),
    transfer({ token: OTHER_TOKEN, auth: [] }),
    transfer({ token: OTHER_TOKEN, auth: [auth({ subInvocations: 3 })] }),
  ];
  for (const facts of shapes) {
    assert.equal(needsTokenLook(facts, policy), true);
    assert.equal(checkCall(facts, policy, seen).ok, false);
  }
});

test('a rule change names only approved policies, however many', () => {
  assert.deepEqual(checkCall(addRule({ policies: [LIMIT_POLICY, LIMIT_POLICY] }), policy), { ok: true });
  const two: SponsorPolicy = { ...policy, limitPolicies: [LIMIT_POLICY, OTHER_POLICY] };
  assert.deepEqual(checkCall(addRule({ policies: [OTHER_POLICY, LIMIT_POLICY] }), two), { ok: true });
  // With no policy approved, only a rule without a policy passes.
  const none: SponsorPolicy = { ...policy, limitPolicies: [] };
  assert.deepEqual(checkCall(addRule({ policies: [] }), none), { ok: true });
  assert.equal(checkCall(addRule({ policies: [LIMIT_POLICY] }), none).ok, false);
  // The two functions have different shapes, and one's shape is not accepted for the other.
  assert.equal(refusal(addRule({ argCount: 1 })), 'not-covered');
  assert.equal(refusal(removeRule({ argCount: 5 })), 'not-covered');
});

test('a refusal never repeats an address from the request', () => {
  const requests: CallFacts[] = [
    transfer({ token: OTHER_TOKEN }), transfer({ from: null }), transfer({ auth: [auth({ address: OTHER_WALLET })] }),
    claim({ token: OTHER_TOKEN }), claim({ auth: [auth()] }),
    approve({ token: OTHER_TOKEN }), approve({ auth: [] }),
    swap({ pool: OTHER_POOL }), swap({ auth: [auth({ subInvocations: 1 })] }),
    addRule({ policies: [OTHER_POLICY] }), removeRule({ argCount: 2 }),
    create({ code: 'cd'.repeat(32) }), create({ deployer: 'G' + 'E'.repeat(55) }), create({ verifier: OTHER_WALLET }),
    { kind: 'other-call', contract: OTHER_TOKEN, functionName: 'burn' },
    { kind: 'unsupported', what: OTHER_WALLET },
  ];
  const known = [WALLET, OTHER_WALLET, TOKEN, OTHER_TOKEN, TEST_TOKEN, VERIFIER, DEPLOYER, LIMIT_POLICY, OTHER_POLICY, POOL, OTHER_POOL, CODE, 'cd'.repeat(32)];
  for (const facts of requests) {
    const decision = checkCall(facts, policy);
    assert.equal(decision.ok, false);
    if (decision.ok) continue;
    assert.ok(decision.message.length > 0 && decision.message.length <= 120, decision.message);
    for (const value of known) assert.ok(!decision.message.includes(value), `${facts.kind}: ${decision.message}`);
  }
});

test('the name of a call that is not paid for is cut to 32 characters in the answer', () => {
  const decision = checkCall({ kind: 'other-call', contract: TOKEN, functionName: 'a'.repeat(32) + 'TAIL' }, policy);
  assert.ok(!decision.ok);
  if (!decision.ok) {
    assert.ok(decision.message.includes('a'.repeat(32)));
    assert.ok(!decision.message.includes('TAIL'));
  }
});

test('the approved wallet code is compared as written in the settings, in lower case', () => {
  // The network's answer may come in either case. The setting must be lower case to match anything.
  const upper: SponsorPolicy = { ...policy, accountCodes: [CODE.toUpperCase()] };
  assert.equal(checkWalletCode(CODE, upper).ok, false);
  assert.equal(checkWalletCode(CODE.toUpperCase(), upper).ok, false);
  assert.equal(checkWalletCode('', policy).ok, false);
  const several: SponsorPolicy = { ...policy, accountCodes: ['cd'.repeat(32), CODE] };
  assert.deepEqual(checkWalletCode(CODE, several), { ok: true });
  const refused = checkWalletCode('ef'.repeat(32), several);
  assert.ok(!refused.ok && refused.code === 'wallet-code-not-covered');
});

test('the fee limit holds at its edges, for a limit of nothing and for very large numbers', () => {
  const nothing: SponsorPolicy = { ...policy, maxFeeStroops: 0n };
  assert.deepEqual(checkFee(0n, nothing), { ok: true });
  assert.equal(checkFee(1n, nothing).ok, false);
  const large: SponsorPolicy = { ...policy, maxFeeStroops: 10n ** 15n };
  assert.deepEqual(checkFee(10n ** 15n, large), { ok: true });
  assert.equal(checkFee(10n ** 15n + 1n, large).ok, false);
  assert.equal(checkFee(10n ** 30n, large).ok, false);
});

test('the size check looks at the call first and reads nothing but text', () => {
  assert.equal(checkRequestSize(undefined, undefined), 'func');
  assert.equal(checkRequestSize('', 'nonsense'), 'func');
  assert.equal(checkRequestSize(null, []), 'func');
  assert.equal(checkRequestSize(['AAAA'], []), 'func');
  assert.equal(checkRequestSize({ length: 4 }, []), 'func');
  assert.equal(checkRequestSize('AAAA', null), 'auth');
  assert.equal(checkRequestSize('AAAA', { length: 0 }), 'auth');
  assert.equal(checkRequestSize('AAAA', [null]), 'auth');
  assert.equal(checkRequestSize('AAAA', [['AAAA']]), 'auth');
  assert.equal(checkRequestSize('AAAA', [{ toString: () => 'AAAA' }]), 'auth');
  // The most that fits: a full call and four full approvals.
  const full = Array.from({ length: MAX_APPROVALS }, () => 'A'.repeat(MAX_APPROVAL_CHARS));
  assert.equal(checkRequestSize('A'.repeat(MAX_CALL_CHARS), full), 'ok');
  assert.equal(checkRequestSize('A'.repeat(MAX_CALL_CHARS), [...full.slice(1), 'A'.repeat(MAX_APPROVAL_CHARS + 1)]), 'auth');
});

test('the largest request that fits is smaller than the body the service reads', () => {
  // The service stops reading a body at 48,000 characters. The limits here must not promise more than that
  // for the case the app really sends: one call and one approval.
  assert.ok(MAX_CALL_CHARS + MAX_APPROVAL_CHARS < 48_000);
  assert.ok(MAX_APPROVAL_CHARS >= 10_892, 'room for a passkey with an ML-DSA-87 signature');
  assert.ok(MAX_APPROVALS >= 1);
});

test('the limiter with an allowance of nothing refuses everyone', () => {
  const none = createWindowLimiter({ perClient: 0, overall: 10, windowMs: 1_000, now: () => 0 });
  assert.equal(none.take('a'), false);
  const closed = createWindowLimiter({ perClient: 10, overall: 0, windowMs: 1_000, now: () => 0 });
  assert.equal(closed.take('a'), false);
  assert.equal(closed.take('b'), false);
});

test('the limiter keeps clients apart, and a clock that steps back opens no new window', () => {
  let time = 10_000;
  const limiter = createWindowLimiter({ perClient: 1, overall: 100, windowMs: 1_000, now: () => time });
  for (const client of ['a', 'b', 'c', '']) assert.equal(limiter.take(client), true, `first request by "${client}"`);
  for (const client of ['a', 'b', 'c', '']) assert.equal(limiter.take(client), false, `second request by "${client}"`);
  time = 5_000;
  assert.equal(limiter.take('a'), false, 'an earlier time is still the same window');
  time = 10_999;
  assert.equal(limiter.take('a'), false);
  time = 11_000;
  assert.equal(limiter.take('a'), true, 'exactly one window later');
});

test('the limiter counts each window from its first request after the last one ended', () => {
  let time = 0;
  const limiter = createWindowLimiter({ perClient: 1, overall: 5, windowMs: 1_000, now: () => time });
  assert.equal(limiter.take('a'), true);
  // A long quiet time, then a request: the new window starts then, not at a multiple of the length.
  time = 2_500;
  assert.equal(limiter.take('a'), true);
  time = 3_499;
  assert.equal(limiter.take('a'), false);
  time = 3_500;
  assert.equal(limiter.take('a'), true);
});

test('the limiter works with the real clock when none is given', () => {
  const limiter = createWindowLimiter({ perClient: 2, overall: 2, windowMs: 3_600_000 });
  assert.equal(limiter.take('a'), true);
  assert.equal(limiter.take('b'), true);
  assert.equal(limiter.take('c'), false);
});

test('settings: a limit in stroops takes up to fifteen digits and nothing but digits', () => {
  assert.equal(stroopsSetting('9'.repeat(15), 7n, 'X'), 999_999_999_999_999n);
  assert.equal(stroopsSetting(' 42 ', 7n, 'X'), 42n);
  assert.equal(stroopsSetting('007', 7n, 'X'), 7n);
  assert.equal(stroopsSetting('500000000', 7n, 'X'), 500_000_000n);
  for (const bad of ['+5', '5 0', '5,000', '5_000', '٥', '5n', 'Infinity', '0.0', '-0']) {
    assert.throws(() => stroopsSetting(bad, 7n, 'MAX_FEE_STROOPS'), /MAX_FEE_STROOPS must be a whole number of stroops/, bad);
  }
});

test('settings: a list keeps its order and its repeats, and drops only what is empty', () => {
  assert.deepEqual(listSetting('one'), ['one']);
  assert.deepEqual(listSetting(' , ,, '), []);
  assert.deepEqual(listSetting('b,a,b'), ['b', 'a', 'b']);
  assert.deepEqual(listSetting('https://a.example, https://b.example:8443'), ['https://a.example', 'https://b.example:8443']);
  // Only commas separate. A space inside an entry stays, so a mistyped list matches nothing.
  assert.deepEqual(listSetting('a b'), ['a b']);
  assert.deepEqual(listSetting('a\n,b\t'), ['a', 'b']);
});
