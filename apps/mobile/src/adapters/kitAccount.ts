// The one file in the app that talks to the smart-account library. Everything else sees
// AccountPort (create, sign in, sign out) and PasskeySigner (approve a payment).
//
// How a wallet gets its address: the library derives it from the passkey's identifier and a
// fixed, public "deployer" identity that every installation shares. The deployer only fixes the
// address. It cannot sign for the wallet, holds nothing and pays nothing. Because of it, a
// passkey alone is enough to find its wallet again on any browser.
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import {
  IndexedDBStorage, SmartAccountKit, createCallContractContext, createDefaultContext, createDelegatedSigner, createExternalSigner,
} from 'smart-account-kit';
import type { StorageAdapter, StoredCredential } from 'smart-account-kit';
import { TESTNET, isWayIn } from '@jayx/core';
import type { AccountPort, FeePayer, HostCall, LimitSetting, NewPasskey, RuleChange, RuleSigner, Wallet } from '@jayx/core';
import { NETWORK } from '../network';
import { findCreationOf, findWalletCreation, readRules, readWalletUserId, walletUserId } from './stellar';
import type { WalletCreation } from './stellar';

const APP_NAME = 'JAYX Wallet';

// The kit builds the passkey's user ID from this label, a timestamp and a random number, and a
// user ID may be at most 64 bytes. 24 plain characters always fit. The kit adds the date and
// time to the name shown in the device prompt, so the label does not need one.
const MAX_LABEL = 24;
function shortLabel(label: string): string {
  const plain = label.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).trim();
  return plain || 'Wallet';
}

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

function fromHex(hex: string): Uint8Array {
  if (!/^([0-9a-fA-F]{2})+$/.test(hex)) throw new Error('A key in the wallet\'s rules is not readable.');
  return Uint8Array.from(hex.match(/../g) as string[], (pair) => parseInt(pair, 16));
}

function fromBase64Url(text: string): Uint8Array {
  const binary = globalThis.atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function toBase64Url(bytes: Uint8Array): string {
  return globalThis.btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// A passkey that is added to a wallet that already exists. The library makes passkeys only
// together with a new wallet, so this one request is put together here, with the same settings
// the library uses, and two differences: the passkey must be one the device can list by itself
// at sign-in, and its user ID carries the wallet's address (see walletUserId).
type NewPasskeyRequest = Parameters<typeof startRegistration>[0];
type NewPasskeyAnswer = Awaited<ReturnType<typeof startRegistration>>;
const PASSKEY_TIMEOUT_MS = 60_000;
/** The one kind of passkey key the wallet's contract can check: ES256. */
const ES256 = -7;

function newPasskeyRequest(wallet: string, createdAtLedger: number): NewPasskeyRequest {
  const name = `JAYX testnet wallet, added ${new Date().toLocaleString()}`;
  return {
    optionsJSON: {
      challenge: toBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(32))),
      rp: { name: APP_NAME },
      user: { id: toBase64Url(walletUserId(wallet, createdAtLedger)), name, displayName: name },
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      pubKeyCredParams: [{ alg: ES256, type: 'public-key' }],
      timeout: PASSKEY_TIMEOUT_MS,
      attestation: 'none',
    },
  };
}

/** Where a run of bytes starts inside others, or -1. */
function indexOfBytes(bytes: Uint8Array, wanted: number[]): number {
  for (let at = 0; at + wanted.length <= bytes.length; at++) {
    if (wanted.every((value, i) => bytes[at + i] === value)) return at;
  }
  return -1;
}

