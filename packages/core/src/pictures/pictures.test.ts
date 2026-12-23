import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTNET } from '../network/index.ts';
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
