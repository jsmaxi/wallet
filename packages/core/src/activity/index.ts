// What happened to one wallet's tokens lately: received, sent, newly made, destroyed.
// Read from the events the token contracts themselves wrote on the network, never from a list this
// app keeps of its own payments, so that money arriving from elsewhere shows as well.
// The network's data service keeps events for a limited time (about seven days) and answers for a
// limited stretch of ledgers at once. This store therefore reads backwards in steps, newest first,
// shows what it has so far, and says how far back it has looked.
import { parseAddress } from '../address/index.ts';
import { explainError } from '../errors/index.ts';
import type { ExplainedError } from '../errors/index.ts';
import type { TokenInfo } from '../network/index.ts';

/** One event of a token contract, as plain facts. The adapter reads them from the network's own form. */
export type TokenEvent = {
  /** The network's own name for the event: the same event always has the same one. */
  id: string;
  ledger: number;
  /** When that ledger closed, in milliseconds. Null if the network did not say. */
  closedAt: number | null;
  /** The transaction the event belongs to, 64 hex digits. */
  hash: string;
  /** The token contract that wrote the event. */
  contract: string;
  /** The event's topics: a word or an address as text, null for anything else. */
  topics: (string | null)[];
  /** The amount the event carries, in the token's smallest unit. Null if it carries none. */
  amount: bigint | null;
};

export type ActivityKind = 'received' | 'sent' | 'made' | 'destroyed';

export type ActivityItem = {
  id: string;
  kind: ActivityKind;
  token: TokenInfo;
  units: bigint;
  /** Who sent it or who got it. Null where there is no other side: tokens newly made or destroyed. */
  other: string | null;
  ledger: number;
  at: number | null;
  hash: string;
};

const HASH = /^[0-9a-f]{64}$/;
const KINDS: readonly string[] = ['received', 'sent', 'made', 'destroyed'];

/**
 * What a token event means for this wallet, or null if it is none of the wallet's business or not in
 * a form this wallet knows. Only events of listed tokens count: any contract can write an event
 * that names any address, so an event from an unknown contract says nothing about money.
 */
export function readTokenEvent(event: TokenEvent, wallet: string, tokens: TokenInfo[]): ActivityItem | null {
  const token = tokens.find((listed) => listed.contract === event.contract);
  if (!token) return null;
  if (typeof event.amount !== 'bigint' || event.amount < 0n) return null;
  if (typeof event.id !== 'string' || event.id === '' || !HASH.test(event.hash)) return null;
  if (!Number.isInteger(event.ledger) || event.ledger <= 0) return null;
  const [word, first, second] = event.topics;
  const item = (kind: ActivityKind, other: string | null): ActivityItem => ({
    id: event.id, kind, token, units: event.amount as bigint, other, ledger: event.ledger,
    at: typeof event.closedAt === 'number' && Number.isFinite(event.closedAt) ? event.closedAt : null, hash: event.hash,
  });
  if (word === 'transfer') {
    if (typeof first !== 'string' || typeof second !== 'string') return null;
    if (first === wallet) return parseAddress(second).ok ? item('sent', second) : null;
    if (second === wallet) return parseAddress(first).ok ? item('received', first) : null;
    return null;
  }
  if (word === 'mint') return first === wallet ? item('made', null) : null;
  if (word === 'burn') return first === wallet ? item('destroyed', null) : null;
  return null;
}

/**
 * A contract that is not on the wallet's list and wrote an event that names the wallet as the one
 * who receives. It may be a token someone sent, or anything at all: the wallet has not looked at it.
 */
export type UnlistedSender = {
  contract: string;
  /** How many such events were seen. */
  events: number;
  /** The ledger of the latest one. */
  ledger: number;
};

/** At most this many unlisted contracts are kept, the latest. */
const UNLISTED_MAX = 50;

