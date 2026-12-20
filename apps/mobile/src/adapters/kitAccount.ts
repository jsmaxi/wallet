// The one file in the app that talks to the smart-account library. Everything else sees AccountPort.
//
// How a wallet gets its address: the library derives it from the passkey's identifier and a
// fixed, public "deployer" identity that every installation shares. The deployer only fixes the
// address. It cannot sign for the wallet, holds nothing and pays nothing. Because of it, a
// passkey alone is enough to find its wallet again on any browser.
import { IndexedDBStorage, SmartAccountKit } from 'smart-account-kit';
import type { StorageAdapter, StoredCredential } from 'smart-account-kit';
import { TESTNET } from '@jayx/core';
import type { AccountPort, FeePayer, HostCall, Wallet } from '@jayx/core';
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

function fromBase64Url(text: string): Uint8Array {
  const binary = globalThis.atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function createKitAccount(feePayer: FeePayer): AccountPort {
  const saved = new IndexedDBStorage();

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
    // No deployer key and no relayer are set on purpose: the shared deployer signs the
    // "create this wallet" permission only, and the fee payer submits it (see deploy below).
  });

  /** Submits a prepared wallet deployment through the fee payer and opens the wallet. */
  async function deploy(passkeyId: string, address: string, payload: HostCall | undefined): Promise<Wallet> {
    if (!payload) throw new Error('The wallet setup did not produce anything to submit.');
    const { hash, ledger } = await feePayer.submit(payload);
    // Record where the wallet was created, as the library does when it submits by itself.
    // It checks this record against the network before it opens the wallet.
    await storage.update(passkeyId, {
      deploymentStatus: 'deployed',
      deploymentError: undefined,
      deploymentTransactionHash: hash,
      creationTransactionHash: hash,
      creationLedger: ledger,
    });
    const opened = await kit.connectWallet({ credentialId: passkeyId, contractId: address });
    if (!opened) throw new Error('The new wallet could not be opened.');
    return { address: opened.contractId, passkeyId: opened.credentialId };
  }

  return {
    async restore() {
      try {
        const opened = await kit.connectWallet();
        return opened ? { address: opened.contractId, passkeyId: opened.credentialId } : null;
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
        const opened = await kit.connectWallet({ prompt: true });
        if (!opened) throw new Error('No wallet was opened.');
        return { address: opened.contractId, passkeyId: opened.credentialId };
      } catch (error) {
        // A hint that did not pass the library's checks must not stay behind.
        if (hinted) await saved.delete(hinted);
        throw error;
      } finally {
        lookUpMissing = false;
        hinted = null;
      }
    },

    signOut: () => kit.disconnect(),
  };
}
