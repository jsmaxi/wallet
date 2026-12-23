// The person's own links in the DeFi Hub. They are kept in this browser's storage and nowhere else:
// not sent to the network, to the fee sponsor or to any site. One list for this browser, whichever
// wallet is open. Another browser, or this one after its site data was cleared, has none of it.
import { useSyncExternalStore } from 'react';
import { createHub } from '@jayx/core';
import type { OwnHubLink } from '@jayx/core';
import { HUB_GROUP_IDS } from './hubList';

const KEY = 'jayx/hub/v1';

function saved(): unknown {
  try {
    const text = globalThis.localStorage.getItem(KEY);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null; // no storage, or text that is not a list: start empty
  }
}

/** The one list for the app. Whatever is in storage is checked entry by entry when it is read. */
export const hub = createHub({
  groups: HUB_GROUP_IDS,
  saved: saved(),
  onSave(list) {
    if (list.length === 0) globalThis.localStorage.removeItem(KEY);
    else globalThis.localStorage.setItem(KEY, JSON.stringify(list));
  },
});

/** The person's own links, in the order they were added. Follows a change made anywhere in the app. */
export function useOwnHubLinks(): readonly OwnHubLink[] {
  return useSyncExternalStore(hub.subscribe, hub.getState, hub.getState);
}
