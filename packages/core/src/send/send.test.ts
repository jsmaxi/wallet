import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAmount, checkRecipient, wholeBalanceText } from './index.ts';
import { parseAmount } from '../amount/index.ts';
import { encodeStrKey } from '../address/strkey.ts';
import type { TokenInfo } from '../network/index.ts';
import { ACCOUNT, OTHER_WALLET, SOME_CONTRACT, WALLET, XLM } from '../testing/fixtures.ts';

test('an account or a contract address other than the wallet can be paid', () => {
  assert.deepEqual(checkRecipient(ACCOUNT, WALLET), { ok: true, address: ACCOUNT, kind: 'account' });
  assert.deepEqual(checkRecipient(OTHER_WALLET, WALLET), { ok: true, address: OTHER_WALLET, kind: 'contract' });
});

test('a pasted address is tidied: spaces, line breaks and lower case', () => {
  const grouped = ` ${ACCOUNT.toLowerCase().replace(/(.{4})/g, '$1 ')}\n`;
  assert.deepEqual(checkRecipient(grouped, WALLET), { ok: true, address: ACCOUNT, kind: 'account' });
});

test('the wallet\'s own address is refused with its own message, however it is typed', () => {
  for (const text of [WALLET, ` ${WALLET.toLowerCase()} `]) {
    const result = checkRecipient(text, WALLET);
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.problem, 'own-address');
    assert.match(!result.ok ? result.message : '', /your own wallet/);
  }
});

test('nothing typed is not an error to show, anything else that fails says why', () => {
  const empty = checkRecipient('   ', WALLET);
  assert.equal(!empty.ok && empty.problem, 'empty');
  const cutOff = checkRecipient(ACCOUNT.slice(0, 50), WALLET);
  assert.equal(!cutOff.ok && cutOff.problem, 'not-valid');
  const oneOff = checkRecipient(`${ACCOUNT.slice(0, 55)}${ACCOUNT.endsWith('A') ? 'B' : 'A'}`, WALLET);
  assert.equal(!oneOff.ok && oneOff.problem, 'not-valid');
  assert.match(!oneOff.ok ? oneOff.message : '', /mistyped|cut off/);
});

test('an amount within the balance is accepted, also the whole balance', () => {
  assert.deepEqual(checkAmount('12.5', XLM, 200_000_000n), { ok: true, units: 125_000_000n });
  assert.deepEqual(checkAmount('20', XLM, 200_000_000n), { ok: true, units: 200_000_000n });
  assert.deepEqual(checkAmount('0,5', XLM, 200_000_000n), { ok: true, units: 5_000_000n });
});

test('one unit more than the balance is refused and the message names the balance', () => {
  const result = checkAmount('20.0000001', XLM, 200_000_000n);
  assert.equal(!result.ok && result.problem, 'more-than-balance');
  assert.match(!result.ok ? result.message : '', /You have 20 XLM/);
});

test('zero, nothing and nonsense are told apart', () => {
  const problem = (text: string) => { const result = checkAmount(text, XLM, 10n); return result.ok ? 'ok' : result.problem; };
  assert.equal(problem(''), 'empty');
  assert.equal(problem('0'), 'zero');
  assert.equal(problem('0.0000000'), 'zero');
  assert.equal(problem('abc'), 'not-valid');
  assert.equal(problem('1.00000001'), 'not-valid');
  assert.equal(problem('-1'), 'not-valid');
});

test('while the balance is not known only the form of the amount is checked', () => {
  assert.deepEqual(checkAmount('999999', XLM, null), { ok: true, units: 9_999_990_000_000n });
  assert.equal(checkAmount('0', XLM, null).ok, false);
});

