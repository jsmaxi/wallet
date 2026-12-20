// Wires the engine to the outside world. Screens import from here.
import { TESTNET, createBalances, createSession } from '@jayx/core';
import type { Balances, FaucetPort, LedgerPort } from '@jayx/core';
import { createDevFeePayer } from './adapters/devFeePayer';
import { createKitAccount } from './adapters/kitAccount';
import { sendTestFunds, tokenBalance } from './adapters/stellar';

export { TEST_FUNDS_XLM } from './adapters/stellar';

export const feePayer = createDevFeePayer();
export const session = createSession(createKitAccount(feePayer));

const ledger: LedgerPort = { balance: (token, owner) => tokenBalance(token.contract, owner) };
const faucet: FaucetPort = { fund: async (address) => { await sendTestFunds(address); } };

/** A balances store for one wallet. Whoever makes it disposes of it when the wallet is closed. */
export function balancesOf(address: string): Balances {
  return createBalances({ ledger, faucet, tokens: TESTNET.tokens, owner: address });
}
