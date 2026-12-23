// Rules that look at a prepared payment, or at any other prepared call, and say what the person
// should know before confirming.
// Three levels: info (worth a glance), caution (stop and read), block (cannot be confirmed).
import { sameAddress, truncateMiddle } from '../address/index.ts';
import { formatUnits } from '../amount/index.ts';
import { describeCall, describeWalletCall } from '../decode/index.ts';
import type { CallSummary, Summary, TokenMove } from '../decode/index.ts';
import { LEDGERS_PER_DAY } from '../network/index.ts';
import type { TokenInfo } from '../network/index.ts';
import type { RecipientKind, TransferIntent } from '../pipeline/index.ts';
import type { LimitStatus } from '../rules/index.ts';

export type RiskLevel = 'info' | 'caution' | 'block';

export type Risk = {
  code:
    | 'does-not-match' | 'unverified' | 'own-address' | 'not-enough'
    | 'whole-balance' | 'most-of-balance' | 'over-limit' | 'over-limit-on-purpose' | 'limit-full'
    | 'recipient-is-token' | 'recipient-unknown-contract' | 'recipient-nothing-there'
    | 'recipient-new-account' | 'recipient-needs-memo' | 'recipient-not-checked' | 'first-time'
    // For calls that are not a payment built by the wallet:
    | 'not-a-call' | 'changes-wallet' | 'needs-other-signature' | 'nothing-to-approve'
    | 'approval-unlimited' | 'approval-long' | 'approval' | 'approval-ends'
    | 'cannot-explain' | 'approves-other' | 'further-calls' | 'funds-leave'
    | 'not-paid-for' | 'approval-outside-limit' | 'token-not-listed' | 'token-added' | 'asked-by-site'
    // For changes to the wallet's own keys, made in the wallet:
    | 'adds-way-in' | 'removes-way-in' | 'one-way-in-left' | 'adds-pair-rule';
  level: RiskLevel;
  title: string;
  detail: string;
};

export type RiskInput = {
  wallet: string;
  intent: TransferIntent;
  summary: Summary;
  /** The wallet's balance of the token when the payment was prepared. */
  balance: bigint;
  recipient: RecipientKind;
  /** True when this wallet has paid the address before, from this browser. */
  paidBefore: boolean;
  /** What is left of the spending limit this payment is signed under. Absent or null: no limit applies. */
  limit?: LimitStatus | null;
  /**
   * True when the person asked to send a payment over the limit anyway, to see the wallet's
   * contract refuse it. The finding is then a caution that can be confirmed, not a block.
   */
  pastLimit?: boolean;
  /**
   * False when whoever pays the network fee does not pay to send this token. The payment can then
   * be reviewed, not sent. Absent or true: it is paid for.
   */
  paidFor?: boolean;
};

/** A payment that takes this share of the balance or more gets a caution (in hundredths of a percent). */
export const MOST_OF_BALANCE_BPS = 9000n;

const ORDER: Record<RiskLevel, number> = { block: 0, caution: 1, info: 2 };

