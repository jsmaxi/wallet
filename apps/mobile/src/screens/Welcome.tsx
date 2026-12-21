// Signed out: create a wallet or sign in with an existing passkey.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { explainError } from '@jayx/core';
import type { ExplainedError, SessionState } from '@jayx/core';
import { feePayer, session } from '../wallet';
import { Body, Button, Card, ErrorNotice, Heading, Hint, Progress, Screen, Title } from '../ui';

type Readiness = 'preparing' | 'ready' | ExplainedError;

// Shown in the device prompt and in the device's passkey list. The date and time are added for us.
const PASSKEY_LABEL = 'JAYX testnet wallet';

export function Welcome({ state, onBuildCheck, onRecover }: { state: SessionState; onBuildCheck: () => void; onRecover: () => void }) {
  // The account that pays the network fees is made ready before "Create wallet" can be pressed,
  // so that the passkey prompt opens at once and nothing can fail between prompt and wallet.
  const [readiness, setReadiness] = useState<Readiness>('preparing');
  const prepare = useCallback(() => {
    setReadiness('preparing');
    feePayer.prepare().then(() => setReadiness('ready'), (error) => setReadiness(explainError(error)));
  }, []);
  useEffect(prepare, [prepare]);

  const busy = state.busy !== null;
  const startFailed = state.error?.kind === 'network';

  return (
    <Screen>
      <Title>Your wallet, opened by you alone</Title>
      <Body>No password and no recovery phrase. Your device keeps a passkey, and your fingerprint, face or PIN unlocks it.</Body>

      {state.error ? <ErrorNotice error={state.error} onDismiss={() => session.clearError()} /> : null}
      {startFailed ? <Button label="Check again" kind="quiet" onPress={() => void session.retryStart()} /> : null}

      <Card>
        <Heading>New here</Heading>
        <Hint>Your device asks you to confirm once. That creates the passkey and the wallet. It costs nothing.</Hint>
        <Button
          label="Create wallet" kind="primary"
          disabled={readiness !== 'ready' || busy} busy={state.busy === 'creating'}
          onPress={() => void session.create(PASSKEY_LABEL)}
        />
        {state.busy === 'creating' ? (
          <Progress>Creating your wallet on the test network. This takes about ten seconds.</Progress>
        ) : readiness === 'preparing' ? (
          <Progress>Getting the test network ready.</Progress>
        ) : null}
        {typeof readiness === 'object' ? (
          <>
            <ErrorNotice error={readiness} />
            <Button label="Try again" kind="quiet" onPress={prepare} />
          </>
        ) : null}
      </Card>

      <Card>
        <Heading>Already have a wallet</Heading>
        <Hint>Pick the passkey you created before. It works on this site address only.</Hint>
        <Button label="Sign in" disabled={busy} busy={state.busy === 'signing-in'} onPress={() => void session.signIn()} />
        {state.busy === 'signing-in' ? <Progress>Finding your wallet and checking it against the network.</Progress> : null}
      </Card>

      <Card>
        <Heading>Lost the passkey</Heading>
        <Hint>If the wallet has a recovery code, the code gets you back in and puts a new passkey on this device.</Hint>
        <Button label="Recover with a code" disabled={busy} onPress={onRecover} />
      </Card>

      <Pressable accessibilityRole="button" onPress={onBuildCheck} style={styles.link}>
        <Text style={styles.linkText}>Build check</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: 'center', marginTop: 12, alignSelf: 'flex-start' },
  linkText: { color: '#8FB4FF', fontSize: 14, fontWeight: '600' },
});
