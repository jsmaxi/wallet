// Wallet engine: plain TypeScript, no React, no React Native, no network code.
// Network access comes in through the interfaces in account/ and fees/.
export const CORE_VERSION = '0.1.0';

export { parseAddress, sameAddress, truncateMiddle, inGroups } from './address/index.ts';
export type { AddressKind, AddressProblem, ParsedAddress } from './address/index.ts';

export { WALLET_NAME_MAX, checkWalletName, typeWalletName } from './names/index.ts';
export type { WalletNameCheck } from './names/index.ts';
export {
  ADDED_TOKENS_MAX, readTokenList, searchTokenList, readTokenAsk, checkToken, tokenOrigin, tokenKind, sponsorPaysToken, readTokens, createTokens,
} from './tokens/index.ts';
export type {
  ListEntry, TokenList, TokenListRead, TokenAsk, TokenAskRead, TokenCandidate, TokenFacts, TokenCaution, TokenCheck,
  TokensSaved, TokensState, TokenChange, Tokens, TokensOptions,
} from './tokens/index.ts';
export { readSignIns, noteSignIn, dayWithEnding, zoneWords, signInWords } from './signins/index.ts';
export type { SignIns, LocalMoment } from './signins/index.ts';
export { CONTACT_NAME_MAX, CONTACTS_MAX, checkContactName, typeContactName, readContacts, createContacts } from './contacts/index.ts';
export type { Contact, ContactNameCheck, ContactProblem, ContactResult, Contacts, ContactsOptions } from './contacts/index.ts';
export { HUB_NAME_MAX, HUB_LINK_MAX, HUB_LINKS_MAX, checkHubName, typeHubName, checkHubLink, readOwnHubLinks, createHub } from './hub/index.ts';
export type { OwnHubLink, HubNameCheck, HubLinkCheck, HubLinkProblem, HubProblem, HubResult, Hub, HubOptions } from './hub/index.ts';

export { parseAmount, formatUnits, maxSendable, shareBps, pressAmountKey, MAX_UNITS, STELLAR_DECIMALS } from './amount/index.ts';
export type { AmountProblem, ParsedAmount, FormatOptions, AmountKey } from './amount/index.ts';

export { TESTNET, ACCOUNT_OPENING_UNITS, LEDGERS_PER_DAY, explorerLink, nativeToken } from './network/index.ts';
export type { NetworkConfig, TokenInfo, TokenListSource, PriceFeed, PostQuantumConfig, SwapPool, ExplorerTarget } from './network/index.ts';
export {
  ENDPOINT_MAX, PASSPHRASE_MAX, PUBLIC_NETWORK_PASSPHRASE, checkEndpoint, checkPassphrase, readNetworkSettings, checkNetworkSettings,
  withNetworkSettings, customParts, whatToConfirm,
} from './network/settings.ts';
export type {
  NetworkSettings, NetworkField, EndpointProblem, EndpointCheck, PassphraseProblem, PassphraseCheck, TypedNetworkSettings,
  NetworkSettingsCheck, CustomParts,
} from './network/settings.ts';

export { KNOWN_WALLETS_MAX, readKnownWallets, createKnownWallets } from './wallets/index.ts';
export type { KnownWallet, KnownWallets, KnownWalletsOptions } from './wallets/index.ts';
export { createSession } from './session/index.ts';
export type { Session, SessionState, SessionStatus, SessionActivity } from './session/index.ts';

export { createPrices, priceUnits, worthUnits, sumWorth, orderHoldings, isTiny, ratesPer, WORTH_DECIMALS, TINY_PARTS } from './prices/index.ts';
export { PICTURE_GRID, PICTURE_VARIATION_MAX, walletPicture, readPictureVariation, nextPictureVariation } from './pictures/index.ts';
export type { WalletPicture } from './pictures/index.ts';
export type { Prices, PricesState, PricesOptions, PricePort, PriceReading, Rate, Worth, WorthLine } from './prices/index.ts';
export { createBalances } from './balances/index.ts';
export type { Balances, BalancesState, BalancesOptions, TokenBalance } from './balances/index.ts';

export type { AccountPort, Wallet } from './account/index.ts';
export type { LedgerPort, FaucetPort } from './ledger/index.ts';
export type { FeePayer, HostCall, Submitted } from './fees/index.ts';

