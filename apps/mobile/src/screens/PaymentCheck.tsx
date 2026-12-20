// Try-out screen for the payment pipeline: prepare, review, confirm with the passkey, submit.
// It shows what the engine produced and how fast the device prompt followed the press.
// The real Send flow replaces it.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import {
  TESTNET, explorerLink, formatUnits, inGroups, nativeToken, parseAddress, parseAmount, truncateMiddle, worstLevel,
} from '@jayx/core';
import type { Pipeline, PipelineState, RecipientKind, Wallet } from '@jayx/core';
import { lastPasskeyRequestAt, pipelineOf } from '../wallet';
import { Body, Button, Card, ErrorNotice, Field, Heading, Hint, Mono, Notice, Progress, RiskNote, Row, Screen, Title } from '../ui';

const IDLE: PipelineState = { phase: 'idle', prepared: null, result: null, error: null, refreshed: false };

const RECIPIENT: Record<RecipientKind, string> = {
  'account': 'An existing account',
  'missing-account': 'An account that does not exist yet',
  'wallet': 'A smart-account wallet of the kind this app creates',
  'token': 'A token contract',
  'contract': 'A contract the wallet does not recognise',
  'missing-contract': 'A contract address with nothing at it yet',
  'unknown': 'Could not be checked',
};

const xlm = nativeToken(TESTNET);
const nowMs = (): number => globalThis.performance.now();

