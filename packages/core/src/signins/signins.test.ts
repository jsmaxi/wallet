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

test('signins: a time is a positive, finite number of milliseconds, and nothing else is kept', () => {
  for (const current of [0, -0, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '2000', 2000n, true, [2000], { ms: 2000 }, null]) {
    assert.deepEqual(readSignIns({ current, previous: 1000 }), { current: null, previous: null });
  }
  for (const previous of [0, -5, Number.POSITIVE_INFINITY, Number.NaN, '1000', null, undefined, {}]) {
    assert.deepEqual(readSignIns({ current: 2000, previous }), { current: 2000, previous: null });
  }
  assert.deepEqual(readSignIns({ current: 0.5, previous: 0.25 }), { current: 0.5, previous: 0.25 });
});

test('signins: only the two times are read, whatever else was saved beside them', () => {
  const read = readSignIns({ current: 2000, previous: 1000, wallet: 'someone', note: 'x', toString: 'y' });
  assert.deepEqual(Object.keys(read).sort(), ['current', 'previous']);
  assert.deepEqual(read, { current: 2000, previous: 1000 });
  // A function is not the saved form, even with the right fields on it.
  assert.deepEqual(readSignIns(Object.assign(() => 0, { current: 2000 })), { current: null, previous: null });
});

test('signins: what is kept survives being written as text and read again', () => {
  let saved = readSignIns(undefined);
  for (const [now, sameVisit] of [[1000, false], [1500, true], [2000, false], [2500, true], [3000, false]] as const) {
    saved = readSignIns(JSON.parse(JSON.stringify(noteSignIn(saved, now, sameVisit))));
  }
  assert.deepEqual(saved, { current: 3000, previous: 2000 });
  // Text that is not the saved form at all.
  assert.deepEqual(readSignIns(JSON.parse('"3000"')), { current: null, previous: null });
  assert.deepEqual(readSignIns(JSON.parse('[3000,2000]')), { current: null, previous: null });
});

test('signins: noting a visit never changes what it was given', () => {
  const saved = Object.freeze({ current: 2000, previous: 1000 });
  const next = noteSignIn(saved, 3000, false);
  assert.deepEqual(next, { current: 3000, previous: 2000 });
  assert.deepEqual(saved, { current: 2000, previous: 1000 });
  assert.notEqual(next, saved);
  // Reading nothing twice, then noting a visit on one answer, leaves the other answer as it was.
  const first = readSignIns(null);
  const second = readSignIns('x');
  noteSignIn(first, 5000, false);
  assert.deepEqual(second, { current: null, previous: null });
});

test('signins: only the visit before this one is kept, older ones are forgotten', () => {
  let saved = readSignIns(null);
  for (const now of [100, 200, 300, 400]) saved = noteSignIn(saved, now, false);
  assert.deepEqual(saved, { current: 400, previous: 300 });
  // A page loaded again many times in one visit moves nothing, however late it is.
  for (const now of [500, 600, 700]) saved = noteSignIn(saved, now, true);
  assert.deepEqual(saved, { current: 400, previous: 300 });
  // A new visit at the very same moment still counts as a new visit.
  assert.deepEqual(noteSignIn(saved, 400, false), { current: 400, previous: 400 });
});

test('signins: every day of a month has the right ending, and so have numbers past a hundred', () => {
  const endings = Array.from({ length: 31 }, (_, i) => dayWithEnding(i + 1).replace(/^\d+/, ''));
  assert.equal(endings.filter((ending) => ending === 'st').length, 3);   // 1st, 21st, 31st
  assert.equal(endings.filter((ending) => ending === 'nd').length, 2);   // 2nd, 22nd
  assert.equal(endings.filter((ending) => ending === 'rd').length, 2);   // 3rd, 23rd
  assert.equal(endings.filter((ending) => ending === 'th').length, 24);
  for (let day = 1; day <= 31; day++) assert.ok(dayWithEnding(day).startsWith(String(day)));
  assert.deepEqual([0, 100, 101, 102, 103, 111, 112, 113, 121, 1011].map(dayWithEnding), ['0th', '100th', '101st', '102nd', '103rd', '111th', '112th', '113th', '121st', '1011th']);
});

test('signins: clocks less than an hour from UTC, the farthest ones, and minutes under ten', () => {
  assert.equal(zoneWords(30), 'UTC+0:30');
  assert.equal(zoneWords(-30), 'UTC-0:30');
  assert.equal(zoneWords(5), 'UTC+0:05');
  assert.equal(zoneWords(-65), 'UTC-1:05');
  assert.equal(zoneWords(60), 'UTC+1');
  assert.equal(zoneWords(-60), 'UTC-1');
  assert.equal(zoneWords(840), 'UTC+14');
  assert.equal(zoneWords(-720), 'UTC-12');
  assert.equal(zoneWords(765), 'UTC+12:45');
  assert.equal(zoneWords(-0), 'UTC');
});

test('signins: every month is named, and hours and minutes always have two digits', () => {
  const months = Array.from({ length: 12 }, (_, month) => signInWords({ year: 2026, month, day: 2, hour: 9, minute: 7, minutesAhead: 0 }, 2026));
  assert.deepEqual(months.map((words) => words.split(' ')[1]), ['January,', 'February,', 'March,', 'April,', 'May,', 'June,', 'July,', 'August,', 'September,', 'October,', 'November,', 'December,']);
  assert.ok(months.every((words) => words.startsWith('2nd ') && words.endsWith(', 09:07 (UTC)')));
  assert.equal(signInWords({ year: 2026, month: 1, day: 3, hour: 23, minute: 59, minutesAhead: -210 }, 2026), '3rd February, 23:59 (UTC-3:30)');
  assert.equal(signInWords({ year: 2026, month: 5, day: 11, hour: 0, minute: 0, minutesAhead: 330 }, 2026), '11th June, 00:00 (UTC+5:30)');
});

test('signins: the year is said for an earlier and for a later year alike', () => {
  const moment = { year: 2026, month: 11, day: 31, hour: 23, minute: 30, minutesAhead: 540 };
  assert.equal(signInWords(moment, 2025), '31st December 2026, 23:30 (UTC+9)');
  assert.equal(signInWords(moment, 2027), '31st December 2026, 23:30 (UTC+9)');
  assert.doesNotMatch(signInWords(moment, 2026), /2026/);
});

test('signins: a month that does not exist never prints as a word that is not a month', () => {
  for (const month of [12, -1, 1.5, Number.NaN]) {
    const words = signInWords({ year: 2026, month, day: 1, hour: 1, minute: 1, minutesAhead: 0 }, 2026);
    assert.doesNotMatch(words, /undefined|NaN|null/);
    assert.ok(words.startsWith('1st ') && words.endsWith('01:01 (UTC)'));
  }
});