/** Whether an event from a contract that is not listed says that something arrived at the wallet. */
function arrivesUnlisted(event: TokenEvent, wallet: string, tokens: TokenInfo[]): boolean {
  if (tokens.some((listed) => listed.contract === event.contract)) return false;
  const contract = parseAddress(String(event.contract));
  if (!contract.ok || contract.kind !== 'contract' || contract.text !== event.contract) return false;
  if (typeof event.id !== 'string' || event.id === '' || !Number.isInteger(event.ledger) || event.ledger <= 0) return false;
  const [word, first, second] = event.topics;
  return (word === 'transfer' && second === wallet && first !== wallet) || (word === 'mint' && first === wallet);
}

/** What the network's data service can answer for right now. */
export type ActivityRange = {
  /** The oldest ledger it still has events for. */
  oldest: number;
  /** The latest ledger. */
  latest: number;
};

export type ActivityPort = {
  range(): Promise<ActivityRange>;
  /**
   * The token events that name the wallet, in the ledgers from `from` up to but not including `to`.
   * Throws an error named `TooMuchToRead` if the stretch is more than the service answers for at once.
   */
  events(wallet: string, tokens: TokenInfo[], from: number, to: number): Promise<TokenEvent[]>;
};

/** What is kept between visits, in a form that can be stored as text. */
export type ActivitySaved = {
  /** The stretch of ledgers that was read: from `from` up to but not including `to`. */
  from: number;
  to: number;
  items: { id: string; kind: string; token: string; units: string; other: string | null; ledger: number; at: number | null; hash: string }[];
  /** Contracts that are not on the list and sent something to the wallet in that stretch. */
  unlisted?: UnlistedSender[];
};

export type ActivityState = {
  /** 'reading' while ledgers are being read. What was found so far is shown meanwhile. */
  status: 'idle' | 'reading' | 'ready';
  /** Newest first. */
  items: ActivityItem[];
  /**
   * Contracts that are not on the wallet's list and wrote an event that names the wallet as the
   * receiver, the latest first. Never shown as money: only offered for a look.
   */
  unlisted: UnlistedSender[];
  /** How much of what the network keeps has been read, from 0 to 1. */
  covered: number;
  /** Everything the network keeps has been read. */
  complete: boolean;
  /** Why reading stopped early. What is shown is then only part of the period. */
  error: ExplainedError | null;
};

export type Activity = {
  getState(): ActivityState;
  subscribe(listener: () => void): () => void;
  /** Reads what is new, then goes on backwards from where the last read stopped. Calls made while one is running share it. */
  read(): Promise<void>;
  /** Stops all updates. Call when the wallet is closed. */
  dispose(): void;
};

export type ActivityOptions = {
  port: ActivityPort;
  wallet: string;
  tokens: TokenInfo[];
  /** How many ledgers to ask for at once. Halved when the service says it is too much. */
  span?: number;
  /** The smallest stretch to try before giving up. */
  minSpan?: number;
  /** How many requests run at the same time. */
  parallel?: number;
  /** At most this many items are kept, the newest. */
  keep?: number;
  /** What an earlier visit read, if anything. Checked before use: it comes from storage. */
  saved?: unknown;
  /** Called with what to keep whenever more has been read. */
  onSave?: (saved: ActivitySaved) => void;
};

const tooMuch = (error: unknown): boolean => {
  const name = (error as { name?: unknown } | null)?.name;
  const message = String((error as { message?: unknown } | null)?.message ?? error);
  return name === 'TooMuchToRead' || /processing limit/i.test(message);
};