export function assessTransfer(input: RiskInput): Risk[] {
  const { wallet, intent, summary, balance, recipient, paidBefore } = input;
  const risks: Risk[] = [];
  const add = (code: Risk['code'], level: RiskLevel, title: string, detail: string) => { risks.push({ code, level, title, detail }); };
  const symbol = intent.token.symbol;

  // What the network would do must be what was asked for. Wallet-built payments have no excuse to differ.
  const facts = summary.transfer;
  const matches = summary.kind === 'transfer' && facts !== null
    && facts.tokenContract === intent.token.contract && facts.to === intent.to
    && facts.from === wallet && facts.units === intent.units;
  if (!matches) {
    add('does-not-match', 'block', 'The prepared transaction is not the payment you asked for.',
      'The network\'s preview shows a different token, address or amount. Nothing can be confirmed. Start again.');
  }
  if (summary.unverified.length > 0) {
    add('unverified', 'block', 'The transaction contains something the wallet cannot explain.', summary.unverified.join(' '));
  }

  if (input.paidFor === false) {
    add('not-paid-for', 'block', `The fee sponsor does not pay to send ${symbol}.`,
      'A smart wallet cannot pay network fees itself. The sponsor pays for the wallet\'s own tokens and for classic assets you added, not for a custom contract. The token stays in the wallet and can still be received.');
  }

  if (sameAddress(intent.to, wallet)) {
    add('own-address', 'block', 'This is your own wallet address.', 'Sending to yourself changes nothing. Check the recipient.');
  }

  if (intent.units > balance) {
    add('not-enough', 'block', 'The wallet does not hold this much.',
      `You have ${formatUnits(balance, intent.token.decimals)} ${symbol}.`);
  } else if (balance > 0n && intent.units === balance) {
    add('whole-balance', 'caution', `This sends your entire ${symbol} balance.`, 'Nothing of it will be left in the wallet.');
  } else if (balance > 0n && intent.units * 10000n >= balance * MOST_OF_BALANCE_BPS) {
    add('most-of-balance', 'caution', `This sends most of your ${symbol} balance.`,
      `${formatUnits(balance - intent.units, intent.token.decimals)} ${symbol} will be left.`);
  }

  // The wallet's contract enforces the limit. Saying so here saves a device prompt for a payment it would refuse.
  const limit = input.limit ?? null;
  if (limit && intent.units > limit.left && input.pastLimit) {
    add('over-limit-on-purpose', 'caution', 'The wallet\'s contract will refuse this payment.',
      `It is more than your ${symbol} spending limit allows right now: ${formatUnits(limit.left, intent.token.decimals)} ${symbol} is left. You asked to send it anyway, to see the contract refuse it. Confirm opens the device prompt. Nothing will be sent and nothing is charged.`);
  } else if (limit && intent.units > limit.left) {
    add('over-limit', 'block', `This is more than your ${symbol} spending limit allows right now.`,
      `${formatUnits(limit.left, intent.token.decimals)} ${symbol} of the limit of ${formatUnits(limit.limit, intent.token.decimals)} ${symbol} is left. The wallet's contract would refuse this payment. The limit frees up again as earlier payments get older.`);
  } else if (limit && limit.full) {
    add('limit-full', 'block', `The ${symbol} spending limit cannot count another payment right now.`,
      'The limit keeps a list of the payments made in its period, and that list is full. It frees up as earlier payments get older.');
  }

  switch (recipient) {
    case 'token':
      add('recipient-is-token', 'block', 'This address is a token, not a wallet.',
        'Funds sent to a token\'s own address cannot be recovered. Check the recipient.');
      break;
    case 'contract':
      add('recipient-unknown-contract', 'caution', 'The recipient is a contract the wallet does not recognise.',
        'It is not a wallet of the kind this app creates. Only continue if you know that it can receive and return funds.');
      break;
    case 'missing-contract':
      add('recipient-nothing-there', 'caution', 'Nothing exists at this address yet.',
        'The funds will wait there. Only the party who can create a wallet at exactly this address will be able to use them.');
      break;
    case 'missing-account':
      if (intent.token.native) {
        add('recipient-new-account', 'caution', 'This account does not exist yet. This payment will open it.',
          'Nobody has used this address before. If it is mistyped, the funds go to an account that no one may hold the key to. Check it with the recipient.');
      } else {
        // Only XLM opens an account. Any other token is kept by its own contract under the address.
        add('recipient-new-account', 'caution', 'This account does not exist yet. This payment will not open it.',
          `The ${symbol} will wait at this address. The recipient can use it only after the account has been opened with XLM. If the address is mistyped, no one may hold the key to it. Check it with the recipient.`);
      }
      break;
    case 'memo-account':
      add('recipient-needs-memo', 'block', 'This account needs a memo with every payment.',
        'Exchanges and similar services use the memo to tell whose payment it is. This wallet cannot add a memo yet, so the payment could not be credited to you.');
      break;
    case 'unknown':
      add('recipient-not-checked', 'caution', 'The recipient could not be checked.',
        'The network did not answer the question of what is at this address. Check it yourself before you continue.');
      break;
    case 'account': case 'wallet':
      break;
  }

  if (!paidBefore) {
    add('first-time', 'info', 'First payment to this address from this browser.', `Check that ${truncateMiddle(intent.to)} is right: the whole address, not only its start and end.`);
  }

  return risks.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}

/** The most serious level present, or null when there is nothing to show. */
export function worstLevel(risks: Risk[]): RiskLevel | null {
  if (risks.some((risk) => risk.level === 'block')) return 'block';
  if (risks.some((risk) => risk.level === 'caution')) return 'caution';
  return risks.length > 0 ? 'info' : null;
}

