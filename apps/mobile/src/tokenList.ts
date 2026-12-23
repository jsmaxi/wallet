// The open wallet's own token list: the tokens the wallet is built with and the ones the person
// added. Kept on this browser, per wallet. Nothing of it is stored on the network or sent anywhere:
// another browser shows the built-in tokens until the person adds theirs again there. What a wallet
// holds is on the network either way.
import { useCallback, useSyncExternalStore } from 'react';
import { TESTNET, checkToken, createTokens, readTokenList } from '@jayx/core';
import type { ListEntry, TokenAsk, TokenCandidate, TokenCheck, TokenInfo, TokenList, TokenListSource, Tokens, TokensState } from '@jayx/core';
import { assetContract, readTokenFacts } from './adapters/stellar';

const keyOf = (wallet: string): string => `jayx/tokens/v1/${wallet}`;
const stores = new Map<string, Tokens>();

/** The token list of one wallet. One store per wallet for as long as the page lives. */
export function tokensOf(wallet: string): Tokens {
  let store = stores.get(wallet);
  if (!store) {
    let saved: unknown = null;
    try { saved = JSON.parse(globalThis.localStorage.getItem(keyOf(wallet)) ?? 'null'); } catch { /* start from the built-in list */ }
    store = createTokens({
      builtIn: TESTNET.tokens, saved,
      onSave: (value) => { try { globalThis.localStorage.setItem(keyOf(wallet), JSON.stringify(value)); } catch { /* shown, not kept */ } },
    });
    stores.set(wallet, store);
  }
  return store;
}

/** Every token on the wallet's list, hidden ones included. For whatever must know a token when it meets one. */
export const listedTokens = (wallet: string): TokenInfo[] => tokensOf(wallet).getState().all;

/** Names a list of tokens, so that something made for one list can tell that the list has changed. */
export const listKey = (tokens: TokenInfo[]): string => tokens.map((token) => token.contract).join(',');

export function useTokens(wallet: string): TokensState {
  const store = tokensOf(wallet);
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store]);
  return useSyncExternalStore(subscribe, store.getState, store.getState);
}

/** Changes whenever a token joins or leaves the wallet's list. Hiding a token does not change it. */
export function useTokenListKey(wallet: string): string {
  return listKey(useTokens(wallet).all);
}

// ---------------------------------------------------------------------------------------------
// Published lists
// ---------------------------------------------------------------------------------------------

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });
// A list is some tens of kilobytes. Anything much larger is not a list of assets.
const LIST_BYTES_MAX = 1_000_000;
const LIST_WAIT_MS = 15_000;
const LIST_FRESH_MS = 10 * 60_000;
const fetched = new Map<string, { at: number; list: TokenList }>();

/**
 * Fetches a published list and reads it. Called only when the person opens "Add from a list". The
 * request carries nothing about the wallet: no address, no cookies, and no word of which page asked.
 */
export async function fetchTokenList(source: TokenListSource): Promise<TokenList> {
  const kept = fetched.get(source.url);
  if (kept && Date.now() - kept.at < LIST_FRESH_MS) return kept.list;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), LIST_WAIT_MS);
  let text: string;
  try {
    const response = await fetch(source.url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal });
    if (!response.ok) throw new Error(`The list answered ${response.status}.`);
    text = await response.text();
  } catch (error) {
    throw named('ListUnavailable', `The list of ${source.provider} could not be fetched. ${String((error as { message?: unknown } | null)?.message ?? '')}`.trim());
  } finally {
    clearTimeout(timer);
  }
  if (text.length > LIST_BYTES_MAX) throw named('ListUnavailable', 'What came back is too large to be a list of assets.');
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw named('ListUnavailable', 'What came back is not a list of assets.'); }
  const read = readTokenList(data, TESTNET.id);
  if (!read.ok) throw named('ListUnavailable', read.message);
  fetched.set(source.url, { at: Date.now(), list: read.list });
  return read.list;
}

/** A list entry as something to check. `listName` goes into the record of where the token was found. */
export const candidateFromEntry = (entry: ListEntry, listName: string): TokenCandidate => ({
  contract: entry.contract, code: entry.code, issuer: entry.issuer, decimals: entry.decimals, name: entry.name, source: listName,
});

/** What a person typed as something to check. Null when the code and issuer do not name an asset. */
export function candidateFromAsk(ask: TokenAsk): TokenCandidate | null {
  if (ask.kind === 'contract') return { contract: ask.contract, code: null, issuer: null, decimals: null, name: null, source: 'typed' };
  const contract = assetContract(ask.code, ask.issuer);
  return contract === null ? null : { contract, code: ask.code, issuer: ask.issuer, decimals: null, name: null, source: 'typed' };
}

/**
 * Checks a candidate against the network: nothing is taken from a list or from typed text without
 * the network saying the same. Reads only. The answer says whether it may join this wallet's list.
 */
export async function lookAtToken(wallet: string, candidate: TokenCandidate): Promise<TokenCheck> {
  const listed = listedTokens(wallet);
  if (listed.some((token) => token.contract === candidate.contract)) return checkToken(candidate, { kind: 'unknown', decimals: null, symbol: null, name: null, assetContract: null }, { listed, now: Date.now() });
  // A classic asset's contract address follows from its code and issuer. A list that names another one is wrong or lying.
  if (candidate.code !== null && candidate.issuer !== null && assetContract(candidate.code, candidate.issuer) !== candidate.contract) {
    return { ok: false, problem: 'does-not-match', message: 'The contract address named for this asset is not the one the network derives from its code and issuer. Nothing was added.' };
  }
  const facts = await readTokenFacts(candidate.contract);
  return checkToken(candidate, facts, { listed: listedTokens(wallet), now: Date.now() });
}
