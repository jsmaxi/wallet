// What the wallet needs to read from the network, and where test funds come from.
// The app implements both with the Stellar SDK, in one adapter file.
import type { TokenInfo } from '../network/index.ts';

export interface LedgerPort {
  /** How much of a token an address holds, in the token's smallest units. */
  balance(token: TokenInfo, owner: string): Promise<bigint>;
}

export interface FaucetPort {
  /** Sends test funds of one token to the address and returns once that is final. Test networks only. */
  fund(address: string, token: TokenInfo): Promise<void>;
}
