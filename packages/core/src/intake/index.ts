// Transactions from outside: what a person pastes, and whether the wallet can take it.
//
// A smart wallet never signs a pasted transaction as it is. It cannot be a transaction's sender.
// The wallet takes the one contract call out of what was pasted, lets the network preview that
// call, and approves only that. Everything else in the paste is left behind.
//
// This module does the part that needs no transaction-format reader: what kind of text is it,
// and, from plain facts that the app's network adapter reads out of the data, accept or refuse.
import { parseAddress } from '../address/index.ts';
import { readTransfer } from '../decode/index.ts';
import type { Invocation } from '../decode/index.ts';
import type { TokenInfo } from '../network/index.ts';

/** Longest transaction data taken, in base64 characters. A single contract call is far below this. */
export const MAX_PASTE_CHARS = 16_384;

export type PasteProblem =
  | 'empty'
  | 'secret-key'          // never keep it on screen
  | 'too-long'
  | 'not-base64'
  | 'pay-link'            // a link that asks for a payment: Send does that
  | 'link-not-supported'
  | 'link-without-data'
  | 'other-network'
  | 'link-replace'        // a link that wants fields of the transaction replaced before signing
  | 'not-transaction-data'
  | 'fee-bump'
  | 'no-operation'
  | 'several-operations'
  | 'creates-contract'
  | 'not-a-contract-call';

export type PasteText =
  | { ok: true; data: string; from: 'text' | 'link'; notes: string[] }
  | { ok: false; problem: PasteProblem; message: string };

const no = (problem: PasteProblem, message: string): { ok: false; problem: PasteProblem; message: string } => ({ ok: false, problem, message });

const LINK = 'web+stellar:';

function checkData(text: string): PasteProblem | null {
  if (text.length > MAX_PASTE_CHARS) return 'too-long';
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4 !== 0) return 'not-base64';
  return null;
}

const DATA_MESSAGES: Record<'too-long' | 'not-base64', string> = {
  'too-long': 'This is too long to be one contract call. The wallet takes one call at a time.',
  'not-base64': 'This is not transaction data. Paste a transaction or a contract call in base64, or a web+stellar:tx link.',
};

/** One `name=value` list as a lookup. A name given twice keeps its first value. Null when a value is not readable. */
function linkFields(query: string): Map<string, string> | null {
  const fields = new Map<string, string>();
  for (const part of query.split('&')) {
    if (part === '') continue;
    const at = part.indexOf('=');
    const name = at < 0 ? part : part.slice(0, at);
    let value: string;
    try {
      value = decodeURIComponent(at < 0 ? '' : part.slice(at + 1));
    } catch {
      return null;
    }
    if (!fields.has(name)) fields.set(name, value);
  }
  return fields;
}

const SECRET_KEY_MESSAGE = 'This looks like a secret key, not a transaction. Never paste a secret key anywhere. If it is real, treat it as exposed.';

/**
 * Does the text have the shape of a secret key: S and 55 more characters of its alphabet? The
 * check value is not looked at, so a key with a letter wrong counts too, and so does one in
 * lower case, in groups, or over several lines. No transaction is that short, so nothing that
 * could be read as one is turned away by this.
 */
function hasSecretKeyShape(text: string): boolean {
  return /^S[A-Z2-7]{55}$/.test(text.replace(/[\s-]+/g, '').toUpperCase());
}

/**
 * What kind of text was pasted. Gives back the base64 data to read, or the reason it is refused.
 * `passphrase` is the passphrase of the network this wallet works on.
 */
export function readPaste(input: string, passphrase: string): PasteText {
  const text = input.trim();
  if (text === '') return no('empty', 'Paste a transaction.');
  const asKey = parseAddress(text);
  if (!asKey.ok && asKey.problem === 'secret-key') return no('secret-key', asKey.message);
  // The same shape with a letter wrong is still most of a secret key. It also happens to be
  // valid base64, so it must be caught here and not read on as data.
  if (hasSecretKeyShape(text)) return no('secret-key', SECRET_KEY_MESSAGE);

  if (text.toLowerCase().startsWith(LINK)) {
    const rest = text.slice(LINK.length);
    const mark = rest.indexOf('?');
    const operation = (mark < 0 ? rest : rest.slice(0, mark)).toLowerCase();
    if (operation === 'pay') return no('pay-link', 'This link asks for a payment. Use Send for that: it checks the recipient and the amount.');
    if (operation !== 'tx') return no('link-not-supported', 'This kind of link is not supported. The wallet takes web+stellar:tx links.');
    const fields = mark < 0 ? new Map<string, string>() : linkFields(rest.slice(mark + 1));
    if (!fields) return no('link-not-supported', 'This link cannot be read. It may be cut off.');
    if (fields.has('replace')) {
      return no('link-replace', 'This link asks for parts of the transaction to be filled in before signing. The wallet does not do that.');
    }
    // A link that names no network means the public network.
    const network = fields.get('network_passphrase');
    if (network === undefined) {
      return no('other-network', 'This link names no network, which means the public network. This wallet works on the test network only.');
    }
    if (network !== passphrase) return no('other-network', 'This link is for another network. This wallet works on the test network only.');
    // A plus sign that was not encoded arrives as it is, or as a space.
    const data = (fields.get('xdr') ?? '').replace(/ /g, '+').trim();
    if (data === '') return no('link-without-data', 'This link carries no transaction.');
    // A link can carry a secret key where its transaction belongs. It is turned away like a pasted one.
    if (hasSecretKeyShape(data)) return no('secret-key', SECRET_KEY_MESSAGE);
    const problem = checkData(data);
    if (problem) return no(problem, DATA_MESSAGES[problem as 'too-long' | 'not-base64']);
    const notes: string[] = [];
    if (fields.has('callback')) notes.push('The link asks for the signed transaction to be sent to an address of its own. The wallet never does that.');
    return { ok: true, data, from: 'link', notes };
  }

  const data = text.replace(/\s+/g, '');
  const problem = checkData(data);
  if (problem) return no(problem, DATA_MESSAGES[problem as 'too-long' | 'not-base64']);
  return { ok: true, data, from: 'text', notes: [] };
}

