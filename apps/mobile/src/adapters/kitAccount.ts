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
import { TESTNET } from '@jayx/core';
import type { AccountPort, FeePayer, HostCall, LimitSetting, RuleChange, RuleSigner, Wallet } from '@jayx/core';
import { findWalletCreation } from './stellar';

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

export type KitWallet = { account: AccountPort; signer: PasskeySigner; rules: RuleBuilder };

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
      if (!caught) return watched(() => startAuthentication(request));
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
      const creation = await findWalletCreation(kit.deployerPublicKey, fromBase64Url(credentialId));
      if (!creation) return null;
      const hint = {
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
      await saved.save(hint);
      hinted = credentialId;
      return hint;
    },
  };

  const kit = new SmartAccountKit({
    rpcUrl: TESTNET.rpcUrl,
    networkPassphrase: TESTNET.passphrase,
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

    async signIn() {
      lookUpMissing = true;
      hinted = null;
      try {
        // The passkey prompt opens first. Everything on the network happens after it.
        const result = await kit.connectWallet({ prompt: true });
        if (!result) throw new Error('No wallet was opened.');
        return await opened({ address: result.contractId, passkeyId: result.credentialId }, result.credential);
      } catch (error) {
        // A hint that did not pass the library's checks must not stay behind.
        if (hinted) await saved.delete(hinted);
        throw error;
      } finally {
        lookUpMissing = false;
        hinted = null;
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

  return { account, signer, rules };
}
