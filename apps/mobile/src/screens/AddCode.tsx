// Adding a recovery code, up to the point where the wallet is asked to accept it.
// Three steps: what a code is, the code itself (shown once), and two groups typed back.
// Only then does the code's public half go on to the usual review of a change to the wallet.
//
// The code is made here and lives in this screen's memory only. It is not stored, not sent and
// not logged, and it is gone when the screen closes. What goes on to the review is the code's
// public half, which opens nothing.
import { useState } from 'react';
import { GROUPS_TO_TYPE_BACK, codeGroups, groupsToAsk, inGroups, sameGroups } from '@jayx/core';
import type { RuleSigner, Wallet } from '@jayx/core';
import { newRecoveryCode } from '../wallet';
import { Body, Button, Card, Field, Groups, Heading, Hint, Mono, Notice, Problem, Screen, TextButton, Title } from '../ui';

type Stage = 'explain' | 'show' | 'check';

export function AddCode({ wallet, onReady, onCancel }: { wallet: Wallet; onReady: (key: RuleSigner) => void; onCancel: () => void }) {
  const [stage, setStage] = useState<Stage>('explain');
  const [made, setMade] = useState<{ code: string; key: RuleSigner } | null>(null);
  const [asked, setAsked] = useState<number[]>([]);
  const [typed, setTyped] = useState<string[]>([]);
  const [wrong, setWrong] = useState(false);
  const [note, setNote] = useState('');

  function show() {
    setMade(newRecoveryCode());
    setNote('');
    setStage('show');
  }

  async function copy() {
    if (!made) return;
    try {
      await (globalThis as any).navigator.clipboard.writeText(made.code);
      setNote('Copied. Paste it into your password manager now, then copy something else so that it does not stay behind.');
    } catch {
      setNote('Could not copy. Write the code down by hand.');
    }
  }

  function toCheck() {
    // Which groups are asked is a matter of chance, not of security.
    setAsked(groupsToAsk(Math.random));
    setTyped(Array.from({ length: GROUPS_TO_TYPE_BACK }, () => ''));
    setWrong(false);
    setStage('check');
  }

  function check() {
    if (!made) return;
    if (!sameGroups(made.code, asked, typed)) {
      setWrong(true);
      return;
    }
    const key = made.key;
    // From here on this screen no longer needs the code.
    setMade(null);
    onReady(key);
  }

  if (stage === 'explain') {
    return (
      <Screen foot={<Button label="Cancel" kind="quiet" onPress={onCancel} />}>
        <Title>Add a recovery code</Title>
        <Card>
          <Heading>A second key, on paper</Heading>
          <Body>
            A recovery code is a second key of this wallet. If this device is lost, the code gets you back in from any browser and puts a new passkey on it.
          </Body>
          <Hint>
            It is as strong as your passkey: whoever has the code can do everything with the wallet, without a device and without a fingerprint. Keep it offline, on paper or in a password manager. Do not keep it in a photo, a note app or a message. If a password manager already keeps your passkey, keep the code somewhere else: losing that one account would lose both.
          </Hint>
          <Hint>
            The code is shown once. This app does not store it and cannot show it again. If you lose it, remove it here and add a new one.
          </Hint>
          <Button label="Show me a code" kind="primary" onPress={show} />
        </Card>
      </Screen>
    );
  }

  if (stage === 'show' && made) {
    return (
      <Screen foot={<Button label="Cancel" kind="quiet" onPress={onCancel} />}>
        <Title>Write this code down</Title>
        <Hint>All 14 groups, in order. It is not a key of your wallet yet: that happens after the next two steps.</Hint>
        <Card>
          <Groups groups={codeGroups(made.code)} />
          <Heading>For this wallet</Heading>
          <Mono>{inGroups(wallet.address).join(' ')}</Mono>
          <Hint>Write the wallet's address next to the code. The code alone does not say which wallet it opens.</Hint>
        </Card>
        <Card>
          <Button label="I have written it down" kind="primary" onPress={toCheck} />
          <Button label="Copy the code" onPress={() => void copy()} />
          <Hint>Other apps on this device can read what you copy. Copy it only to paste it straight into a password manager.</Hint>
          {note ? <Notice>{note}</Notice> : null}
        </Card>
      </Screen>
    );
  }

  return (
    <Screen foot={<Button label="Cancel" kind="quiet" onPress={onCancel} />}>
      <Title>Check what you wrote</Title>
      <Hint>Type these two groups from your copy. This makes sure a readable copy exists before the wallet depends on it.</Hint>
      <Card>
        {asked.map((position, i) => (
          <Field
            key={position} label={`Group ${position + 1}`} value={typed[i] ?? ''} autoFocus={i === 0}
            onChangeText={(text) => { setWrong(false); setTyped(typed.map((old, at) => (at === i ? text : old))); }}
          />
        ))}
        {wrong ? <Problem>These are not the groups {asked.map((position) => position + 1).join(' and ')} of the code. Look at your copy again.</Problem> : null}
        <Button label="Check" kind="primary" disabled={typed.some((text) => text.trim().length < 4)} onPress={check} />
        <TextButton label="Show the code again" onPress={() => setStage('show')} />
      </Card>
    </Screen>
  );
}