/** Plain facts about pasted transaction data. The app's network adapter reads them out of the data. */
export type PastedFacts =
  | { readable: false }
  | {
      readable: true;
      /** envelope: a whole transaction. call: a bare contract call. operation: one operation of a transaction, without the transaction. */
      form: 'envelope' | 'fee-bump' | 'call' | 'operation';
      /** How many operations the transaction has. 1 for a bare call. */
      operations: number;
      /** What the first operation is. */
      operation: 'contract-call' | 'create-contract' | 'upload-code' | 'other';
      /** The first operation's name as the network knows it, for the refusal sentence. */
      operationName: string;
      /** The contract call. Null when the first operation is not one. */
      call: Invocation | null;
      hasMemo: boolean;
      /** Approvals that came with the call. They are never used. */
      carriedApprovals: number;
      signatures: number;
      /** True when a lone operation names a sender of its own. It is never used. */
      hasSource?: boolean;
    };

export type PastedCheck =
  | {
      ok: true;
      form: 'envelope' | 'call' | 'operation';
      call: Invocation;
      /**
       * Set when the call is a plain payment of a listed token out of this wallet. Such a call is
       * reviewed as a payment, with the recipient checks and the spending limit of Send.
       */
      payment: { token: TokenInfo; to: string; units: bigint } | null;
      /** What of the paste is left behind, one sentence each. */
      notes: string[];
    }
  | { ok: false; problem: PasteProblem; message: string };

/** Can the wallet take what was pasted? Decided from the facts alone, before anything is asked of the network. */
export function checkPasted(facts: PastedFacts, context: { wallet: string; tokens: TokenInfo[] }): PastedCheck {
  if (!facts.readable) {
    return no('not-transaction-data', 'This is not a transaction the wallet can read. Paste a transaction or a contract call in base64, or a web+stellar:tx link.');
  }
  if (facts.form === 'fee-bump') {
    return no('fee-bump', 'This is a fee-bump transaction: a wrapper that only pays the fee of another one. Paste the transaction inside it.');
  }
  if (facts.operations === 0) return no('no-operation', 'This transaction does nothing: it has no operation.');
  if (facts.operations > 1) {
    return no('several-operations', `This transaction has ${facts.operations} operations. A smart wallet approves one contract call at a time.`);
  }
  if (facts.operation === 'create-contract' || facts.operation === 'upload-code') {
    return no('creates-contract', 'This transaction uploads or creates a contract. The wallet approves calls to contracts that exist, nothing else.');
  }
  if (facts.operation !== 'contract-call' || !facts.call) {
    return no('not-a-contract-call', `This is a "${facts.operationName.slice(0, 40)}" operation, not a contract call. A smart wallet cannot be the sender of one.`);
  }

  const notes: string[] = [];
  if (facts.form === 'envelope') {
    notes.push('The wallet took the one contract call out of the transaction. The sender, sequence number, fee and time limits of the transaction itself are not used.');
  }
  if (facts.hasSource) notes.push('The operation named a sender of its own. It is not used.');
  if (facts.hasMemo) notes.push('The transaction carried a memo. A memo is not carried over.');
  if (facts.signatures > 0) notes.push('The transaction was already signed by someone. Those signatures are not used.');
  if (facts.carriedApprovals > 0) notes.push('The approvals that came with the call are not used. The network\'s preview says what has to be approved.');

  const transfer = readTransfer(facts.call, context.tokens);
  const payment = transfer && transfer.token && transfer.from === context.wallet
    ? { token: transfer.token, to: transfer.to, units: transfer.units }
    : null;
  return { ok: true, form: facts.form, call: facts.call, payment, notes };
}
