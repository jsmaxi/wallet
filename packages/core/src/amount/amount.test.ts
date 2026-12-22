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
