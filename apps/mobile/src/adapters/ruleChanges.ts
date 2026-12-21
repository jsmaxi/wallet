// Changes to the wallet's rules, as the engine wants them: build and preview, then sign in one step.
// Like transfers.ts, this file joins the two adapters and imports neither the SDK nor the
// smart-account library.
import type { RuleChangePort } from '@jayx/core';
import type { ArmedSignature, PasskeySigner, RuleBuilder, SignableTransaction } from './kitAccount';
import { recordOf, retryWhenBusy, signedCall } from './stellar';
import { SIGNATURE_LEDGERS } from './transfers';

export function createRuleChangePort(signer: PasskeySigner, builder: RuleBuilder): RuleChangePort {
  const open = new Map<string, { armed: ArmedSignature; transaction: SignableTransaction }>();
  let count = 0;

  return {
    async prepare(_wallet, change, options) {
      // The library builds the call for the wallet that is open. The engine checks that the
      // previewed call is a call to the wallet it was asked about, so a mismatch stops at the review.
      const transaction = await retryWhenBusy(() => builder.build(change, options.limit));
      const simulation = recordOf(transaction);
      const expiresAtLedger = simulation.latestLedger + SIGNATURE_LEDGERS;
      // Nothing is signed yet, so getting the signature ready can be retried.
      const armed = await retryWhenBusy(() => signer.arm(transaction, expiresAtLedger, options.ruleId, 'wallet-change'));
      const handle = `change-${++count}`;
      open.set(handle, { armed, transaction });
      return { handle, simulation, expiresAtLedger };
    },

    sign(handle) {
      const entry = open.get(handle);
      if (!entry) return Promise.reject(new Error('This change is no longer prepared.'));
      open.delete(handle);
      // release() opens the device prompt before it returns. Nothing may come before it.
      return entry.armed.release().then(() => signedCall(entry.transaction));
    },

    discard(handle) {
      const entry = open.get(handle);
      if (!entry) return;
      open.delete(handle);
      entry.armed.cancel();
    },
  };
}