/** The new passkey's public key as the 65 bytes the wallet's contract stores: 4, then x, then y. */
function publicKeyOfNewPasskey(response: NewPasskeyAnswer['response']): Uint8Array {
  if (response.publicKeyAlgorithm !== undefined && response.publicKeyAlgorithm !== ES256) {
    throw new Error('The device made a passkey of a kind this wallet cannot use.');
  }
  // Most browsers hand the key over in a standard wrapping, which for this kind of key is a
  // fixed 26 bytes followed by the key itself.
  if (response.publicKey) {
    const wrapped = fromBase64Url(response.publicKey);
    if (wrapped.length === 91 && wrapped[26] === 4) return wrapped.slice(26);
  }
  // Otherwise the key is read from the device's own record of the new passkey: 37 bytes of
  // header, 16 of device model, a 2-byte length, the identifier, then the key as a small table
  // in which x and y are each marked by three fixed bytes.
  if (response.authenticatorData) {
    const data = fromBase64Url(response.authenticatorData);
    const idLength = ((data[53] ?? 0) << 8) | (data[54] ?? 0);
    const table = data.slice(55 + idLength);
    const x = indexOfBytes(table, [0x21, 0x58, 0x20]);
    const y = indexOfBytes(table, [0x22, 0x58, 0x20]);
    if (data.length > 55 && x >= 0 && y >= 0 && table.length >= Math.max(x, y) + 35) {
      const key = new Uint8Array(65);
      key[0] = 4;
      key.set(table.slice(x + 3, x + 35), 1);
      key.set(table.slice(y + 3, y + 35), 33);
      return key;
    }
  }
  throw new Error('This browser did not hand over the new passkey\'s public key, so the passkey cannot be added to the wallet.');
}

/**
 * How often, and how far apart, a wallet that was just created is opened before giving up.
 * A ledger closes about every five seconds, so this covers a server that is one ledger behind.
 */
const OPEN_ATTEMPTS = 5;
const OPEN_RETRY_MS = 1500;

/** A passkey request that fails faster than this was refused by the browser. No person closes a device prompt that quickly. */
const REFUSED_WITHIN_MS = 400;

// The library lets an app supply the two functions that talk to the device's passkey prompt.
type PasskeyFunctions = NonNullable<ConstructorParameters<typeof SmartAccountKit>[0]['webAuthn']>;
type PasskeyRequest = Parameters<PasskeyFunctions['startAuthentication']>[0];
type PasskeyAnswer = Awaited<ReturnType<PasskeyFunctions['startAuthentication']>>;

/** A transaction in the form the library signs. The network adapter builds it. */
export type SignableTransaction = Parameters<SmartAccountKit['sign']>[0];

/** A signature that is ready up to the device prompt and waits there. */
export type ArmedSignature = {
  /** Opens the device prompt now, before anything else. Resolves once the passkey has signed. */
  release(): Promise<void>;
  /** Gives up on this signature. No prompt is opened. */
  cancel(): void;
};

export type PasskeySigner = {
  /**
   * Does all the work a signature needs (the wallet's rules, the exact bytes to sign) and stops
   * right before the device prompt. Nothing is shown to the person yet.
   * `ruleId` is the wallet rule the signature names. Without it the library chooses one.
   * `what` is 'wallet-change' for a call that changes the wallet itself. The library signs such
   * a call only when it is told that this is meant, so that no other call can slip one in.
   */
  arm(transaction: SignableTransaction, expiresAtLedger: number, ruleId?: number | null, what?: 'call' | 'wallet-change'): Promise<ArmedSignature>;
  /** The passkey that is signed in, as the wallet's rules list it. Null when no wallet is open or the key is not known. */
  identity(): RuleSigner | null;
  /** When the last passkey request for a signature was handed to the browser (performance.now()). For measuring. */
  lastRequestAt(): number | null;
};

export type RuleBuilder = {
  /**
   * Builds the call that makes one change to the open wallet's rules and lets the network
   * preview it. Nothing is signed. `limit` is what a new rule's spending-limit policy is set up with.
   */
  build(change: RuleChange, limit: LimitSetting | null): Promise<SignableTransaction>;
};

/** Passkeys that are added to a wallet after it was created. Used by a recovery and by "Add another passkey". */
export type LaterPasskeys = {
  /**
   * For the wallet that is open: reads what a new passkey has to carry and returns the routine
   * that makes it. The reading happens now, so that the routine can open the device prompt at
   * once when a press calls it.
   */
  ready(wallet: string): Promise<() => Promise<NewPasskey>>;
  /** Opens the device prompt before doing anything else. The new passkey carries the wallet's address. */
  make(wallet: string, createdAtLedger: number): Promise<NewPasskey>;
  /** Opens the wallet with such a passkey, once the wallet lists it under rule `ruleId`. No device prompt. */
  open(wallet: string, passkey: NewPasskey, ruleId: number): Promise<Wallet>;
};

