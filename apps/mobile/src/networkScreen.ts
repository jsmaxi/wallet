// Whether the network settings screen is open. It can be asked for from several places (the network
// marker on every screen, the wallet panel, the first screen of a browser without a wallet), so it
// has one small store of its own that the app shell listens to.
import { useSyncExternalStore } from 'react';
import { siteWindow } from './adapters/siteWindow';
import { FRAMED } from './framed';

let open = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (open === next) return;
  open = next;
  for (const listener of [...listeners]) listener();
}

export const networkScreen = {
  /**
   * False in a window that a site opened for one request, and inside another page: the settings
   * take effect by loading the page again, which would lose that site's request.
   */
  offered: !siteWindow && !FRAMED,
  isOpen: (): boolean => open,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  open(): void { if (networkScreen.offered) set(true); },
  close(): void { set(false); },
};

export function useNetworkScreenOpen(): boolean {
  return useSyncExternalStore(networkScreen.subscribe, networkScreen.isOpen, networkScreen.isOpen);
}