test('the text for "send everything" reads back as exactly the balance', () => {
  for (const balance of [1n, 19_855_000_000n, 10_000_000n, 12_345_678_901_234_567n]) {
    const text = wholeBalanceText(balance, XLM);
    assert.doesNotMatch(text, /,/);
    assert.deepEqual(parseAmount(text, XLM.decimals), { ok: true, units: balance });
    assert.deepEqual(checkAmount(text, XLM, balance), { ok: true, units: balance });
  }
  assert.equal(wholeBalanceText(0n, XLM), '0');
});

// ---------------------------------------------------------------------------------------------
// More cases: keys that are not addresses, the wallet's own address in odd spellings, balances
// at their edges, tokens with another precision.
// ---------------------------------------------------------------------------------------------

const filled = (byte: number) => new Uint8Array(32).fill(byte);
const POINTS: TokenInfo = { contract: SOME_CONTRACT, symbol: 'PTS', name: 'Points', decimals: 0, native: false };
const FINE: TokenInfo = { contract: SOME_CONTRACT, symbol: 'FINE', name: 'Fine test token', decimals: 18, native: false };

test('send: a secret key typed as the recipient is refused with the warning about secret keys', () => {
  const secret = encodeStrKey('secretSeed', filled(6));
  for (const text of [secret, secret.toLowerCase(), secret.replace(/(.{4})/g, '$1 ')]) {
    const result = checkRecipient(text, WALLET);
    assert.equal(!result.ok && result.problem, 'not-valid');
    assert.match(!result.ok ? result.message : '', /secret key/i);
    assert.equal(JSON.stringify(result).includes(secret.slice(0, 12)), false);
  }
});

test('send: keys of other kinds are refused, each with the address check\'s own words', () => {
  const messages = new Set<string>();
  for (const text of [
    encodeStrKey('muxedAccount', new Uint8Array(40).fill(6)),
    encodeStrKey('liquidityPool', filled(6)),
    encodeStrKey('preAuthTx', filled(6)),
    'not an address at all',
  ]) {
    const result = checkRecipient(text, WALLET);
    assert.equal(!result.ok && result.problem, 'not-valid', text);
    messages.add(!result.ok ? result.message : '');
  }
  // With an id, another kind of key, not a key: three different things to say.
  assert.equal(messages.size, 3);
  assert.equal([...messages].every((message) => message.length > 10), true);
});

test('send: the wallet\'s own address is known in whatever spelling the wallet itself is given', () => {
  for (const own of [WALLET.toLowerCase(), ` ${WALLET.replace(/(.{4})/g, '$1 ')}`, `${WALLET}\n`]) {
    const result = checkRecipient(WALLET, own);
    assert.equal(!result.ok && result.problem, 'own-address', JSON.stringify(own));
  }
  // The same bytes as an account are another address, and can be paid.
  const twin = encodeStrKey('account', filled(1));
  assert.deepEqual(checkRecipient(twin, WALLET), { ok: true, address: twin, kind: 'account' });
  // A classic account can be the paying side too.
  assert.equal(checkRecipient(ACCOUNT, ACCOUNT).ok, false);
  assert.deepEqual(checkRecipient(WALLET, ACCOUNT), { ok: true, address: WALLET, kind: 'contract' });
});

test('send: when the paying wallet is not known, an address is still checked for its form', () => {
  for (const unknown of ['', 'nonsense', WALLET.slice(0, 40)]) {
    assert.deepEqual(checkRecipient(WALLET, unknown), { ok: true, address: WALLET, kind: 'contract' });
    assert.equal(checkRecipient('nonsense', unknown).ok, false);
  }
});

test('send: nothing typed comes before everything else, for the address and for the amount', () => {
  for (const text of ['', ' ', '\n\t']) {
    const recipient = checkRecipient(text, WALLET);
    assert.equal(!recipient.ok && recipient.problem, 'empty');
    assert.match(!recipient.ok ? recipient.message : '', /Enter an address/);
    const amount = checkAmount(text, XLM, 0n);
    assert.equal(!amount.ok && amount.problem, 'empty');
    assert.match(!amount.ok ? amount.message : '', /Enter an amount/);
  }
});

