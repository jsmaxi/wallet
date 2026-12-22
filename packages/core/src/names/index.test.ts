import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WALLET_NAME_MAX, checkWalletName, typeWalletName } from './index.ts';

test('wallet name: letters and digits, one to twelve characters', () => {
  for (const name of ['a', 'Z', '7', 'Savings', 'trip2027', 'ABCDEFGHIJKL', '000000000000']) {
    assert.deepEqual(checkWalletName(name), { ok: true, name });
  }
  assert.equal(WALLET_NAME_MAX, 12);
});

test('wallet name: empty, too long and anything that is not text are refused', () => {
  const problem = (value: unknown) => { const check = checkWalletName(value); return check.ok ? 'ok' : check.problem; };
  assert.equal(problem(''), 'empty');
  assert.equal(problem(undefined), 'empty');
  assert.equal(problem(null), 'empty');
  assert.equal(problem(12), 'empty');
  assert.equal(problem('ABCDEFGHIJKLM'), 'too-long');
});

test('wallet name: spaces, signs and letters of other scripts are refused', () => {
  for (const name of [' ', 'my wallet', 'a-b', 'a_b', 'a.b', 'caf\u00E9', '\u0430bc', 'a\nb', 'a\u200Bb', '<b>', 'x\uD83D\uDE00']) {
    const check = checkWalletName(name);
    assert.equal(check.ok, false, JSON.stringify(name));
    if (!check.ok) assert.equal(check.problem, 'characters');
  }
});

test('wallet name: nothing is trimmed or changed by the check', () => {
  assert.equal(checkWalletName(' abc').ok, false);
  assert.equal(checkWalletName('abc ').ok, false);
  assert.deepEqual(checkWalletName('MiXeD9'), { ok: true, name: 'MiXeD9' });
});

test('wallet name: what a field keeps of typed or pasted text', () => {
  assert.equal(typeWalletName('my wallet!'), 'mywallet');
  assert.equal(typeWalletName('  Sav-ings_2027  '), 'Savings2027');
  assert.equal(typeWalletName('ABCDEFGHIJKLMNOP'), 'ABCDEFGHIJKL');
  assert.equal(typeWalletName('caf\u00E9 \u0430bc'), 'cafbc');
  assert.equal(typeWalletName('!!!'), '');
  assert.equal(typeWalletName(''), '');
});

test('wallet name: what a field keeps is empty or a valid name', () => {
  for (const text of ['', 'a', 'a b c', 'x'.repeat(40), '\u00E9\u00E9', '12 34 56 78 90 12 34']) {
    const kept = typeWalletName(text);
    assert.ok(kept === '' || checkWalletName(kept).ok, JSON.stringify(text));
  }
});
