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

test('wallet name: every plain letter and digit is allowed, and their neighbours in the character table are not', () => {
  const allowed = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  for (const character of allowed) assert.deepEqual(checkWalletName(character), { ok: true, name: character });
  // The characters right before and after 0-9, A-Z and a-z.
  for (const character of ['/', ':', '@', '[', '`', '{']) {
    const check = checkWalletName(`a${character}b`);
    assert.equal(!check.ok && check.problem, 'characters', character);
  }
  // Digits and letters that only look plain.
  for (const name of ['\uff11\uff12', '\uff21\uff22', '\u0660', 'a\u0301', '\u212a']) {
    const check = checkWalletName(name);
    assert.equal(!check.ok && check.problem, 'characters', JSON.stringify(name));
  }
});

test('wallet name: text that is too long is called too long, whatever it is made of', () => {
  const problem = (value: unknown) => { const check = checkWalletName(value); return check.ok ? 'ok' : check.problem; };
  assert.equal(problem('a b c d e f g'), 'too-long');
  assert.equal(problem('!'.repeat(WALLET_NAME_MAX + 1)), 'too-long');
  assert.equal(problem('!'.repeat(WALLET_NAME_MAX)), 'characters');
  assert.equal(problem('a'.repeat(WALLET_NAME_MAX)), 'ok');
  assert.equal(problem('a'.repeat(1000)), 'too-long');
});

test('wallet name: only text is looked at, never something that could be turned into text', () => {
  const problem = (value: unknown) => { const check = checkWalletName(value); return check.ok ? 'ok' : check.problem; };
  for (const value of [['abc'], { name: 'abc' }, { toString: () => 'abc' }, true, 0, 12n, Symbol('abc'), () => 'abc']) {
    assert.equal(problem(value), 'empty');
  }
});

test('wallet name: each refusal has its own message, and the one about length names the limit', () => {
  const message = (value: unknown) => { const check = checkWalletName(value); return check.ok ? '' : check.message; };
  const said = [message(''), message('a'.repeat(13)), message('a b')];
  assert.equal(new Set(said).size, 3);
  assert.ok(said.every((text) => text.length > 10));
  assert.match(said[1] as string, new RegExp(`\\b${WALLET_NAME_MAX}\\b`));
});

test('wallet name: a field counts what it keeps, not what was pasted', () => {
  // Twelve characters that can stay, spread over a much longer text.
  assert.equal(typeWalletName('a-b-c-d-e-f-g-h-i-j-k-l-m-n'), 'abcdefghijkl');
  assert.equal(typeWalletName(`${' '.repeat(50)}Savings`), 'Savings');
  assert.equal(typeWalletName('\uD83D\uDE00Trip\uD83D\uDE00'), 'Trip');
  assert.equal(typeWalletName('line one\nline two'), 'lineonelinet');
  assert.equal(typeWalletName('\uff34rip'), 'rip');
});

test('wallet name: a valid name passes through the field unchanged, and typing twice changes nothing more', () => {
  for (const name of ['a', 'Savings', 'trip2027', 'ABCDEFGHIJKL', '000000000000']) assert.equal(typeWalletName(name), name);
  for (const text of ['my wallet!', '  Sav-ings_2027  ', 'x'.repeat(40), 'caf\u00E9 \u0430bc', '']) {
    const once = typeWalletName(text);
    assert.equal(typeWalletName(once), once, JSON.stringify(text));
    assert.ok(once.length <= WALLET_NAME_MAX);
  }
});
