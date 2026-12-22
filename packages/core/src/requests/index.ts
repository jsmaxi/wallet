// A site asks the wallet for something.
//
// The site opens the wallet's own address in a window and sends it one message. This module
// decides, from plain data, what that message is and whether the wallet takes it. Nothing here
// touches a browser: the app's adapter hands over the message and the site's address exactly as
// the browser reported them.
//
// The methods and answer codes follow the web wallet interface of the Stellar ecosystem
// (SEP-43) with the additions proposed for contract accounts: a site names the operations, and
// the wallet builds, signs and sends the transaction. That proposal is a draft. If it changes,
// this file and the demo site's client are the two places to change.
import { checkPasted, MAX_PASTE_CHARS } from '../intake/index.ts';
import type { PastedFacts } from '../intake/index.ts';
import type { TokenInfo } from '../network/index.ts';

/** Marks a message as part of this exchange. Anything else on the browser's message channel is ignored. */
export const SITE_CHANNEL = 'jayx-wallet/1';

/** The interface's answer codes. */
export const SITE_CODES = {
  internal: -1,
  /** Something outside the wallet failed: the network or the fee sponsor. */
  service: -2,
  invalid: -3,
  /** The person said no, or a rule of the wallet did. A site is not told which. */
  refused: -4,
  /** A well-formed request that this wallet does not offer for this account. */
  unsupported: -5,
  unknownRequest: -6,
} as const;
export type SiteCode = (typeof SITE_CODES)[keyof typeof SITE_CODES];

/** A site, named by the address the browser reports for it. */
export type Site = {
  /** Scheme, host and port, for example `https://example.org`. This is what the person is shown. */
  origin: string;
  host: string;
  /** True for a page on this same computer (`localhost`). */
  local: boolean;
  /** True when the name holds letters from outside the plain alphabet, written in their encoded form. Such a name can imitate another. */
  encoded: boolean;
};

export type SiteCheck = { ok: true; site: Site } | { ok: false; message: string };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Is this an address a site can be known by? `origin` is what the browser reported for the
 * sender of a message, never something the message says about itself.
 */
export function readSite(origin: unknown): SiteCheck {
  // A page without an address of its own (a local file, a sandboxed frame) reports "null".
  if (typeof origin !== 'string' || origin === 'null' || origin === '') {
    return { ok: false, message: 'The page that asked has no address of its own, so the wallet cannot say who is asking.' };
  }
  const parts = /^(https?):\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?$/.exec(origin);
  if (!parts) return { ok: false, message: 'The address of the page that asked cannot be read.' };
  const host = parts[2] as string;
  const local = LOCAL_HOSTS.has(host) || host.endsWith('.localhost');
  if (parts[1] === 'http' && !local) {
    return { ok: false, message: 'The page that asked is not on a secure address (https). Anyone on the way could have changed what it sends.' };
  }
  return { ok: true, site: { origin, host, local, encoded: host.split('.').some((label) => label.startsWith('xn--')) } };
}

export type SiteRequest =
  | { id: string; method: 'getAddress' }
  | { id: string; method: 'getNetwork' }
  | {
      id: string; method: 'submitOperations';
      /** The one operation, in base64. */
      operation: string;
      /** The account the site meant, when it named one. */
      address: string | null;
      /** The site's own name for this request, when it gave one. */
      requestId: string | null;
    }
  | { id: string; method: 'getOperationsStatus'; requestId: string };

export type SiteRefusal = { ok: false; id: string | null; code: SiteCode; message: string };
export type SiteRequestRead = { ok: true; request: SiteRequest } | SiteRefusal;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isName = (value: unknown, longest: number): value is string => typeof value === 'string' && value.length >= 1 && value.length <= longest;

/** Methods of the interface that need the account to sign as a classic account does. A contract account cannot. */
const NOT_FOR_THIS_ACCOUNT: Record<string, string> = {
  signTransaction: 'A contract account cannot sign a whole transaction. Use submitOperations.',
  signAuthEntry: 'This wallet sends what it signs itself. Use submitOperations.',
  signMessage: 'Signing a message is not defined for a contract account.',
};

/**
 * Reads one message from a site into a request, or into the refusal to answer it with.
 * `id` in a refusal is the id to answer under, or null when the message carried none that can be used.
 */
