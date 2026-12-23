// A person's own list of tokens: the ones the wallet is built with, and the ones they added.
//
// Anyone can issue a token and give it any name, and anyone can send any token to any wallet. So a
// name proves nothing, a list written by someone else is that someone's claim, and what arrives
// unasked is not shown by itself. What identifies a token is its contract address, and for a
// classic asset the pair of its code and its issuer. This module decides what may join the list and
// in what form. Whoever reads the network hands the facts in: nothing here talks to anything.
import { parseAddress, truncateMiddle } from '../address/index.ts';
import type { TokenInfo } from '../network/index.ts';

/** The most tokens a person can add to one wallet's list. */
export const ADDED_TOKENS_MAX = 20;
/** The most contracts kept as "ignored". */
export const IGNORED_MAX = 200;
/** The most entries taken from one list. */
export const LIST_ENTRIES_MAX = 500;

// A token's short name as this wallet shows it: what a classic asset's code can be. No spaces, no
// signs, no letters from other scripts, so that it cannot carry a link or imitate another code.
const CODE = /^[A-Za-z0-9]{1,12}$/;
const SECRET = /^S[A-Z2-7]{55}$/;
const SITE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Words someone else wrote, cut down to letters, digits, spaces and hyphens. Null when nothing is left. */
function plainWords(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[^A-Za-z0-9 -]/g, ' ').replace(/ +/g, ' ').trim().slice(0, max).trim();
  return text === '' ? null : text;
}

const contractAddress = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const parsed = parseAddress(value);
  return parsed.ok && parsed.kind === 'contract' ? parsed.text : null;
};
const accountAddress = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const parsed = parseAddress(value);
  return parsed.ok && parsed.kind === 'account' ? parsed.text : null;
};
const wholeDecimals = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 18;

// ---------------------------------------------------------------------------------------------
// A published list of assets (the SEP-42 form)
// ---------------------------------------------------------------------------------------------

/** One entry of a published list, reduced to what this wallet uses. Everything in it is the list's claim. */
export type ListEntry = {
  contract: string;
  /** Null for an entry that names a contract only. */
  code: string | null;
  issuer: string | null;
  decimals: number | null;
  /** What the list calls the token and whose site it says it belongs to. Shown as the list's words. */
  name: string | null;
  site: string | null;
};

export type TokenList = {
  name: string;
  provider: string;
  description: string | null;
  entries: ListEntry[];
  /** How many entries of the list were left out because this wallet cannot use them. */
  leftOut: number;
};

export type TokenListRead =
  | { ok: true; list: TokenList }
  | { ok: false; problem: 'not-a-list' | 'other-network'; message: string };

/**
 * Reads a published list. Entries this wallet cannot use are left out and counted: no contract
 * address, an address in a wrong form, a code that is not a plain code, an issuer without a code,
 * decimals out of range, a second entry for the same contract, the network's own token.
 */
export function readTokenList(data: unknown, network: string): TokenListRead {
  const refused = (): TokenListRead => ({ ok: false, problem: 'not-a-list', message: 'What came back is not a list of assets.' });
  if (typeof data !== 'object' || data === null) return refused();
  const { name, provider, description, network: listNetwork, assets } = data as Record<string, unknown>;
  if (!Array.isArray(assets)) return refused();
  if (listNetwork !== undefined && listNetwork !== network) {
    return { ok: false, problem: 'other-network', message: 'This list is for another network.' };
  }
  const entries: ListEntry[] = [];
  const seen = new Set<string>();
  let leftOut = 0;
  for (const raw of assets) {
    if (entries.length >= LIST_ENTRIES_MAX) { leftOut += 1; continue; }
    const entry = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
    const contract = contractAddress(entry.contract);
    const hasCode = entry.code !== undefined && entry.code !== null;
    const hasIssuer = entry.issuer !== undefined && entry.issuer !== null;
    const code = hasCode && typeof entry.code === 'string' && CODE.test(entry.code) ? entry.code : null;
    const issuer = hasIssuer ? accountAddress(entry.issuer) : null;
    const decimalsGiven = entry.decimals !== undefined && entry.decimals !== null;
    const usable = contract !== null && !seen.has(contract)
      && (!hasCode || code !== null) && (!hasIssuer || (issuer !== null && code !== null))
      && (!decimalsGiven || wholeDecimals(entry.decimals))
      && !(code === 'native' && !hasIssuer);
    if (!usable || contract === null) { leftOut += 1; continue; }
    seen.add(contract);
    const site = typeof entry.domain === 'string' && entry.domain.length <= 253 && SITE.test(entry.domain.toLowerCase()) ? entry.domain.toLowerCase() : null;
    entries.push({
      contract, code, issuer, decimals: decimalsGiven ? entry.decimals as number : null,
      name: plainWords(entry.name, 32), site,
    });
  }
  return {
    ok: true,
    list: {
      name: plainWords(name, 30) ?? 'A list without a name', provider: plainWords(provider, 50) ?? 'not named',
      description: plainWords(description, 150), entries, leftOut,
    },
  };
}

