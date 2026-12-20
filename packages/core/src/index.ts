// Wallet engine: plain TypeScript, no React, no React Native, no network code.
// Network access comes in through the interfaces in account/ and fees/.
export const CORE_VERSION = '0.1.0';

export { parseAddress, sameAddress, truncateMiddle, inGroups } from './address/index.ts';
export type { AddressKind, AddressProblem, ParsedAddress } from './address/index.ts';

export { parseAmount, formatUnits, maxSendable, shareBps, MAX_UNITS, STELLAR_DECIMALS } from './amount/index.ts';
export type { AmountProblem, ParsedAmount, FormatOptions } from './amount/index.ts';

export { TESTNET, ACCOUNT_OPENING_UNITS, explorerLink, nativeToken } from './network/index.ts';
export type { NetworkConfig, TokenInfo, ExplorerTarget } from './network/index.ts';

export { createSession } from './session/index.ts';
export type { Session, SessionState, SessionStatus, SessionActivity } from './session/index.ts';

export { createBalances } from './balances/index.ts';
export type { Balances, BalancesState, BalancesOptions, TokenBalance } from './balances/index.ts';

export type { AccountPort, Wallet } from './account/index.ts';
export type { LedgerPort, FaucetPort } from './ledger/index.ts';
export type { FeePayer, HostCall, Submitted } from './fees/index.ts';

export { decodeSimulation, describeCall, describeValue } from './decode/index.ts';
export type { PlainValue, Invocation, AuthRequest, TokenMove, SimulationRecord, TransferFacts, Summary } from './decode/index.ts';

export { assessTransfer, worstLevel } from './risk/index.ts';
export type { Risk, RiskLevel, RiskInput } from './risk/index.ts';

export { checkRecipient, checkAmount, wholeBalanceText } from './send/index.ts';
export type { RecipientCheck, AmountCheck } from './send/index.ts';

export { encodeQr, qrSvg, QR_QUIET_ZONE } from './qr/index.ts';
export type { QrCode } from './qr/index.ts';

export { createPipeline } from './pipeline/index.ts';
export type {
  Pipeline, PipelineState, PipelinePhase, PipelineOptions, Prepared, PreparedTransfer, RecipientKind, TransferIntent, TransferPort,
} from './pipeline/index.ts';

export { explainError } from './errors/index.ts';
export type { ErrorKind, ExplainedError } from './errors/index.ts';
