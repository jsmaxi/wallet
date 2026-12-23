// The wallets this browser knows: go to another one, add one, or take one off the list.
//
// Each wallet is its own contract on the network with its own passkey. Going from one to another
// asks for no passkey, because an open wallet shows only what anyone can read on the network.
// Every payment and every change still asks the device for the passkey of the wallet it is made from.
import { useCallback, useEffect, useState } from 'react';
import { KNOWN_WALLETS_MAX, WALLET_NAME_MAX, explainError, typeWalletName } from '@jayx/core';
import type { ExplainedError, SessionState, Wallet } from '@jayx/core';
import { feePayer, session } from '../wallet';
import { useBackLock } from '../back';
import { knownWallets, useKnownWallets } from '../knownWallets';
import { usePrefs } from '../prefs';
import { passkeyLabel, walletNames } from '../walletName';
import { WalletList } from '../WalletList';
import { Body, Button, Card, ErrorNotice, Field, Heading, Hint, Progress, Screen, Title } from '../ui';

type Readiness = 'preparing' | 'ready' | ExplainedError;

export function Wallets({ state, wallet, onClose }: { state: SessionState; wallet: Wallet; onClose: () => void }) {
  const list = useKnownWallets();
  const { hidden } = usePrefs();
  const busy = state.busy !== null;
  // Nothing may be left half done: Back waits while a wallet is being opened or created.
  useBackLock(busy);
  // Which card was used last, so that what went wrong is said beside it.
  const [used, setUsed] = useState<'list' | 'add'>('list');

  // As on the first screen: whoever pays the network fees is ready before a wallet can be created,
  // so that the device prompt opens at once and nothing can fail between prompt and wallet.
  const [readiness, setReadiness] = useState<Readiness>('preparing');
  const prepare = useCallback(() => {
    setReadiness('preparing');
    feePayer.prepare().then(() => setReadiness('ready'), (error) => setReadiness(explainError(error)));
  }, []);
  useEffect(prepare, [prepare]);
  // An explanation from before this screen was opened belongs to another screen.
  useEffect(() => { session.clearError(); }, []);

  const [name, setName] = useState('');
  const create = () => {
    // Nothing may run between the press and createAnother(): it opens the device prompt.
    const wanted = name;
    const before = wallet.address;
    setUsed('add');
    const made = session.createAnother(passkeyLabel(wanted));
    if (wanted === '') return;
    // The name goes with the wallet that was just made, and only if one was made.
    void made.then(() => {
      const now = session.getState();
      if (now.status === 'signed-in' && now.wallet && now.wallet.address !== before) walletNames.set(now.wallet.address, wanted);
    }, () => {});
  };
  const openWithPasskey = () => {
    setUsed('add');
    void session.signInAnother();
  };

  const problem = state.error ? <ErrorNotice error={state.error} onDismiss={() => session.clearError()} /> : null;

  return (
    <Screen foot={<Button label="Back to the wallet" kind="quiet" onPress={onClose} disabled={busy} />}>
      <Title>Wallets</Title>
      <Body>Each wallet is its own address on the network, with its own passkey and its own funds. This browser lists the ones that were opened here.</Body>

      <Card>
        <Heading>{list.length === 1 ? '1 wallet on this browser' : `${list.length} wallets on this browser`}</Heading>
        <WalletList
          list={list} active={wallet.address} busy={busy} hidden={hidden} openWords="Switch to"
          onOpen={(known) => { setUsed('list'); void session.switchTo({ address: known.address, passkeyId: known.passkeyId }); }}
          onRemove={(known) => { knownWallets.remove(known.address); }}
        />
        {state.busy === 'switching' ? <Progress>Opening the wallet and checking it against the network.</Progress> : null}
        {used === 'list' ? problem : null}
        <Hint>Switching asks for no passkey: an open wallet shows only what anyone can read on the network. Every payment and every change still asks for the passkey of the wallet it is made from.</Hint>
        <Hint>Removing takes a wallet off this list and changes nothing else. The wallet, its funds and its passkey stay as they are, and it opens again with its passkey. To take the open wallet off the list, sign out first.</Hint>
        {list.length >= KNOWN_WALLETS_MAX ? <Hint>The list holds {KNOWN_WALLETS_MAX} wallets. When one more is opened, the one opened longest ago leaves the list.</Hint> : null}
      </Card>

      <Card>
        <Heading>Add a wallet</Heading>
        <Hint>A new wallet gets a new address and a new passkey. Your device asks you to confirm once. It costs nothing.</Hint>
        <Field label="Wallet name (optional)" value={name} onChangeText={(next) => setName(typeWalletName(next))} placeholder="Savings" exact disabled={busy} />
        <Hint>Up to {WALLET_NAME_MAX} letters and digits. It names the wallet here and its passkey on your device, which is how you tell the passkeys apart later.</Hint>
        <Button
          label="Create a new wallet" kind="primary"
          disabled={readiness !== 'ready' || busy} busy={state.busy === 'creating'}
          onPress={create}
        />
        {/* The button above already shows that it is working, so these lines carry words only. */}
        {state.busy === 'creating' ? (
          <Progress spinner={false}>Creating the wallet on the test network. This takes about ten seconds. The wallet that is open stays open until the new one is ready.</Progress>
        ) : readiness === 'preparing' ? (
          <Progress>Getting the test network ready.</Progress>
        ) : null}
        {typeof readiness === 'object' ? (
          <>
            <ErrorNotice error={readiness} />
            <Button label="Try again" kind="quiet" onPress={prepare} />
          </>
        ) : null}
        <Hint>For a wallet that exists already, made on another device or taken off this list: pick its passkey.</Hint>
        <Button label="Open a wallet with its passkey" disabled={busy} busy={state.busy === 'signing-in'} onPress={openWithPasskey} />
        {state.busy === 'signing-in' ? <Progress spinner={false}>Finding the wallet and checking it against the network.</Progress> : null}
        {used === 'add' ? problem : null}
      </Card>
    </Screen>
  );
}