/** The entries that match what was typed into a search field: by code, by what the list calls it, by issuer or by contract. */
export function searchTokenList(entries: ListEntry[], typed: string): ListEntry[] {
  const words = typed.trim().toLowerCase();
  if (words === '') return entries;
  return entries.filter((entry) => (entry.code ?? '').toLowerCase().includes(words)
    || (entry.name ?? '').toLowerCase().includes(words)
    || (entry.issuer ?? '').toLowerCase().startsWith(words)
    || entry.contract.toLowerCase().startsWith(words));
}

// ---------------------------------------------------------------------------------------------
// A token named by hand
// ---------------------------------------------------------------------------------------------

/** What a person can name a token by: its contract address, or a classic asset's code and issuer. */
export type TokenAsk = { kind: 'contract'; contract: string } | { kind: 'asset'; code: string; issuer: string };

export type TokenAskRead =
  | { ok: true; ask: TokenAsk }
  | { ok: false; problem: 'empty' | 'secret-key' | 'account' | 'not-a-token'; message: string };

/** Reads what was typed or pasted into "Add by address": `C…`, `CODE:G…` or `CODE-G…`. */
export function readTokenAsk(typed: string): TokenAskRead {
  const text = typed.replace(/\s+/g, '');
  if (text === '') return { ok: false, problem: 'empty', message: 'Paste a token\'s contract address, or a code and its issuer as CODE:ISSUER.' };
  if (SECRET.test(text.toUpperCase())) {
    return { ok: false, problem: 'secret-key', message: 'This looks like a secret key. Never paste a secret key anywhere. Nothing was kept.' };
  }
  const pair = /^([A-Za-z0-9]{1,12})[:-]([A-Za-z2-7]{56})$/.exec(text);
  if (pair) {
    const issuer = accountAddress(pair[2]);
    if (issuer !== null) return { ok: true, ask: { kind: 'asset', code: pair[1] as string, issuer } };
    return { ok: false, problem: 'not-a-token', message: 'The issuer after the code is not a valid account address.' };
  }
  const contract = contractAddress(text);
  if (contract !== null) return { ok: true, ask: { kind: 'contract', contract } };
  if (accountAddress(text) !== null) {
    return { ok: false, problem: 'account', message: 'This is an account address. A token is named by its contract address (C…), or by a code and its issuer as CODE:ISSUER.' };
  }
  return { ok: false, problem: 'not-a-token', message: 'This is not a contract address, and not a code with an issuer.' };
}

// ---------------------------------------------------------------------------------------------
// Checking a token against the network
// ---------------------------------------------------------------------------------------------

/** What someone says a token is: a list entry, or what was typed. Null where nothing was said. */
export type TokenCandidate = {
  contract: string;
  code: string | null;
  issuer: string | null;
  decimals: number | null;
  /** What the list calls it. Never used for a classic asset's name. */
  name: string | null;
  /** Where the candidate came from, for the record: a list's name, or 'typed'. */
  source: string;
};

/** What the network says is at the candidate's address. */
export type TokenFacts = {
  /**
   * 'asset': the network's built-in contract for a classic asset. 'contract': code of someone's own.
   * 'missing': nothing is there. 'unknown': the network did not answer.
   */
  kind: 'asset' | 'contract' | 'missing' | 'unknown';
  decimals: number | null;
  symbol: string | null;
  name: string | null;
  /**
   * For kind 'asset': the contract address the network derives from the code and issuer that the
   * contract gives as its name. Null when the name is not in that form.
   */
  assetContract: string | null;
};

export type TokenCaution = { code: 'same-code' | 'custom-contract'; title: string; detail: string };

export type TokenCheck =
  | { ok: true; token: TokenInfo; cautions: TokenCaution[] }
  | {
    ok: false;
    problem: 'already-listed' | 'full' | 'nothing-there' | 'no-contract-yet' | 'not-checked' | 'does-not-match' | 'not-a-token' | 'symbol-unusable';
    message: string;
  };

