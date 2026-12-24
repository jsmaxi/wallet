// How this browser shows the wallet: where the wallet panel is docked, how much it shows, whether
// amounts are hidden, whether the app is dark or light, whether buttons are flat or stand up, and what worth is counted in. Kept in the browser, per browser. These are preferences, not secrets,
// and nothing here is needed to open or use the wallet.
import { useSyncExternalStore } from 'react';

export type DockEdge = 'bottom' | 'top' | 'left' | 'right';
export type Density = 'condensed' | 'full';
/** Dark, light, or whatever the device is set to. */
export type ThemeChoice = 'system' | 'dark' | 'light';
/** What the worth of the balances is counted in: US dollars, as the price feed counts, or euros. */
export type Currency = 'USD' | 'EUR';
/** How buttons and their icons are drawn: flat, or standing up from the page with icons on small coins. */
export type Look = '2d' | '3d';
/** How a list of links in the DeFi Hub is shown: as lines, or as cards in two columns. */
export type HubView = 'list' | 'cards';

export type Prefs = {
  /** Where the wallet panel is docked. Null: not chosen yet, the app picks by the window's width. */
  edge: DockEdge | null;
  density: Density;
  /** Amounts are shown as dots on the first screen and in the wallet panel. */
  hidden: boolean;
  theme: ThemeChoice;
  /** Flat unless the person chose otherwise. Only the drawing of buttons and icons differs: every screen has the same parts in the same places. */
  look: Look;
  /** What worth and prices are shown in. */
  currency: Currency;
  /**
   * Whether a wallet panel that stands beside the page is open. Null: never opened or closed by hand,
   * so it stands open. A panel that lies over the page is not kept here: it always starts closed.
   */
  panelOpen: boolean | null;
  /** Balances that are empty or tiny are left off the first screen. The native token always has its line. */
  hideTinyBalances: boolean;
  /** Tiny amounts are left off the activity list. */
  hideTinyActivity: boolean;
  /** How the DeFi Hub shows its links. One choice for all of its kinds. */
  hubView: HubView;
};

const KEY = 'jayx/prefs/v1';
const DEFAULTS: Prefs = { edge: null, density: 'condensed', hidden: false, theme: 'system', look: '2d', currency: 'USD', panelOpen: null, hideTinyBalances: false, hideTinyActivity: false, hubView: 'list' };
const EDGES: readonly string[] = ['bottom', 'top', 'left', 'right'];

/** Only values the app knows are taken from what is stored. Anything else falls back to the default. */
function load(): Prefs {
  try {
    const stored: unknown = JSON.parse(globalThis.localStorage.getItem(KEY) ?? 'null');
    if (typeof stored !== 'object' || stored === null) return DEFAULTS;
    const { edge, density, hidden, theme, look, currency, panelOpen, hideTinyBalances, hideTinyActivity, hubView } = stored as Record<string, unknown>;
    return {
      edge: typeof edge === 'string' && EDGES.includes(edge) ? (edge as DockEdge) : null,
      density: density === 'full' ? 'full' : 'condensed',
      hidden: hidden === true,
      theme: theme === 'dark' || theme === 'light' ? theme : 'system',
      look: look === '3d' ? '3d' : '2d',
      // An earlier build counted in the tokens USDC and EURC. What was chosen then carries over.
      currency: currency === 'EUR' || currency === 'EURC' ? 'EUR' : 'USD',
      panelOpen: typeof panelOpen === 'boolean' ? panelOpen : null,
      hideTinyBalances: hideTinyBalances === true,
      hideTinyActivity: hideTinyActivity === true,
      hubView: hubView === 'cards' ? 'cards' : 'list',
    };
  } catch {
    return DEFAULTS;
  }
}

let current: Prefs = load();
const listeners = new Set<() => void>();

export const prefs = {
  getState: (): Prefs => current,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  /** Changes the named settings and keeps them. A browser that refuses to store them still uses them until the page is closed. */
  set(change: Partial<Prefs>): void {
    current = { ...current, ...change };
    try { globalThis.localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* shown, not kept */ }
    for (const listener of listeners) listener();
  },
};

export function usePrefs(): Prefs {
  return useSyncExternalStore(prefs.subscribe, prefs.getState, prefs.getState);
}

/** How buttons and icons are drawn right now. A part that draws one asks here, so a change shows at once on every screen. */
export function useLook(): Look {
  return usePrefs().look;
}

/** Below this width a side dock lies over the page. From it on, it is a panel beside the page. */
export const WIDE_WINDOW = 900;

/** The dock that is used: the chosen one, else the right side of a wide window and the bottom of a narrow one. */
export function dockFor(chosen: DockEdge | null, windowWidth: number): DockEdge {
  return chosen ?? (windowWidth >= WIDE_WINDOW ? 'right' : 'bottom');
}
