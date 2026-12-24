// Paste a transaction: for a transaction that another site or tool made and asks this wallet
// to sign. The wallet takes the one contract call out of it, lets the network preview that
// call and explains it. Nothing is signed before the review, and a call that a rule blocks
// never gets as far as the device prompt.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import { TESTNET, checkPasted, describeCall, explorerLink, readPaste, worstLevel } from '@jayx/core';
import type { OutsideCalls, OutsideCallsState, TokenInfo, Wallet } from '@jayx/core';
import { exampleTransaction, outsideCallsOf, readPasted } from '../wallet';
import { NETWORK } from '../network';
import { listedTokens } from '../tokenList';
import { useBackLock } from '../back';
import type { ExampleKind } from '../wallet';
import { CallCard, WhatItDoes } from '../CallReview';
import { Body, Button, Card, Check, ErrorNotice, Field, Heading, Hint, Notice, Problem, Progress, RiskNote, Row, Screen, TextButton, Title } from '../ui';

const IDLE: OutsideCallsState = {
  phase: 'idle', prepared: null, result: null, error: null, refreshed: false, verifying: false, finding: null, verifyError: null,
};

const EXAMPLES: { kind: ExampleKind; label: string }[] = [
  { kind: 'small-permission', label: 'A small permission to spend the test token' },
  { kind: 'unlimited-permission', label: 'An unlimited permission to spend the test token' },
  { kind: 'adds-a-key', label: 'A new key for this wallet' },
];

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
    const pasted = readPaste(text, NETWORK.passphrase);
    if (!pasted.ok) return { pasted, checked: null };
    return { pasted, checked: checkPasted(readPasted(pasted.data), { wallet: wallet.address, tokens: listedTokens(wallet.address) }) };
  }, [text, wallet.address]);
  const pasted = taken.pasted;
  const checked = taken.checked;

  const prepared = state.prepared;
  const busy = state.phase === 'signing' || state.phase === 'submitting';
  useBackLock(busy || state.phase === 'preparing');
  const worst = prepared ? worstLevel(prepared.risks) : null;

  // A secret key must never stay on the screen or in memory: the field is emptied at once.
  function onText(next: string) {
    const kind = readPaste(next, NETWORK.passphrase);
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
      <Screen foot={<Button label="Cancel" kind="quiet" onPress={onClose} />}>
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
      <Screen foot={<Button label="Done" kind="primary" onPress={onClose} />}>
        <Title>Done</Title>
        <Body>The call was signed by your passkey and confirmed on the test network in ledger {state.result.ledger}.</Body>
        <Card>
          <WhatItDoes review={prepared} wallet={wallet.address} />
          <Row label="NETWORK FEE">Free for you</Row>
          <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', hash))} />
          <Button label="Paste another" kind="quiet" onPress={another} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen foot={state.phase === 'failed' ? <Button label="Back to the wallet" kind="quiet" onPress={onClose} /> : <Button label="Cancel" kind="quiet" disabled={busy} onPress={onClose} />}>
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
        </Card>
      ) : null}

      {prepared && (state.phase === 'ready' || busy) ? (
        <>
          <CallCard review={prepared} wallet={wallet.address} source="pasted" />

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
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
