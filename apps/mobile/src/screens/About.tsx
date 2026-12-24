// About: what this build is, which network it talks to and what that network says about itself,
// the contracts the wallet relies on, and the disclaimers in full. Nothing is signed or sent here.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { CORE_VERSION, TESTNET, explainError, explorerLink, truncateMiddle } from '@jayx/core';
import type { ExplainedError } from '@jayx/core';
import { APP_VERSION } from '../config';
import { NETWORK, NETWORK_OWN, siteOf } from '../network';
import { networkScreen } from '../networkScreen';
import { colors, fonts, sizes, space, weights } from '../theme';
import { feesPaidBy, readNetwork } from '../wallet';
import type { NetworkFacts } from '../wallet';
import { Body, Button, Card, ErrorNotice, Heading, Hint, Mono, Problem, Progress, Row, Screen, TextButton, Title } from '../ui';

type Reading =
  | { status: 'reading' }
  | { status: 'ready'; facts: NetworkFacts; at: number }
  | { status: 'failed'; error: ExplainedError };

type Relied = { name: string; does: string; id: string; contract: boolean };

// Everything on the network that this build trusts by name. The values are fixed in the build.
const RELIED_ON: Relied[] = [
  { name: 'Wallet code', does: 'The code every wallet made here runs. A wallet with any other code is refused.', id: TESTNET.accountWasmHash, contract: false },
  { name: 'Passkey check', does: 'Checks a passkey\'s signature on the network.', id: TESTNET.webauthnVerifier, contract: true },
  { name: 'Recovery code check', does: 'Checks the signature of a recovery code.', id: TESTNET.ed25519Verifier, contract: true },
  { name: 'Spending limit', does: 'Holds and enforces the spending limits of wallet rules.', id: TESTNET.spendingLimitPolicy, contract: true },
  ...(TESTNET.postQuantum ? [{
    name: 'Post-quantum check',
    does: `Checks the signature of a post-quantum key (${TESTNET.postQuantum.algorithm}). Published by ${TESTNET.postQuantum.source}. Not audited.`,
    id: TESTNET.postQuantum.verifier, contract: true,
  }] : []),
  ...TESTNET.tokens.map((token) => ({
    name: `${token.symbol} token`,
    does: token.native
      ? 'The network\'s own token, as a contract.'
      : token.issuer
        ? `${token.name}: the test asset ${token.symbol} of the issuer ${truncateMiddle(token.issuer, 4, 4)}, as a contract. It has no value and is not backed by real money.`
        : `${token.name}: this project's own test token. Anyone can get it, and it has no value.`,
    id: token.contract,
    contract: true,
  })),
  // Read for the worth shown beside the balances, and for nothing else.
  ...(TESTNET.priceFeed ? [{
    name: 'Price feed',
    does: `${TESTNET.priceFeed.source}'s public feed of exchange prices. Only read, to show what balances would be worth. Nothing in the wallet is decided by it.`,
    id: TESTNET.priceFeed.contract,
    contract: true,
  }, ...TESTNET.priceFeed.currencies.map((other) => ({
    name: `Price feed, ${other.code}`,
    does: `${other.source}'s public feed of currency prices. Only read, for what one ${other.code} costs in ${TESTNET.priceFeed?.unit}, when worth is shown in ${other.code}.`,
    id: other.contract,
    contract: true,
  }))] : []),
];

