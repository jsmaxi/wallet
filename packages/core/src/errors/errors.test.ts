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
