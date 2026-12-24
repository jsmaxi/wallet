// A site asks the wallet: the browser side of it.
//
// A site that wants something opens this app's own address, ending in #ask, in a new window.
// That window says "ready" to the page that opened it, takes one request from it, and answers
// once. What the request is, and whether it is taken, is decided by the engine (`requests`).
// This file only moves messages, under three rules:
//
// - Who is asking is the address the browser reports for the sender (`event.origin`). Nothing a
//   message says about itself is used for that.
// - Only the window that opened this one is listened to, and it gets one request. Anything
//   after that is ignored.
// - An answer goes to that site's address and to no other. The first "ready" is the only
//   message sent without knowing the address, and it carries nothing.
import { REFUSED_MESSAGE, SITE_CHANNEL, SITE_CODES, SITE_READY, TESTNET, readSite, readSiteRequest, siteError, siteResult } from '@jayx/core';
import type { Site, SiteAnswer, SiteCode, SiteRequest } from '@jayx/core';
import { FRAMED } from '../framed';
import { NETWORK } from '../network';

/** The requests a person has to decide on. The other two are answered at once. */
export type DecidedRequest = Extract<SiteRequest, { method: 'getAddress' | 'submitOperations' }>;

export type SiteWindowState =
  /** The window is open and the site has not sent its request yet. */
  | { status: 'waiting' }
  | { status: 'asked'; site: Site; request: DecidedRequest }
  /** The one answer has been sent. `told` says what the site was told, in plain words. */
  | { status: 'answered'; site: Site; told: 'done' | 'refused' | 'not-taken'; message: string }
  /** No request can come any more, and nothing was answered. */
  | { status: 'lost'; message: string };

export type SiteWindow = {
  getState: () => SiteWindowState;
  subscribe: (listener: () => void) => () => void;
  /** Answers the request with a result. Only while a request is open. */
  answer: (result: Record<string, unknown>) => void;
  /** Answers that the request was refused. A site is never told why. */
  refuse: () => void;
  /** Answers that the request could not be carried out. An error answer means: nothing was sent. */
  fail: (code: SiteCode, message: string) => void;
  /** Closes this window. A browser may not allow it: the screen then says to close it by hand. */
  close: () => void;
};

const READY_EVERY_MS = 250;
const GIVE_UP_AFTER_MS = 20_000;

type Peer = { postMessage: (message: unknown, target: string) => void; closed?: boolean };
type Incoming = { source: unknown; origin: unknown; data: unknown };

function browserWindow(): any {
  const page = globalThis as any;
  return page.window && page.document ? page.window : null;
}

/** True when this app was opened by another page in order to ask it something. */
export function isAskWindow(): boolean {
  const page = browserWindow();
  return Boolean(page && !FRAMED && page.opener && page.location && page.location.hash === '#ask');
}

function createSiteWindow(page: any): SiteWindow {
  const opener = page.opener as Peer;
  let state: SiteWindowState = { status: 'waiting' };
  const listeners = new Set<() => void>();
  const set = (next: SiteWindowState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const send = (answer: SiteAnswer, site: Site) => {
    try {
      opener.postMessage(answer, site.origin);
    } catch {
      // The page that asked is gone. There is no one left to tell.
    }
  };

  let waited = 0;
  const calling = page.setInterval(() => {
    waited += READY_EVERY_MS;
    let gone = false;
    try {
      gone = opener.closed === true;
      // "*": the address of the page that opened this window is not known yet, and "ready" says nothing.
      if (!gone) opener.postMessage(SITE_READY, '*');
    } catch {
      gone = true;
    }
    if (gone || waited >= GIVE_UP_AFTER_MS) {
      page.clearInterval(calling);
      if (state.status === 'waiting') {
        set({ status: 'lost', message: gone ? 'The page that opened this window is gone.' : 'The page that opened this window did not send a request.' });
      }
    }
  }, READY_EVERY_MS);

  page.addEventListener('message', (event: Incoming) => {
    if (event.source !== opener || state.status !== 'waiting') return;
    const data = event.data as { channel?: unknown } | null;
    // Other things travel on this channel of the browser too. They are not for the wallet.
    if (typeof data !== 'object' || data === null || data.channel !== SITE_CHANNEL) return;
    page.clearInterval(calling);

    const checked = readSite(event.origin);
    if (!checked.ok) {
      // A page without a usable address cannot be named to the person, and cannot be answered safely.
      set({ status: 'lost', message: checked.message });
      return;
    }
    const site = checked.site;
    const read = readSiteRequest(data, { passphrase: NETWORK.passphrase });
    if (!read.ok) {
      if (read.id !== null) send(siteError(read.id, read.code, read.message), site);
      set({ status: 'answered', site, told: 'not-taken', message: read.message });
      return;
    }
    const request = read.request;
    if (request.method === 'getNetwork') {
      // Which network this wallet is on is public: it is on the test network and nothing else.
      send(siteResult(request.id, { network: NETWORK.passphrase === TESTNET.passphrase ? 'TESTNET' : 'STANDALONE', networkPassphrase: NETWORK.passphrase }), site);
      set({ status: 'answered', site, told: 'done', message: 'The site asked which network this wallet uses. It was told: the test network.' });
      return;
    }
    if (request.method === 'getOperationsStatus') {
      // The wallet keeps no list of requests between windows. It answers each one when it is done.
      const message = 'This wallet reports what became of a request in its answer to that request. It keeps no list to ask later.';
      send(siteError(request.id, SITE_CODES.unknownRequest, message), site);
      set({ status: 'answered', site, told: 'not-taken', message });
      return;
    }
    set({ status: 'asked', site, request });
  });

  // Closing the window is a refusal. The site is told, when the browser still lets it be told.
  page.addEventListener('pagehide', () => {
    if (state.status === 'asked') send(siteError(state.request.id, SITE_CODES.refused, REFUSED_MESSAGE), state.site);
  });

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    answer: (result) => {
      if (state.status !== 'asked') return;
      send(siteResult(state.request.id, result), state.site);
      set({ status: 'answered', site: state.site, told: 'done', message: '' });
    },
    refuse: () => {
      if (state.status !== 'asked') return;
      send(siteError(state.request.id, SITE_CODES.refused, REFUSED_MESSAGE), state.site);
      set({ status: 'answered', site: state.site, told: 'refused', message: '' });
    },
    fail: (code, message) => {
      if (state.status !== 'asked') return;
      send(siteError(state.request.id, code, message), state.site);
      set({ status: 'answered', site: state.site, told: 'not-taken', message });
    },
    close: () => {
      try {
        page.close();
      } catch {
        // Not allowed. The screen says to close the window by hand.
      }
    },
  };
}

/** Set when this app runs in a window a site opened to ask it something. Made once, before the first screen. */
export const siteWindow: SiteWindow | null = isAskWindow() ? createSiteWindow(browserWindow()) : null;
