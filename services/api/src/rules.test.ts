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
