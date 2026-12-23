// The post-quantum key of this browser: an ML-DSA key pair made and kept by the browser's own
// cryptography. No library is loaded for it. The private half is made as a key that cannot be
// read out, not by this app and not by anything else on the page, and it is kept in the browser's
// database as that same kind of object. It never exists as bytes this code could send anywhere.
//
// What that means for the person: the key lives in this browser only. Clearing the site's data
// removes it, and it cannot be copied to another device. That is why the wallet never depends on
// it: the passkey keeps its own way in, and a rule that needs this key can always be removed.
//
// A browser without ML-DSA simply has no such key. Nothing else in the wallet changes then.
import { TESTNET } from '@jayx/core';
import type { RuleSigner } from '@jayx/core';

const config = TESTNET.postQuantum;

const DATABASE = 'jayx-post-quantum';
const STORE = 'keys';

/** The browser's cryptography, described only as far as it is used here. ML-DSA is newer than the typings. */
type Subtle = {
  generateKey(algorithm: { name: string }, extractable: boolean, usages: string[]): Promise<{ privateKey: CryptoKey; publicKey: CryptoKey }>;
  exportKey(format: string, key: CryptoKey): Promise<ArrayBuffer>;
  sign(algorithm: { name: string; context: Uint8Array }, key: CryptoKey, data: Uint8Array): Promise<ArrayBuffer>;
  verify(algorithm: { name: string; context: Uint8Array }, key: CryptoKey, signature: Uint8Array, data: Uint8Array): Promise<boolean>;
  digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
};

function subtle(): Subtle | null {
  const found = (globalThis as { crypto?: { subtle?: unknown } }).crypto?.subtle;
  return found ? (found as Subtle) : null;
}

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const contextBytes = (): Uint8Array => new TextEncoder().encode(config ? config.context : '');

/** What is kept for one passkey of one wallet. */
type Kept = {
  id: string;
  wallet: string;
  privateKey: CryptoKey;
  publicKey: Uint8Array;
  /** The key as the wallet's rules list it: the hash of the public key. */
  keyHex: string;
  createdAt: number;
};

/** A post-quantum key this browser holds, as the wallet's rules list it. */
export type HeldKey = { signer: RuleSigner; createdAt: number };

/** Why this browser cannot make or use a post-quantum key. Null: it can. */
export type PostQuantumProblem = 'not-offered' | 'no-ml-dsa' | 'no-storage';

function passkeyId(wallet: string, passkey: RuleSigner): string {
  if (passkey.type !== 'key') throw new Error('A post-quantum key is kept for a passkey.');
  return `${wallet}:${passkey.keyHex.toLowerCase()}`;
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    if (!factory) { reject(new Error('This browser has no database for the key.')); return; }
    const request = factory.open(DATABASE, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE, { keyPath: 'id' }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The browser\'s database could not be opened.'));
    request.onblocked = () => reject(new Error('The browser\'s database is in use by another tab.'));
  });
}

async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      let answer: T | undefined;
      request.onsuccess = () => { answer = request.result; };
      // The answer counts once the whole step is written, not when the request alone succeeded.
      transaction.oncomplete = () => resolve(answer as T);
      transaction.onerror = () => reject(transaction.error ?? new Error('The browser\'s database refused.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('The browser\'s database gave up.'));
    });
  } finally {
    db.close();
  }
}

function readKept(found: unknown): Kept | null {
  const kept = found as Partial<Kept> | null | undefined;
  if (!kept || typeof kept !== 'object') return null;
  if (typeof kept.id !== 'string' || typeof kept.wallet !== 'string' || typeof kept.keyHex !== 'string') return null;
  if (!/^[0-9a-f]{64}$/.test(kept.keyHex) || !(kept.publicKey instanceof Uint8Array) || !kept.privateKey) return null;
  if (!config || kept.publicKey.length !== config.publicKeyBytes) return null;
  return { id: kept.id, wallet: kept.wallet, privateKey: kept.privateKey, publicKey: kept.publicKey, keyHex: kept.keyHex, createdAt: Number(kept.createdAt) || 0 };
}

const asSigner = (kept: Kept): RuleSigner => ({ type: 'key', verifier: config ? config.verifier : '', keyHex: kept.keyHex });

let support: Promise<PostQuantumProblem | null> | null = null;
let reason: string | null = null;

const REASON_MAX = 240;

/** What the browser itself said when it refused, cut to a line that fits a screen. */
function said(error: unknown): string {
  const told = error && typeof error === 'object' ? (error as { name?: unknown; message?: unknown }) : null;
  const name = told && typeof told.name === 'string' ? told.name : '';
  const message = told && typeof told.message === 'string' ? told.message : told ? '' : String(error);
  const text = [name, message].filter((part) => part !== '').join(': ');
  return (text === '' ? 'No reason given' : text).slice(0, REASON_MAX);
}

/** Can this browser make and keep a post-quantum key? Asked once per visit: the answer does not change. */
export function postQuantumProblem(): Promise<PostQuantumProblem | null> {
  support ??= (async (): Promise<PostQuantumProblem | null> => {
    if (!config) return 'not-offered';
    const crypto = subtle();
    if (!crypto) {
      const secure = (globalThis as { isSecureContext?: boolean }).isSecureContext;
      reason = secure === false
        ? 'This page is not on a secure address (https), so the browser keeps its cryptography from it.'
        : 'The browser gives this page no cryptography (crypto.subtle is missing).';
      return 'no-ml-dsa';
    }
    try {
      // The only way to ask is to try. The pair that is made here is thrown away.
      await crypto.generateKey({ name: config.algorithm }, false, ['sign', 'verify']);
    } catch (error) {
      reason = `Asked the browser for an ${config.algorithm} key. It answered: ${said(error)}`;
      return 'no-ml-dsa';
    }
    try {
      (await database()).close();
    } catch (error) {
      reason = `Asked the browser for a database. It answered: ${said(error)}`;
      return 'no-storage';
    }
    return null;
  })();
  return support;
}

