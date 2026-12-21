// Test data shared by the pipeline, decode and risk tests.
// The payment preview has the shape recorded from the test network on 2026-12-20 for a wallet
// paying XLM to an account. The addresses were replaced by made-up ones.
import { encodeStrKey } from '../address/strkey.ts';
import type { Invocation, SimulationRecord } from '../decode/index.ts';
import { TESTNET, nativeToken } from '../network/index.ts';

const filled = (byte: number) => new Uint8Array(32).fill(byte);

export const XLM = nativeToken(TESTNET);
export const WALLET = encodeStrKey('contract', filled(1));
export const OTHER_WALLET = encodeStrKey('contract', filled(2));
export const SOME_CONTRACT = encodeStrKey('contract', filled(3));
export const ACCOUNT = encodeStrKey('account', filled(4));
export const OTHER_ACCOUNT = encodeStrKey('account', filled(5));

export function transferCall(from: string, to: string, units: bigint, token = XLM.contract): Invocation {
  return {
    contract: token,
    fn: 'transfer',
    args: [{ type: 'address', value: from }, { type: 'address', value: to }, { type: 'int', value: units }],
    sub: [],
  };
}

/** The recorded preview: one call, one approval by the wallet for exactly that call, one token movement. */
export function recordedTransfer(to: string = ACCOUNT, units: bigint = 125_000_000n): SimulationRecord {
  return {
    call: transferCall(WALLET, to, units),
    auth: [{ signer: WALLET, root: transferCall(WALLET, to, units) }],
    moves: [{ token: XLM.contract, from: WALLET, to, units }],
    resourceFee: 833_878n,
    latestLedger: 6_354_880,
  };
}

/** A token allowance in the standard shape: approve(from, spender, amount, expiration_ledger). */
export function approveCall(owner: string, spender: string, units: bigint, untilLedger: number, token = XLM.contract): Invocation {
  return {
    contract: token,
    fn: 'approve',
    args: [{ type: 'address', value: owner }, { type: 'address', value: spender }, { type: 'int', value: units }, { type: 'int', value: BigInt(untilLedger) }],
    sub: [],
  };
}

/** A preview of one call that this wallet approves, exactly once and with nothing beneath it. */
export function recordedCall(call: Invocation, wallet: string = WALLET): SimulationRecord {
  return { call, auth: [{ signer: wallet, root: call }], moves: [], resourceFee: 100_000n, latestLedger: 6_354_880 };
}