test('send: an empty wallet can send nothing, and zero is still called zero', () => {
  const one = checkAmount('0.0000001', XLM, 0n);
  assert.equal(!one.ok && one.problem, 'more-than-balance');
  assert.equal(!one.ok && one.message, 'You have 0 XLM. Enter that or less.');
  const zero = checkAmount('0', XLM, 0n);
  assert.equal(!zero.ok && zero.problem, 'zero');
  assert.match(!zero.ok ? zero.message : '', /above zero/);
  assert.equal(checkAmount('0.0', XLM, null).ok, false);
});

test('send: the balance in the message is exact, grouped, and in the token\'s own name', () => {
  const message = (balance: bigint, token: TokenInfo = XLM) => { const result = checkAmount('99999999', token, balance); return result.ok ? 'ok' : result.message; };
  assert.equal(message(15_000_000n), 'You have 1.5 XLM. Enter that or less.');
  assert.equal(message(1n), 'You have 0.0000001 XLM. Enter that or less.');
  assert.equal(message(12_345_678_912_345n), 'You have 1,234,567.8912345 XLM. Enter that or less.');
  assert.equal(message(2_500n, POINTS), 'You have 2,500 PTS. Enter that or less.');
  assert.equal(message(10n ** 18n + 1n, FINE), 'You have 1.000000000000000001 FINE. Enter that or less.');
});

test('send: the smallest unit decides, exactly at the balance and one past it', () => {
  const balance = 12_345_678n;
  assert.deepEqual(checkAmount('1.2345678', XLM, balance), { ok: true, units: balance });
  assert.deepEqual(checkAmount('1.2345677', XLM, balance), { ok: true, units: balance - 1n });
  const over = checkAmount('1.2345679', XLM, balance);
  assert.equal(!over.ok && over.problem, 'more-than-balance');
  assert.deepEqual(checkAmount('0.0000001', XLM, 1n), { ok: true, units: 1n });
});

test('send: the amount follows the token\'s precision, not XLM\'s', () => {
  assert.deepEqual(checkAmount('3', POINTS, 3n), { ok: true, units: 3n });
  const part = checkAmount('0.5', POINTS, 3n);
  assert.equal(!part.ok && part.problem, 'not-valid');
  assert.match(!part.ok ? part.message : '', /no decimals/);
  assert.deepEqual(checkAmount('0.000000000000000001', FINE, null), { ok: true, units: 1n });
  const tooFine = checkAmount('0.00000001', XLM, null);
  assert.equal(!tooFine.ok && tooFine.problem, 'not-valid');
  assert.match(!tooFine.ok ? tooFine.message : '', /at most 7 decimals/);
});

test('send: an amount no token can hold is not valid, also while the balance is unknown', () => {
  for (const balance of [null, 10n]) {
    const result = checkAmount('9'.repeat(40), XLM, balance);
    assert.equal(!result.ok && result.problem, 'not-valid');
    assert.match(!result.ok ? result.message : '', /too large/i);
  }
});

test('send: "send everything" for other precisions, and for a balance that is not above zero', () => {
  assert.equal(wholeBalanceText(-5n, XLM), '0');
  assert.equal(wholeBalanceText(2_500n, POINTS), '2500');
  assert.equal(wholeBalanceText(10n ** 18n + 1n, FINE), '1.000000000000000001');
  assert.equal(wholeBalanceText(1_234_567_800_000n, XLM), '123456.78');
  for (const [balance, token] of [[2_500n, POINTS], [10n ** 18n + 1n, FINE], [5n * 10n ** 17n, FINE]] as const) {
    assert.deepEqual(checkAmount(wholeBalanceText(balance, token), token, balance), { ok: true, units: balance });
  }
  // "Everything" of nothing is zero, which the amount check then refuses as zero, not as too much.
  const nothing = checkAmount(wholeBalanceText(0n, XLM), XLM, 0n);
  assert.equal(!nothing.ok && nothing.problem, 'zero');
});