const ASSET_NAME = /^([A-Za-z0-9]{1,12}):(G[A-Z2-7]{55})$/;

/**
 * Whether a candidate may join the list, decided from what the network says about it.
 * `listed` is the whole list as it stands, built-in and added. `now` goes into the record.
 */
export function checkToken(candidate: TokenCandidate, facts: TokenFacts, context: { listed: TokenInfo[]; now: number }): TokenCheck {
  const no = (problem: Extract<TokenCheck, { ok: false }>['problem'], message: string): TokenCheck => ({ ok: false, problem, message });
  const { listed } = context;
  if (listed.some((token) => token.contract === candidate.contract)) return no('already-listed', 'This token is on your list already.');
  if (listed.filter((token) => token.added).length >= ADDED_TOKENS_MAX) {
    return no('full', `A list holds at most ${ADDED_TOKENS_MAX} added tokens. Remove one first.`);
  }
  if (facts.kind === 'unknown') return no('not-checked', 'The network did not answer, so the token could not be checked. Try again.');
  if (facts.kind === 'missing') {
    return candidate.issuer !== null
      ? no('no-contract-yet', 'This asset has no contract on the network yet. A smart wallet holds a classic asset through its contract, so it cannot be added until someone has set that contract up.')
      : no('nothing-there', 'There is nothing at this address on the network.');
  }
  if (!wholeDecimals(facts.decimals)) return no('not-a-token', 'What is at this address does not answer like a token.');
  if (candidate.decimals !== null && candidate.decimals !== facts.decimals) {
    return no('does-not-match', `The list says this token counts with ${candidate.decimals} decimals. The network says ${facts.decimals}.`);
  }

  let token: TokenInfo;
  const cautions: TokenCaution[] = [];
  if (facts.kind === 'asset') {
    // The built-in asset contract names itself CODE:ISSUER, and its address follows from that pair.
    const named = ASSET_NAME.exec(facts.name ?? '');
    if (!named || facts.assetContract !== candidate.contract) {
      return no('does-not-match', 'The contract at this address does not belong to the asset it names. Nothing was added.');
    }
    const code = named[1] as string;
    const issuer = named[2] as string;
    if ((candidate.code !== null && candidate.code !== code) || (candidate.issuer !== null && candidate.issuer !== issuer)) {
      return no('does-not-match', `This contract belongs to ${code} of the issuer ${truncateMiddle(issuer)}, not to what was named. Nothing was added.`);
    }
    token = { contract: candidate.contract, symbol: code, name: code, decimals: facts.decimals, native: false, issuer, added: { kind: 'asset', source: candidate.source, at: context.now } };
  } else {
    if (candidate.issuer !== null) {
      return no('does-not-match', 'This was named as a classic asset, but the contract at the address is someone\'s own code. Nothing was added.');
    }
    const symbol = facts.symbol ?? '';
    if (!CODE.test(symbol)) {
      return no('symbol-unusable', 'The short name this contract gives itself is not a plain code of 1 to 12 letters and digits, so it cannot be shown safely.');
    }
    if (candidate.code !== null && candidate.code !== symbol) {
      return no('does-not-match', `The list calls this token ${candidate.code}. The contract calls itself ${symbol}. Nothing was added.`);
    }
    token = {
      contract: candidate.contract, symbol, name: plainWords(facts.name, 32) ?? symbol, decimals: facts.decimals, native: false,
      added: { kind: 'contract', source: candidate.source, at: context.now },
    };
    cautions.push({
      code: 'custom-contract', title: 'This is a custom contract, not a classic asset.',
      detail: 'Its own code decides what a balance and a payment mean, and it chose its name itself. The fee sponsor does not pay to send it. Only add it if you know where it comes from.',
    });
  }
  const twin = listed.find((other) => other.symbol.toLowerCase() === token.symbol.toLowerCase());
  if (twin) {
    cautions.unshift({
      code: 'same-code', title: `Another ${twin.symbol} is on your list already.`,
      detail: token.added?.kind === 'asset'
        ? `This one comes from a different issuer, ${truncateMiddle(token.issuer ?? '')}. Anyone can issue a token under any code. The two are different tokens, and this one gets no price.`
        : `This one is a custom contract, ${truncateMiddle(token.contract)}, that chose the same name. The two are different tokens, and this one gets no price.`,
    });
  }
  return { ok: true, token, cautions };
}