export function PaymentCheck({ wallet, onClose }: { wallet: Wallet; onClose: () => void }) {
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [timing, setTiming] = useState<{ prepareMs: number | null; promptMs: number | null }>({ prepareMs: null, promptMs: null });

  // One pipeline for as long as this screen is open.
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  useEffect(() => {
    const made = pipelineOf(wallet.address);
    setPipeline(made);
    return () => { made.dispose(); setPipeline(null); };
  }, [wallet.address]);
  const subscribe = useCallback((listener: () => void) => (pipeline ? pipeline.subscribe(listener) : () => {}), [pipeline]);
  const read = useCallback(() => (pipeline ? pipeline.getState() : IDLE), [pipeline]);
  const state = useSyncExternalStore(subscribe, read, read);

  const parsedTo = parseAddress(to);
  const parsedAmount = parseAmount(amount, xlm.decimals);
  const formReady = parsedTo.ok && parsedAmount.ok && parsedAmount.units > 0n;
  const working = state.phase === 'preparing' || state.phase === 'signing' || state.phase === 'submitting';
  const prepared = state.prepared;

  // How long Prepare took, measured from the press to "ready".
  const prepareStarted = useRef<number | null>(null);
  useEffect(() => {
    if (state.phase === 'ready' && prepareStarted.current !== null) {
      const took = nowMs() - prepareStarted.current;
      prepareStarted.current = null;
      setTiming((old) => ({ ...old, prepareMs: took }));
    }
  }, [state.phase]);

  function onPrepare() {
    if (!pipeline || !parsedTo.ok || !parsedAmount.ok) return;
    prepareStarted.current = nowMs();
    setTiming({ prepareMs: null, promptMs: null });
    void pipeline.prepare({ token: xlm, to: parsedTo.text, units: parsedAmount.units });
  }

  function onConfirm() {
    if (!pipeline) return;
    const before = lastPasskeyRequestAt();
    const pressedAt = nowMs();
    // Nothing may run between the press and this call: it opens the device prompt.
    void pipeline.confirm();
    const requestedAt = lastPasskeyRequestAt();
    if (requestedAt !== null && requestedAt !== before) setTiming((old) => ({ ...old, promptMs: requestedAt - pressedAt }));
  }

  return (
    <Screen>
      <Title>Payment check</Title>
      <Body>A test screen for the signing pipeline. It sends real test XLM on the test network.</Body>

      <Card>
        <Heading>1. What to send</Heading>
        <Field label="Recipient address" value={to} onChangeText={setTo} placeholder="G… or C…" tall disabled={working} />
        {to.trim() !== '' && !parsedTo.ok ? <Hint>{parsedTo.message}</Hint> : null}
        <Field label={`Amount in ${xlm.symbol}`} value={amount} onChangeText={setAmount} placeholder="0.00" decimal disabled={working} />
        {amount.trim() !== '' && !parsedAmount.ok ? <Hint>{parsedAmount.message}</Hint> : null}
        <Button label="Prepare" kind="primary" disabled={!formReady || working || !pipeline} busy={state.phase === 'preparing'} onPress={onPrepare} />
        {state.phase === 'preparing' ? <Progress>Asking the network what this payment would do.</Progress> : null}
      </Card>

      {state.error ? <ErrorNotice error={state.error} /> : null}
      {state.refreshed ? <Notice>The review was out of date and has been prepared again. Check it and press Confirm once more.</Notice> : null}

      {prepared ? (
        <Card>
          <Heading>2. Review</Heading>
          <Hint>Built from the network's own preview of this transaction, not from what was typed.</Hint>
          {prepared.summary.transfer ? (
            <>
              <Row label="YOU SEND">
                {formatUnits(prepared.summary.transfer.units, prepared.summary.transfer.token?.decimals ?? 0)} {prepared.summary.transfer.token?.symbol ?? 'units of an unlisted token'}
              </Row>
              <Row label="TO">{truncateMiddle(prepared.summary.transfer.to)}</Row>
              <Mono>{inGroups(prepared.summary.transfer.to).join(' ')}</Mono>
            </>
          ) : (
            <Row label="WHAT IT DOES">The wallet cannot explain this transaction.</Row>
          )}
          <Row label="RECIPIENT IS">{RECIPIENT[prepared.recipient]}</Row>
          <Row label="NETWORK FEE">
            Free for you. The {prepared.feePaidBy === 'development' ? 'test fee account' : 'sponsor'} pays about {formatUnits(prepared.resourceFee, xlm.decimals)} {xlm.symbol}.
          </Row>
          <Row label="YOUR PASSKEY APPROVES">{prepared.summary.approvals.length > 0 ? prepared.summary.approvals.join('\n') : 'Nothing'}</Row>
          <Row label="CHECK RESULT">
            {worstLevel(prepared.risks) === 'block' ? 'Cannot be confirmed' : worstLevel(prepared.risks) === 'caution' ? 'Read the cautions first' : 'Nothing unusual found'}
          </Row>
          {prepared.risks.map((risk) => <RiskNote key={risk.code} risk={risk} />)}

          {state.phase === 'ready' ? (
            <Button label="Confirm with passkey" kind="primary" disabled={prepared.blocked} onPress={onConfirm} />
          ) : null}
          {state.phase === 'signing' ? <Progress>Waiting for your device.</Progress> : null}
          {state.phase === 'submitting' ? <Progress>Signed. Sending to the network. This takes a few seconds.</Progress> : null}
        </Card>
      ) : null}

      {state.phase === 'done' && state.result ? (
        <Card>
          <Heading>3. Confirmed</Heading>
          <Hint>The network confirmed the payment in ledger {state.result.ledger}.</Hint>
          <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', state.result ? state.result.hash : ''))} />
        </Card>
      ) : null}

      {timing.prepareMs !== null || timing.promptMs !== null ? (
        <Card>
          <Heading>Measurements</Heading>
          {timing.prepareMs !== null ? <Hint>Prepare took {(timing.prepareMs / 1000).toFixed(1)} seconds.</Hint> : null}
          {timing.promptMs !== null ? <Hint>The passkey request reached the browser {timing.promptMs.toFixed(1)} ms after the press.</Hint> : null}
        </Card>
      ) : null}

      <Card>
        <Button label="Start over" disabled={state.phase === 'signing' || state.phase === 'submitting'} onPress={() => { pipeline?.reset(); setTiming({ prepareMs: null, promptMs: null }); }} />
        <Button label="Back to the wallet" kind="quiet" disabled={state.phase === 'signing' || state.phase === 'submitting'} onPress={onClose} />
      </Card>
    </Screen>
  );
}
