// Wallet engine: plain TypeScript, no React, no React Native, no network code in this step.
export const CORE_VERSION = '0.1.0';

export { parseAddress, sameAddress, truncateMiddle, inGroups } from './address/index.ts';
export type { AddressKind, AddressProblem, ParsedAddress } from './address/index.ts';

export { parseAmount, formatUnits, maxSendable, shareBps, MAX_UNITS, STELLAR_DECIMALS } from './amount/index.ts';
export type { AmountProblem, ParsedAmount, FormatOptions } from './amount/index.ts';

export { TESTNET, explorerLink, nativeToken } from './network/index.ts';
export type { NetworkConfig, TokenInfo, ExplorerTarget } from './network/index.ts';

export { explainError } from './errors/index.ts';
export type { ErrorKind, ExplainedError } from './errors/index.ts';
