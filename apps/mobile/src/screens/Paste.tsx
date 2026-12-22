// Paste a transaction: for a transaction that another site or tool made and asks this wallet
// to sign. The wallet takes the one contract call out of it, lets the network preview that
// call and explains it. Nothing is signed before the review, and a call that a rule blocks
// never gets as far as the device prompt.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import {
  TESTNET, checkPasted, describeCall, describeWalletCall, explorerLink, formatUnits, inGroups, nativeToken, periodWords, readPaste, truncateMiddle,
  worstLevel,
} from '@jayx/core';
import type { OutsideCalls, OutsideCallsState, OutsideReview, TokenInfo, Wallet } from '@jayx/core';
import { exampleTransaction, outsideCallsOf, readPasted } from '../wallet';
import { useBackLock } from '../back';
import type { ExampleKind } from '../wallet';
import {
  Body, Button, Card, Check, ErrorNotice, Field, Heading, Hint, Mono, Notice, Problem, Progress, RiskNote, Row, Screen, TextButton, Title,
} from '../ui';

const IDLE: OutsideCallsState = {
  phase: 'idle', prepared: null, result: null, error: null, refreshed: false, verifying: false, finding: null, verifyError: null,
};

// Network fees are always counted in the network's own token.
const feeToken = nativeToken(TESTNET);

const EXAMPLES: { kind: ExampleKind; label: string }[] = [
  { kind: 'small-permission', label: 'A small permission to spend the test token' },
  { kind: 'unlimited-permission', label: 'An unlimited permission to spend the test token' },
  { kind: 'adds-a-key', label: 'A new key for this wallet' },
];

/** The amount of a token in words: "1 JTEST", or the smallest units when the token is not on the list. */
function amountWords(units: bigint, token: TokenInfo | null, contract: string): string {
  return token ? `${formatUnits(units, token.decimals)} ${token.symbol}` : `${units} of the smallest units of token ${truncateMiddle(contract)}`;
}

