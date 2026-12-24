// Turns whatever went wrong into: what happened, what to do next, and whether trying again is safe.
// The raw error stays available one level down, never as the headline.

export type ErrorKind =
  | 'prompt-cancelled'    // the person closed the device prompt, or it timed out
  | 'prompt-blocked'      // the browser refused to open the device prompt (page not in front)
  | 'passkey-refused'     // the device could not create or use the passkey
  | 'passkeys-unavailable'
  | 'network'             // could not reach the network
  | 'network-busy'        // the network answered "busy, try later"
  | 'faucet'              // the testnet faucet did not pay out
  | 'not-signed-in'
  | 'wallet-not-found'    // no wallet exists at the address this passkey leads to
  | 'wallet-lookup'       // the wallet could not be looked up or confirmed right now
  | 'wallet-rejected'     // a wallet was found but it failed a safety check
  | 'passkey-removed'     // the passkey's wallet exists, but the passkey is no longer one of its keys
  | 'needs-passkey'       // a wallet this browser listed cannot be opened here without its passkey
  | 'own-address'         // the recipient is the wallet that is paying
  | 'not-enough-funds'    // the wallet holds less than the payment needs
  | 'account-not-opened'  // the recipient account does not exist and the amount is too small to open it
  | 'cannot-receive'      // the recipient account has not added this asset, so it cannot hold it
  | 'over-limit'          // the wallet's contract refused a payment because of its spending limit
  | 'would-lock-wallet'   // a change to the wallet's rules that the app refuses to build
  | 'change-not-possible' // a change to the wallet's rules that makes no sense as things are
  | 'not-a-transaction'   // pasted text that is not a transaction the wallet can take
  | 'code-does-not-open'  // a recovery code that is not a key of the wallet it was entered for
  | 'not-a-wallet'        // recovery: nothing this app can recover at the address
  | 'not-visible-yet'     // recovery: the change was confirmed, but a read of the wallet does not show it yet
  | 'would-fail'          // the network's preview says the transaction would fail
  | 'failed-on-network'   // it was submitted and the network rejected or failed it: nothing moved
  | 'not-confirmed'       // it was submitted, but no confirmation arrived: the outcome is not known
  | 'sponsor-refused'     // the fee sponsor does not pay for this kind of request
  | 'sponsor-unavailable' // the fee sponsor could not be reached or cannot pay right now
  | 'invalid-input'
  | 'unknown';

export type ExplainedError = {
  kind: ErrorKind;
  /** One short sentence: what happened. */
  title: string;
  /** What to do next. */
  action: string;
  /** True when nothing was sent and pressing the same button again is safe. */
  safeToRetry: boolean;
  /** Technical text for a "details" view and for bug reports. */
  detail: string;
};

type ErrorLike = { name?: unknown; code?: unknown; message?: unknown; status?: unknown };

function describe(error: unknown): { name: string; code: string; message: string; detail: string } {
  const e = (error !== null && typeof error === 'object' ? error : {}) as ErrorLike;
  const name = typeof e.name === 'string' ? e.name : '';
  const code = typeof e.code === 'string' || typeof e.code === 'number' ? String(e.code) : '';
  const message = typeof e.message === 'string' ? e.message : typeof error === 'string' ? error : '';
  const shownName = name && name !== 'Error' ? `${name}: ` : '';
  const detail = withoutSecrets(`${shownName}${code ? `[${code}] ` : ''}${message || String(error)}`).slice(0, 600);
  return { name, code, message, detail };
}

// A recovery code is a secret key, and a secret key has a shape: S, then 55 more characters of
// a fixed set, in one piece or in groups of four. Nothing of that shape is ever shown, copied
// into a report or kept, whoever put it into an error text.
//
// In one piece: any unbroken run of those characters that is long enough to hold a key and has
// an S with 55 more behind it. The whole run goes, because other text may touch the key on
// either side ("key=S…" written as "key%3DS…", or a letter typed after it). This also takes out
// the odd long run that is no key. Removing too much from an error text costs nothing.
const KEY_LETTERS_RUN = /[A-Za-z2-7]{56,}/g;
const KEY_IN_RUN = /[Ss][A-Za-z2-7]{55}/;
// In groups of four, with up to three separating characters between them: spaces of any kind,
// line ends, commas, underscores or hyphens.
const SECRET_IN_GROUPS = /[Ss][A-Za-z2-7]{3}(?:[\s,_-]{1,3}[A-Za-z2-7]{4}){13}/g;
const REMOVED = '[secret key removed]';

/** Any text with everything taken out that has the shape of a secret key. */
export function withoutSecrets(text: string): string {
  return text
    .replace(KEY_LETTERS_RUN, (run) => (KEY_IN_RUN.test(run) ? REMOVED : run))
    .replace(SECRET_IN_GROUPS, REMOVED);
}

