// When a wallet was last signed in to on this device, before the visit that is going on now.
//
// It is a note for the person and nothing more. It is kept on the device, it is not stored on the
// network, and it knows only about this browser: a sign-in somewhere else never shows here. Its use
// is a glance: "that was me, yesterday evening", or "I was not here on that day".

/** What is kept: when the visit going on now began, and when the one before it began. Times are in milliseconds. */
export type SignIns = { current: number | null; previous: number | null };

const EMPTY: SignIns = { current: null, previous: null };
const time = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);

/** Reads what was saved. Anything that is not the saved form reads as "never signed in here". */
export function readSignIns(saved: unknown): SignIns {
  if (typeof saved !== 'object' || saved === null) return EMPTY;
  const { current, previous } = saved as { current?: unknown; previous?: unknown };
  const now = time(current);
  // A time before without a time now cannot have been written by this code.
  return now === null ? EMPTY : { current: now, previous: time(previous) };
}

/**
 * What to keep once the wallet stands open. `sameVisit` says that the visit that is recorded as going
 * on is this one, such as after the page was loaded again: then nothing moves. Otherwise the recorded
 * visit becomes the one before, and a new one begins now.
 */
export function noteSignIn(saved: SignIns, now: number, sameVisit: boolean): SignIns {
  if (sameVisit && saved.current !== null) return saved;
  return { current: now, previous: saved.current };
}

/** A day of the month the way it is said: 1st, 2nd, 3rd, 4th, 11th, 21st, 22nd, 23rd. */
export function dayWithEnding(day: number): string {
  const tens = day % 100;
  if (tens >= 11 && tens <= 13) return `${day}th`;
  const ending = day % 10 === 1 ? 'st' : day % 10 === 2 ? 'nd' : day % 10 === 3 ? 'rd' : 'th';
  return `${day}${ending}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const two = (value: number): string => String(value).padStart(2, '0');

/** A clock's distance from UTC in words: UTC, UTC+9, UTC-3:30. `minutesAhead` is positive east of Greenwich. */
export function zoneWords(minutesAhead: number): string {
  if (minutesAhead === 0) return 'UTC';
  const size = Math.abs(minutesAhead);
  const rest = size % 60;
  return `UTC${minutesAhead > 0 ? '+' : '-'}${Math.floor(size / 60)}${rest === 0 ? '' : `:${two(rest)}`}`;
}

/** A moment as the device's own clock shows it. `month` counts from 0, as a date object does. */
export type LocalMoment = { year: number; month: number; day: number; hour: number; minute: number; minutesAhead: number };

/**
 * A moment in words, with the clock it is told by: "25th December, 14:05 (UTC+9)". The year is said
 * only when it is not this year.
 */
export function signInWords(moment: LocalMoment, thisYear: number): string {
  const year = moment.year === thisYear ? '' : ` ${moment.year}`;
  return `${dayWithEnding(moment.day)} ${MONTHS[moment.month] ?? ''}${year}, ${two(moment.hour)}:${two(moment.minute)} (${zoneWords(moment.minutesAhead)})`;
}