// ---------------------------------------------------------------------------------------------
// Any single call: a transaction that came from outside, or a call the wallet cannot read as a
// payment. A payment found here gets the payment rules above as well, from the caller.
// ---------------------------------------------------------------------------------------------

export type CallRiskInput = {
  wallet: string;
  summary: CallSummary;
  /** The wallet's token list. */
  tokens: TokenInfo[];
  /** The wallet's balance of the token an allowance is about. Null when it is not known. */
  balance: bigint | null;
  latestLedger: number;
  /**
   * Where the call comes from. 'outside': pasted or scanned, and then nothing that changes the
   * wallet itself can be confirmed. 'wallet': built by the wallet's own settings screens.
   */
  origin: 'outside' | 'wallet';
  /**
   * False when whoever pays the network fee does not pay for this call. It can then be read,
   * not sent. Absent or true: it is paid for.
   */
  paidFor?: boolean;
  /** True when the token an allowance is about has a spending limit in this wallet. */
  tokenHasLimit?: boolean;
  /** Set when a site asked for the call: the site's address as the browser gave it. */
  askedBy?: string;
};

/** An allowance of this many units or more is treated as unlimited, whatever the balance. */
export const UNLIMITED_APPROVAL_UNITS = 1n << 63n;
/** An allowance that stays valid longer than this gets a caution. */
export const LONG_APPROVAL_LEDGERS = 30 * LEDGERS_PER_DAY;

/** A number of ledgers as a time span in plain words. Ledgers close about every five seconds. */
function span(ledgers: number): string {
  const hours = (ledgers * 5) / 3600;
  if (hours < 1) return 'less than an hour';
  if (hours < 48) return `about ${Math.round(hours)} ${Math.round(hours) === 1 ? 'hour' : 'hours'}`;
  return `about ${Math.round(hours / 24)} days`;
}