const TEXT: Record<ErrorKind, { title: string; action: string; safeToRetry: boolean }> = {
  'prompt-cancelled': {
    title: 'The device prompt was closed or timed out.',
    action: 'Nothing was sent. Press the button again when you are ready.',
    safeToRetry: true,
  },
  'prompt-blocked': {
    title: 'The browser did not open the device prompt.',
    action: 'Nothing was sent. Keep this window in front and press the button again.',
    safeToRetry: true,
  },
  'passkey-refused': {
    title: 'The device could not complete the passkey request.',
    action: 'Nothing was sent. Try again. If it keeps failing, check that screen lock is set up on this device.',
    safeToRetry: true,
  },
  'passkeys-unavailable': {
    title: 'This browser cannot use passkeys here.',
    action: 'Open the wallet in a current browser, over HTTPS.',
    safeToRetry: false,
  },
  'network': {
    title: 'The network could not be reached.',
    action: 'Check your connection and try again.',
    safeToRetry: true,
  },
  'network-busy': {
    title: 'The network is busy right now.',
    action: 'Nothing was sent. Wait a moment and try again.',
    safeToRetry: true,
  },
  'faucet': {
    title: 'The test faucet did not pay out.',
    action: 'Wait a moment and try again. The faucet limits how often it pays.',
    safeToRetry: true,
  },
  'not-signed-in': {
    title: 'No wallet is open.',
    action: 'Sign in or create a wallet first.',
    safeToRetry: false,
  },
  'wallet-not-found': {
    title: 'No wallet was found for this passkey on the test network.',
    action: 'The test network is reset from time to time, which removes wallets. The passkey may also belong to another app. Create a new wallet to continue.',
    safeToRetry: false,
  },
  'wallet-lookup': {
    title: 'The wallet for this passkey could not be confirmed right now.',
    action: 'Nothing was changed. The lookup service may be a few seconds behind. Wait a moment and sign in again.',
    safeToRetry: true,
  },
  'wallet-rejected': {
    title: 'A wallet was found, but it did not pass the safety checks.',
    action: 'It was not opened. Nothing was changed. Copy the details if you want to report this.',
    safeToRetry: false,
  },
  'passkey-removed': {
    title: 'This passkey is no longer a key of its wallet.',
    action: 'The wallet was not opened. The passkey was taken off the wallet in its settings, for example after a recovery. Sign in with a passkey the wallet still lists, or use the recovery code.',
    safeToRetry: false,
  },
  'needs-passkey': {
    title: 'This wallet needs its passkey to open here.',
    action: 'Nothing was changed, and the wallet that was open is still open. Choose "Open a wallet with its passkey" and pick that wallet\'s passkey.',
    safeToRetry: false,
  },
  'own-address': {
    title: 'This is your own wallet\'s address.',
    action: 'Nothing was sent. Enter the address of the wallet or account you want to pay.',
    safeToRetry: false,
  },
  'not-enough-funds': {
    title: 'The wallet does not hold enough for this.',
    action: 'Nothing was sent. Lower the amount or add funds.',
    safeToRetry: false,
  },
  'account-not-opened': {
    title: 'This account does not exist yet, and the amount is too small to open it.',
    action: 'Nothing was sent. A first payment of at least 1 XLM opens an account. Send 1 XLM or more, or check the address.',
    safeToRetry: false,
  },
  'cannot-receive': {
    title: 'This account cannot receive this token yet.',
    action: 'Nothing was sent. A classic account (G…) has to exist and to have added the token (a trustline) before it can hold it. Ask the recipient to add it, or send to a smart wallet (C…), which needs no such step.',
    safeToRetry: false,
  },
  'over-limit': {
    title: 'The wallet\'s contract refused this payment: it is over the spending limit.',
    action: 'Nothing was sent. Send a smaller amount, wait until earlier payments no longer count, or change the limit in the wallet\'s settings.',
    safeToRetry: false,
  },
  'would-lock-wallet': {
    title: 'This change was not made, because it could lock you out of the wallet.',
    action: 'Nothing was changed. The details say what is missing.',
    safeToRetry: false,
  },
  'change-not-possible': {
    title: 'This change cannot be made as things are.',
    action: 'Nothing was changed. The details say why.',
    safeToRetry: false,
  },
  'not-a-transaction': {
    title: 'This is not a transaction the wallet can take.',
    action: 'Nothing was signed. The details say why.',
    safeToRetry: false,
  },
  'code-does-not-open': {
    title: 'This code does not open this wallet.',
    action: 'Nothing was changed. Three things to check: the wallet address is the right one, every character of the code is as you wrote it down, and the code was not removed or replaced since then.',
    safeToRetry: false,
  },
  'not-a-wallet': {
    title: 'There is no wallet at this address that this app can open.',
    action: 'Nothing was changed. Check the address: it starts with C and has 56 characters. The test network is reset from time to time, which removes wallets.',
    safeToRetry: false,
  },
  'not-visible-yet': {
    title: 'The change was sent, but the wallet does not show it yet.',
    action: 'Nothing is lost. Wait a few seconds and try again. The same passkey is used and nothing is sent a second time.',
    safeToRetry: true,
  },
  'would-fail': {
    title: 'The network reports that this transaction would fail.',
    action: 'Nothing was sent. Check the address and the amount. The details hold the network\'s reason.',
    safeToRetry: false,
  },
  'failed-on-network': {
    title: 'The network did not carry out the transaction.',
    action: 'Nothing was moved. You can try again. If it keeps failing, copy the details.',
    safeToRetry: true,
  },
  'not-confirmed': {
    title: 'The network did not confirm the transaction in time.',
    action: 'It may still go through. Check your balance or the explorer before you try again.',
    safeToRetry: false,
  },
  'sponsor-refused': {
    title: 'The fee sponsor does not pay for this request.',
    action: 'Nothing was sent. The details hold the sponsor\'s reason.',
    safeToRetry: false,
  },
  'sponsor-unavailable': {
    title: 'The fee sponsor is not available right now.',
    action: 'Nothing was sent. Wait a moment and try again.',
    safeToRetry: true,
  },
  'invalid-input': {
    title: 'Something in the request is not valid.',
    action: 'Check the address and the amount.',
    safeToRetry: false,
  },
  'unknown': {
    title: 'Something went wrong.',
    action: 'Try again. If it keeps happening, copy the details and report them.',
    safeToRetry: false,
  },
};

