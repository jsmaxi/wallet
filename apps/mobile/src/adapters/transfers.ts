// Payments, as the engine's pipeline wants them: prepare everything, then sign in one step.
// This file joins the two adapters. It imports neither the SDK nor the smart-account library.
import { ACCOUNT_OPENING_UNITS } from '@jayx/core';
import type { RecipientKind, TransferPort } from '@jayx/core';
import type { ArmedSignature, PasskeySigner } from './kitAccount';
import { buildTransfer, describeRecipient, holdsAsset, retryWhenBusy, signedCall, signedCallWithSecondKey } from './stellar';
import type { BuiltTransfer, SecondKey } from './stellar';

/**
 * How long a signature stays valid, in ledgers of about five seconds each.
 * Long enough to read the review and submit, short enough that an unused signature soon means nothing.
 */
export const SIGNATURE_LEDGERS = 60;

/**
 * Where a second key comes from when a payment is signed under a rule that needs two: this
 * browser's post-quantum key for the wallet. Null: there is none right now.
 */
export type SecondKeys = { forWallet(wallet: string): Promise<SecondKey | null> };

/** What a second signature is made over, kept from the review until the passkey has signed. */
type Together = { wallet: string; ruleId: number; expiresAtLedger: number; key: SecondKey };

export function createTransfers(signer: PasskeySigner, secondKeys?: SecondKeys): TransferPort {
  const open = new Map<string, { armed: ArmedSignature; built: BuiltTransfer; together: Together | null }>();
  let count = 0;

  return {
    async prepare(from, intent, options) {
      const [preview, described] = await Promise.allSettled([
        buildTransfer(intent.token.contract, from, intent.to, intent.units),
        describeRecipient(intent.to),
      ]);
      const recipient: RecipientKind = described.status === 'fulfilled' ? described.value : 'unknown';
      if (preview.status === 'rejected') {
        const failure = preview.reason as { name?: unknown; message?: unknown } | null;
        // XLM to an account that was never opened only works when the amount covers the account's minimum.
        if (failure?.name === 'SimulationFailed' && recipient === 'missing-account' && intent.token.native && intent.units < ACCOUNT_OPENING_UNITS) {
          throw Object.assign(
            new Error(`The account does not exist and the amount is below the minimum that opens one: ${String(failure.message ?? '')}`),
            { name: 'AccountNotOpened' },
          );
        }
        // A classic asset reaches a classic account only if that account has added the asset.
        // Asked only after a preview failed, and only then: the answer turns "would fail" into its reason.
        const issuer = intent.token.issuer;
        if (failure?.name === 'SimulationFailed' && issuer && intent.to.startsWith('G')) {
          const holds = await holdsAsset(intent.to, intent.token.symbol, issuer).catch(() => true);
          if (!holds) {
            throw Object.assign(
              new Error(`The recipient has not added ${intent.token.symbol} of ${issuer}: ${String(failure.message ?? '')}`),
              { name: 'CannotReceiveToken' },
            );
          }
        }
        throw preview.reason;
      }
      const built = preview.value;
      const expiresAtLedger = built.record.latestLedger + SIGNATURE_LEDGERS;
      // A rule that needs two keys: the second key is looked up now, so that a missing key stops
      // the payment here, before the device asks for the passkey.
      let together: Together | null = null;
      if (options?.together) {
        const ruleId = options.ruleId;
        const key = secondKeys && ruleId !== null ? await secondKeys.forWallet(from) : null;
        if (!key || ruleId === null) throw new Error('This browser no longer holds the post-quantum key the wallet\'s rule needs. Open "Post-quantum" in the wallet panel.');
        together = { wallet: from, ruleId, expiresAtLedger, key };
      }
      // Getting the signature ready reads the wallet's rules from the network. Nothing is signed yet, so it can be retried.
      // The engine names the wallet rule the signature is made under, when it has read the rules.
      const armed = await retryWhenBusy(() => signer.arm(built.transaction, expiresAtLedger, options?.ruleId ?? null));
      const handle = `payment-${++count}`;
      open.set(handle, { armed, built, together });
      return { handle, simulation: built.record, expiresAtLedger, recipient };
    },

    sign(handle) {
      const entry = open.get(handle);
      if (!entry) return Promise.reject(new Error('This payment is no longer prepared.'));
      open.delete(handle);
      // release() opens the device prompt before it returns. Nothing may come before it.
      // The second key signs after the passkey, and what it signs is checked against what the review named.
      const second = entry.together;
      return entry.armed.release().then(() => (second
        ? signedCallWithSecondKey(entry.built.transaction, second.wallet, second.ruleId, second.expiresAtLedger, second.key)
        : signedCall(entry.built.transaction)));
    },

    discard(handle) {
      const entry = open.get(handle);
      if (!entry) return;
      open.delete(handle);
      entry.armed.cancel();
    },
  };
}