export type KitWallet = { account: AccountPort; signer: PasskeySigner; rules: RuleBuilder; laterPasskeys: LaterPasskeys };

export function createKitWallet(feePayer: FeePayer): KitWallet {
  const saved = new IndexedDBStorage();

  // Signing a payment in two steps. While a payment is being prepared, the library's request to
  // the device prompt is caught and held here instead of being shown. Pressing Confirm hands
  // exactly that request to the browser, with no network call in between. That matters: browsers
  // refuse a passkey prompt that does not follow the press at once, or whose page lost focus.
  type Held = { request: PasskeyRequest; resolve: (answer: PasskeyAnswer | PromiseLike<PasskeyAnswer>) => void; reject: (reason: unknown) => void };
  let catcher: ((held: Held) => void) | null = null;
  let lastRequestAt: number | null = null;
  let identity: RuleSigner | null = null;
  // The user ID the device handed back with the last sign-in. Read once, by the sign-in that asked.
  let lastUserHandle: string | null = null;
  // Set while a sign-in names its wallet: the device is then asked for this one passkey only.
  let onlyPasskey: string | null = null;
  // Set while a wallet is opened from what this browser kept of it. That never asks the device:
  // such a request would not follow a press, and a wallet that needs it is opened with "sign in".
  let promptless = false;
  // Browsers report "the person closed the prompt" and "the browser refused to open it" with the
  // same error, and in some browsers with the same words. They differ in time: a refusal comes back
  // at once, while closing a prompt takes a person a moment. The error is renamed here so that the
  // right explanation is shown. The original text is kept. (Whether the page has focus is not used:
  // that answer is wrong too often, for example while another panel of the browser is active.)
  async function watched<T>(ask: () => Promise<T>): Promise<T> {
    const askedAt = globalThis.performance.now();
    try {
      return await ask(); // ask() runs at once, before anything is awaited
    } catch (error) {
      const failure = error as { name?: unknown; message?: unknown } | null;
      if (failure?.name !== 'NotAllowedError') throw error;
      const refused = globalThis.performance.now() - askedAt < REFUSED_WITHIN_MS;
      throw Object.assign(
        new Error(`${refused ? 'The device prompt was refused by the browser' : 'The device prompt was closed'}: ${String(failure.message ?? '')}`),
        { name: refused ? 'PromptBlocked' : 'PromptCancelled', cause: error },
      );
    }
  }

  const passkeyFunctions: PasskeyFunctions = {
    startRegistration: (request) => watched(() => startRegistration(request)),
    startAuthentication: (request) => {
      const caught = catcher;
      if (!caught) {
        if (promptless) {
          return Promise.reject(Object.assign(new Error('This browser does not hold enough of that wallet to open it without its passkey.'), { name: 'NeedsPasskey' }));
        }
        const asked: PasskeyRequest = onlyPasskey !== null && !request.optionsJSON.allowCredentials?.length
          ? { ...request, optionsJSON: { ...request.optionsJSON, allowCredentials: [{ id: onlyPasskey, type: 'public-key' }] } }
          : request;
        return watched(() => startAuthentication(asked)).then((answer) => {
          lastUserHandle = answer.response.userHandle ?? null;
          return answer;
        });
      }
      catcher = null;
      return new Promise<PasskeyAnswer>((resolve, reject) => { caught({ request, resolve, reject }); });
    },
  };

  // Signing in on a browser that has never seen the wallet: the library asks its storage for the
  // passkey's record and finds none. It would then ask the public lookup service where the wallet
  // was created, but that service does not always have the answer. So, during sign-in only, a
  // missing record is filled in here from the network's own history. The record is a hint and
  // nothing more: the library then checks the creation transaction, the wallet's code, its signer
  // and a fresh passkey signature before it opens anything.
  let lookUpMissing = false;
  let hinted: string | null = null;

  /** The record the library keeps for a passkey that was added to a wallet after its creation. */
  const laterRecord = (passkeyId: string, publicKey: Uint8Array, creation: WalletCreation, ruleId: number): StoredCredential => ({
    credentialId: passkeyId,
    publicKey,
    contractId: creation.address,
    createdAt: Date.now(),
    isPrimary: false,
    contextRuleId: ruleId,
    deploymentStatus: 'deployed',
    // Set only after this app has read the wallet's rules from the network and found this
    // passkey there. The library reads that rule again before it opens the wallet.
    associationVerified: true,
    birthWasmHash: creation.wasmHash,
    creationTransactionHash: creation.hash,
    creationLedger: creation.ledger,
    birthConstructorArgsHash: creation.argsHash,
  } as StoredCredential);

  /** The record for a wallet's first passkey, found from the passkey's identifier alone. */
  async function firstPasskeyHint(credentialId: string): Promise<StoredCredential | null> {
    const creation = await findWalletCreation(kit.deployerPublicKey, fromBase64Url(credentialId));
    if (!creation) return null;
    return {
      credentialId,
      publicKey: creation.publicKey,
      contractId: creation.address,
      createdAt: Date.now(),
      isPrimary: true,
      deploymentStatus: 'deployed',
      birthWasmHash: creation.wasmHash,
      creationTransactionHash: creation.hash,
      creationLedger: creation.ledger,
    } as StoredCredential;
  }

  /**
   * The record for a passkey that was added later, found from what the passkey carries. The
   * address it carries is believed only as far as the network agrees: there must be a wallet of
   * the approved kind, and its rules must list exactly this passkey as a key that opens it.
   */
  async function laterPasskeyHint(credentialId: string): Promise<StoredCredential | null> {
    const handle = lastUserHandle;
    if (!handle) return null;
    let carried: ReturnType<typeof readWalletUserId> = null;
    try { carried = readWalletUserId(fromBase64Url(handle)); } catch { return null; }
    if (!carried) return null;
    const creation = await findCreationOf(carried.wallet, { ledger: carried.createdAtLedger });
    if (!creation || creation.wasmHash !== TESTNET.accountWasmHash) return null;
    const idHex = toHex(fromBase64Url(credentialId));
    // A passkey is listed with its 65-byte public key followed by its identifier.
    const lists = (signer: RuleSigner): boolean => signer.type === 'key' && signer.verifier === TESTNET.webauthnVerifier
      && signer.keyHex.length === 130 + idHex.length && signer.keyHex.toLowerCase().endsWith(idHex);
    const rule = (await readRules(carried.wallet)).rules.filter((candidate) => isWayIn(candidate) && candidate.signers.some(lists)).sort((a, b) => a.id - b.id)[0];
    const signer = rule?.signers.find(lists);
    if (!rule || !signer || signer.type !== 'key') return null;
    return laterRecord(credentialId, fromHex(signer.keyHex.slice(0, 130)), creation, rule.id);
  }

  const storage: StorageAdapter = {
    save: (credential) => saved.save(credential),
    getByContract: (contractId) => saved.getByContract(contractId),
    getAll: () => saved.getAll(),
    delete: (credentialId) => saved.delete(credentialId),
    update: (credentialId, updates) => saved.update(credentialId, updates),
    clear: () => saved.clear(),
    saveSession: (session) => saved.saveSession(session),
    getSession: () => saved.getSession(),
    clearSession: () => saved.clearSession(),
    async get(credentialId) {
      const known = await saved.get(credentialId);
      if (known || !lookUpMissing) return known;
      const hint = await firstPasskeyHint(credentialId) ?? await laterPasskeyHint(credentialId);
      if (!hint) return null;
      await saved.save(hint);
      hinted = credentialId;
      return hint;
    },
  };

  const kit = new SmartAccountKit({
    rpcUrl: NETWORK.rpcUrl,
    networkPassphrase: NETWORK.passphrase,
    accountWasmHash: TESTNET.accountWasmHash,
    webauthnVerifierAddress: TESTNET.webauthnVerifier,
    storage,
    rpName: APP_NAME,
    indexerUrl: TESTNET.walletIndexUrl,
    webAuthn: passkeyFunctions,
    // No deployer key and no relayer are set on purpose: the shared deployer signs the
    // "create this wallet" permission only, and the fee payer submits it (see deploy below).
  });

  /** Submits a prepared wallet deployment through the fee payer and opens the wallet. */
  async function deploy(passkeyId: string, address: string, payload: HostCall | undefined): Promise<Wallet> {
    if (!payload) throw new Error('The wallet setup did not produce anything to submit.');
    const { hash, ledger } = await feePayer.submit(payload);
    // From here on the wallet exists: the network has confirmed the transaction that created it.
    // A read that follows at once can still be answered from a moment earlier, by a server that
    // has not caught up, and then says that nothing is there. The library takes that answer at
    // its word and marks the wallet as not created. So opening is tried a few times, a little
    // apart, and the record is written again before each try.
    for (let attempt = 1; ; attempt++) {
      // Record where the wallet was created, as the library does when it submits by itself.
      // It checks this record against the network before it opens the wallet.
      await storage.update(passkeyId, {
        deploymentStatus: 'deployed',
        deploymentError: undefined,
        deploymentTransactionHash: hash,
        creationTransactionHash: hash,
        creationLedger: ledger,
      });
      try {
        const result = await kit.connectWallet({ credentialId: passkeyId, contractId: address });
        if (!result) throw new Error('The new wallet could not be opened.');
        return await opened({ address: result.contractId, passkeyId: result.credentialId }, result.credential);
      } catch (error) {
        const notVisibleYet = /not found on-chain/i.test(String((error as { message?: unknown } | null)?.message));
        if (!notVisibleYet || attempt >= OPEN_ATTEMPTS) throw error;
        await new Promise((resolve) => { setTimeout(resolve, OPEN_RETRY_MS); });
      }
    }
  }

  const signer: PasskeySigner = {
    async arm(transaction, expiresAtLedger, ruleId, what) {
      if (catcher) throw new Error('Another signature is already being prepared.');
      let held: Held | null = null;
      const caught = new Promise<void>((resolve) => { catcher = (value) => { held = value; resolve(); }; });
      // With a rule named, the library signs under that rule and does not pick one itself.
      const rule = typeof ruleId === 'number' ? [ruleId] : null;
      const options = rule
        ? { expiration: expiresAtLedger, resolveContextRuleIds: () => rule }
        : { expiration: expiresAtLedger };
      const signing = what === 'wallet-change' ? kit.signAdmin(transaction, options) : kit.sign(transaction, options);
      signing.catch(() => { /* reported through release(), or just below */ });
      try {
        // Either the library reaches the device prompt (caught), or it stops earlier with an error.
        await Promise.race([caught, signing]);
      } finally {
        catcher = null;
      }
      const waiting = held as Held | null;
      if (!waiting) {
        await signing;
        throw new Error('The transaction asks nothing of this wallet, so there is nothing to sign.');
      }
      let used = false;
      return {
        release() {
          if (used) return Promise.reject(new Error('This signature was already used or cancelled.'));
          used = true;
          // No await before this line. The browser gets the passkey request inside the press.
          lastRequestAt = globalThis.performance.now();
          waiting.resolve(watched(() => startAuthentication(waiting.request)));
          return signing.then(() => undefined);
        },
        cancel() {
          if (used) return;
          used = true;
          waiting.reject(Object.assign(new Error('The prepared signature was dropped.'), { name: 'AbortError' }));
        },
      };
    },
    lastRequestAt: () => lastRequestAt,
    identity: () => identity,
  };

  /** Notes which key is signed in, in the form the wallet's rules list it. */
  async function opened(wallet: Wallet, record?: StoredCredential | null): Promise<Wallet> {
    identity = null;
    try {
      const publicKey = (record ?? await saved.get(wallet.passkeyId))?.publicKey;
      // A passkey is listed with its public key followed by its identifier.
      if (publicKey && publicKey.length === 65) {
        identity = { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: toHex(publicKey) + toHex(fromBase64Url(wallet.passkeyId)) };
      }
    } catch { /* left unknown: the library then chooses the rule to sign under, as it did before */ }
    return wallet;
  }

  const account: AccountPort = {
    async restore() {
      try {
        const result = await kit.connectWallet();
        return result ? await opened({ address: result.contractId, passkeyId: result.credentialId }, result.credential) : null;
      } catch (error) {
        // The remembered wallet no longer exists (the test network was reset): forget it.
        if (/not found on-chain/i.test(String((error as { message?: unknown })?.message))) await kit.disconnect();
        throw error;
      }
    },

    async create(label) {
      // A passkey from an earlier attempt whose wallet never reached the network is finished
      // first, so that a failed attempt does not leave an unused passkey behind.
      const unfinished = (await kit.credentials.getPending())
        .find((c) => c.isPrimary !== false && c.deploymentStatus !== 'occupied');
      if (unfinished) {
        try {
          const again = await kit.credentials.deploy(unfinished.credentialId, { autoSubmit: false });
          return await deploy(unfinished.credentialId, again.contractId, again.relayerPayload);
        } catch (error) {
          await storage.delete(unfinished.credentialId);
          throw error;
        }
      }
      // The passkey prompt opens first, before any network request.
      const created = await kit.createWallet(APP_NAME, shortLabel(label), { autoSubmit: false });
      return deploy(created.credentialId, created.contractId, created.relayerPayload);
    },

    async signIn(only) {
      lookUpMissing = true;
      hinted = null;
      lastUserHandle = null;
      onlyPasskey = only ? only.passkeyId : null;
      try {
        // The passkey prompt opens first. Everything on the network happens after it.
        // `fresh` makes the library ask the device also while another wallet is open here:
        // without it, it would quietly reopen that one.
        const result = await kit.connectWallet({ prompt: true, fresh: true });
        if (!result) throw new Error('No wallet was opened.');
        return await opened({ address: result.contractId, passkeyId: result.credentialId }, result.credential);
      } catch (error) {
        // A hint that did not pass the library's checks must not stay behind.
        if (hinted) await saved.delete(hinted);
        throw error;
      } finally {
        lookUpMissing = false;
        hinted = null;
        lastUserHandle = null;
        onlyPasskey = null;
      }
    },

    async open(wallet) {
      // Without what this browser kept of the passkey there is nothing to check the wallet
      // against, and the library would turn to its lookup service and then to the device.
      const record = await saved.get(wallet.passkeyId);
      if (!record || record.contractId !== wallet.address) {
        throw Object.assign(new Error('This browser no longer holds what it kept of that wallet\'s passkey.'), { name: 'NeedsPasskey' });
      }
      promptless = true;
      try {
        // The library reads the wallet from the network and checks it against the record it kept:
        // the approved code, the transaction that created it, and this passkey among its keys.
        // Only then does it change which wallet is open, so a failure leaves the earlier one open.
        const result = await kit.connectWallet({ credentialId: wallet.passkeyId, contractId: wallet.address });
        if (!result) throw new Error('The wallet could not be opened.');
        return await opened({ address: result.contractId, passkeyId: result.credentialId }, result.credential);
      } finally {
        promptless = false;
      }
    },

    signOut: () => { identity = null; return kit.disconnect(); },
  };

  /** A key or address from the engine's plain form, in the form the library builds rules from. */
  const librarySigner = (signer: RuleSigner) =>
    (signer.type === 'key' ? createExternalSigner(signer.verifier, fromHex(signer.keyHex)) : createDelegatedSigner(signer.address));

  const rules: RuleBuilder = {
    async build(change, limit) {
      if (change.type === 'remove-rule') return await kit.rules.remove(change.id) as unknown as SignableTransaction;
      if (change.type !== 'add-rule') throw new Error('This kind of change to the wallet\'s rules is not built by this app yet.');
      const rule = change.rule;
      if (rule.scope.type === 'other') throw new Error('A rule of this kind is not built by this app.');
      const policies = new Map<string, unknown>();
      for (const policy of rule.policies) {
        // A policy is set up with values when it is attached. Only the spending limit is known here.
        if (policy !== TESTNET.spendingLimitPolicy || !limit) throw new Error('A rule with this policy is not built by this app.');
        policies.set(policy, kit.convertPolicyParams('spending_limit', { spending_limit: limit.units, period_ledgers: limit.periodLedgers }));
      }
      const context = rule.scope.type === 'contract' ? createCallContractContext(rule.scope.contract) : createDefaultContext();
      return await kit.rules.add(context, rule.name, rule.signers.map(librarySigner), policies, rule.validUntil ?? undefined) as unknown as SignableTransaction;
    },
  };

  const laterPasskeys: LaterPasskeys = {
    async ready(wallet) {
      // The record of the passkey that is signed in knows the ledger already. Without it the search runs.
      let known: number | undefined;
      try {
        const session = await saved.getSession();
        const record = session ? await saved.get(session.credentialId) : null;
        if (record?.contractId === wallet && typeof record.creationLedger === 'number') known = record.creationLedger;
      } catch { /* the search below does not need it */ }
      const creation = await findCreationOf(wallet, known === undefined ? {} : { ledger: known });
      if (!creation || creation.wasmHash !== TESTNET.accountWasmHash) {
        throw new Error('The transaction that created this wallet could not be found, so a new passkey cannot be told which wallet it belongs to.');
      }
      const ledger = creation.ledger;
      return () => laterPasskeys.make(wallet, ledger);
    },

    make(wallet, createdAtLedger) {
      // No await in here before the request: it runs inside the press that asked for it.
      let request: NewPasskeyRequest;
      try {
        request = newPasskeyRequest(wallet, createdAtLedger);
      } catch (error) {
        return Promise.reject(error);
      }
      return watched(() => startRegistration(request)).then((answer): NewPasskey => ({
        id: answer.id,
        key: { type: 'key', verifier: TESTNET.webauthnVerifier, keyHex: toHex(publicKeyOfNewPasskey(answer.response)) + toHex(fromBase64Url(answer.id)) },
      }));
    },

    async open(wallet, passkey, ruleId) {
      if (passkey.key.type !== 'key') throw new Error('This passkey has a form the wallet cannot be opened with.');
      const creation = await findCreationOf(wallet);
      if (!creation) throw new Error('The transaction that created this wallet could not be found, so the wallet cannot be opened here yet.');
      const record = laterRecord(passkey.id, fromHex(passkey.key.keyHex.slice(0, 130)), creation, ruleId);
      // As after creating a wallet: a read that follows the change at once can be answered from a
      // moment earlier. So opening is tried a few times, a little apart.
      for (let attempt = 1; ; attempt++) {
        await saved.save(record);
        try {
          const result = await kit.connectWallet({ credentialId: passkey.id, contractId: wallet });
          if (!result) throw new Error('The wallet could not be opened.');
          return await opened({ address: result.contractId, passkeyId: result.credentialId }, result.credential);
        } catch (error) {
          const notVisibleYet = /not found on-chain|no longer exists on wallet|not one exact live signer/i.test(String((error as { message?: unknown } | null)?.message));
          if (!notVisibleYet || attempt >= OPEN_ATTEMPTS) {
            // A record that did not pass the library's checks must not stay behind.
            try { await saved.delete(passkey.id); } catch { /* nothing to remove */ }
            // The change is confirmed and was seen once. A server that still answers from before it is a reason to wait, not a refusal.
            if (notVisibleYet) throw Object.assign(new Error('The wallet\'s new passkey is not visible to the network\'s servers yet.'), { name: 'NotConfirmedYet', cause: error });
            throw error;
          }
          await new Promise((resolve) => { setTimeout(resolve, OPEN_RETRY_MS); });
        }
      }
    },
  };

  return { account, signer, rules, laterPasskeys };
}