function classify(name: string, code: string, message: string): ErrorKind {
  // Order matters: the most specific signals first. Names set by the app's own adapters come first of all.
  if (name === 'OwnAddress') return 'own-address';
  if (name === 'NotEnoughFunds') return 'not-enough-funds';
  if (name === 'AccountNotOpened') return 'account-not-opened';
  if (name === 'CannotReceiveToken') return 'cannot-receive';
  // The spending-limit policy's own refusal. Its number is checked before the general "would fail",
  // because it arrives inside a failed preview.
  if (name === 'OverLimit' || /SpendingLimitExceeded|Error\(Contract, #3221\)/.test(message)) return 'over-limit';
  if (name === 'WouldLockWallet') return 'would-lock-wallet';
  if (name === 'ChangeNotPossible') return 'change-not-possible';
  if (name === 'NotATransaction') return 'not-a-transaction';
  if (name === 'CodeDoesNotOpen') return 'code-does-not-open';
  if (name === 'NotAWallet') return 'not-a-wallet';
  if (name === 'NotConfirmedYet') return 'not-visible-yet';
  if (name === 'NeedsPasskey') return 'needs-passkey';
  if (name === 'SimulationFailed') return 'would-fail';
  if (name === 'TransactionFailed') return 'failed-on-network';
  if (name === 'OutcomeUnknown') return 'not-confirmed';
  if (name === 'SponsorRefused') return 'sponsor-refused';
  if (name === 'SponsorUnavailable') return 'sponsor-unavailable';
  // The app's passkey adapter tells a closed prompt from a refused one. Its wording survives
  // even when a library wraps the error and changes the name.
  if (name === 'PromptBlocked' || /prompt was refused by the browser/i.test(message)) return 'prompt-blocked';
  if (name === 'PromptCancelled' || /device prompt was closed/i.test(message)) return 'prompt-cancelled';
  // Without that help: one browser's refusal has its own wording. Its message for a closed prompt
  // also contains "request is not allowed", so only the exact refusal text counts here.
  if (/CredentialsContainer request is not allowed/i.test(message)) return 'prompt-blocked';
  if (name === 'AbortError' || /timed out or was not allowed|operation was aborted|user cancel/i.test(message)) return 'prompt-cancelled';
  if (name === 'NotAllowedError') return 'prompt-cancelled';
  if (name === 'NotSupportedError' || /publickeycredential is not defined|webauthn is not supported/i.test(message)) return 'passkeys-unavailable';
  if (name === 'UnknownError' || name === 'InvalidStateError' || name === 'ConstraintError') return 'passkey-refused';
  if (/not found on-chain/i.test(message)) return 'wallet-not-found';
  // The smart-account library found the wallet and read its rules, and the passkey is not in them.
  if (/Context rule \d+ no longer exists on wallet|not one exact live signer|belongs to an expired context rule/i.test(message)) return 'passkey-removed';
  if (name === 'WalletProvenanceError' || name === 'IndexerError' || /indexer/i.test(message)) return 'wallet-lookup';
  if (name === 'WalletOwnershipError' || name === 'WalletCodeNotAcceptedError' || name === 'WalletAmbiguousError') return 'wallet-rejected';
  if (name === 'WalletNotConnectedError' || /wallet (is )?not connected/i.test(message)) return 'not-signed-in';
  if (/faucet|friendbot/i.test(message)) return 'faucet';
  if (/queue full|retry later|too many requests|rate limit/i.test(message)) return 'network-busy';
  if (name === 'TypeError' && /fetch|network|load failed/i.test(message)) return 'network';
  if (/networkerror|failed to fetch|network request failed|econn|enotfound|timeout/i.test(message)) return 'network';
  if (code === 'INVALID_INPUT' || name === 'ValidationError') return 'invalid-input';
  return 'unknown';
}

/** Explains any thrown value or failed result in plain words. Never throws. */
export function explainError(error: unknown): ExplainedError {
  const { name, code, message, detail } = describe(error);
  const kind = classify(name, code, message);
  return { kind, ...TEXT[kind], detail };
}