/**
 * What tells this token apart from another with the same code: the short issuer of a classic
 * asset, or the short contract address. Null for a built-in token whose code is the only one of
 * its kind on the list.
 */
export function tokenOrigin(token: TokenInfo, list: TokenInfo[]): string | null {
  const origin = truncateMiddle(token.issuer ?? token.contract);
  if (token.added) return origin;
  if (token.native) return null;
  return list.some((other) => other.contract !== token.contract && other.symbol.toLowerCase() === token.symbol.toLowerCase()) ? origin : null;
}

/**
 * What a token is on the network. The network's own token. A classic asset: an issuer's asset that
 * the network itself keeps, reached through the contract the network gives every asset. Or a
 * contract: a token that is a program of its own, written by whoever made it.
 */
export type TokenKind = 'native' | 'asset' | 'contract';

export function tokenKind(token: TokenInfo): TokenKind {
  if (token.native) return 'native';
  if (token.added) return token.added.kind;
  return token.issuer ? 'asset' : 'contract';
}

/**
 * Whether the fee sponsor pays for a call of this kind on this token, as the app knows it: any of
 * the two on a built-in token, a payment of an added classic asset, nothing on a custom contract.
 * The sponsor decides for itself in any case.
 */
export function sponsorPaysToken(token: TokenInfo, call: 'transfer' | 'approve'): boolean {
  if (!token.added) return true;
  return token.added.kind === 'asset' && call === 'transfer';
}

// ---------------------------------------------------------------------------------------------
// The list itself
// ---------------------------------------------------------------------------------------------

/** What is kept between visits, in a form that can be stored as text. */
export type TokensSaved = {
  added: { contract: string; symbol: string; name: string; decimals: number; issuer: string | null; kind: 'asset' | 'contract'; source: string; at: number }[];
  hidden: string[];
  ignored: string[];
};

export type TokensState = {
  /** Built-in tokens first, then the added ones in the order they were added. */
  all: TokenInfo[];
  /** The same without the hidden ones. */
  shown: TokenInfo[];
  added: TokenInfo[];
  hidden: readonly string[];
  /** Contracts the person chose not to hear about again. */
  ignored: readonly string[];
};

export type TokenChange = { ok: true } | { ok: false; problem: 'already-listed' | 'full' | 'not-valid' | 'not-found' | 'cannot-hide'; message: string };

export interface Tokens {
  /** The same object until something changes. */
  getState(): TokensState;
  subscribe(listener: () => void): () => void;
  /** Adds a token that passed `checkToken`. Its form is checked once more. */
  add(token: TokenInfo): TokenChange;
  /** Takes an added token off the list. Built-in tokens stay. */
  remove(contract: string): TokenChange;
  /** Hides a token or shows it again. The network's own token cannot be hidden. */
  setHidden(contract: string, hidden: boolean): TokenChange;
  /** Hides every token that can be hidden, or shows them all again. One change, heard and kept once. */
  setAllHidden(hidden: boolean): void;
  /** Remembers that the person does not want to hear about this contract. */
  ignore(contract: string): void;
}

/** One saved token, checked like something a stranger typed. Null when it does not pass. */
function savedToken(raw: unknown): TokenInfo | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { contract, symbol, name, decimals, issuer, kind, source, at } = raw as Record<string, unknown>;
  const address = contractAddress(contract);
  if (address === null || typeof symbol !== 'string' || !CODE.test(symbol) || !wholeDecimals(decimals)) return null;
  if (kind !== 'asset' && kind !== 'contract') return null;
  const from = issuer === null || issuer === undefined ? null : accountAddress(issuer);
  if ((kind === 'asset') !== (from !== null)) return null;
  const token: TokenInfo = {
    contract: address, symbol, name: plainWords(name, 32) ?? symbol, decimals, native: false,
    added: { kind, source: plainWords(source, 50) ?? 'typed', at: typeof at === 'number' && Number.isFinite(at) ? at : 0 },
  };
  if (from !== null) token.issuer = from;
  return token;
}

/**
 * Reads a saved list back. Storage can be edited by hand, so every part is checked, and what does
 * not pass is left out: a token in a wrong form, a second entry for a contract, a built-in token
 * among the added ones, anything past the longest list, a hidden mark on a token that is not there.
 */
