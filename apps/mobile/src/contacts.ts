// The person's own list of named addresses. It is kept in this browser's storage and nowhere else:
// it is not sent to the network, to the fee sponsor or to a site that asks the wallet. One list for
// this browser, whichever wallet is open. Another browser, or this one after its site data was
// cleared, has none of it.
import { useSyncExternalStore } from 'react';
import { createContacts } from '@jayx/core';
import type { Contact } from '@jayx/core';

const KEY = 'jayx/contacts/v1';

function saved(): unknown {
  try {
    const text = globalThis.localStorage.getItem(KEY);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null; // no storage, or text that is not a list: start empty
  }
}

/** The one list for the app. Whatever is in storage is checked entry by entry when it is read. */
export const contacts = createContacts({
  saved: saved(),
  onSave(list) {
    if (list.length === 0) globalThis.localStorage.removeItem(KEY);
    else globalThis.localStorage.setItem(KEY, JSON.stringify(list));
  },
});

/** All contacts, by name. Follows a change made anywhere in the app. */
export function useContacts(): readonly Contact[] {
  return useSyncExternalStore(contacts.subscribe, contacts.getState, contacts.getState);
}