export function readSiteRequest(message: unknown, context: { passphrase: string }): SiteRequestRead {
  const no = (id: string | null, code: SiteCode, text: string): SiteRefusal => ({ ok: false, id, code, message: text });
  if (!isRecord(message) || message.channel !== SITE_CHANNEL || message.type !== 'request') {
    return no(null, SITE_CODES.invalid, 'This is not a request to the wallet.');
  }
  if (!isName(message.id, 64)) return no(null, SITE_CODES.invalid, 'The request has no usable id.');
  const id = message.id;
  const method = message.method;
  if (typeof method !== 'string') return no(id, SITE_CODES.invalid, 'The request names no method.');
  const params = message.params === undefined ? {} : message.params;
  if (!isRecord(params)) return no(id, SITE_CODES.invalid, 'The request\'s parameters cannot be read.');

  if (method === 'getAddress') return { ok: true, request: { id, method } };
  if (method === 'getNetwork') return { ok: true, request: { id, method } };

  if (method === 'getOperationsStatus') {
    if (!isName(params.requestId, 128)) return no(id, SITE_CODES.invalid, 'A request id is a text of 1 to 128 characters.');
    return { ok: true, request: { id, method, requestId: params.requestId } };
  }

  if (method === 'submitOperations') {
    const operations = params.operations;
    if (!Array.isArray(operations) || operations.length === 0) return no(id, SITE_CODES.invalid, 'The request holds no operation.');
    if (operations.length > 1) return no(id, SITE_CODES.unsupported, 'This wallet takes one operation at a time.');
    const operation: unknown = operations[0];
    if (typeof operation !== 'string' || operation.length > MAX_PASTE_CHARS || operation.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(operation)) {
      return no(id, SITE_CODES.invalid, 'The operation is not readable data.');
    }
    const opts = params.opts === undefined ? {} : params.opts;
    if (!isRecord(opts)) return no(id, SITE_CODES.invalid, 'The request\'s options cannot be read.');
    if (opts.networkPassphrase !== undefined && opts.networkPassphrase !== context.passphrase) {
      return no(id, SITE_CODES.unsupported, 'This wallet works on the test network only.');
    }
    if (opts.address !== undefined && typeof opts.address !== 'string') return no(id, SITE_CODES.invalid, 'The account named in the request cannot be read.');
    if (opts.memo !== undefined) return no(id, SITE_CODES.unsupported, 'A memo cannot go with a contract call.');
    if (opts.preconditions !== undefined) return no(id, SITE_CODES.unsupported, 'This wallet does not take conditions for a transaction.');
    if (opts.requestId !== undefined && !isName(opts.requestId, 128)) return no(id, SITE_CODES.invalid, 'A request id is a text of 1 to 128 characters.');
    return {
      ok: true,
      request: {
        id, method, operation,
        address: typeof opts.address === 'string' ? opts.address : null,
        requestId: typeof opts.requestId === 'string' ? opts.requestId : null,
      },
    };
  }

  // Looked up by its own entries only: a method named like something every object has is unknown too.
  const reason = Object.hasOwn(NOT_FOR_THIS_ACCOUNT, method) ? NOT_FOR_THIS_ACCOUNT[method] : undefined;
  return no(id, SITE_CODES.unsupported, reason ?? 'This wallet does not know this method.');
}

export type AskedCheck = { ok: true } | { ok: false; code: SiteCode; message: string };

/**
 * Can the wallet take the operation a site sent? Decided from the facts the app's network
 * adapter read out of it, before anything is asked of the network. A site is held to the
 * interface more strictly than a person who pastes: what it sends must be exactly one bare
 * contract call for this wallet.
 *
 * Two of the answers depend on which wallet is open here: a request that names another account,
 * and a payment out of this wallet. If a site were told those apart from a plain no, it could
 * test a guessed address without ever asking for it. So both come back as `refused`, and the
 * app sends that answer only when the person closes the request, as with any other no.
 */
export function checkAsked(facts: PastedFacts, context: { wallet: string; tokens: TokenInfo[]; address: string | null }): AskedCheck {
  const no = (code: SiteCode, message: string): AskedCheck => ({ ok: false, code, message });
  // First everything that can be said from the request alone, whichever wallet is open.
  if (!facts.readable || facts.form !== 'operation') return no(SITE_CODES.invalid, 'The data is not one operation.');
  if (facts.hasSource) return no(SITE_CODES.invalid, 'The operation names a sender of its own. The wallet decides who sends.');
  if (facts.carriedApprovals > 0) return no(SITE_CODES.invalid, 'The operation came with approvals attached. The wallet makes its own.');
  if (facts.operation !== 'contract-call' || !facts.call) {
    return no(SITE_CODES.unsupported, 'A contract account approves calls to contracts that exist, and nothing else.');
  }
  const checked = checkPasted(facts, { wallet: context.wallet, tokens: context.tokens });
  if (!checked.ok) return no(SITE_CODES.invalid, checked.message);
  // Then the two that depend on this wallet. They come last, so that no earlier answer differs with the wallet.
  if (context.address !== null && context.address !== context.wallet) {
    return no(SITE_CODES.refused, 'The request is for another account than the one this wallet has open.');
  }
  // A payment has checks of its own (the recipient, the spending limit) that only Send makes.
  if (checked.payment) return no(SITE_CODES.refused, 'A payment out of the wallet is made in the wallet itself, with Send, not on a site\'s request.');
  return { ok: true };
}

export type SiteAnswer =
  | { channel: string; type: 'answer'; id: string; result: Record<string, unknown> }
  | { channel: string; type: 'answer'; id: string; error: { code: SiteCode; message: string } };

/** The first thing the wallet's window says to the page that opened it. It carries nothing. */
export const SITE_READY: { channel: string; type: 'ready' } = { channel: SITE_CHANNEL, type: 'ready' };

export const siteResult = (id: string, result: Record<string, unknown>): SiteAnswer => ({ channel: SITE_CHANNEL, type: 'answer', id, result });
export const siteError = (id: string, code: SiteCode, message: string): SiteAnswer => ({ channel: SITE_CHANNEL, type: 'answer', id, error: { code, message } });

/** What a site is told when a request ends without being carried out. Never the reason. */
export const REFUSED_MESSAGE = 'The request was refused in the wallet.';

/** What became of operations the wallet sent, in the interface's words. */
export type OperationsOutcome = { requestId: string; status: 'pending' | 'success' | 'failed'; txHash?: string };
