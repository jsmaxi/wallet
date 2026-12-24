import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeStrKey } from '../address/strkey.ts';
import { TESTNET } from '../network/index.ts';
import { ACCOUNT, WALLET } from '../testing/fixtures.ts';
import { PICTURE_GRID, PICTURE_VARIATION_MAX, nextPictureVariation, readPictureVariation, walletPicture } from './index.ts';

// Addresses in a valid form, borrowed from the network settings.
const ADDRESSES = [...TESTNET.tokens.map((token) => token.contract), TESTNET.webauthnVerifier, TESTNET.ed25519Verifier, TESTNET.spendingLimitPolicy];
const drawn = (address: string, variation = 0): string => {
  const picture = walletPicture(address, variation);
  return `${picture.groundHue}/${picture.markHue}/${picture.cells.map((row) => row.map((on) => (on ? '#' : '.')).join('')).join('|')}`;
};

test('the same address and variation always give the same picture', () => {
  for (const address of ADDRESSES) assert.equal(drawn(address), drawn(address));
  assert.equal(drawn(ADDRESSES[0] as string, 7), drawn(ADDRESSES[0] as string, 7));
});

test('a picture is a mirrored pattern that is neither empty nor full, in two colours that differ', () => {
  for (const address of ADDRESSES) {
    for (const variation of [0, 1, 2, 500, PICTURE_VARIATION_MAX]) {
      const picture = walletPicture(address, variation);
      assert.equal(picture.cells.length, PICTURE_GRID);
      let filled = 0;
      for (const row of picture.cells) {
        assert.equal(row.length, PICTURE_GRID);
        for (let column = 0; column < PICTURE_GRID; column++) {
          assert.equal(row[column], row[PICTURE_GRID - 1 - column]);
          if (row[column]) filled += 1;
        }
      }
      assert.ok(filled >= 5 && filled <= PICTURE_GRID * PICTURE_GRID - 3, `filled ${filled}`);
      for (const hue of [picture.groundHue, picture.markHue]) assert.ok(Number.isInteger(hue) && hue >= 0 && hue < 360);
      const apart = Math.abs(picture.groundHue - picture.markHue);
      assert.ok(Math.min(apart, 360 - apart) >= 120, `hues ${picture.groundHue} and ${picture.markHue}`);
    }
  }
});

test('different addresses, and different variations of one address, give different pictures', () => {
  const byAddress = new Set(ADDRESSES.map((address) => drawn(address)));
  assert.equal(byAddress.size, ADDRESSES.length);
  const byVariation = new Set(Array.from({ length: 40 }, (_, variation) => drawn(ADDRESSES[0] as string, variation)));
  assert.equal(byVariation.size, 40);
  // One changed character is enough for another picture.
  const address = ADDRESSES[0] as string;
  assert.notEqual(drawn(address), drawn(`${address.slice(0, -1)}${address.endsWith('A') ? 'B' : 'A'}`));
});

test('a stored variation is used only when it is a whole number in range', () => {
  assert.equal(readPictureVariation(12), 12);
  assert.equal(readPictureVariation('12'), 12);
  assert.equal(readPictureVariation(PICTURE_VARIATION_MAX), PICTURE_VARIATION_MAX);
  for (const bad of [null, undefined, '', 'seven', '1.5', -1, 1.5, PICTURE_VARIATION_MAX + 1, '999999', NaN, {}, []]) assert.equal(readPictureVariation(bad), 0);
  // An unusable variation draws the first picture.
  assert.equal(drawn(ADDRESSES[1] as string, -4), drawn(ADDRESSES[1] as string, 0));
});

test('"another picture" never offers the one already shown, and stays in range', () => {
  for (const current of [0, 1, 300, PICTURE_VARIATION_MAX]) {
    for (const random of [0, 0.0001, 0.25, 0.5, 0.999999, 1, 7, -3, NaN]) {
      const next = nextPictureVariation(current, random);
      assert.notEqual(next, current);
      assert.ok(Number.isInteger(next) && next >= 1 && next <= PICTURE_VARIATION_MAX, `next ${next}`);
    }
  }
  // Chance landing on the shown one moves a step on.
  assert.equal(nextPictureVariation(1, 0), 2);
  assert.equal(nextPictureVariation(PICTURE_VARIATION_MAX, 0.999999), 1);
});

// ---------------------------------------------------------------------------------------------
// More cases: one recorded picture, many addresses, odd texts, variations at their edges.
// ---------------------------------------------------------------------------------------------

/** 256 valid addresses, each made from one repeated byte. */
const MANY = Array.from({ length: 256 }, (_, byte) => encodeStrKey('contract', new Uint8Array(32).fill(byte)));

test('pictures: a picture recorded once stays the same, so a wallet never changes its face after an update', () => {
  // Recorded from this code when the test was written. A change here changes every wallet's picture.
  assert.equal(drawn(WALLET), '270/58/#.#.#|#.#.#|#.#.#|#.#.#|#...#');
  assert.equal(drawn(WALLET, 1), '251/111/#...#|#.#.#|#...#|#####|#.#.#');
  assert.equal(drawn(ACCOUNT), '340/178/##.##|#...#|#.#.#|..#..|#####');
});