const newestFirst = (a: ActivityItem, b: ActivityItem): number => (b.ledger - a.ledger) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/** Items from storage, each checked: anything that is not in the expected form is left out. */
function restore(saved: unknown, wallet: string, tokens: TokenInfo[]): { from: number; to: number; items: ActivityItem[]; unlisted: UnlistedSender[] } | null {
  if (typeof saved !== 'object' || saved === null) return null;
  const { from, to, items, unlisted } = saved as Record<string, unknown>;
  if (typeof from !== 'number' || typeof to !== 'number' || !Number.isInteger(from) || !Number.isInteger(to) || from <= 0 || to < from) return null;
  if (!Array.isArray(items)) return null;
  const out: ActivityItem[] = [];
  for (const entry of items) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, kind, token, units, other, ledger, at, hash } = entry as Record<string, unknown>;
    const listed = tokens.find((candidate) => candidate.contract === token);
    if (!listed || typeof id !== 'string' || id === '' || typeof kind !== 'string' || !KINDS.includes(kind)) continue;
    if (typeof units !== 'string' || !/^\d{1,39}$/.test(units)) continue;
    if (typeof hash !== 'string' || !HASH.test(hash)) continue;
    if (typeof ledger !== 'number' || !Number.isInteger(ledger) || ledger < from || ledger >= to) continue;
    if (other !== null && (typeof other !== 'string' || !parseAddress(other).ok)) continue;
    if ((kind === 'received' || kind === 'sent') === (other === null)) continue;
    if (other === wallet && kind === 'received') continue;
    out.push({
      id, kind: kind as ActivityKind, token: listed, units: BigInt(units), other: other as string | null, ledger,
      at: typeof at === 'number' && Number.isFinite(at) ? at : null, hash,
    });
  }
  const senders: UnlistedSender[] = [];
  for (const entry of Array.isArray(unlisted) ? unlisted : []) {
    if (typeof entry !== 'object' || entry === null || senders.length >= UNLISTED_MAX) continue;
    const { contract, events, ledger } = entry as Record<string, unknown>;
    const address = typeof contract === 'string' ? parseAddress(contract) : null;
    if (!address || !address.ok || address.kind !== 'contract' || address.text !== contract) continue;
    if (tokens.some((listed) => listed.contract === contract) || senders.some((sender) => sender.contract === contract)) continue;
    if (typeof events !== 'number' || !Number.isInteger(events) || events <= 0) continue;
    if (typeof ledger !== 'number' || !Number.isInteger(ledger) || ledger < from || ledger >= to) continue;
    senders.push({ contract: contract as string, events, ledger });
  }
  return { from, to, items: out, unlisted: senders };
}