/** Why, in the browser's own words. Known once `postQuantumProblem` has answered. Null: no problem, or none to tell. */
export function postQuantumReason(): string | null {
  return reason;
}

/** How this browser names itself, for a report. Null: it does not say. */
export function browserNamesItself(): string | null {
  const agent = (globalThis as { navigator?: { userAgent?: unknown } }).navigator?.userAgent;
  return typeof agent === 'string' && agent !== '' ? agent.slice(0, REASON_MAX) : null;
}

/** The key this browser holds for one passkey of one wallet. Null: none. Never makes one. */
export async function heldKey(wallet: string, passkey: RuleSigner): Promise<HeldKey | null> {
  if (!config) return null;
  const kept = readKept(await inStore('readonly', (store) => store.get(passkeyId(wallet, passkey))));
  return kept ? { signer: asSigner(kept), createdAt: kept.createdAt } : null;
}

/**
 * The key for one passkey of one wallet: the one that is kept, or a new one. A new key is tried
 * out and written to the browser's database before it is handed back, so that a key the wallet's
 * rules come to name is always one this browser really has.
 */
export async function makeKey(wallet: string, passkey: RuleSigner): Promise<HeldKey> {
  if (!config) throw new Error('This build offers no post-quantum key.');
  const existing = await heldKey(wallet, passkey);
  if (existing) return existing;
  const crypto = subtle();
  if (!crypto) throw new Error('This browser cannot make a post-quantum key.');

  const algorithm = { name: config.algorithm };
  const pair = await crypto.generateKey(algorithm, false, ['sign', 'verify']);
  const publicKey = new Uint8Array(await crypto.exportKey('raw-public', pair.publicKey));
  if (publicKey.length !== config.publicKeyBytes) throw new Error('The browser made a key of an unexpected size.');
  // Tried once with the verifier's own context text, before anything depends on it.
  const signing = { ...algorithm, context: contextBytes() };
  const probe = new Uint8Array(32).fill(7);
  const signature = new Uint8Array(await crypto.sign(signing, pair.privateKey, probe));
  if (signature.length !== config.signatureBytes || !(await crypto.verify(signing, pair.publicKey, signature, probe))) {
    throw new Error('The new key did not sign as expected. Nothing was kept.');
  }
  const keyHex = toHex(new Uint8Array(await crypto.digest('SHA-256', publicKey)));
  const kept: Kept = { id: passkeyId(wallet, passkey), wallet, privateKey: pair.privateKey, publicKey, keyHex, createdAt: Date.now() };
  await inStore('readwrite', (store) => store.put(kept));
  // Read back: only what the database really holds counts.
  const stored = await heldKey(wallet, passkey);
  if (!stored || stored.signer.type !== 'key' || stored.signer.keyHex !== keyHex) throw new Error('The browser did not keep the new key.');
  return stored;
}

/** Drops the key this browser holds for one passkey of one wallet. It cannot be brought back. */
export async function forgetKey(wallet: string, passkey: RuleSigner): Promise<void> {
  await inStore('readwrite', (store) => store.delete(passkeyId(wallet, passkey)));
}

/**
 * Signs 32 bytes with the kept key and answers what the verifier takes: the public key followed
 * by the signature. The wallet's rules hold only the hash of the public key, so the key itself
 * travels with every signature.
 */
export async function signWithKey(wallet: string, passkey: RuleSigner, expected: RuleSigner, digest: Uint8Array): Promise<Uint8Array> {
  if (!config) throw new Error('This build offers no post-quantum key.');
  const crypto = subtle();
  const kept = readKept(await inStore('readonly', (store) => store.get(passkeyId(wallet, passkey))));
  if (!crypto || !kept) throw new Error('This browser no longer holds the post-quantum key.');
  if (expected.type !== 'key' || expected.keyHex.toLowerCase() !== kept.keyHex) throw new Error('The post-quantum key in this browser is not the one the review named.');
  if (digest.length !== 32) throw new Error('Only a 32-byte digest is signed.');
  const signature = new Uint8Array(await crypto.sign({ name: config.algorithm, context: contextBytes() }, kept.privateKey, digest));
  if (signature.length !== config.signatureBytes) throw new Error('The signature has an unexpected size.');
  const answer = new Uint8Array(kept.publicKey.length + signature.length);
  answer.set(kept.publicKey, 0);
  answer.set(signature, kept.publicKey.length);
  return answer;
}

// Whether payments from this browser use the key. A choice, kept per wallet. On unless switched off.
const useKey = (wallet: string) => `jayx/post-quantum/use/v1/${wallet}`;

export function usesPostQuantum(wallet: string): boolean {
  try { return globalThis.localStorage.getItem(useKey(wallet)) !== 'off'; } catch { return true; }
}

export function setUsesPostQuantum(wallet: string, on: boolean): void {
  try {
    if (on) globalThis.localStorage.removeItem(useKey(wallet));
    else globalThis.localStorage.setItem(useKey(wallet), 'off');
  } catch { /* the choice lasts for this visit only */ }
}