test('pictures: over many addresses every picture is well formed, and hardly any two are alike', () => {
  const seen = new Set<string>();
  for (const address of MANY) {
    const picture = walletPicture(address);
    assert.equal(picture.cells.length, PICTURE_GRID);
    // The left half with the middle column is what is drawn: 5 to 12 of its 15 cells are filled.
    let left = 0;
    for (const row of picture.cells) {
      assert.equal(row.length, PICTURE_GRID);
      for (let column = 0; column < PICTURE_GRID; column++) {
        assert.equal(typeof row[column], 'boolean');
        assert.equal(row[column], row[PICTURE_GRID - 1 - column]);
        if (column <= 2 && row[column]) left += 1;
      }
    }
    assert.ok(left >= 5 && left <= 12, `${address}: ${left} cells`);
    const apart = (picture.markHue - picture.groundHue + 360) % 360;
    assert.ok(apart >= 120 && apart <= 240, `${address}: hues ${picture.groundHue} and ${picture.markHue}`);
    seen.add(drawn(address));
  }
  assert.ok(seen.size >= 250, `${seen.size} different pictures for 256 addresses`);
});

test('pictures: the colours are spread over the whole circle, not bunched in one part of it', () => {
  const thirds = [0, 0, 0];
  for (const address of MANY) thirds[Math.floor(walletPicture(address).groundHue / 120)]! += 1;
  for (const count of thirds) assert.ok(count >= 50, `thirds of the circle: ${thirds.join(', ')}`);
});

test('pictures: any text gives a picture, and every part of every character counts', () => {
  for (const text of ['', ' ', 'x', 'not an address', '\u0161', '\uD83D\uDE00', 'x'.repeat(5000)]) {
    const picture = walletPicture(text);
    assert.equal(picture.cells.length, PICTURE_GRID, JSON.stringify(text.slice(0, 20)));
    assert.ok(picture.groundHue >= 0 && picture.groundHue < 360 && picture.markHue >= 0 && picture.markHue < 360);
  }
  // Two characters that share their low byte are still two characters.
  assert.notEqual(drawn('a'), drawn('\u0161'));
  assert.notEqual(drawn('ab'), drawn('ba'));
  assert.notEqual(drawn(''), drawn(' '));
  // The variation is not just more text in front of the address.
  assert.notEqual(drawn('2:x', 1), drawn('x', 12));
});

test('pictures: a picture that was handed out is the caller\'s own, changing it changes no later one', () => {
  const first = walletPicture(WALLET);
  const before = drawn(WALLET);
  for (const row of first.cells) row.fill(true);
  first.cells.length = 0;
  first.groundHue = -1;
  assert.equal(drawn(WALLET), before);
  assert.notEqual(walletPicture(WALLET).cells, walletPicture(WALLET).cells);
});

test('pictures: a variation that cannot be used draws the first picture, one written as text draws its own', () => {
  const first = drawn(WALLET);
  for (const variation of [1.5, -1, PICTURE_VARIATION_MAX + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(drawn(WALLET, variation), first, String(variation));
  }
  assert.equal(drawn(WALLET, '7' as unknown as number), drawn(WALLET, 7));
  assert.equal(drawn(WALLET, undefined), first);
  assert.notEqual(drawn(WALLET, PICTURE_VARIATION_MAX), first);
});

test('pictures: a stored variation as text is digits only, at most five of them', () => {
  assert.equal(readPictureVariation('0'), 0);
  assert.equal(readPictureVariation('00012'), 12);
  assert.equal(readPictureVariation('65535'), PICTURE_VARIATION_MAX);
  assert.equal(readPictureVariation('65536'), 0);
  assert.equal(readPictureVariation('99999'), 0);
  for (const bad of [' 12', '12 ', '12\n', '+12', '-12', '1e3', '0x10', '12.0', '١٢', '000012', true, 12n, [12], '12abc', Number.POSITIVE_INFINITY]) {
    assert.equal(readPictureVariation(bad), 0, JSON.stringify(String(bad)));
  }
});

test('pictures: "another picture" follows chance across the whole range, and never goes back to the first one', () => {
  assert.equal(nextPictureVariation(0, 0), 1);
  assert.equal(nextPictureVariation(0, 0.5), 32768);
  assert.equal(nextPictureVariation(32768, 0.5), 32769);
  assert.equal(nextPictureVariation(0, 0.999999), PICTURE_VARIATION_MAX);
  assert.equal(nextPictureVariation(0, 1), PICTURE_VARIATION_MAX);
  assert.equal(nextPictureVariation(0, Number.POSITIVE_INFINITY), 1);
  // More chance never gives a smaller number.
  let last = 0;
  for (let step = 0; step <= 1000; step++) {
    const next = nextPictureVariation(0, step / 1000);
    assert.ok(next >= last && next >= 1 && next <= PICTURE_VARIATION_MAX, `step ${step}: ${next}`);
    last = next;
  }
  // A current variation that is no whole number is simply never the one picked.
  assert.equal(nextPictureVariation(1.5, 0), 1);
  assert.equal(nextPictureVariation(Number.NaN, 0.5), 32768);
});

test('pictures: pressing "another picture" again and again keeps giving a picture that differs from the one shown', () => {
  // A fixed run of numbers stands in for chance.
  const chances = [0.1, 0.1, 0.1, 0.73, 0.73, 0, 0, 0.999999, 0.999999, 0.5];
  let current = 0;
  for (const chance of chances) {
    const next = nextPictureVariation(current, chance);
    assert.notEqual(next, current);
    assert.equal(readPictureVariation(String(next)), next);
    assert.notEqual(drawn(WALLET, next), drawn(WALLET, current));
    current = next;
  }
});
