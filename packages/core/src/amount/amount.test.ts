import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, formatUnits, maxSendable, shareBps, pressAmountKey, MAX_UNITS, STELLAR_DECIMALS } from './index.ts';
import type { AmountKey } from './index.ts';

const units = (text: string, decimals = STELLAR_DECIMALS) => {
  const result = parseAmount(text, decimals);
  return result.ok ? result.units : result.problem;
};

test('whole and decimal amounts become exact units', () => {
  assert.equal(units('1'), 10_000_000n);
  assert.equal(units('0.1'), 1_000_000n);
  assert.equal(units('0.0000001'), 1n);
  assert.equal(units('123456789.1234567'), 1_234_567_891_234_567n);
  assert.equal(units('0'), 0n);
  assert.equal(units('0.0'), 0n);
});

test('the classic floating-point trap does not exist here', () => {
  const a = units('0.1') as bigint;
  const b = units('0.2') as bigint;
  assert.equal(a + b, units('0.3'));
});

test('both decimal separators and partial typing are accepted', () => {
  assert.equal(units('1,5'), 15_000_000n);
  assert.equal(units('.5'), 5_000_000n);
  assert.equal(units('5.'), 50_000_000n);
  assert.equal(units('  2.50  '), 25_000_000n);
  assert.equal(units('007'), 70_000_000n);
});

test('trailing zeros beyond the token precision are harmless, real digits are not', () => {
  assert.equal(units('1.10000000000'), 11_000_000n);
  assert.equal(units('1.00000001'), 'too-many-decimals');
  assert.equal(units('1.5', 0), 'too-many-decimals');
  assert.equal(units('15', 0), 15n);
});

test('anything that is not a plain number is refused', () => {
  for (const text of ['abc', '1e5', '-1', '+1', '1 000', '1,000.5', '1.2.3', '.', ',', '0x10', '१२', '1_000']) {
    assert.equal(units(text), 'not-a-number', text);
  }
  assert.equal(units(''), 'empty');
  assert.equal(units('   '), 'empty');
});

test('the upper limit of a token amount is enforced', () => {
  const max = formatUnits(MAX_UNITS, STELLAR_DECIMALS, { group: '' });
  assert.equal(units(max), MAX_UNITS);
  const over = formatUnits(MAX_UNITS + 1n, STELLAR_DECIMALS, { group: '' });
  assert.equal(units(over), 'too-large');
});

test('other precisions work the same way', () => {
  assert.equal(units('1', 18), 10n ** 18n);
  assert.equal(units('0.000001', 6), 1n);
  assert.equal(formatUnits(1n, 18), '0.000000000000000001');
  assert.throws(() => parseAmount('1', -1), RangeError);
  assert.throws(() => formatUnits(1n, 1.5), RangeError);
});

test('formatting is exact and trims what carries no information', () => {
  assert.equal(formatUnits(10_000_000n, 7), '1');
  assert.equal(formatUnits(15_000_000n, 7), '1.5');
  assert.equal(formatUnits(1n, 7), '0.0000001');
  assert.equal(formatUnits(0n, 7), '0');
  assert.equal(formatUnits(99_950_000_000n, 7), '9,995');
  assert.equal(formatUnits(1_234_567_891_234_567n, 7), '123,456,789.1234567');
  assert.equal(formatUnits(1_234_567_891_234_567n, 7, { group: '' }), '123456789.1234567');
  assert.equal(formatUnits(1_234_567_891_234_567n, 7, { group: ' ', decimal: ',' }), '123 456 789,1234567');
});

test('fixed decimals for balances and fees', () => {
  assert.equal(formatUnits(10_000_000n, 7, { minFraction: 2 }), '1.00');
  assert.equal(formatUnits(15_000_000n, 7, { minFraction: 2 }), '1.50');
  assert.equal(formatUnits(99_940_000_000n, 7, { minFraction: 7 }), '9,994.0000000');
});

