// A recovery, as the engine wants it: find the wallet, make a passkey for it, build and preview
// the one rule change, sign it with the code, open the wallet. Like transfers.ts, this file
// joins the two adapters and imports neither the SDK nor the smart-account library.
//
// The code passes through `keyOf` and `sign` and is kept by neither.
import { TESTNET } from '@jayx/core';
import type { RecoveryPort } from '@jayx/core';
import type { LaterPasskeys } from './kitAccount';
import { buildAddWayIn, findCreationOf, keyOfCode, signWithCode } from './stellar';
import type { BuiltTransfer } from './stellar';
import { SIGNATURE_LEDGERS } from './transfers';

export function createRecoveryPort(passkeys: LaterPasskeys): RecoveryPort {
  const open = new Map<string, { wallet: string; built: BuiltTransfer; expiresAtLedger: number }>();
  let count = 0;

  return {
    keyOf: (code) => keyOfCode(code),

    async locate(wallet) {
      const creation = await findCreationOf(wallet);
      // Only a wallet made from the approved wallet code is one this app knows how to recover.
      return creation && creation.wasmHash === TESTNET.accountWasmHash ? { createdAtLedger: creation.ledger } : null;
    },

    makePasskey: (wallet, createdAtLedger) => passkeys.make(wallet, createdAtLedger),

    async prepare(wallet, rule) {
      const built = await buildAddWayIn(wallet, rule);
      const expiresAtLedger = built.record.latestLedger + SIGNATURE_LEDGERS;
      const handle = `recovery-${++count}`;
      open.set(handle, { wallet, built, expiresAtLedger });
      return { handle, simulation: built.record, expiresAtLedger };
    },

    async sign(handle, code, ruleId) {
      const entry = open.get(handle);
      if (!entry) throw new Error('This change is no longer prepared.');
      open.delete(handle);
      return signWithCode(entry.built.transaction, entry.wallet, code, ruleId, entry.expiresAtLedger);
    },

    discard(handle) {
      open.delete(handle);
    },

    open: (wallet, passkey, ruleId) => passkeys.open(wallet, passkey, ruleId),
  };
}
