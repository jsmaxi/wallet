// The screen that was open, kept for this tab, so that loading the page again comes back to it.
//
// Only screens that show things are kept: lists, settings, texts. A screen on which something is being
// prepared, signed or sent is never kept, and a reload there starts clean.
// It lives in the tab's own storage. It is gone when the tab closes, and no other tab sees it.
// A screen of a wallet is kept together with that wallet's address and comes back for that wallet only.
import { siteWindow } from './adapters/siteWindow';
import { FRAMED } from './framed';
import { HUB_GROUP_IDS } from './hubList';
import type { HubGroupId } from './hubList';

const KEY = 'jayx/screen/v1';
const OVER = ['about', 'terms', 'privacy', 'network'] as const;
const UNDER = ['wallets', 'receive', 'security', 'post-quantum', 'funds', 'contacts', 'tokens', 'hub'] as const;

/** A screen that lies over whatever else is open, with or without a wallet. */
export type ScreenOver = typeof OVER[number];
/** A screen of the open wallet. */
export type ScreenUnder = typeof UNDER[number];
export type KeptScreens = {
  over: ScreenOver | null;
  /** `group`: the kind the DeFi Hub was open at. Null for every other screen. */
  under: { wallet: string; screen: ScreenUnder; group: HubGroupId | null } | null;
};

const NOTHING: KeptScreens = { over: null, under: null };
// A window that a site opened shows that site's request and nothing else. Nothing is kept or brought back there.
const used = !siteWindow && !FRAMED;

function storage(): { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void } | null {
  try {
    return (globalThis as any).sessionStorage ?? null;
  } catch {
    return null;
  }
}

function read(): KeptScreens {
  if (!used) return NOTHING;
  try {
    const stored: unknown = JSON.parse(storage()?.getItem(KEY) ?? 'null');
    if (stored === null || typeof stored !== 'object') return NOTHING;
    const { over, under } = stored as Record<string, unknown>;
    const lying = OVER.find((name) => name === over) ?? null;
    if (under === null || typeof under !== 'object') return { over: lying, under: null };
    const { wallet, screen, group } = under as Record<string, unknown>;
    const name = UNDER.find((known) => known === screen);
    if (typeof wallet !== 'string' || wallet.length > 80 || name === undefined) return { over: lying, under: null };
    const kind = HUB_GROUP_IDS.find((id) => id === group) ?? null;
    // The hub without a known kind has nothing to open at.
    if (name === 'hub' && kind === null) return { over: lying, under: null };
    return { over: lying, under: { wallet, screen: name, group: name === 'hub' ? kind : null } };
  } catch {
    return NOTHING;
  }
}

/** What was open when this page was loaded. Read once, before the first screen is drawn. */
export const CAME_BACK: KeptScreens = read();

let last: string | null = null;

/** Keeps what is open now. Nothing open: nothing is kept. A browser that refuses is left alone. */
export function keepScreens(open: KeptScreens): void {
  if (!used) return;
  const text = open.over === null && open.under === null ? '' : JSON.stringify(open);
  if (text === last) return;
  last = text;
  try {
    if (text === '') storage()?.removeItem(KEY);
    else storage()?.setItem(KEY, text);
  } catch {
    // Without the tab's storage a reload starts on the first screen, as it did before.
  }
}