export { decodeSimulation, decodeCall, describeCall, describeValue, describeWalletCall, sameCall } from './decode/index.ts';
export type {
  PlainValue, Invocation, AuthRequest, TokenMove, SimulationRecord, TransferFacts, Summary, ApproveFacts, CallSummary,
} from './decode/index.ts';

export { assessTransfer, assessCall, worstLevel, UNLIMITED_APPROVAL_UNITS, LONG_APPROVAL_LEDGERS } from './risk/index.ts';
export type { Risk, RiskLevel, RiskInput, CallRiskInput } from './risk/index.ts';

export {
  chooseRule, limitStatus, limitRuleFor, newLimitRule, periodWords, checkRuleChange, compareRules, describeWaysIn, isWayIn, waysIn, holds,
  sameSigner, signerKey, signerKind, keysOf, rulesOfKey, newWayInRule, isPairRule, newPairRule, pairRulesOf,
  NEW_RULE_ID, RECOVERY_CODE_RULE_NAME, LATER_PASSKEY_RULE_NAME, POST_QUANTUM_RULE_NAME, MAX_RULE_SIGNERS, MAX_RULE_POLICIES, MAX_RULE_NAME_BYTES, MAX_LIMIT_ENTRIES,
} from './rules/index.ts';
export type {
  RuleScope, RuleSigner, WalletRule, LimitData, LimitStatus, RulesPort, RuleChoice, RuleQuestion, RuleChange, GuardProblem, GuardResult,
  ChangeOutcome, KeyKinds, KeyKind, PairRule, LimitSetting, WalletKey,
} from './rules/index.ts';

export { createRuleChanges, describeRequest } from './changes/index.ts';
export type { RuleRequest, RuleChangePort, ChangeReview, RuleChanges, RuleChangesState, RuleChangesOptions } from './changes/index.ts';

export { readPaste, checkPasted, MAX_PASTE_CHARS } from './intake/index.ts';
export type { PasteProblem, PasteText, PastedFacts, PastedCheck } from './intake/index.ts';

export { createOutsideCalls, sponsorPaysFor } from './outside/index.ts';
export type { OutsideCallPort, OutsideIntent, OutsideReview, OutsideCalls, OutsideCallsState, OutsideCallsOptions } from './outside/index.ts';

export {
  readSite, readSiteRequest, checkAsked, siteResult, siteError, SITE_CHANNEL, SITE_CODES, SITE_READY, REFUSED_MESSAGE,
} from './requests/index.ts';
export type {
  Site, SiteCheck, SiteCode, SiteRequest, SiteRefusal, SiteRequestRead, AskedCheck, SiteAnswer, OperationsOutcome,
} from './requests/index.ts';

export { createKeys } from './keys/index.ts';
export type { Keys, KeysState, KeysOptions } from './keys/index.ts';

export {
  createRecovery, readCode, codeGroups, groupsToAsk, sameGroups, CODE_GROUP_SIZE, CODE_GROUPS, GROUPS_TO_TYPE_BACK,
} from './recovery/index.ts';
export type {
  Recovery, RecoveryState, RecoveryStep, RecoveryReview, RecoveryOptions, RecoveryPort, NewPasskey, CodeProblem, ReadCode,
} from './recovery/index.ts';

export { createActivity, readTokenEvent } from './activity/index.ts';
export type {
  Activity, ActivityState, ActivityOptions, ActivityPort, ActivityRange, ActivityItem, ActivityKind, ActivitySaved, TokenEvent, UnlistedSender,
} from './activity/index.ts';

export { createLimits } from './limits/index.ts';
export type { Limits, LimitsState, LimitsOptions, TokenLimit } from './limits/index.ts';

export { checkRecipient, checkAmount, wholeBalanceText } from './send/index.ts';
export type { RecipientCheck, AmountCheck } from './send/index.ts';

export { encodeQr, qrSvg, QR_QUIET_ZONE } from './qr/index.ts';
export type { QrCode } from './qr/index.ts';

export { createPipeline } from './pipeline/index.ts';
export type {
  Pipeline, PipelineState, PipelinePhase, PipelineOptions, Prepared, PaymentReview, PreparedRule, PreparedTransfer, RecipientKind,
  TransferIntent, TransferPort,
} from './pipeline/index.ts';

export { createFlow } from './pipeline/flow.ts';
export type { Flow, FlowState, FlowPhase, FlowSteps, FlowOptions, Reviewed, Stamp } from './pipeline/flow.ts';

export { explainError, withoutSecrets } from './errors/index.ts';
export type { ErrorKind, ExplainedError } from './errors/index.ts';