test('the one rounding rule: extra decimals are cut off, never rounded up', () => {
  assert.equal(formatUnits(19_999_999n, 7, { maxFraction: 2 }), '1.99');
  assert.equal(formatUnits(9_999_999n, 7, { maxFraction: 0 }), '0');
  assert.equal(formatUnits(1_529_017n, 7, { maxFraction: 4 }), '0.1529');
  assert.equal(formatUnits(19_999_999n, 7, { minFraction: 2, maxFraction: 2 }), '1.99');
});

test('negative amounts keep their sign, zero never shows one', () => {
  assert.equal(formatUnits(-15_000_000n, 7), '-1.5');
  assert.equal(formatUnits(-1n, 7, { maxFraction: 2 }), '0');
});

test('formatting and parsing round-trip', () => {
  for (const value of [0n, 1n, 9n, 10_000_000n, 12_345_678n, 99_999_999_999_999n, MAX_UNITS]) {
    assert.equal(units(formatUnits(value, 7, { group: '' })), value);
  }
});

test('max sendable never goes below zero', () => {
  assert.equal(maxSendable(100n), 100n);
  assert.equal(maxSendable(100n, 30n), 70n);
  assert.equal(maxSendable(100n, 100n), 0n);
  assert.equal(maxSendable(100n, 500n), 0n);
});

test('share of a balance, for the "most of your balance" warning', () => {
  assert.equal(shareBps(50n, 100n), 5000);
  assert.equal(shareBps(100n, 100n), 10000);
  assert.equal(shareBps(150n, 100n), 10000);
  assert.equal(shareBps(1n, 3n), 3333);
  assert.equal(shareBps(0n, 100n), 0);
  assert.equal(shareBps(5n, 0n), 0);
  assert.equal(shareBps(MAX_UNITS - 1n, MAX_UNITS), 9999);
});

const typed = (keys: string, decimals = STELLAR_DECIMALS, from = '') =>
  [...keys].reduce((text, sign) => pressAmountKey(text, (sign === '.' ? 'separator' : sign === '<' ? 'delete' : sign === 'x' ? 'clear' : sign) as AmountKey, decimals), from);

test('the number pad builds an amount one key at a time', () => {
  assert.equal(typed('12.5'), '12.5');
  assert.equal(typed('1000'), '1000');
  assert.equal(typed('.5'), '0.5');
  assert.equal(typed('0.05'), '0.05');
  assert.equal(units(typed('12.5')), 125_000_000n);
});

test('the number pad ignores a key that would make the amount unreadable', () => {
  assert.equal(typed('1.2.3'), '1.23'); // one separator
  assert.equal(typed('1.12345678'), '1.1234567'); // seven decimals for this token
  assert.equal(typed('1.5', 0), '15'); // a token without decimals has no separator
  assert.equal(typed('1.25', 2, '3,'), '3,12'); // a pasted comma counts as the separator
  assert.equal(typed('007'), '7'); // no needless zeros in front
  assert.equal(typed('0.0'), '0.0');
  const longest = typed('9'.repeat(60));
  assert.equal(units(longest) === 'too-large', false);
  assert.equal(pressAmountKey(longest, '9', STELLAR_DECIMALS), longest);
});

test('the number pad takes back the last sign or everything', () => {
  assert.equal(typed('12.5<'), '12.');
  assert.equal(typed('12.5<<'), '12');
  assert.equal(typed('<'), '');
  assert.equal(typed('12.5x'), '');
  assert.equal(typed('12.5x7'), '7');
});

// ---------------------------------------------------------------------------------------------
// More cases: the bounds of the precision, messages, zero-decimal tokens, grouping, the pad's edges.
// ---------------------------------------------------------------------------------------------

