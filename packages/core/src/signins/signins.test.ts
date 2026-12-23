import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayWithEnding, noteSignIn, readSignIns, signInWords, zoneWords } from './index.ts';

test('what was saved is read back, and anything else reads as never', () => {
  assert.deepEqual(readSignIns({ current: 2000, previous: 1000 }), { current: 2000, previous: 1000 });
  assert.deepEqual(readSignIns({ current: 2000 }), { current: 2000, previous: null });
  for (const bad of [null, undefined, 'x', 7, [], { current: 'soon' }, { previous: 1000 }, { current: -1 }, { current: Number.NaN }]) {
    assert.deepEqual(readSignIns(bad), { current: null, previous: null });
  }
  assert.deepEqual(readSignIns({ current: 2000, previous: 'then' }), { current: 2000, previous: null });
});

test('a first sign-in has nothing before it', () => {
  assert.deepEqual(noteSignIn({ current: null, previous: null }, 5000, false), { current: 5000, previous: null });
  // Being told it is the same visit does not help when no visit is recorded.
  assert.deepEqual(noteSignIn({ current: null, previous: null }, 5000, true), { current: 5000, previous: null });
});

test('a new visit moves the recorded one to "before", the same visit moves nothing', () => {
  const first = noteSignIn({ current: null, previous: null }, 1000, false);
  const again = noteSignIn(first, 1500, true);
  assert.equal(again, first);
  const second = noteSignIn(again, 2000, false);
  assert.deepEqual(second, { current: 2000, previous: 1000 });
  assert.deepEqual(noteSignIn(second, 3000, false), { current: 3000, previous: 2000 });
});

test('days of the month are said with their endings', () => {
  const said = [1, 2, 3, 4, 10, 11, 12, 13, 14, 20, 21, 22, 23, 24, 30, 31].map(dayWithEnding);
  assert.deepEqual(said, ['1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '14th', '20th', '21st', '22nd', '23rd', '24th', '30th', '31st']);
});

test('the clock is named by its distance from UTC', () => {
  assert.equal(zoneWords(0), 'UTC');
  assert.equal(zoneWords(540), 'UTC+9');
  assert.equal(zoneWords(-300), 'UTC-5');
  assert.equal(zoneWords(330), 'UTC+5:30');
  assert.equal(zoneWords(-210), 'UTC-3:30');
  assert.equal(zoneWords(345), 'UTC+5:45');
});

test('a moment is told with its clock, and with the year only when it is another year', () => {
  const moment = { year: 2026, month: 11, day: 25, hour: 14, minute: 5, minutesAhead: 540 };
  assert.equal(signInWords(moment, 2026), '25th December, 14:05 (UTC+9)');
  assert.equal(signInWords(moment, 2027), '25th December 2026, 14:05 (UTC+9)');
  assert.equal(signInWords({ year: 2027, month: 0, day: 1, hour: 0, minute: 0, minutesAhead: 0 }, 2027), '1st January, 00:00 (UTC)');
});
