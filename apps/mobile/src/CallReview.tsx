// The review of a contract call that did not start in this wallet: one that was pasted, or one
// a site asked for. Both screens show this same card, so a call reads the same wherever it
// came from. Everything on it is built from the network's own preview of the call.
import { useState } from 'react';
import {
  TESTNET, describeCall, describeWalletCall, formatUnits, inGroups, nativeToken, periodWords, truncateMiddle,
} from '@jayx/core';
import type { OutsideReview, TokenInfo } from '@jayx/core';
import { listedTokens } from './tokenList';
import { PayingWallet } from './WalletList';
import { Body, Card, Heading, Hint, Mono, Row, TextButton } from './ui';

// Network fees are always counted in the network's own token.
const feeToken = nativeToken(TESTNET);

/** The amount of a token in words: "1 JTEST", or the smallest units when the token is not on the list. */
export function amountWords(units: bigint, token: TokenInfo | null, contract: string): string {
  return token ? `${formatUnits(units, token.decimals)} ${token.symbol}` : `${units} of the smallest units of token ${truncateMiddle(contract)}`;
}

/** What the call does, built only from the network's preview. */
export function WhatItDoes({ review, wallet }: { review: OutsideReview; wallet: string }) {
  const { summary } = review;
  if (summary.kind === 'approve' && summary.approve) {
    const facts = summary.approve;
    const remaining = facts.validUntilLedger - review.latestLedger;
    return (
      <>
        <Heading>{facts.units === 0n ? 'Ends a permission to spend' : 'A permission to spend'}</Heading>
        <Body>
          {facts.units === 0n
            ? 'After this, the address below can no longer take this token from your wallet.'
            : 'Nothing moves now. The address below may take the amount from your wallet later, without asking again.'}
        </Body>
        <Row label="WHO MAY TAKE IT">{truncateMiddle(facts.spender, 6, 6)}</Row>
        <Mono>{inGroups(facts.spender).join(' ')}</Mono>
        <Row label="UP TO">{amountWords(facts.units, facts.token, facts.tokenContract)}</Row>
        {facts.units > 0n ? (
          <Row label="UNTIL">{remaining > 0 ? `Ledger ${facts.validUntilLedger}, ${periodWords(remaining)} from now` : `Ledger ${facts.validUntilLedger}, which has passed`}</Row>
        ) : null}
        {review.balance !== null && facts.token ? <Row label="YOU HOLD">{amountWords(review.balance, facts.token, facts.tokenContract)}</Row> : null}
        {facts.owner !== wallet ? <Row label="TAKEN FROM">{truncateMiddle(facts.owner, 6, 6)}, which is not this wallet</Row> : null}
      </>
    );
  }
  if (summary.kind === 'transfer' && summary.transfer) {
    const facts = summary.transfer;
    return (
      <>
        <Heading>A payment</Heading>
        <Row label="AMOUNT">{amountWords(facts.units, facts.token, facts.tokenContract)}</Row>
        <Row label="FROM">{facts.from === wallet ? 'This wallet' : `${truncateMiddle(facts.from, 6, 6)}, which is not this wallet`}</Row>
        <Row label="TO">{truncateMiddle(facts.to, 6, 6)}</Row>
        <Mono>{inGroups(facts.to).join(' ')}</Mono>
      </>
    );
  }
  if (summary.kind === 'wallet' && summary.call) {
    return (
      <>
        <Heading>A change to this wallet</Heading>
        <Body>This call {describeWalletCall(summary.call.fn)}.</Body>
        <Row label="THE CALL">{describeCall(summary.call)}</Row>
      </>
    );
  }
  return (
    <>
      <Heading>A call the wallet cannot explain</Heading>
      <Body>The wallet knows payments and permissions to spend. This is something else, so it can only be shown as it is.</Body>
      <Row label="THE CALL">{summary.call ? describeCall(summary.call) : 'Not a contract call'}</Row>
    </>
  );
}

/** The review card: what the call does, who pays the fee, what was left behind, and the details on request. */
export function CallCard({ review, wallet, source, askedBy }: {
  review: OutsideReview; wallet: string;
  /** Where the call came from, for the sentence that says the review does not rely on it. */
  source: 'pasted' | 'site';
  /** The address of the site that asked, when one did. */
  askedBy?: string;
}) {
  const [details, setDetails] = useState(false);
  return (
    <Card>
      {askedBy ? <Row label="ASKED BY">{askedBy}</Row> : null}
      <PayingWallet wallet={wallet} />
      <WhatItDoes review={review} wallet={wallet} />
      <Row label="NETWORK FEE">Free for you</Row>
      <Hint>
        {source === 'site'
          ? 'This comes from the network\'s own preview of the call, not from what the site says about it.'
          : 'This comes from the network\'s own preview of the call, not from what the pasted text says about itself.'}
      </Hint>
      {review.notes.map((line) => <Hint key={line}>{line}</Hint>)}
      <TextButton label={details ? 'Hide details' : 'Details'} onPress={() => setDetails(!details)} />
      {details ? (
        <>
          <Row label="THE CALL, AS THE NETWORK PREVIEWED IT">{review.summary.call ? describeCall(review.summary.call) : 'Not a contract call'}</Row>
          <Row label="YOUR PASSKEY APPROVES">{review.summary.approvals.length > 0 ? review.summary.approvals.join('\n') : 'Nothing'}</Row>
          <Row label="FUNDS THAT LEAVE THE WALLET NOW">
            {!review.summary.movesKnown ? 'The network reported none that could be read'
              : review.summary.leaving.length === 0 ? 'None'
                : review.summary.leaving.map((move) => `${amountWords(move.units, listedTokens(wallet).find((item) => item.contract === move.token) ?? null, move.token)} to ${truncateMiddle(move.to)}`).join('\n')}
          </Row>
          {review.expiresAtLedger !== null ? (
            <>
              <Row label="SIGNED UNDER">
                {review.ruleId === null ? 'A rule chosen when signing' : `Rule ${review.ruleId} of wallet ${truncateMiddle(wallet)}`}
              </Row>
              <Row label="SIGNATURE VALID UNTIL">Ledger {review.expiresAtLedger}, about five minutes after the review was made</Row>
            </>
          ) : (
            <Row label="SIGNATURE">None was prepared, because this call cannot be confirmed</Row>
          )}
          <Row label="FEE PAID BY">
            The {review.feePaidBy === 'development' ? 'test fee account' : 'sponsor'}, about {formatUnits(review.resourceFee, feeToken.decimals)} {feeToken.symbol}
          </Row>
        </>
      ) : null}
    </Card>
  );
}
