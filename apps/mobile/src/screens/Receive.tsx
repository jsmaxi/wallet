// Receive: the wallet's address as a QR code and as text, with copy and share.
import { useState } from 'react';
import { Linking } from 'react-native';
import { TESTNET, explorerLink, inGroups, truncateMiddle } from '@jayx/core';
import type { Wallet } from '@jayx/core';
import { QrCode } from '../QrCode';
import { useWalletName } from '../walletName';
import { Button, Card, Heading, Hint, Mono, Row, Screen, Title } from '../ui';

export function Receive({ wallet, onClose }: { wallet: Wallet; onClose: () => void }) {
  const [note, setNote] = useState('');
  const name = useWalletName(wallet.address);
  const browser = (globalThis as any).navigator;
  const canShare = typeof browser?.share === 'function';

  async function copy() {
    try {
      await browser.clipboard.writeText(wallet.address);
      setNote(`Copied ${truncateMiddle(wallet.address, 6, 6)}. After pasting, check that the whole address matches.`);
    } catch {
      setNote('Could not copy. Select the address above and copy it by hand.');
    }
  }

  async function share() {
    try {
      await browser.share({ text: wallet.address });
      setNote('');
    } catch (error) {
      // Closing the share sheet is not an error.
      if ((error as { name?: unknown } | null)?.name !== 'AbortError') setNote('Could not open the share sheet. Copy the address instead.');
    }
  }

  return (
    <Screen foot={<Button label="Back to the wallet" kind="quiet" onPress={onClose} />}>
      <Title>Receive</Title>
      <Hint>Let the sender scan this code, or send them the address.</Hint>

      <Card>
        <QrCode text={wallet.address} label="QR code of your wallet address" />
        {/* The name is this browser's own label. The sender does not see it and the code does not hold it. */}
        {name ? <Row label="WALLET NAME">{name}</Row> : null}
        <Row label="YOUR ADDRESS">{truncateMiddle(wallet.address, 6, 6)}</Row>
        <Mono>{inGroups(wallet.address).join(' ')}</Mono>
        <Button label="Copy address" kind="primary" onPress={() => void copy()} />
        {canShare ? <Button label="Share address" onPress={() => void share()} /> : null}
        {note ? <Hint>{note}</Hint> : null}
      </Card>

      <Card>
        <Heading>Good to know</Heading>
        <Hint>This is a smart wallet on the Stellar test network. Its address starts with C. Do not send real funds to it.</Hint>
        <Hint>The code holds the address and nothing else. No memo is needed.</Hint>
        <Hint>Some exchanges and older wallets cannot pay an address that starts with C yet. If the sender's app refuses the address, that app does not support smart wallets.</Hint>
        <Button label="View on the explorer" kind="quiet" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} />
      </Card>
    </Screen>
  );
}
