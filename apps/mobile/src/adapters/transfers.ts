// Payments, as the engine's pipeline wants them: prepare everything, then sign in one step.
// This file joins the two adapters. It imports neither the SDK nor the smart-account library.
import type { TransferPort } from '@jayx/core';
import type { ArmedSignature, PasskeySigner } from './kitAccount';
import { buildTransfer, describeRecipient, signedCall } from './stellar';
import type { BuiltTransfer } from './stellar';

/**
 * How long a signature stays valid, in ledgers of about five seconds each.
 * Long enough to read the review and submit, short enough that an unused signature soon means nothing.
 */
const SIGNATURE_LEDGERS = 60;

export function createTransfers(signer: PasskeySigner): TransferPort {
  const open = new Map<string, { armed: ArmedSignature; built: BuiltTransfer }>();
  let count = 0;

  return {
    async prepare(from, intent) {
      const [built, recipient] = await Promise.all([
        buildTransfer(intent.token.contract, from, intent.to, intent.units),
        describeRecipient(intent.to),
      ]);
      const expiresAtLedger = built.record.latestLedger + SIGNATURE_LEDGERS;
      const armed = await signer.arm(built.transaction, expiresAtLedger);
      const handle = `payment-${++count}`;
      open.set(handle, { armed, built });
      return { handle, simulation: built.record, expiresAtLedger, recipient };
    },

    sign(handle) {
      const entry = open.get(handle);
      if (!entry) return Promise.reject(new Error('This payment is no longer prepared.'));
      open.delete(handle);
      // release() opens the device prompt before it returns. Nothing may come before it.
      return entry.armed.release().then(() => signedCall(entry.built.transaction));
    },

    discard(handle) {
      const entry = open.get(handle);
      if (!entry) return;
      open.delete(handle);
      entry.armed.cancel();
    },
  };
}
