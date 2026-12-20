import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAmount, checkRecipient, wholeBalanceText } from './index.ts';
import { parseAmount } from '../amount/index.ts';
import { ACCOUNT, OTHER_WALLET, WALLET, XLM } from '../testing/fixtures.ts';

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
