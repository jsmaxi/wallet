import test from 'node:test';
import assert from 'node:assert/strict';
import { explainError } from './index.ts';

const named = (name: string, message: string, code?: string | number) => Object.assign(new Error(message), { name, code });

test('a closed or timed-out device prompt is safe to retry', () => {
  for (const error of [
    named('NotAllowedError', 'The operation either timed out or was not allowed.'),
    named('SmartAccountError', 'The operation either timed out or was not allowed.', 5002),
    named('AbortError', 'The operation was aborted.'),
  ]) {
    const explained = explainError(error);
    assert.equal(explained.kind, 'prompt-cancelled');
    assert.equal(explained.safeToRetry, true);
    assert.match(explained.action, /nothing was sent/i);
  }
});

test('a prompt the browser refused to open is told apart from a cancel', () => {
  // Seen on a real device: the page was not in front when the passkey was requested.
  const explained = explainError(named('SmartAccountError', 'CredentialsContainer request is not allowed.', 5002));
  assert.equal(explained.kind, 'prompt-blocked');
  assert.equal(explained.safeToRetry, true);
  assert.match(explained.action, /in front/i);
  assert.equal(explained.detail, 'SmartAccountError: [5002] CredentialsContainer request is not allowed.');
});

test('a device that refuses the passkey itself', () => {
  // Seen on a real device when an empty optional extension was sent at creation.
  const explained = explainError(named('UnknownError', 'The operation failed for an unknown transient reason'));
  assert.equal(explained.kind, 'passkey-refused');
  assert.equal(explained.safeToRetry, true);
});

test('missing passkey support', () => {
  assert.equal(explainError(named('NotSupportedError', 'Not supported')).kind, 'passkeys-unavailable');
  assert.equal(explainError(new ReferenceError('PublicKeyCredential is not defined')).kind, 'passkeys-unavailable');
});

test('network trouble', () => {
  assert.equal(explainError(new TypeError('Failed to fetch')).kind, 'network');
  assert.equal(explainError(new TypeError('NetworkError when attempting to fetch resource.')).kind, 'network');
  assert.equal(explainError(new Error('Network request failed')).kind, 'network');
});

test('faucet, sign-in and input problems', () => {
  assert.equal(explainError(new Error('the faucet answered 429')).kind, 'faucet');
  assert.equal(explainError(named('WalletNotConnectedError', 'Wallet not connected: transfer')).kind, 'not-signed-in');
  assert.equal(explainError(named('ValidationError', 'Cannot transfer to self', 'INVALID_INPUT')).kind, 'invalid-input');
});

test('wallet lookup problems at sign-in are told apart', () => {
  const missing = explainError(new Error('Smart account contract not found on-chain for credential abc. The wallet may not have been deployed yet.'));
  assert.equal(missing.kind, 'wallet-not-found');
  assert.equal(missing.safeToRetry, false);
  const behind = explainError(named('WalletProvenanceError', 'The indexer is stale at ledger 10; the network was at ledger 12 before lookup.', 2005));
  assert.equal(behind.kind, 'wallet-lookup');
  assert.equal(behind.safeToRetry, true);
  assert.equal(explainError(named('IndexerError', 'Indexer request timed out')).kind, 'wallet-lookup');
  for (const name of ['WalletOwnershipError', 'WalletCodeNotAcceptedError', 'WalletAmbiguousError']) {
    const rejected = explainError(named(name, 'refused'));
    assert.equal(rejected.kind, 'wallet-rejected', name);
    assert.equal(rejected.safeToRetry, false);
  }
});

test('anything else is unknown, keeps its detail and is not called safe', () => {
  const explained = explainError(new Error('host function trapped'));
  assert.equal(explained.kind, 'unknown');
  assert.equal(explained.safeToRetry, false);
  assert.equal(explained.detail, 'host function trapped');
});

test('never throws, whatever it is given', () => {
  for (const value of [undefined, null, 0, '', 'plain text', {}, [], Symbol.iterator, { message: 42 }, { name: {}, code: [] }]) {
    const explained = explainError(value);
    assert.ok(explained.title.length > 0);
    assert.ok(explained.action.length > 0);
    assert.equal(typeof explained.detail, 'string');
  }
  assert.equal(explainError('Failed to fetch').kind, 'network');
});

test('detail is capped', () => {
  assert.ok(explainError(new Error('x'.repeat(5000))).detail.length <= 600);
});

