// Signed in. For now: the wallet's address and the way out. Balance and test funds come next.
import { useState } from 'react';
import { Linking } from 'react-native';
import { TESTNET, explorerLink, inGroups, truncateMiddle } from '@jayx/core';
import type { SessionState, Wallet } from '@jayx/core';
import { session } from '../wallet';
import { Body, Button, Card, ErrorNotice, Heading, Hint, Mono, Screen, Title } from '../ui';

export function Home({ state, wallet }: { state: SessionState; wallet: Wallet }) {
  const [note, setNote] = useState('');

  async function copyAddress() {
    try {
      await (globalThis as any).navigator.clipboard.writeText(wallet.address);
      setNote('Address copied.');
    } catch {
      setNote('Could not copy. Select the address and copy it by hand.');
    }
  }

  return (
    <Screen>
      <Title>Wallet {truncateMiddle(wallet.address)}</Title>
      <Body>You are signed in on the test network.</Body>

      {state.error ? <ErrorNotice error={state.error} onDismiss={() => session.clearError()} /> : null}

      <Card>
        <Heading>Your address</Heading>
        <Hint>A smart-account address on the Stellar test network. Do not send real funds to it.</Hint>
        <Mono>{inGroups(wallet.address).join(' ')}</Mono>
        <Button label="Copy address" onPress={() => void copyAddress()} />
        <Button label="View on the explorer" kind="quiet" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} />
        {note ? <Hint>{note}</Hint> : null}
      </Card>

      <Card>
        <Heading>Sign out</Heading>
        <Hint>This closes the wallet on this browser. The wallet and its passkey stay. Sign in again with the same passkey.</Hint>
        <Button label="Sign out" disabled={state.busy !== null} busy={state.busy === 'signing-out'} onPress={() => void session.signOut()} />
      </Card>
    </Screen>
  );
}
