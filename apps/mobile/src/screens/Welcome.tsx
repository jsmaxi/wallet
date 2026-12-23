// Signed out: create a wallet or sign in with an existing passkey.
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WALLET_NAME_MAX, explainError, typeWalletName } from '@jayx/core';
import type { ExplainedError, SessionState } from '@jayx/core';
import { feePayer, session } from '../wallet';
import { knownWallets, useKnownWallets } from '../knownWallets';
import { usePrefs } from '../prefs';
import { passkeyLabel, walletNames } from '../walletName';
import { WalletList } from '../WalletList';
import { Body, Button, Card, ErrorNotice, Field, Heading, Hint, Progress, Row, Screen, TextButton, Title } from '../ui';

type Readiness = 'preparing' | 'ready' | ExplainedError;

export function Welcome({ state, onAbout, onRecover, onTerms, onPrivacy, asking }: {
  state: SessionState; onAbout: () => void; onRecover: () => void; onTerms: () => void; onPrivacy: () => void;
  /** Set in a window that a site opened: the site waits for an answer, and no wallet is open here yet. */
  asking?: { site: string; onRefuse: () => void };
}) {
  // The account that pays the network fees is made ready before "Create wallet" can be pressed,
  // so that the passkey prompt opens at once and nothing can fail between prompt and wallet.
  const [readiness, setReadiness] = useState<Readiness>('preparing');
  const prepare = useCallback(() => {
    setReadiness('preparing');
    feePayer.prepare().then(() => setReadiness('ready'), (error) => setReadiness(explainError(error)));
  }, []);
  useEffect(prepare, [prepare]);

  // A name for the new wallet, if the person wants one. The field keeps only what a name can have.
  const [name, setName] = useState('');
  const create = () => {
    // Nothing may run between the press and create(): it opens the device prompt.
    const wanted = name;
    const made = session.create(passkeyLabel(wanted));
    if (wanted === '') return;
    // The address is known only once the wallet exists. The name goes with the wallet that was just made.
    void made.then(() => {
      const now = session.getState();
      if (now.status === 'signed-in' && now.wallet) walletNames.set(now.wallet.address, wanted);
    }, () => {});
  };

  const busy = state.busy !== null;
  const startFailed = state.error?.kind === 'network';
  // The wallets that were opened on this browser. Signed out, each opens with its own passkey.
  const known = useKnownWallets();
  const { hidden } = usePrefs();
  // Which way in was pressed, so that the waiting line shows beside it.
  const [via, setVia] = useState<'list' | 'picker'>('picker');

  return (
    <Screen hero>
      <Title>Your wallet. Move freely. Stay sovereign.</Title>
      <Body>No password and no recovery phrase. Your device keeps a passkey, and your fingerprint, face or PIN unlocks it.</Body>
      <TextButton label="About" icon="info" onPress={onAbout} />
      {/* Said before anything can be created or signed in to, with both texts one press away. */}
      <Hint>By continuing you agree to the Terms and the Privacy Policy.</Hint>
      <View style={styles.agreed}>
        <TextButton label="Terms" icon="document" onPress={onTerms} />
        <TextButton label="Privacy Policy" icon="lock" onPress={onPrivacy} />
      </View>

      {state.error ? <ErrorNotice error={state.error} onDismiss={() => session.clearError()} /> : null}
      {startFailed ? <Button label="Check again" kind="quiet" onPress={() => void session.retryStart()} /> : null}

      {asking ? (
        <Card>
          <Heading>A site is waiting for an answer</Heading>
          <Row label="ASKED BY">{asking.site}</Row>
          <Hint>No wallet is open on this browser. Sign in or create one first. The request is shown after that, and nothing is answered before you decide.</Hint>
          <Button label="Refuse and close" kind="quiet" disabled={busy} onPress={asking.onRefuse} />
        </Card>
      ) : null}

      <Card>
        <Heading>New here</Heading>
        <Hint>Your device asks you to confirm once. That creates the passkey and the wallet. It costs nothing.</Hint>
        <Hint>Your device decides where the passkey is kept. A phone usually keeps it in its password manager, such as Google Password Manager or iCloud Keychain, which brings it to your other devices. A computer may keep it on that one device.</Hint>
        <Field label="Wallet name (optional)" value={name} onChangeText={(next) => setName(typeWalletName(next))} placeholder="Savings" exact disabled={busy} />
        <Hint>Up to {WALLET_NAME_MAX} letters and digits. It names the wallet here and its passkey on your device. Here it can be changed later, on the passkey it stays.</Hint>
        <Button
          label="Create wallet" kind="primary"
          disabled={readiness !== 'ready' || busy} busy={state.busy === 'creating'}
          onPress={create}
        />
        {/* The button above already shows that it is working, so these lines carry words only. */}
        {state.busy === 'creating' ? (
          <Progress spinner={false}>Creating your wallet on the test network. This takes about ten seconds.</Progress>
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
        <Button label="Sign in" disabled={busy} busy={state.busy === 'signing-in' && via === 'picker'} onPress={() => { setVia('picker'); void session.signIn(); }} />
        {state.busy === 'signing-in' && via === 'picker' ? <Progress spinner={false}>Finding your wallet and checking it against the network.</Progress> : null}
      </Card>

      {/* After the two ways in that everyone has: a list that is there only for a browser that has opened wallets before. */}
      {known.length > 0 ? (
        <Card>
          <Heading>{known.length === 1 ? 'Your wallet on this browser' : 'Your wallets on this browser'}</Heading>
          <Hint>Press {known.length === 1 ? 'it' : 'one'} and your device asks for that wallet's passkey.</Hint>
          <WalletList
            list={known} active={null} busy={busy} hidden={hidden} openWords="Sign in to"
            // Nothing may run between the press and signIn(): it opens the device prompt.
            onOpen={(one) => { setVia('list'); void session.signIn({ address: one.address, passkeyId: one.passkeyId }); }}
            onRemove={(one) => { knownWallets.remove(one.address); }}
          />
          {state.busy === 'signing-in' && via === 'list' ? <Progress>Finding your wallet and checking it against the network.</Progress> : null}
          <Hint>Removing takes a wallet off this list and changes nothing else. It opens again with "Sign in" above.</Hint>
        </Card>
      ) : null}

      <Card>
        <Heading>Lost the passkey</Heading>
        <Hint>If the wallet has a recovery code, the code gets you back in and puts a new passkey on this device.</Hint>
        <Button label="Recover with a code" disabled={busy} onPress={onRecover} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // The two links side by side, and under each other where the screen is too narrow for both.
  agreed: { flexDirection: 'row', flexWrap: 'wrap' },
});
