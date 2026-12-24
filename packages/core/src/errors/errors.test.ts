import test from 'node:test';
import assert from 'node:assert/strict';
import { explainError, withoutSecrets } from './index.ts';
import { encodeStrKey } from '../address/strkey.ts';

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
  assert.equal(kind('CannotReceiveToken'), 'cannot-receive');
  assert.equal(kind('SimulationFailed'), 'would-fail');
  assert.equal(kind('TransactionFailed'), 'failed-on-network');
  assert.equal(kind('OutcomeUnknown'), 'not-confirmed');
});

test('only an unconfirmed transaction is described as possibly still going through', () => {
  const unconfirmed = explainError(Object.assign(new Error('x'), { name: 'OutcomeUnknown' }));
  assert.equal(unconfirmed.safeToRetry, false);
  assert.match(unconfirmed.action, /may still go through/);
  for (const name of ['OwnAddress', 'NotEnoughFunds', 'AccountNotOpened', 'CannotReceiveToken', 'SimulationFailed']) {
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

test('recovery: a code that does not open the wallet, no wallet at the address, a change not visible yet', () => {
  const code = explainError(named('CodeDoesNotOpen', 'This code is not a key that can open this wallet by itself.'));
  assert.equal(code.kind, 'code-does-not-open');
  assert.equal(code.safeToRetry, false);
  assert.match(code.action, /Nothing was changed/);
  assert.equal(explainError(named('NotAWallet', 'nothing there')).kind, 'not-a-wallet');
  const later = explainError(named('NotConfirmedYet', 'not in the rules yet'));
  assert.equal(later.kind, 'not-visible-yet');
  assert.equal(later.safeToRetry, true);
  assert.match(later.action, /nothing is sent a second time/);
});

test('a listed wallet that cannot open without its passkey says what to do instead', () => {
  const needs = explainError(named('NeedsPasskey', 'no stored record'));
  assert.equal(needs.kind, 'needs-passkey');
  assert.equal(needs.safeToRetry, false);
  assert.match(needs.action, /still open/);
});

test('nothing with the shape of a secret key survives in an explanation', () => {
  // Made at run time: no secret key is written into this file.
  const secret = encodeStrKey('secretSeed', globalThis.crypto.getRandomValues(new Uint8Array(32)));
  const grouped = (secret.match(/.{4}/g) as string[]).join(' ');
  for (const text of [secret, secret.toLowerCase(), grouped, grouped.replace(/ /g, '-'), `key=${secret};`, `"${grouped}"`]) {
    const explained = explainError(new Error(`could not use ${text} here`));
    assert.ok(!explained.detail.includes(secret.slice(4, 20)), text.slice(0, 6));
    assert.ok(!explained.detail.toUpperCase().includes(secret.slice(40)), text.slice(0, 6));
    assert.match(explained.detail, /\[secret key removed\]/);
  }
  // Also when the error is a plain string, or the secret sits in the name.
  assert.match(explainError(`failed: ${secret}`).detail, /secret key removed/);
  assert.ok(!explainError(Object.assign(new Error('x'), { name: secret })).detail.includes(secret));
});

test('addresses and hashes are left alone by that rule', () => {
  const address = encodeStrKey('contract', new Uint8Array(32).fill(0x93));
  const account = encodeStrKey('account', new Uint8Array(32).fill(0x4d));
  const hash = 'ab12'.repeat(16);
  const text = `wallet ${address} paid ${account} in ${hash}`;
  assert.equal(withoutSecrets(text), text);
  // An address that happens to contain an S is not cut into.
  const withS = encodeStrKey('contract', new Uint8Array(32).fill(0x92));
  assert.equal(withoutSecrets(`at ${withS}.`), `at ${withS}.`);
});

test('a passkey that was taken off its wallet is told so, not that the wallet failed a check', () => {
  for (const message of [
    'Context rule 0 no longer exists on wallet CABC',
    'The passkey is not one exact live signer on the expected context rule',
    'The passkey signer belongs to an expired context rule',
  ]) {
    const explained = explainError(named('WalletOwnershipError', message));
    assert.equal(explained.kind, 'passkey-removed', message);
    assert.equal(explained.safeToRetry, false);
    assert.match(explained.action, /recovery code/);
  }
  // Other refusals by the library keep their own explanation.
  assert.equal(explainError(named('WalletOwnershipError', 'The passkey is not the wallet\'s immutable primary signer')).kind, 'wallet-rejected');
});

// A secret key of a fixed, made-up seed. It is made at run time: no secret key is written into this file.
const madeUpSecret = () => encodeStrKey('secretSeed', new Uint8Array(32).fill(7));

test('a refused rule change and refused pasted text have their own explanations', () => {
  const change = explainError(named('ChangeNotPossible', 'This token has no limit to remove.'));
  assert.equal(change.kind, 'change-not-possible');
  assert.equal(change.safeToRetry, false);
  assert.match(change.action, /Nothing was changed/);
  assert.match(change.detail, /no limit to remove/);
  const pasted = explainError(named('NotATransaction', 'This is a payment between two accounts.'));
  assert.equal(pasted.kind, 'not-a-transaction');
  assert.equal(pasted.safeToRetry, false);
  assert.match(pasted.action, /Nothing was signed/);
});

test('whether trying again is safe, kind by kind', () => {
  const table: [unknown, string, boolean][] = [
    [named('PromptCancelled', 'x'), 'prompt-cancelled', true],
    [named('PromptBlocked', 'x'), 'prompt-blocked', true],
    [named('ConstraintError', 'x'), 'passkey-refused', true],
    [named('NotSupportedError', 'x'), 'passkeys-unavailable', false],
    [new Error('failed to fetch'), 'network', true],
    [new Error('rate limit'), 'network-busy', true],
    [new Error('friendbot said no'), 'faucet', true],
    [named('WalletNotConnectedError', 'x'), 'not-signed-in', false],
    [new Error('not found on-chain'), 'wallet-not-found', false],
    [named('IndexerError', 'x'), 'wallet-lookup', true],
    [named('WalletAmbiguousError', 'x'), 'wallet-rejected', false],
    [new Error('The passkey signer belongs to an expired context rule'), 'passkey-removed', false],
    [named('NeedsPasskey', 'x'), 'needs-passkey', false],
    [named('OwnAddress', 'x'), 'own-address', false],
    [named('NotEnoughFunds', 'x'), 'not-enough-funds', false],
    [named('AccountNotOpened', 'x'), 'account-not-opened', false],
    [named('CannotReceiveToken', 'x'), 'cannot-receive', false],
    [named('OverLimit', 'x'), 'over-limit', false],
    [named('WouldLockWallet', 'x'), 'would-lock-wallet', false],
    [named('ChangeNotPossible', 'x'), 'change-not-possible', false],
    [named('NotATransaction', 'x'), 'not-a-transaction', false],
    [named('CodeDoesNotOpen', 'x'), 'code-does-not-open', false],
    [named('NotAWallet', 'x'), 'not-a-wallet', false],
    [named('NotConfirmedYet', 'x'), 'not-visible-yet', true],
    [named('SimulationFailed', 'x'), 'would-fail', false],
    [named('TransactionFailed', 'x'), 'failed-on-network', true],
    [named('OutcomeUnknown', 'x'), 'not-confirmed', false],
    [named('SponsorRefused', 'x'), 'sponsor-refused', false],
    [named('SponsorUnavailable', 'x'), 'sponsor-unavailable', true],
    [named('ValidationError', 'x'), 'invalid-input', false],
    [new Error('x'), 'unknown', false],
  ];
  const seen = new Set<string>();
  for (const [error, kind, safe] of table) {
    const explained = explainError(error);
    assert.equal(explained.kind, kind);
    assert.equal(explained.safeToRetry, safe, kind);
    assert.ok(explained.title.length > 0 && explained.action.length > 0, kind);
    seen.add(explained.kind);
  }
  // Every kind there is was asked for once.
  assert.equal(seen.size, table.length);
});

test('the other device answers: a state or constraint error, and a browser that says it has no passkeys', () => {
  assert.equal(explainError(named('InvalidStateError', 'The authenticator was previously registered')).kind, 'passkey-refused');
  assert.equal(explainError(named('ConstraintError', 'A constraint was not satisfied')).kind, 'passkey-refused');
  const none = explainError(new Error('WebAuthn is not supported in this browser'));
  assert.equal(none.kind, 'passkeys-unavailable');
  assert.equal(none.safeToRetry, false);
  // A library's wording for a cancel, with a name that says nothing.
  assert.equal(explainError(named('SmartAccountError', 'User cancelled the request')).kind, 'prompt-cancelled');
});

test('a wallet that is not connected and a faucet by its other name are recognised by their wording', () => {
  assert.equal(explainError(new Error('Wallet is not connected')).kind, 'not-signed-in');
  assert.equal(explainError(new Error('the wallet not connected yet')).kind, 'not-signed-in');
  assert.equal(explainError(new Error('Friendbot answered 502')).kind, 'faucet');
  // Close, but not that wording.
  assert.equal(explainError(new Error('wallet was not connected')).kind, 'unknown');
});

test('network trouble in its other wordings, and a type error that is about something else', () => {
  assert.equal(explainError(new TypeError('Load failed')).kind, 'network');
  assert.equal(explainError(new Error('connect ECONNREFUSED 127.0.0.1:8000')).kind, 'network');
  assert.equal(explainError(new Error('getaddrinfo ENOTFOUND example.invalid')).kind, 'network');
  assert.equal(explainError(new Error('timeout of 10000ms exceeded')).kind, 'network');
  assert.equal(explainError(new TypeError('x is not a function')).kind, 'unknown');
  // "Load failed" alone means the network only when it comes as a type error.
  assert.equal(explainError(new Error('Load failed')).kind, 'unknown');
});

test('invalid input is known by its code alone or by its name alone', () => {
  assert.equal(explainError({ code: 'INVALID_INPUT', message: 'amount' }).kind, 'invalid-input');
  assert.equal(explainError(named('ValidationError', 'amount')).kind, 'invalid-input');
  assert.equal(explainError({ code: 'invalid_input', message: 'amount' }).kind, 'unknown');
  assert.equal(explainError({ code: 'INVALID_INPUT', message: 'amount' }).safeToRetry, false);
});

test('a name set by the app wins over anything the message happens to say', () => {
  assert.equal(explainError(named('OwnAddress', 'SpendingLimitExceeded')).kind, 'own-address');
  assert.equal(explainError(named('SimulationFailed', 'the faucet contract trapped')).kind, 'would-fail');
  assert.equal(explainError(named('TransactionFailed', 'rate limit')).kind, 'failed-on-network');
  assert.equal(explainError(named('SponsorRefused', 'Failed to fetch')).kind, 'sponsor-refused');
  assert.equal(explainError(named('NotConfirmedYet', 'not found on-chain')).kind, 'not-visible-yet');
  assert.equal(explainError(named('NotATransaction', 'The device prompt was closed')).kind, 'not-a-transaction');
});

test('the spending limit is recognised without a name, and only by its own number', () => {
  assert.equal(explainError(new Error('HostError: Error(Contract, #3221)')).kind, 'over-limit');
  assert.equal(explainError('SpendingLimitExceeded').kind, 'over-limit');
  assert.equal(explainError(named('TransactionFailed', 'Error(Contract, #3221)')).kind, 'over-limit');
  // A longer number, another kind of error with the same number, and the number alone are not it.
  assert.equal(explainError(new Error('HostError: Error(Contract, #32210)')).kind, 'unknown');
  assert.equal(explainError(new Error('HostError: Error(Auth, #3221)')).kind, 'unknown');
  assert.equal(explainError(new Error('code 3221')).kind, 'unknown');
});

test('the order of the sign-in signals: missing wallet, then removed passkey, then the lookup', () => {
  assert.equal(explainError(named('IndexerError', 'contract not found on-chain')).kind, 'wallet-not-found');
  assert.equal(explainError(named('IndexerError', 'Context rule 12 no longer exists on wallet CABC')).kind, 'passkey-removed');
  assert.equal(explainError(named('WalletOwnershipError', 'the indexer disagrees')).kind, 'wallet-lookup');
  // The word alone is enough, also when a faucet or a busy network is named beside it.
  assert.equal(explainError(new Error('Indexer: too many requests from the faucet')).kind, 'wallet-lookup');
  // A rule without a number is not the library's sentence.
  assert.equal(explainError(named('WalletOwnershipError', 'Context rule no longer exists on wallet CABC')).kind, 'wallet-rejected');
});

test('the detail holds the name, the code and the message, in that order', () => {
  assert.equal(explainError(new Error('plain')).detail, 'plain');
  assert.equal(explainError(named('TypeError', 'typed')).detail, 'TypeError: typed');
  assert.equal(explainError(Object.assign(new Error('coded'), { code: -32004 })).detail, '[-32004] coded');
  assert.equal(explainError(named('SmartAccountError', 'both', 'E_X')).detail, 'SmartAccountError: [E_X] both');
  // A code that is neither text nor a number is left out. Without a message the value itself is shown.
  assert.equal(explainError({ name: 'Odd', code: { a: 1 }, message: 'm' }).detail, 'Odd: m');
  assert.equal(explainError({ name: 'Odd' }).detail, 'Odd: [object Object]');
  assert.equal(explainError(null).detail, 'null');
  assert.equal(explainError(undefined).detail, 'undefined');
  assert.equal(explainError(42).detail, '42');
  assert.equal(explainError('said as text').detail, 'said as text');
});

test('the detail is cut at exactly 600 characters, after secrets were taken out', () => {
  assert.equal(explainError(new Error('x'.repeat(600))).detail, 'x'.repeat(600));
  assert.equal(explainError(new Error('x'.repeat(601))).detail, 'x'.repeat(600));
  // The name and the code count towards the 600.
  assert.equal(explainError(named('LongError', 'x'.repeat(600), 7)).detail.length, 600);
  // A secret key that would be cut in half by the cap is gone as a whole, not left as its first half.
  const secret = madeUpSecret();
  const cut = explainError(new Error(`${'x'.repeat(570)} ${secret}`)).detail;
  assert.equal(cut.length, 591);
  assert.ok(cut.endsWith(' [secret key removed]'));
  const cutShort = explainError(new Error(`${'x'.repeat(590)} ${secret}`)).detail;
  assert.equal(cutShort.length, 600);
  assert.ok(!cutShort.includes(secret.slice(0, 6)));
});

test('a secret key is taken out wherever it stands: twice, in the code, between tabs, beside other signs', () => {
  const secret = madeUpSecret();
  const groups = secret.match(/.{4}/g) as string[];
  assert.equal(withoutSecrets(`${secret} and ${secret}`), '[secret key removed] and [secret key removed]');
  assert.equal(withoutSecrets(groups.join('\t')), '[secret key removed]');
  assert.equal(withoutSecrets(groups.map((group, at) => group + (at === 13 ? '' : at % 2 ? '-' : ' ')).join('')), '[secret key removed]');
  // Signs and digits that are not part of a key's alphabet do not hide it.
  assert.equal(withoutSecrets(`(${secret})`), '([secret key removed])');
  assert.equal(withoutSecrets(`seed:${secret},`), 'seed:[secret key removed],');
  assert.equal(withoutSecrets(`1${secret}9`), '1[secret key removed]9');
  assert.equal(withoutSecrets(`${secret}\n${secret.toLowerCase()}`), '[secret key removed]\n[secret key removed]');
  // In the code of an error, and in both the code and the message.
  assert.ok(!explainError(named('X', 'failed', secret)).detail.includes(secret.slice(1, 12)));
  const both = explainError(named('X', `with ${groups.join(' ')}`, secret)).detail;
  assert.equal(both, 'X: [[secret key removed]] with [secret key removed]');
});

test('text without a secret key comes back as it was', () => {
  for (const text of ['', 'S', 'Something went wrong.', 'SABC DEFG HIJK', 'S'.repeat(55), 'SAAA '.repeat(12).trim()]) {
    assert.equal(withoutSecrets(text), text);
  }
});

test('scrub: a secret key in groups goes whatever stands between the groups', () => {
  const secret = madeUpSecret();
  const groups = secret.match(/.{1,4}/g) ?? [];
  for (const between of [' ', '  ', '\t', '-', '\n', '\r\n', ',', ', ', '_', '\u00a0', ' - ']) {
    const cleaned = withoutSecrets(`The code was ${groups.join(between)} and it failed.`);
    assert.ok(cleaned.includes('[secret key removed]'), JSON.stringify(between));
    for (const group of groups.slice(1, 13)) assert.ok(!cleaned.includes(`${between}${group}${between}`), JSON.stringify(between));
    assert.ok(cleaned.startsWith('The code was ') && cleaned.endsWith(' and it failed.'), JSON.stringify(between));
  }
  // Over two lines of seven groups.
  const twoLines = `${groups.slice(0, 7).join(' ')}\n${groups.slice(7).join(' ')}`;
  assert.equal(withoutSecrets(twoLines), '[secret key removed]');
});

test('scrub: a secret key goes when other letters touch it', () => {
  const secret = madeUpSecret();
  const middle = secret.slice(8, 40);
  for (const text of [`${secret}x`, `x${secret}`, `status${secret}`, `${secret}${secret}`, `key${secret.toLowerCase()}tail`, encodeURIComponent(`k=${secret}`), `k%3D${secret}%26x`]) {
    const cleaned = withoutSecrets(text);
    assert.ok(cleaned.includes('[secret key removed]'), text.length + ' characters');
    assert.ok(!cleaned.includes(middle) && !cleaned.toUpperCase().includes(middle));
  }
});

test('scrub: addresses, hashes and ordinary words stay', () => {
  const wallet = encodeStrKey('contract', new Uint8Array(32).fill(3));
  const account = encodeStrKey('ed25519PublicKey', new Uint8Array(32).fill(5));
  const hash = 'ab01'.repeat(16);
  const text = `Wallet ${wallet} paid ${account} in ${hash}. Supercalifragilisticexpialidocious, said nobody.`;
  assert.equal(withoutSecrets(text), text);
  // A run that is long enough but holds no S with 55 characters behind it stays too.
  const noKey = 'A'.repeat(80);
  assert.equal(withoutSecrets(noKey), noKey);
});
