// A person's own list of addresses with names: "Alice" instead of 56 characters.
//
// A name here is a label the person typed, and nothing more. It is not looked up anywhere, it is not
// stored on the network, and it proves nothing about who holds the address. The wallet cannot tell
// whether a saved address is the right one. So the list only helps to find an address again: every
// payment is still reviewed with the full address in view, and the checks of a payment do not look
// at this list at all.
import { parseAddress } from '../address/index.ts';
import type { AddressKind } from '../address/index.ts';

/** The most characters a contact's name can have. */
export const CONTACT_NAME_MAX = 20;
/** The most contacts the list holds. */
export const CONTACTS_MAX = 100;

export type Contact = { name: string; address: string; kind: AddressKind };

// Letters, digits and single spaces between words. No signs and no letters from other scripts:
// a name must not be able to look like another name, or like an address.
const ALLOWED = /^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/;

export type ContactNameCheck =
  | { ok: true; name: string }
  | { ok: false; problem: 'empty' | 'too-long' | 'characters'; message: string };

/** Whether this text can be a contact's name. Spaces at the start and the end are not part of it. */
export function checkContactName(text: unknown): ContactNameCheck {
  const name = typeof text === 'string' ? text.trim() : '';
  if (name.length === 0) return { ok: false, problem: 'empty', message: 'Give the contact a name.' };
  if (name.length > CONTACT_NAME_MAX) {
    return { ok: false, problem: 'too-long', message: `A name has at most ${CONTACT_NAME_MAX} characters.` };
  }
  if (!ALLOWED.test(name)) {
    return { ok: false, problem: 'characters', message: 'A name is made of letters, digits and single spaces between words.' };
  }
  return { ok: true, name };
}

/**
 * What a name field holds after something was typed or pasted into it: the characters a name can
 * have, in their order, up to the longest name. One space may stand at the end, so that a second
 * word can be typed.
 */
export function typeContactName(text: string): string {
  return text.replace(/[^A-Za-z0-9 ]/g, '').replace(/ +/g, ' ').replace(/^ /, '').slice(0, CONTACT_NAME_MAX);
}

export type ContactProblem = 'name' | 'address' | 'secret-key' | 'name-taken' | 'address-taken' | 'full' | 'not-found';

export type ContactResult =
  | { ok: true; contact: Contact }
  | { ok: false; problem: ContactProblem; message: string };

export interface Contacts {
  /** All contacts, by name. The same list object until something changes. */
  getState(): readonly Contact[];
  subscribe(listener: () => void): () => void;
  /** The contact saved for this address, or null. Spacing and case of the address do not matter. */
  find(address: string): Contact | null;
  add(name: string, address: string): ContactResult;
  /** Gives the contact saved at `address` a new name, a new address, or both. */
  change(address: string, next: { name: string; address: string }): ContactResult;
  /** Removes one contact. False when there was none at this address. */
  remove(address: string): boolean;
  /** Removes every contact. Says how many there were. */
  clear(): number;
}

const byName = (a: Contact, b: Contact): number => {
  const left = a.name.toLowerCase();
  const right = b.name.toLowerCase();
  return left < right ? -1 : left > right ? 1 : a.address < b.address ? -1 : a.address > b.address ? 1 : 0;
};

/**
 * Reads a saved list back. Storage can be edited by hand, so every entry is checked like typed
 * text, and what does not pass is left out: a bad name, a bad address, a second entry for a name
 * or an address, anything past the longest list.
 */
export function readContacts(saved: unknown): Contact[] {
  if (!Array.isArray(saved)) return [];
  const list: Contact[] = [];
  const names = new Set<string>();
  const addresses = new Set<string>();
  for (const entry of saved) {
    if (list.length >= CONTACTS_MAX) break;
    if (entry === null || typeof entry !== 'object') continue;
    const { name, address } = entry as { name?: unknown; address?: unknown };
    const named = checkContactName(name);
    const parsed = typeof address === 'string' ? parseAddress(address) : null;
    if (!named.ok || !parsed || !parsed.ok) continue;
    const key = named.name.toLowerCase();
    if (names.has(key) || addresses.has(parsed.text)) continue;
    names.add(key);
    addresses.add(parsed.text);
    list.push({ name: named.name, address: parsed.text, kind: parsed.kind });
  }
  return list.sort(byName);
}

export interface ContactsOptions {
  /** What was saved before, as `onSave` got it. Checked entry by entry. */
  saved?: unknown;
  /** Called with the whole list after every change: name and address of each contact, nothing else. */
  onSave?: (list: { name: string; address: string }[]) => void;
}

export function createContacts(options: ContactsOptions = {}): Contacts {
  let list: readonly Contact[] = readContacts(options.saved);
  const listeners = new Set<() => void>();

  const set = (next: Contact[]): void => {
    list = next.sort(byName);
    try {
      options.onSave?.(list.map(({ name, address }) => ({ name, address })));
    } catch { /* shown, not kept */ }
    for (const listener of [...listeners]) listener();
  };

  /** Checks a name and an address against each other and against the rest of the list. */
  const check = (name: string, address: string, others: readonly Contact[]): ContactResult => {
    const named = checkContactName(name);
    if (!named.ok) return { ok: false, problem: 'name', message: named.message };
    const parsed = parseAddress(address);
    if (!parsed.ok) {
      return { ok: false, problem: parsed.problem === 'secret-key' ? 'secret-key' : 'address', message: parsed.message };
    }
    const sameAddress = others.find((other) => other.address === parsed.text);
    if (sameAddress) {
      return { ok: false, problem: 'address-taken', message: `This address is already saved as ${sameAddress.name}.` };
    }
    const key = named.name.toLowerCase();
    if (others.some((other) => other.name.toLowerCase() === key)) {
      return { ok: false, problem: 'name-taken', message: 'Another contact has this name. Two contacts with one name are easy to mix up.' };
    }
    return { ok: true, contact: { name: named.name, address: parsed.text, kind: parsed.kind } };
  };

  const at = (address: string): Contact | null => {
    const parsed = parseAddress(address);
    return parsed.ok ? list.find((contact) => contact.address === parsed.text) ?? null : null;
  };

  return {
    getState: () => list,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    find: at,
    add(name, address) {
      const checked = check(name, address, list);
      if (!checked.ok) return checked;
      if (list.length >= CONTACTS_MAX) {
        return { ok: false, problem: 'full', message: `The list holds at most ${CONTACTS_MAX} contacts. Remove one first.` };
      }
      set([...list, checked.contact]);
      return checked;
    },
    change(address, next) {
      const old = at(address);
      if (!old) return { ok: false, problem: 'not-found', message: 'This contact is no longer in the list.' };
      const checked = check(next.name, next.address, list.filter((contact) => contact !== old));
      if (!checked.ok) return checked;
      set([...list.filter((contact) => contact !== old), checked.contact]);
      return checked;
    },
    remove(address) {
      const old = at(address);
      if (!old) return false;
      set(list.filter((contact) => contact !== old));
      return true;
    },
    clear() {
      const count = list.length;
      if (count > 0) set([]);
      return count;
    },
  };
}