const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function About({ onClose, onBuildCheck }: { onClose: () => void; onBuildCheck: () => void }) {
  const [reading, setReading] = useState<Reading>({ status: 'reading' });
  // Only the answer to the latest request counts, and none after the screen has closed.
  const request = useRef(0);
  const read = useCallback(() => {
    request.current += 1;
    const mine = request.current;
    setReading({ status: 'reading' });
    readNetwork().then(
      (facts) => { if (request.current === mine) setReading({ status: 'ready', facts, at: Date.now() }); },
      (error) => { if (request.current === mine) setReading({ status: 'failed', error: explainError(error) }); },
    );
  }, []);
  useEffect(() => {
    read();
    return () => { request.current += 1; };
  }, [read]);

  const facts = reading.status === 'ready' ? reading.facts : null;
  const protocolKnown = facts !== null && Number.isInteger(facts.protocol) && facts.protocol > 0;
  const otherNetwork = facts !== null && facts.passphrase !== NETWORK.passphrase;

  return (
    // The way back stays at the bottom of the screen: this page is long, and its end is not the place to look for it.
    <Screen foot={<Button label="Back" kind="quiet" onPress={onClose} />}>
      <Title>About</Title>
      <Body>JAYX Wallet. A test build for the Stellar test network.</Body>

      <Card>
        <Heading>Read this first</Heading>
        <Body>JAYX Wallet is an experimental prototype. It has not been audited. Use it at your own risk.</Body>
        <Body>It runs on the Stellar test network only. Test funds have no value. Do not send real funds.</Body>
        <Body>JAYX is an independent project. It is not associated with, endorsed by or sponsored by the Stellar Development Foundation (SDF).</Body>
        <Body>It is provided as is, without warranty, under the Apache License 2.0.</Body>
      </Card>

      <Card>
        <Heading>The network</Heading>
        <Row label="Network">{NETWORK_OWN.passphrase ? 'A network set by you' : `Stellar test network (${TESTNET.label})`}</Row>
        <Row label="Signs as">{NETWORK.passphrase}</Row>
        <Row label="Read through">{siteOf(NETWORK.rpcUrl)}{NETWORK_OWN.rpcUrl ? ', set by you' : ''}</Row>
        {facts ? (
          <>
            <Row label="Protocol version">{protocolKnown ? String(facts.protocol) : 'The network did not say'}</Row>
            <Row label="Latest ledger">{String(facts.ledger)}</Row>
            <Hint>Read from the network at {clock(reading.status === 'ready' ? reading.at : 0)}, not from this build.</Hint>
            {otherNetwork ? (
              <Problem>The network answered with another name than this build expects: "{facts.passphrase}". Do not use the wallet until this is cleared up.</Problem>
            ) : null}
          </>
        ) : null}
        {reading.status === 'reading' ? <Progress>Asking the network for its protocol version.</Progress> : null}
        {reading.status === 'failed' ? <ErrorNotice error={reading.error} /> : null}
        <TextButton label="Read again" disabled={reading.status === 'reading'} onPress={read} />
        {networkScreen.offered ? <TextButton label="Network settings" icon="server" onPress={networkScreen.open} /> : null}
      </Card>

      <Card>
        <Heading>This build</Heading>
        <Row label="Wallet app">{APP_VERSION}</Row>
        <Row label="Wallet engine">{CORE_VERSION}</Row>
        <Row label="Network fees">
          {feesPaidBy === 'sponsor' ? 'Paid by this project\'s fee sponsor service' : 'Paid by a test account kept in this browser'}
        </Row>
        <Hint>The build check shows that the app, the engine and the Stellar libraries are put together correctly.</Hint>
        <Button label="Build check" onPress={onBuildCheck} />
      </Card>

      <Card>
        <Heading>What the wallet relies on</Heading>
        <Hint>These are fixed in this build. The explorer is another site, run by others.</Hint>
        {RELIED_ON.map((item) => (
          <View key={item.id} style={styles.item}>
            <Text style={styles.name}>{item.name}</Text>
            <Hint>{item.does}</Hint>
            <Mono>{item.id}</Mono>
            {item.contract ? (
              <TextButton label={`${item.name} on the explorer`} onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', item.id))} />
            ) : null}
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  item: { borderTopColor: colors.line, borderTopWidth: 1, marginTop: space.m, paddingTop: space.m },
  name: { color: colors.text, fontFamily: fonts.text, fontSize: sizes.body, fontWeight: weights.strong },
});