export function readTokens(saved: unknown, builtIn: TokenInfo[]): { added: TokenInfo[]; hidden: string[]; ignored: string[] } {
  const record = typeof saved === 'object' && saved !== null ? saved as Record<string, unknown> : {};
  const added: TokenInfo[] = [];
  const taken = new Set(builtIn.map((token) => token.contract));
  for (const raw of Array.isArray(record.added) ? record.added : []) {
    if (added.length >= ADDED_TOKENS_MAX) break;
    const token = savedToken(raw);
    if (!token || taken.has(token.contract)) continue;
    taken.add(token.contract);
    added.push(token);
  }
  const canHide = new Set([...builtIn.filter((token) => !token.native), ...added].map((token) => token.contract));
  const hidden = [...new Set((Array.isArray(record.hidden) ? record.hidden : []).filter((item): item is string => typeof item === 'string' && canHide.has(item)))];
  const ignored: string[] = [];
  for (const raw of Array.isArray(record.ignored) ? record.ignored : []) {
    const address = contractAddress(raw);
    if (address !== null && !taken.has(address) && !ignored.includes(address) && ignored.length < IGNORED_MAX) ignored.push(address);
  }
  return { added, hidden, ignored };
}

export type TokensOptions = {
  /** The tokens the wallet is built with. They stay first and cannot be removed. */
  builtIn: TokenInfo[];
  /** What an earlier visit kept, if anything. Checked before use. */
  saved?: unknown;
  /** Called with what to keep whenever the list changes. */
  onSave?: (saved: TokensSaved) => void;
};

export function createTokens(options: TokensOptions): Tokens {
  const { builtIn } = options;
  let { added, hidden, ignored } = readTokens(options.saved, builtIn);
  const listeners = new Set<() => void>();

  const view = (): TokensState => {
    const all = [...builtIn, ...added];
    return { all, shown: all.filter((token) => !hidden.includes(token.contract)), added, hidden, ignored };
  };
  let state = view();

  function changed(): void {
    state = view();
    if (options.onSave) {
      try {
        options.onSave({
          added: added.map((token) => ({
            contract: token.contract, symbol: token.symbol, name: token.name, decimals: token.decimals, issuer: token.issuer ?? null,
            kind: token.added?.kind ?? 'contract', source: token.added?.source ?? 'typed', at: token.added?.at ?? 0,
          })),
          hidden: [...hidden], ignored: [...ignored],
        });
      } catch { /* shown, not kept */ }
    }
    for (const listener of [...listeners]) listener();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    add(token) {
      if (state.all.some((listed) => listed.contract === token.contract)) return { ok: false, problem: 'already-listed', message: 'This token is on your list already.' };
      if (added.length >= ADDED_TOKENS_MAX) return { ok: false, problem: 'full', message: `A list holds at most ${ADDED_TOKENS_MAX} added tokens. Remove one first.` };
      // Through the same door as a saved token, so that nothing joins the list in a form that would not be read back.
      const checked = token.added ? savedToken({
        contract: token.contract, symbol: token.symbol, name: token.name, decimals: token.decimals, issuer: token.issuer ?? null,
        kind: token.added.kind, source: token.added.source, at: token.added.at,
      }) : null;
      if (!checked) return { ok: false, problem: 'not-valid', message: 'This token is not in a form the list can hold.' };
      added = [...added, checked];
      ignored = ignored.filter((contract) => contract !== checked.contract);
      changed();
      return { ok: true };
    },
    remove(contract) {
      if (!added.some((token) => token.contract === contract)) return { ok: false, problem: 'not-found', message: 'This token is not one you added.' };
      added = added.filter((token) => token.contract !== contract);
      hidden = hidden.filter((item) => item !== contract);
      changed();
      return { ok: true };
    },
    setHidden(contract, hide) {
      const token = state.all.find((listed) => listed.contract === contract);
      if (!token) return { ok: false, problem: 'not-found', message: 'This token is not on your list.' };
      if (token.native && hide) return { ok: false, problem: 'cannot-hide', message: `${token.symbol} is the network's own token and always shows.` };
      if (hidden.includes(contract) === hide) return { ok: true };
      hidden = hide ? [...hidden, contract] : hidden.filter((item) => item !== contract);
      changed();
      return { ok: true };
    },
    setAllHidden(hide) {
      const next = hide ? state.all.filter((token) => !token.native).map((token) => token.contract) : [];
      if (next.length === hidden.length && next.every((contract) => hidden.includes(contract))) return;
      hidden = next;
      changed();
    },
    ignore(contract) {
      const address = contractAddress(contract);
      if (address === null || ignored.includes(address) || state.all.some((token) => token.contract === address)) return;
      ignored = [...ignored, address].slice(-IGNORED_MAX);
      changed();
    },
  };
}