export function assessCall(input: CallRiskInput): Risk[] {
  const { wallet, summary, tokens, balance, latestLedger, origin } = input;
  const risks: Risk[] = [];
  const add = (code: Risk['code'], level: RiskLevel, title: string, detail: string) => { risks.push({ code, level, title, detail }); };
  const amount = (move: { token: string; units: bigint }): string => {
    const token = tokens.find((candidate) => candidate.contract === move.token);
    return token ? `${formatUnits(move.units, token.decimals)} ${token.symbol}` : `${move.units} units of the unlisted token ${truncateMiddle(move.token)}`;
  };
  const call = summary.call;

  if (input.askedBy !== undefined) {
    add('asked-by-site', 'info', `Asked by ${input.askedBy}.`,
      'The wallet cannot know who runs that site. What the call does is read from the network\'s own preview, not from what the site says about it.');
  }

  if (!call) {
    add('not-a-call', 'block', 'This is not a contract call.', 'The wallet signs contract calls only. Nothing can be confirmed.');
    return risks;
  }

  if (origin === 'outside' && (summary.kind === 'wallet' || summary.touchesWallet)) {
    add('changes-wallet', 'block', 'This would change your wallet itself.',
      `${summary.kind === 'wallet' ? `It ${describeWalletCall(call.fn)}.` : 'One of the calls it asks you to approve is a call to your own wallet.'} A change like this decides who can open the wallet and what it allows. It is only ever made from the wallet's own settings, never from a transaction that came from somewhere else.`);
  }

  if (summary.otherSigners.length > 0) {
    const who = summary.otherSigners.map((signer) => (signer ? truncateMiddle(signer) : 'the account that submits the transaction')).join(', ');
    add('needs-other-signature', 'block', 'This needs a signature this wallet cannot give.', `Someone else must also approve: ${who}. This wallet signs for itself only.`);
  }

  if (summary.approvals.length === 0) {
    add('nothing-to-approve', 'block', 'This call asks nothing of your wallet.', 'There is nothing for your passkey to approve, so there is nothing to confirm here.');
  } else if (!summary.approvesTheCall) {
    add('approves-other', 'caution', 'You are asked to approve something other than the call itself.',
      summary.otherApprovals.length > 0 ? summary.otherApprovals.join('; ') + '.' : 'The same call is to be approved more than once.');
  }

  const facts = summary.approve;
  if (facts) {
    const spender = truncateMiddle(facts.spender);
    const what = amount({ token: facts.tokenContract, units: facts.units });
    const remaining = facts.validUntilLedger - latestLedger;
    if (facts.units === 0n) {
      add('approval-ends', 'info', `This ends the permission of ${spender} to take this token from your wallet.`, 'Nothing is moved.');
    } else {
      if (facts.units >= UNLIMITED_APPROVAL_UNITS || (balance !== null && facts.units > balance)) {
        add('approval-unlimited', 'block', 'This is an unlimited permission to take funds from your wallet.',
          `It would let ${spender} take ${facts.units >= UNLIMITED_APPROVAL_UNITS ? 'practically any amount' : what}${balance !== null ? `, more than the ${amount({ token: facts.tokenContract, units: balance })} you hold` : ''}. That covers everything you have now and whatever arrives later. Ask for a permission for the exact amount instead.`);
      }
      if (remaining > LONG_APPROVAL_LEDGERS) {
        add('approval-long', 'caution', 'This permission stays valid for a long time.', `It ends ${span(remaining)} from now. A permission is safest when it ends soon after it is used.`);
      }
      if (input.tokenHasLimit) {
        add('approval-outside-limit', 'caution', 'Your spending limit does not count this permission.',
          `The limit counts payments this wallet makes itself. What ${spender} takes with this permission is taken by them, so it comes on top of the limit: up to ${what}.`);
      }
      add('approval', 'caution', `This lets ${spender} take up to ${what} from your wallet.`,
        `Nothing moves now. Until the permission ends, ${remaining > 0 ? span(remaining) + ' from now' : 'which is at once'} (ledger ${facts.validUntilLedger}), ${spender} can take the amount without asking again. Only continue if you know who that is.`);
    }
  }

  if (summary.kind === 'other') {
    const listed = tokens.some((token) => token.contract === call.contract);
    add('cannot-explain', 'caution', 'The wallet cannot explain this call.',
      `${listed ? 'It is a function of a listed token that the wallet does not read' : `The contract ${truncateMiddle(call.contract)} is not a token on this wallet's list`}: ${describeCall(call)}. Only continue if you know exactly what it does.`);
  }

  if (summary.kind === 'transfer' && summary.transfer && !summary.transfer.token) {
    add('token-not-listed', 'caution', 'This sends a token that is not on the wallet\'s list.',
      `The wallet does not know how the token ${truncateMiddle(summary.transfer.tokenContract)} counts, so the amount is shown in its smallest units: ${summary.transfer.units} to ${truncateMiddle(summary.transfer.to)}. Only continue if you know this token.`);
  }

  const about = summary.kind === 'transfer' ? summary.transfer?.token : summary.kind === 'approve' ? summary.approve?.token : null;
  if (about?.added) {
    add('token-added', 'info', `${about.symbol} here is a token you added to your list yourself.`,
      about.added.kind === 'asset'
        ? `It is the classic asset ${about.symbol} of the issuer ${truncateMiddle(about.issuer ?? '')}. The wallet checked that the contract belongs to that asset, and nothing more.`
        : `It is the custom contract ${truncateMiddle(about.contract)}, which chose its own name. The wallet knows nothing more about it.`);
  }

  if (input.paidFor === false) {
    add('not-paid-for', 'block', 'The fee sponsor does not pay for this kind of call.',
      'A smart wallet cannot pay network fees itself. The sponsor pays for payments, for permissions to spend on the listed tokens and for trades on a pool the wallet knows. It pays for nothing else. You can read this call here, but it cannot be sent from this app.');
  }

  if (summary.furtherCalls.length > 0) {
    add('further-calls', 'caution', 'Your approval also covers further calls.', summary.furtherCalls.join('; ') + '.');
  }

  // A payment is expected to move its own amount, once. Everything else that leaves is pointed out.
  let leaving: TokenMove[] = summary.leaving;
  const payment = summary.transfer;
  if (payment) {
    const at = leaving.findIndex((move) => move.token === payment.tokenContract && move.to === payment.to && move.units === payment.units);
    if (at >= 0) leaving = leaving.filter((_, index) => index !== at);
  }
  if (leaving.length > 0) {
    add('funds-leave', 'caution', payment ? 'More leaves your wallet than the payment itself.' : 'Funds leave your wallet in the network\'s preview.',
      leaving.map((move) => `${amount(move)} to ${truncateMiddle(move.to)}`).join('; ') + '.');
  }

  return risks.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}