test('amount: a precision is a whole number from 0 to 38, for every function that takes one', () => {
  for (const decimals of [0, 1, 38]) {
    assert.equal(parseAmount('1', decimals).ok, true, `parse ${decimals}`);
    assert.equal(typeof formatUnits(1n, decimals), 'string', `format ${decimals}`);
    assert.equal(pressAmountKey('', '1', decimals), '1', `press ${decimals}`);
  }
  for (const decimals of [-1, 39, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => parseAmount('1', decimals), RangeError, `parse ${decimals}`);
    assert.throws(() => formatUnits(1n, decimals), RangeError, `format ${decimals}`);
    assert.throws(() => pressAmountKey('1', '2', decimals), RangeError, `press ${decimals}`);
    // Also for the keys that need no arithmetic.
    assert.throws(() => pressAmountKey('1', 'clear', decimals), RangeError, `clear ${decimals}`);
  }
  // A bad precision is a fault of the caller: it is thrown even when nothing was typed.
  assert.throws(() => parseAmount('', 40), RangeError);
});

test('amount: each refusal says what to do, and names the token\'s own precision', () => {
  const message = (text: string, decimals: number) => { const result = parseAmount(text, decimals); return result.ok ? 'ok' : result.message; };
  assert.equal(message('', 7), 'Enter an amount.');
  assert.equal(message('1.5', 0), 'This token has no decimals.');
  assert.equal(message('1.12345678', 7), 'This token has at most 7 decimals.');
  assert.equal(message('1.123', 2), 'This token has at most 2 decimals.');
  assert.match(message('1e5', 7), /digits/i);
  assert.match(message('9'.repeat(50), 7), /too large/i);
});

test('amount: a token without decimals takes whole numbers, a separator with nothing real after it is harmless', () => {
  assert.equal(units('5', 0), 5n);
  assert.equal(units('5.', 0), 5n);
  assert.equal(units('5,000', 0), 5n);                     // a comma is the decimal separator, never a thousands one
  assert.equal(units('5.01', 0), 'too-many-decimals');
  assert.equal(units('.0', 0), 0n);
  assert.equal(units('0', 0), 0n);
});

test('amount: zeros in front and white space around change nothing, white space inside is refused', () => {
  assert.equal(units(`${'0'.repeat(60)}1.5`), 15_000_000n);
  assert.equal(units('\t1.5\n'), 15_000_000n);
  assert.equal(units('00.10'), 1_000_000n);
  assert.equal(units('1 .5'), 'not-a-number');
  assert.equal(units('1. 5'), 'not-a-number');
  assert.equal(units('1\n5'), 'not-a-number');
  assert.equal(units('\uff11\uff12'), 'not-a-number');     // full-width digits
  assert.equal(units('1.5.'), 'not-a-number');
  assert.equal(units('1,5,'), 'not-a-number');
  assert.equal(units('1.,5'), 'not-a-number');
});

test('amount: the largest amount is the same number of units at every precision', () => {
  // With 38 decimals the largest amount is a little over 1.7 whole tokens.
  assert.equal(units('1', 38), 10n ** 38n);
  assert.equal(units('1.7', 38), 17n * 10n ** 37n);
  assert.equal(units('1.8', 38), 'too-large');
  assert.equal(units('2', 38), 'too-large');
  assert.equal(units(MAX_UNITS.toString(), 0), MAX_UNITS);
  assert.equal(units((MAX_UNITS + 1n).toString(), 0), 'too-large');
  for (const decimals of [0, 7, 18, 38]) {
    assert.equal(units(formatUnits(MAX_UNITS, decimals, { group: '' }), decimals), MAX_UNITS, `at ${decimals} decimals`);
    assert.equal(units(formatUnits(MAX_UNITS + 1n, decimals, { group: '' }), decimals), 'too-large', `one more at ${decimals} decimals`);
  }
  assert.equal(MAX_UNITS, 170141183460469231731687303715884105727n);
});

