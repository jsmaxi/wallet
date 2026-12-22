// Signed out, and the passkey is lost: getting back into a wallet with its recovery code.
// The code approves one change, which adds a new passkey on this device as one more way in.
// Nothing is removed and nothing is moved.
//
// The code is typed into this screen and handed to the engine, which keeps it in memory until
// the wallet is open or this screen closes. It is not stored, not sent and not logged.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { explainError, inGroups, parseAddress, readCode } from '@jayx/core';
import type { ExplainedError, Recovery, RecoveryState, RecoveryStep } from '@jayx/core';
import { feePayer, recoveryOf } from '../wallet';
import { Body, Button, Card, ErrorNotice, Field, Heading, Hint, Problem, Progress, Row, Screen, TextButton, Title } from '../ui';
import { useBackLock } from '../back';

const IDLE: RecoveryState = {
  phase: 'idle', step: null, review: null, passkeyMade: false, result: null, outcome: null, wallet: null, error: null,
};

const STEP_TEXT: Record<RecoveryStep, string> = {
  'passkey': 'Waiting for your device.',
  'preparing': 'Reading the wallet\'s rules and asking the network what the change would do.',
  'sending': 'Signed with the code. Sending to the network. This takes a few seconds. Keep this page open.',
  'looking-again': 'Confirmed. Reading the wallet\'s rules again.',
  'opening': 'Opening the wallet with the new passkey.',
};

export function Recover({ onClose }: { onClose: () => void }) {
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [shown, setShown] = useState(false);
  const [tried, setTried] = useState(false);

  // Whoever pays the network fee is made ready before anything can be pressed.
  const [payer, setPayer] = useState<'preparing' | 'ready' | ExplainedError>('preparing');
  const prepare = useCallback(() => {
    setPayer('preparing');
    feePayer.prepare().then(() => setPayer('ready'), (error) => setPayer(explainError(error)));
  }, []);
  useEffect(prepare, [prepare]);

  // One recovery for as long as this screen is open. Closing the screen forgets the code.
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  useEffect(() => {
    const made = recoveryOf();
    setRecovery(made);
    return () => { made.dispose(); setRecovery(null); };
  }, []);
  const subscribe = useCallback((listener: () => void) => (recovery ? recovery.subscribe(listener) : () => {}), [recovery]);
  const getState = useCallback(() => (recovery ? recovery.getState() : IDLE), [recovery]);
  const state = useSyncExternalStore(subscribe, getState, getState);

  // Once the code passed the check, the engine holds it. The field is emptied.
  const accepted = state.phase === 'ready' || state.phase === 'working' || state.phase === 'done';
  useEffect(() => { if (accepted) { setCode(''); setShown(false); } }, [accepted]);
  useBackLock(state.phase === 'checking' || state.phase === 'working');

  const parsed = parseAddress(address);
  const addressProblem = parsed.ok
    ? (parsed.kind === 'contract' ? null : 'This is the address of an account. A wallet\'s address starts with C.')
    : parsed.message;
  const read = readCode(code);

  function check() {
    setTried(true);
    if (!recovery || addressProblem || !read.ok) return;
    void recovery.check(address, code);
  }

  if (!accepted) {
    const checking = state.phase === 'checking';
    return (
      <Screen>
        <Title>Recover a wallet</Title>
        <Body>For a wallet whose passkey is lost, or sits on a device you no longer have. You need the wallet's address and its recovery code.</Body>
        <Card>
          <Field label="Wallet address" value={address} onChangeText={(text) => { setAddress(text); setTried(false); }} placeholder="C…" disabled={checking} />
          {tried && addressProblem ? <Problem>{addressProblem}</Problem> : null}
          <Field
            label="Recovery code" value={code} onChangeText={(text) => { setCode(text); setTried(false); }}
            placeholder="14 groups of four" hidden={!shown} disabled={checking}
          />
          <TextButton label={shown ? 'Hide the code' : 'Show the code'} onPress={() => setShown(!shown)} />
          {tried && !read.ok ? <Problem>{read.message}</Problem> : null}
          <Hint>
            The code is used on this page and nowhere else. It is not stored and not sent anywhere. Enter a recovery code only here, in the wallet itself. Nobody who helps you ever needs it.
          </Hint>
          {/* What the last check found sits next to the button that asked. */}
          {state.error ? <ErrorNotice error={state.error} /> : null}
          {typeof payer === 'object' ? (
            <>
              <ErrorNotice error={payer} />
              <Button label="Try again" kind="quiet" onPress={prepare} />
            </>
          ) : null}
          <Button label="Check" kind="primary" disabled={!recovery || payer !== 'ready' || checking} busy={checking} onPress={check} />
          {checking ? <Progress spinner={false}>Reading the wallet's rules from the test network. Nothing is created or signed yet.</Progress> : null}
          {payer === 'preparing' ? <Progress>Getting the test network ready.</Progress> : null}
          <Button label="Back" kind="quiet" disabled={checking} onPress={onClose} />
        </Card>
      </Screen>
    );
  }

  const review = state.review;
  const working = state.phase === 'working' || state.phase === 'done';
  return (
    <Screen>
      <Title>Review the recovery</Title>
      <Hint>The code opens this wallet. Check what will happen, then create the new passkey.</Hint>
      {review ? (
        <Card>
          <Heading>What changes</Heading>
          <Body>A new passkey is made on this device and added to the wallet as one more key that can open it.</Body>
          <Row label="WALLET">{inGroups(review.wallet).join(' ')}</Row>
          <Row label="CAN BE OPENED NOW BY">{review.waysInNow.join('\n')}</Row>
          <Row label="AFTER THIS, THE WALLET CAN BE OPENED BY">{review.waysInAfter.join('\n')}</Row>
          <Row label="NETWORK FEE">Free for you</Row>
          <Hint>
            Nothing is moved and no key is removed. The recovery code keeps working: put it back where it was. The earlier passkey keeps working too. If it is lost, remove it in Security once the wallet is open.
          </Hint>
          <Row label="SIGNED BY">The recovery code, under rule {review.codeRuleId} of the wallet</Row>
        </Card>
      ) : null}
      <Card>
        {state.error ? <ErrorNotice error={state.error} /> : null}
        {state.error?.kind === 'not-confirmed' ? (
          <Hint>Wait about ten seconds, then try again. The wallet's rules are read first: a passkey that is already in them is not added a second time.</Hint>
        ) : null}
        {state.result ? <Hint>The network confirmed the change in ledger {state.result.ledger}. Nothing is sent a second time.</Hint> : null}
        {state.passkeyMade && state.phase === 'ready' ? (
          <Hint>The passkey from the last try is kept while this page stays open. Trying again uses it: your device does not ask a second time.</Hint>
        ) : null}
        {state.phase === 'ready' ? (
          // Nothing may run between the press and confirm(): it opens the device prompt.
          <Button label={state.passkeyMade ? 'Try again' : 'Create a new passkey'} kind="primary" onPress={() => void recovery?.confirm()} />
        ) : null}
        {state.phase === 'ready' && !state.passkeyMade ? <Hint>Your device asks you to confirm once. That creates the passkey.</Hint> : null}
        {working ? <Progress>{state.step ? STEP_TEXT[state.step] : 'Opening the wallet.'}</Progress> : null}
        <Button label="Start over" kind="quiet" disabled={working} onPress={() => { setTried(false); recovery?.reset(); }} />
        {state.passkeyMade && state.phase === 'ready' ? (
          <Hint>Starting over leaves the passkey from the last try on this device, unused. It can be deleted in the device's passkey settings.</Hint>
        ) : null}
      </Card>
    </Screen>
  );
}