export function createActivity(options: ActivityOptions): Activity {
  const { port, wallet, tokens } = options;
  const parallel = Math.max(1, options.parallel ?? 2);
  const keep = Math.max(1, options.keep ?? 200);
  let span = Math.max(1, options.span ?? 5000);
  const minSpan = Math.max(1, Math.min(options.minSpan ?? 625, span));

  // The stretch of ledgers read so far: from `low` up to but not including `high`. Empty while they are equal.
  let low = 0;
  let high = 0;
  const found = new Map<string, ActivityItem>();
  // Contracts that are not listed, and the events of theirs that were counted already in this visit.
  const strangers = new Map<string, UnlistedSender>();
  const counted = new Set<string>();
  const earlier = restore(options.saved, wallet, tokens);
  if (earlier) {
    low = earlier.from;
    high = earlier.to;
    for (const item of earlier.items) found.set(item.id, item);
    for (const sender of earlier.unlisted) strangers.set(sender.contract, sender);
  }
  const senders = (): UnlistedSender[] => [...strangers.values()]
    .sort((a, b) => (b.ledger - a.ledger) || (a.contract < b.contract ? -1 : 1)).slice(0, UNLISTED_MAX);

  const list = (): ActivityItem[] => [...found.values()].sort(newestFirst).slice(0, keep);

  let state: ActivityState = { status: 'idle', items: list(), unlisted: senders(), covered: 0, complete: false, error: null };
  const listeners = new Set<() => void>();
  let disposed = false;
  let running: Promise<void> | null = null;

  function set(patch: Partial<ActivityState>): void {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  function add(events: TokenEvent[]): void {
    for (const event of events) {
      const item = readTokenEvent(event, wallet, tokens);
      if (item) found.set(item.id, item);
      else if (arrivesUnlisted(event, wallet, tokens) && !counted.has(event.id)) {
        counted.add(event.id);
        const known = strangers.get(event.contract);
        strangers.set(event.contract, { contract: event.contract, events: (known ? known.events : 0) + 1, ledger: Math.max(known ? known.ledger : 0, event.ledger) });
      }
    }
  }

  /** Tells the screen and the storage what has been read so far. */
  function report(range: ActivityRange): void {
    const whole = range.latest + 1 - range.oldest;
    const read = Math.max(0, high - Math.max(low, range.oldest));
    const items = list();
    const unlisted = senders();
    set({ items, unlisted, covered: whole > 0 ? Math.min(1, read / whole) : 1, complete: low <= range.oldest && high > range.latest });
    if (disposed || !options.onSave) return;
    try {
      options.onSave({
        from: low, to: high,
        items: items.map((item) => ({
          id: item.id, kind: item.kind, token: item.token.contract, units: item.units.toString(), other: item.other,
          ledger: item.ledger, at: item.at, hash: item.hash,
        })),
        unlisted,
      });
    } catch { /* shown, not kept */ }
  }

  /**
   * Reads one direction in steps. `next` names the stretches still to read, nearest to what is read
   * already first, and `done` takes each stretch in that order once it has been read, so that the
   * part read stays in one piece. A step the service calls too large is tried again at half the size.
   */
  async function walk(
    range: ActivityRange,
    next: (size: number, count: number) => { from: number; to: number }[],
    done: (stretch: { from: number; to: number }) => void,
  ): Promise<void> {
    while (!disposed) {
      const stretches = next(span, parallel);
      if (stretches.length === 0) return;
      const answers = await Promise.all(stretches.map((stretch) =>
        port.events(wallet, tokens, stretch.from, stretch.to).then(
          (events) => ({ events, error: null as unknown }),
          (error: unknown) => ({ events: null, error }),
        )));
      for (let i = 0; i < answers.length; i++) {
        const answer = answers[i];
        if (answer === undefined) break;
        if (answer.events === null) {
          if (!tooMuch(answer.error) || span <= minSpan) { report(range); throw answer.error; }
          span = Math.max(minSpan, Math.ceil(span / 2));
          break;
        }
        add(answer.events);
        done(stretches[i] as { from: number; to: number });
      }
      report(range);
    }
  }

  async function readAll(): Promise<void> {
    set({ status: 'reading', error: null });
    try {
      const range = await port.range();
      if (!Number.isInteger(range.oldest) || !Number.isInteger(range.latest) || range.oldest <= 0 || range.latest < range.oldest) {
        throw new Error('The network returned a range of ledgers that is not valid.');
      }
      const end = range.latest + 1;
      // What was read too long ago to join up with what the network still keeps is of no use.
      if (high <= range.oldest || high > end || low > high) {
        low = end;
        high = end;
        found.clear();
        strangers.clear();
      }
      if (low < range.oldest) low = range.oldest;
      // The network no longer keeps anything older, and neither does the list.
      for (const [id, item] of found) if (item.ledger < range.oldest) found.delete(id);
      for (const [contract, sender] of strangers) if (sender.ledger < range.oldest) strangers.delete(contract);
      report(range);

      // First what is new since the last read, oldest first, so that the part read stays in one piece.
      await walk(range, (size, count) => {
        const stretches: { from: number; to: number }[] = [];
        for (let from = high; from < end && stretches.length < count; from += size) stretches.push({ from, to: Math.min(end, from + size) });
        return stretches;
      }, (stretch) => { high = stretch.to; });

      // Then backwards from there, newest first, as far as the network keeps events.
      await walk(range, (size, count) => {
        const stretches: { from: number; to: number }[] = [];
        for (let to = low; to > range.oldest && stretches.length < count; to -= size) stretches.push({ from: Math.max(range.oldest, to - size), to });
        return stretches;
      }, (stretch) => { low = stretch.from; });

      set({ status: 'ready' });
    } catch (error) {
      set({ status: 'ready', error: explainError(error) });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read() {
      if (disposed) return Promise.resolve();
      if (!running) {
        const current: Promise<void> = readAll().finally(() => { if (running === current) running = null; });
        running = current;
      }
      return running;
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