test('amount: thousands are grouped in the whole part only, from three digits up', () => {
  assert.equal(formatUnits(999n, 0), '999');
  assert.equal(formatUnits(1_000n, 0), '1,000');
  assert.equal(formatUnits(100_000n, 0), '100,000');
  assert.equal(formatUnits(1_000_000n, 0), '1,000,000');
  assert.equal(formatUnits(12_345_678_901_234_567n, 7), '1,234,567,890.1234567');
  assert.equal(formatUnits(10_001_234_567n, 7), '1,000.1234567');
  assert.equal(formatUnits(-12_345_670_000_000n, 7), '-1,234,567');
  assert.equal(formatUnits(1_234_567n, 0, { group: '.', decimal: ',' }), '1.234.567');
  assert.equal(formatUnits(MAX_UNITS, 0), '170,141,183,460,469,231,731,687,303,715,884,105,727');
});

test('amount: fixed decimals never show more than is asked for or more than the token has', () => {
  assert.equal(formatUnits(10_000_000n, 7, { minFraction: 4, maxFraction: 2 }), '1.00');
  assert.equal(formatUnits(10_000_000n, 7, { minFraction: 9 }), '1.0000000');
  assert.equal(formatUnits(1_000n, 0, { minFraction: 2 }), '1,000');
  assert.equal(formatUnits(15_000_000n, 7, { maxFraction: -3 }), '1');
  assert.equal(formatUnits(15_000_000n, 7, { maxFraction: 99 }), '1.5');
  assert.equal(formatUnits(0n, 7, { minFraction: 2 }), '0.00');
  assert.equal(formatUnits(12_300_000n, 7, { minFraction: 2, maxFraction: 4 }), '1.23');
  assert.equal(formatUnits(12_345_678n, 7, { minFraction: 2, maxFraction: 4 }), '1.2345');
});

test('amount: a negative amount is cut towards zero, and what is cut to zero has no sign in any form', () => {
  assert.equal(formatUnits(-19_999_999n, 7, { maxFraction: 2 }), '-1.99');
  assert.equal(formatUnits(-9_999_999n, 7, { maxFraction: 0 }), '0');
  assert.equal(formatUnits(-1n, 7, { minFraction: 2, maxFraction: 2 }), '0.00');
  assert.equal(formatUnits(-1n, 7), '-0.0000001');
  assert.equal(formatUnits(-1n, 0), '-1');
  assert.equal(formatUnits(-MAX_UNITS - 1n, 0, { group: '' }), `-${MAX_UNITS + 1n}`);
});

test('amount: text and units round-trip at other precisions and with a comma', () => {
  for (const decimals of [0, 2, 6, 18, 38]) {
    for (const value of [0n, 1n, 10n ** BigInt(decimals), 10n ** BigInt(decimals) + 1n, 123_456_789n, MAX_UNITS]) {
      assert.equal(units(formatUnits(value, decimals, { group: '' }), decimals), value, `${value} at ${decimals}`);
      assert.equal(units(formatUnits(value, decimals, { group: '', decimal: ',' }), decimals), value, `${value} at ${decimals}, comma`);
    }
  }
  // Grouped text is for reading. It does not read back.
  assert.equal(units(formatUnits(12_345_670_000_000n, 7)), 'not-a-number');
});

test('amount: what can be sent and the share of a balance at their edges', () => {
  assert.equal(maxSendable(0n), 0n);
  assert.equal(maxSendable(0n, 5n), 0n);
  assert.equal(maxSendable(-5n), 0n);
  assert.equal(maxSendable(101n, 100n), 1n);
  assert.equal(maxSendable(MAX_UNITS, 1n), MAX_UNITS - 1n);
  assert.equal(shareBps(-5n, 100n), 0);
  assert.equal(shareBps(5n, -100n), 0);
  assert.equal(shareBps(1n, 10_000n), 1);
  assert.equal(shareBps(1n, 10_001n), 0);                  // cut off, like every other figure
  assert.equal(shareBps(9_999n, 10_000n), 9999);
  assert.equal(shareBps(MAX_UNITS, MAX_UNITS), 10000);
  assert.equal(shareBps(1n, MAX_UNITS), 0);
});

