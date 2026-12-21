// Rules that look at a prepared payment and say what the person should know before confirming.
// Three levels: info (worth a glance), caution (stop and read), block (cannot be confirmed).
import { sameAddress, truncateMiddle } from '../address/index.ts';
import { formatUnits } from '../amount/index.ts';
import type { Summary } from '../decode/index.ts';
import type { RecipientKind, TransferIntent } from '../pipeline/index.ts';

export type RiskLevel = 'info' | 'caution' | 'block';

export type Risk = {
  code:
    | 'does-not-match' | 'unverified' | 'own-address' | 'not-enough'
    | 'whole-balance' | 'most-of-balance'
    | 'recipient-is-token' | 'recipient-unknown-contract' | 'recipient-nothing-there'
    | 'recipient-new-account' | 'recipient-needs-memo' | 'recipient-not-checked' | 'first-time';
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
    add('first-time', 'info', 'First payment to this address from this browser.', `Check that ${truncateMiddle(intent.to)} is right, start and end.`);
  }

  return risks.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}

/** The most serious level present, or null when there is nothing to show. */
export function worstLevel(risks: Risk[]): RiskLevel | null {
  if (risks.some((risk) => risk.level === 'block')) return 'block';
  if (risks.some((risk) => risk.level === 'caution')) return 'caution';
  return risks.length > 0 ? 'info' : null;
}
