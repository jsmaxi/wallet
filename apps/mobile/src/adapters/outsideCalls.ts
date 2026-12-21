// Calls from outside the wallet, as the engine wants them: read the pasted data, build and
// preview the one call in it, and prepare a signature only when the engine asks for one.
// Like transfers.ts, this file joins the two adapters and imports neither the SDK nor the
// smart-account library.
import type { OutsideCallPort } from '@jayx/core';
import type { ArmedSignature, PasskeySigner } from './kitAccount';
import { buildCall, readPasted, retryWhenBusy, signedCall } from './stellar';
import type { BuiltTransfer } from './stellar';
import { SIGNATURE_LEDGERS } from './transfers';

export function createOutsideCallPort(signer: PasskeySigner): OutsideCallPort {
  const open = new Map<string, { built: BuiltTransfer; armed: ArmedSignature | null }>();
  let count = 0;

  return {
    read: readPasted,

    async preview(_wallet, data) {
      const built = await buildCall(data);
      const handle = `outside-${++count}`;
      open.set(handle, { built, armed: null });
      return { handle, simulation: built.record };
    },

    async arm(handle, options) {
      const entry = open.get(handle);
      if (!entry) throw new Error('This call is no longer prepared.');
      const expiresAtLedger = entry.built.record.latestLedger + SIGNATURE_LEDGERS;
      // The ordinary signature, on purpose: the library refuses to make it for a call that
      // changes the wallet itself. The engine blocks such a call long before this point.
      entry.armed = await retryWhenBusy(() => signer.arm(entry.built.transaction, expiresAtLedger, options.ruleId));
      return { expiresAtLedger };
    },

    sign(handle) {
      const entry = open.get(handle);
      const armed = entry?.armed;
      if (!entry || !armed) return Promise.reject(new Error('This call is no longer prepared.'));
      open.delete(handle);
      // release() opens the device prompt before it returns. Nothing may come before it.
      return armed.release().then(() => signedCall(entry.built.transaction));
    },

    discard(handle) {
      const entry = open.get(handle);
      if (!entry) return;
      open.delete(handle);
      entry.armed?.cancel();
    },
  };
}