test('amount: the pad\'s separator, zero and delete keys at the start and the end of the text', () => {
  assert.equal(typed('.'), '0.');
  assert.equal(typed('0.'), '0.');
  assert.equal(typed('..'), '0.');
  assert.equal(typed('.<'), '0');
  assert.equal(typed('.<<'), '');
  assert.equal(typed('0'), '0');
  assert.equal(typed('00'), '0');
  assert.equal(typed('000.000'), '0.000');
  assert.equal(typed('05'), '5');
  assert.equal(typed('.', 0), '');
  assert.equal(typed('x'), '');
  assert.equal(typed('<<<<'), '');
  assert.equal(typed('1.5<<<9'), '9');
  // Each of the ten digits is a key.
  assert.equal(typed('1234567890'), '1234567890');
  assert.equal(typed('0.1234567'), '0.1234567');
});

test('amount: a key the pad ignores returns the very same text, so the caller can tell', () => {
  for (const [text, key, decimals] of [['1.5', 'separator', 7], ['1,5', 'separator', 7], ['12', 'separator', 0], ['1.1234567', '8', 7], ['1.12', '0', 2], ['0', '0', 7]] as const) {
    assert.equal(pressAmountKey(text, key, decimals), text, `${key} after ${text}`);
  }
  // With no decimals the longest number is the largest amount's own length.
  const longest = typed('9'.repeat(60), 0);
  assert.equal(longest.length, MAX_UNITS.toString().length - 1);
  assert.equal(pressAmountKey(longest, '0', 0), longest);
  const exact = typed(MAX_UNITS.toString(), 0);
  assert.equal(exact, MAX_UNITS.toString());
  assert.equal(pressAmountKey(exact, '0', 0), exact);
});

test('amount: what the pad builds from these runs of keys is an amount the wallet can read', () => {
  for (const decimals of [0, 2, 7, 18]) {
    for (const keys of ['7', '70', '007', '12.5', '.5', '5.', '1.2.3', '1<', '9'.repeat(45), '12x34', '0.0000000']) {
      const text = typed(keys, decimals);
      if (text === '') continue;
      const parsed = parseAmount(text, decimals);
      assert.equal(parsed.ok, true, `${keys} at ${decimals} decimals gave ${text}`);
    }
  }
});

test('number pad: a decimal that would make the amount too large is ignored', () => {
  // The largest amount with 7 decimals is 17014118346046923173168730371588.4105727.
  const whole = '17014118346046923173168730371588';
  assert.equal(pressAmountKey(`${whole}.`, '9', 7), `${whole}.`);
  assert.equal(pressAmountKey(`${whole}.`, '4', 7), `${whole}.4`);
  assert.equal(pressAmountKey(`${whole}.4`, '1', 7), `${whole}.41`);
  assert.equal(pressAmountKey(`${whole}.4`, '2', 7), `${whole}.4`);
  assert.equal(pressAmountKey('1.', '8', 38), '1.');
  assert.equal(pressAmountKey('1.', '7', 38), '1.7');
  // Whatever the pad gives back, the reader takes.
  for (const [text, key] of [[`${whole}.`, '9'], [`${whole}.410572`, '8'], ['1.', '8'], ['0.', '0'], ['0.000000', '1']] as const) {
    const decimals = text.startsWith('1.') ? 38 : 7;
    const after = pressAmountKey(text, key, decimals);
    const read = parseAmount(after === '' || after.endsWith('.') ? `${after}0` : after, decimals);
    assert.ok(read.ok || read.problem !== 'too-large', `${text} then ${key}`);
  }
});

test('number pad: a zero behind the separator is a digit like any other', () => {
  assert.equal(pressAmountKey('0.', '0', 7), '0.0');
  assert.equal(pressAmountKey('0.0', '5', 7), '0.05');
  assert.equal(pressAmountKey('0', '5', 7), '5');
  assert.equal(pressAmountKey('0,', '5', 7), '0,5');
});