test('named failures from the payment path are told apart', () => {
  const kind = (name: string) => explainError(Object.assign(new Error('x'), { name })).kind;
  assert.equal(kind('OwnAddress'), 'own-address');
  assert.equal(kind('NotEnoughFunds'), 'not-enough-funds');
  assert.equal(kind('AccountNotOpened'), 'account-not-opened');
  assert.equal(kind('SimulationFailed'), 'would-fail');
  assert.equal(kind('TransactionFailed'), 'failed-on-network');
  assert.equal(kind('OutcomeUnknown'), 'not-confirmed');
});

test('only an unconfirmed transaction is described as possibly still going through', () => {
  const unconfirmed = explainError(Object.assign(new Error('x'), { name: 'OutcomeUnknown' }));
  assert.equal(unconfirmed.safeToRetry, false);
  assert.match(unconfirmed.action, /may still go through/);
  for (const name of ['OwnAddress', 'NotEnoughFunds', 'AccountNotOpened', 'SimulationFailed']) {
    assert.match(explainError(Object.assign(new Error('x'), { name })).action, /Nothing was sent/);
  }
  assert.match(explainError(Object.assign(new Error('x'), { name: 'TransactionFailed' })).action, /Nothing was moved/);
});

test('a closed prompt and a refused prompt are told apart, also when their browser wording is the same', () => {
  const wording = 'The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.';
  // As the browser reports it, with nothing else to go on: treated as closed, which is the common case.
  assert.equal(explainError(named('NotAllowedError', wording)).kind, 'prompt-cancelled');
  // As renamed by the app's passkey adapter.
  assert.equal(explainError(named('PromptCancelled', `The device prompt was closed: ${wording}`)).kind, 'prompt-cancelled');
  assert.equal(explainError(named('PromptBlocked', `The device prompt was refused by the browser: ${wording}`)).kind, 'prompt-blocked');
  // A library that wraps the error keeps the wording but not the name.
  assert.equal(explainError(named('SmartAccountError', `The device prompt was closed: ${wording}`, 5002)).kind, 'prompt-cancelled');
  assert.equal(explainError(named('SmartAccountError', `The device prompt was refused by the browser: ${wording}`, 5002)).kind, 'prompt-blocked');
});

test('answers from the fee sponsor: a refusal is final, an outage can be retried', () => {
  const refused = explainError(Object.assign(new Error('Transfers of this token are not paid for.'), { name: 'SponsorRefused' }));
  assert.equal(refused.kind, 'sponsor-refused');
  assert.equal(refused.safeToRetry, false);
  assert.match(refused.action, /Nothing was sent/);
  assert.match(refused.detail, /not paid for/);
  const down = explainError(Object.assign(new Error('The paying account is out of funds.'), { name: 'SponsorUnavailable' }));
  assert.equal(down.kind, 'sponsor-unavailable');
  assert.equal(down.safeToRetry, true);
  // A sponsor that says "too many requests" reads as busy, not as broken.
  assert.equal(explainError(new Error('The fee sponsor answered: Too many requests. Retry later.')).kind, 'network-busy');
});

test('a busy network is not an unknown error, and trying again is safe', () => {
  const busy = explainError(Object.assign(new Error('preflight queue full; retry later'), { code: -32004 }));
  assert.equal(busy.kind, 'network-busy');
  assert.equal(busy.safeToRetry, true);
  assert.match(busy.action, /Nothing was sent/);
  assert.equal(explainError(new Error('429 Too Many Requests')).kind, 'network-busy');
  // A faucet that is rate limited stays a faucet problem.
  assert.equal(explainError(new Error('The test faucet answered 429: rate limit')).kind, 'faucet');
});

test('a refusal by the spending limit is named as such, also inside a failed preview', () => {
  assert.equal(explainError(named('OverLimit', 'The spending limit of rule 4 would be exceeded.')).kind, 'over-limit');
  assert.equal(explainError(named('SimulationFailed', 'HostError: Error(Contract, #3221) ... SpendingLimitExceeded')).kind, 'over-limit');
  // Other contract errors stay what they were.
  assert.equal(explainError(named('SimulationFailed', 'HostError: Error(Contract, #3223)')).kind, 'would-fail');
  assert.equal(explainError(named('SimulationFailed', 'HostError: Error(Auth, InvalidAction)')).kind, 'would-fail');
  assert.equal(explainError(named('OverLimit', 'x')).safeToRetry, false);
});

test('a rule change the guard refused says that nothing was changed', () => {
  const explained = explainError(named('WouldLockWallet', 'This would remove the last key that can open the wallet.'));
  assert.equal(explained.kind, 'would-lock-wallet');
  assert.equal(explained.safeToRetry, false);
  assert.match(explained.detail, /last key/);
});
