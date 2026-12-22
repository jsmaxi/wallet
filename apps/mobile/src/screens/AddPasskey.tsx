// Adding another passkey, up to the point where the wallet is asked to accept it.
// Two steps: what a second passkey is for, and making it. The new passkey then goes on to the
// usual review of a change to the wallet, which the passkey that is signed in confirms.
//
// Making a passkey and confirming the change are two device prompts, each behind its own press.
// A passkey that was made stays with Settings while that screen is open, so that going back and
// starting again does not leave a second unused passkey on the device.
import { useEffect, useState } from 'react';
import { explainError } from '@jayx/core';
import type { ExplainedError, NewPasskey, RuleSigner, Wallet } from '@jayx/core';
import { anotherPasskeyFor } from '../wallet';
import { Body, Button, Card, ErrorNotice, Heading, Hint, Progress, Screen, Title } from '../ui';
import { useBackLock } from '../back';

export function AddPasskey(props: {
  wallet: Wallet;
  /** A passkey from an earlier try on this visit that is not a key of the wallet yet. */
  spare: NewPasskey | null;
  onMade: (passkey: NewPasskey) => void;
  onReady: (key: RuleSigner) => void;
  onCancel: () => void;
}) {
  const { wallet, spare, onMade, onReady, onCancel } = props;
  // What the new passkey has to carry is read when the screen opens. The press then has nothing to wait for.
  const [make, setMake] = useState<(() => Promise<NewPasskey>) | null>(null);
  const [error, setError] = useState<ExplainedError | null>(null);
  const [waiting, setWaiting] = useState(false);
  useBackLock(waiting);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (spare) return;
    let current = true;
    setMake(null);
    anotherPasskeyFor(wallet.address).then(
      (routine) => { if (current) setMake(() => routine); },
      (problem) => { if (current) setError(explainError(problem)); },
    );
    return () => { current = false; };
  }, [wallet.address, spare, attempt]);

  function create() {
    if (!make) return;
    // Nothing may run before this call: it opens the device prompt.
    const pending = make();
    setError(null);
    setWaiting(true);
    pending.then(
      (passkey) => { onMade(passkey); onReady(passkey.key); },
      (problem) => { setWaiting(false); setError(explainError(problem)); },
    );
  }

  if (spare) {
    return (
      <Screen>
        <Title>Add another passkey</Title>
        <Card>
          <Heading>A passkey is waiting</Heading>
          <Body>A passkey was made a moment ago and is not a key of this wallet yet. Go on with it, so that no second one is made.</Body>
          <Button label="Go on with that passkey" kind="primary" onPress={() => onReady(spare.key)} />
          <Button label="Cancel" kind="quiet" onPress={onCancel} />
          <Hint>If you leave it, the passkey stays on its device, unused. It can be deleted in the device's passkey settings.</Hint>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Add another passkey</Title>
      <Card>
        <Heading>A second key, on a second device</Heading>
        <Body>
          Another passkey is one more key of this wallet. Make it on a phone or a security key, and the wallet survives the loss of this device.
        </Body>
        <Hint>
          It is as strong as the passkey you use now: it can pay, change limits and remove other keys, this one included. It starts with no spending limits.
        </Hint>
        <Hint>
          Your device's window offers where to keep the new passkey. A passkey kept on this same device does not help when the device is lost.
        </Hint>
      </Card>
      <Card>
        {error ? <ErrorNotice error={error} /> : null}
        {!make && !error ? <Progress>Reading what the new passkey has to carry.</Progress> : null}
        {waiting ? <Progress>Waiting for your device.</Progress> : null}
        {make && !waiting ? <Button label="Create the passkey" kind="primary" onPress={create} /> : null}
        {!make && error ? <Button label="Try again" onPress={() => { setError(null); setAttempt(attempt + 1); }} /> : null}
        <Hint>Two prompts follow, one after the other: this one makes the new passkey. After the review, a second one asks for the passkey you are signed in with.</Hint>
        <Button label="Cancel" kind="quiet" disabled={waiting} onPress={onCancel} />
      </Card>
    </Screen>
  );
}