/** What the call does, built only from the network's preview. */
function WhatItDoes({ review, wallet }: { review: OutsideReview; wallet: string }) {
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

export function Paste({ wallet, onClose, onPayment }: {
  wallet: Wallet; onClose: () => void;
  /** A pasted plain payment is handed on, to be reviewed as a payment. */
  onPayment: (payment: { to: string; token: TokenInfo; units: bigint }) => void;
}) {
  const [step, setStep] = useState<'paste' | 'call'>('paste');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [secretNote, setSecretNote] = useState('');
  const [making, setMaking] = useState<ExampleKind | null>(null);
  const [read, setRead] = useState(false);
  const [details, setDetails] = useState(false);

  // One flow for as long as this screen is open.
  const [calls, setCalls] = useState<OutsideCalls | null>(null);
  useEffect(() => {
    const made = outsideCallsOf(wallet.address);
    setCalls(made);
    return () => { made.dispose(); setCalls(null); };
  }, [wallet.address]);
  const subscribe = useCallback((listener: () => void) => (calls ? calls.subscribe(listener) : () => {}), [calls]);
  const getState = useCallback(() => (calls ? calls.getState() : IDLE), [calls]);
  const state = useSyncExternalStore(subscribe, getState, getState);

  // What the pasted text is, decided on this device before anything is asked of the network.
  const taken = useMemo(() => {
    const pasted = readPaste(text, TESTNET.passphrase);
    if (!pasted.ok) return { pasted, checked: null };
    return { pasted, checked: checkPasted(readPasted(pasted.data), { wallet: wallet.address, tokens: TESTNET.tokens }) };
  }, [text, wallet.address]);
  const pasted = taken.pasted;
  const checked = taken.checked;

  const prepared = state.prepared;
  const busy = state.phase === 'signing' || state.phase === 'submitting';
  useBackLock(busy || state.phase === 'preparing');
  const worst = prepared ? worstLevel(prepared.risks) : null;

  // A secret key must never stay on the screen or in memory: the field is emptied at once.
  function onText(next: string) {
    const kind = readPaste(next, TESTNET.passphrase);
    if (!kind.ok && kind.problem === 'secret-key') {
      setText('');
      setSecretNote(`${kind.message} The field was emptied.`);
    } else {
      setText(next);
      if (next.trim() !== '') setSecretNote('');
    }
    setNote('');
  }

  async function fromClipboard() {
    try {
      const got: unknown = await (globalThis as any).navigator.clipboard.readText();
      onText(typeof got === 'string' ? got.trim() : '');
    } catch {
      setNote('The clipboard could not be read. Paste into the field instead.');
    }
  }

  async function example(kind: ExampleKind) {
    setMaking(kind);
    setNote('');
    try {
      onText(await exampleTransaction(kind, wallet.address));
      setNote('An example was put into the field. It is built for this wallet and sends nothing by itself.');
    } catch {
      setNote('The example could not be built. The test network did not answer. Try again.');
    } finally {
      setMaking(null);
    }
  }

  function review() {
    if (!pasted.ok || !checked || !checked.ok) return;
    if (checked.payment) {
      onPayment(checked.payment);
      return;
    }
    if (!calls) return;
    setRead(false);
    setDetails(false);
    setStep('call');
    void calls.prepare({ data: pasted.data, notes: pasted.notes });
  }

  function back() {
    calls?.reset();
    setStep('paste');
  }

  function another() {
    calls?.reset();
    setText('');
    setNote('');
    setStep('paste');
  }

  if (step === 'paste') {
    return (
      <Screen>
        <Title>Paste a transaction</Title>
        <Hint>For a transaction that another site or tool made and asks this wallet to sign.</Hint>
        <Card>
          <Field label="Transaction" value={text} onChangeText={onText} placeholder="Base64 text, or a web+stellar:tx link" tall exact />
          <TextButton label="Paste from the clipboard" onPress={() => void fromClipboard()} />
          {note ? <Hint>{note}</Hint> : null}
          {secretNote ? <Problem>{secretNote}</Problem> : null}
          {!pasted.ok && pasted.problem !== 'empty' && pasted.problem !== 'secret-key' ? <Problem>{pasted.message}</Problem> : null}
          {checked && !checked.ok ? <Problem>{checked.message}</Problem> : null}
          {pasted.ok && checked && checked.ok ? (
            <>
              <Row label="RECOGNISED AS">
                {pasted.from === 'link' ? 'A transaction link. ' : ''}{checked.form === 'envelope' ? 'A whole transaction with one contract call' : 'One contract call'}
                {checked.payment ? ', which is a plain payment out of this wallet' : ''}
              </Row>
              <Row label="THE CALL">{describeCall(checked.call)}</Row>
              <Hint>
                {checked.payment
                  ? 'It is reviewed as a payment: the recipient and your spending limit are checked as in Send.'
                  : 'Next, the network previews this call and the wallet explains what it would do. Nothing is signed before you have seen that.'}
              </Hint>
            </>
          ) : null}
          <Button label="Review" kind="primary" disabled={!pasted.ok || !checked || !checked.ok || (!checked.payment && !calls)} onPress={review} />
          <Button label="Cancel" kind="quiet" onPress={onClose} />
        </Card>
        <Card>
          <Heading>Try an example</Heading>
          <Hint>
            Three transactions of the kind a site could hand you, built for this wallet on the test network. The address and the key in them belong to no one.
          </Hint>
          {EXAMPLES.map((item) => (
            <TextButton key={item.kind} label={item.label} disabled={making !== null} onPress={() => void example(item.kind)} />
          ))}
          {making ? <Progress>Building the example.</Progress> : null}
        </Card>
      </Screen>
    );
  }

  if (state.phase === 'done' && state.result && prepared) {
    const hash = state.result.hash;
    return (
      <Screen>
        <Title>Done</Title>
        <Body>The call was signed by your passkey and confirmed on the test network in ledger {state.result.ledger}.</Body>
        <Card>
          <WhatItDoes review={prepared} wallet={wallet.address} />
          <Row label="NETWORK FEE">Free for you</Row>
          <Button label="Done" kind="primary" onPress={onClose} />
          <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', hash))} />
          <Button label="Paste another" kind="quiet" onPress={another} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>{state.phase === 'failed' ? 'Not sent' : 'Review the call'}</Title>
      {state.phase === 'failed' ? null : <Hint>Read what it does. Confirm only if you asked for exactly this.</Hint>}

      {state.phase === 'failed' && state.error ? <ErrorNotice error={state.error} /> : null}

      {state.phase === 'preparing' || state.phase === 'idle' ? (
        <Card>
          {state.error ? <ErrorNotice error={state.error} /> : null}
          <Progress>
            {state.error ? 'Getting the call ready again. This takes a few seconds.' : 'Asking the network what this call would do. This takes a few seconds.'}
          </Progress>
        </Card>
      ) : null}

      {state.phase === 'failed' ? (
        <Card>
          {state.error?.kind === 'not-confirmed' ? (
            <>
              <Hint>Look at the wallet's latest activity before you try again. If the call is listed there, it went through.</Hint>
              <Button label="View the wallet on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} />
            </>
          ) : null}
          <Button label="Back to the pasted text" kind="primary" onPress={back} />
          <Button label="Back to the wallet" kind="quiet" onPress={onClose} />
        </Card>
      ) : null}

      {prepared && (state.phase === 'ready' || busy) ? (
        <>
          <Card>
            <WhatItDoes review={prepared} wallet={wallet.address} />
            <Row label="NETWORK FEE">Free for you</Row>
            <Hint>This comes from the network's own preview of the call, not from what the pasted text says about itself.</Hint>
            {prepared.notes.map((line) => <Hint key={line}>{line}</Hint>)}
            <TextButton label={details ? 'Hide details' : 'Details'} onPress={() => setDetails(!details)} />
            {details ? (
              <>
                <Row label="THE CALL, AS THE NETWORK PREVIEWED IT">{prepared.summary.call ? describeCall(prepared.summary.call) : 'Not a contract call'}</Row>
                <Row label="YOUR PASSKEY APPROVES">{prepared.summary.approvals.length > 0 ? prepared.summary.approvals.join('\n') : 'Nothing'}</Row>
                <Row label="FUNDS THAT LEAVE THE WALLET NOW">
                  {!prepared.summary.movesKnown ? 'The network reported none that could be read'
                    : prepared.summary.leaving.length === 0 ? 'None'
                      : prepared.summary.leaving.map((move) => `${amountWords(move.units, TESTNET.tokens.find((item) => item.contract === move.token) ?? null, move.token)} to ${truncateMiddle(move.to)}`).join('\n')}
                </Row>
                {prepared.expiresAtLedger !== null ? (
                  <>
                    <Row label="SIGNED UNDER">
                      {prepared.ruleId === null ? 'A rule chosen when signing' : `Rule ${prepared.ruleId} of wallet ${truncateMiddle(wallet.address)}`}
                    </Row>
                    <Row label="SIGNATURE VALID UNTIL">Ledger {prepared.expiresAtLedger}, about five minutes after the review was made</Row>
                  </>
                ) : (
                  <Row label="SIGNATURE">None was prepared, because this call cannot be confirmed</Row>
                )}
                <Row label="FEE PAID BY">
                  The {prepared.feePaidBy === 'development' ? 'test fee account' : 'sponsor'}, about {formatUnits(prepared.resourceFee, feeToken.decimals)} {feeToken.symbol}
                </Row>
              </>
            ) : null}
          </Card>

          {prepared.risks.map((risk) => <RiskNote key={risk.code} risk={risk} />)}

          <Card>
            {/* Messages about the last attempt sit next to the button, where the person is looking. */}
            {state.error ? <ErrorNotice error={state.error} /> : null}
            {state.refreshed ? <Notice>The review was out of date and has been prepared again. Check it and confirm once more.</Notice> : null}
            {prepared.blocked ? (
              <Hint>This call cannot be confirmed here. Nothing was signed and your device was not asked.</Hint>
            ) : (
              <>
                {worst === 'caution' ? <Check label="I have read the cautions and I asked for this." checked={read} onChange={setRead} disabled={busy} /> : null}
                {state.phase === 'ready' ? (
                  // Nothing may run between the press and confirm(): it opens the device prompt.
                  <Button label="Confirm with passkey" kind="primary" disabled={worst === 'caution' && !read} onPress={() => void calls?.confirm()} />
                ) : null}
              </>
            )}
            {state.phase === 'signing' ? <Progress>Waiting for your device.</Progress> : null}
            {state.phase === 'submitting' ? <Progress>Signed. Sending to the network. This takes a few seconds. Keep this page open.</Progress> : null}
            <Button label="Back to the pasted text" kind={prepared.blocked ? 'primary' : 'secondary'} disabled={busy} onPress={back} />
            <Button label="Cancel" kind="quiet" disabled={busy} onPress={onClose} />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
