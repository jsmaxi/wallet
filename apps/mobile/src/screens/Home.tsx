// Signed in: the balances, test funds, the wallet's address, its settings and the way out.
import { useState } from 'react';
import { Linking } from 'react-native';
import { TESTNET, explorerLink, formatUnits, nativeToken, truncateMiddle } from '@jayx/core';
import type { SessionState, TokenInfo, Wallet } from '@jayx/core';
import { TEST_FUNDS_XLM, TEST_TOKEN_CLAIM, forgetRecoveredHere, session, wasRecoveredHere } from '../wallet';
import { useBalances } from '../useBalances';
import { Amount, Button, Card, ErrorNotice, Heading, Hint, Notice, Placeholder, Progress, Screen, Title } from '../ui';

const xlm = nativeToken(TESTNET);
const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** How much one request for test funds adds, in whole tokens. */
const perRequest = (token: TokenInfo): string => formatUnits(BigInt(token.native ? TEST_FUNDS_XLM : TEST_TOKEN_CLAIM), 0);

export function Home({ state, wallet, onSend, onReceive, onPaste, onSettings }: {
  state: SessionState; wallet: Wallet; onSend: () => void; onReceive: () => void; onPaste: () => void; onSettings: () => void;
}) {
  const { balances, funds } = useBalances(wallet.address);
  // After a recovery on this browser, until the person has seen it or opened Settings.
  const [recovered, setRecovered] = useState(() => wasRecoveredHere(wallet.address));

  const empty = funds.status === 'ready' && funds.items.every((item) => item.units === 0n);
  const fundingBusy = funds.funding !== 'idle';
  const fundingToken = TESTNET.tokens.find((token) => token.contract === funds.fundingToken) ?? null;
  const testTokens = TESTNET.tokens.filter((token) => !token.native);

  return (
    <Screen>
      <Title>{TESTNET.tokens.length > 1 ? 'Balances' : 'Balance'}</Title>
      {funds.items.length > 0 ? (
        funds.items.map((item, index) => (
          <Amount
            key={item.token.contract} small={index > 0}
            value={formatUnits(item.units, item.token.decimals, { minFraction: 2 })} unit={item.token.symbol}
          />
        ))
      ) : (
        <Placeholder label="Reading the balances" />
      )}
      <Hint>
        {funds.status === 'loading' && !funds.error ? 'Reading the balances from the test network.' : null}
        {funds.updatedAt ? `Test funds, no real value. Updated ${clock(funds.updatedAt)}.` : null}
      </Hint>

      {state.error ? <ErrorNotice error={state.error} onDismiss={() => session.clearError()} /> : null}
      {recovered ? (
        <Card>
          <Heading>Recovered</Heading>
          <Notice onDismiss={() => { forgetRecoveredHere(wallet.address); setRecovered(false); }}>
            This wallet now has a new passkey on this device. The passkey it had before can still use the wallet. If that passkey is lost or no longer yours, remove it in Settings. Put the recovery code back where you keep it: it still works.
          </Notice>
          <Button label="Open Settings" onPress={onSettings} />
        </Card>
      ) : null}
      {funds.error ? <ErrorNotice error={funds.error} /> : null}

      <Card>
        <Heading>{empty ? 'Receive' : 'Send and receive'}</Heading>
        <Hint>
          {empty ? '' : 'You review every payment before your passkey confirms it. The network fee is paid for you. '}Receive shows your address as a QR code.
        </Hint>
        {!empty ? <Button label="Send" kind="primary" disabled={funds.status !== 'ready'} onPress={onSend} /> : null}
        <Button label="Receive" onPress={onReceive} />
        {/* For a transaction that another site or tool made. It is previewed and explained before anything is signed. */}
        <Button label="Paste a transaction" onPress={onPaste} />
      </Card>

      <Card>
        <Heading>{empty ? 'This wallet is empty' : 'Test funds'}</Heading>
        <Hint>
          {empty ? 'Get test funds to try it out. ' : ''}Each request adds {perRequest(xlm)} test {xlm.symbol} from the public faucet.
          {testTokens.map((token) => ` ${token.symbol} is this project's own test token: each request adds ${perRequest(token)}.`).join('')} It costs nothing, and none of it has any value.
        </Hint>
        {/* What the last request did is said here, next to the buttons that caused it. */}
        {funds.fundingError ? <ErrorNotice error={funds.fundingError} onDismiss={() => balances?.clearMessages()} /> : null}
        {funds.arrived ? (
          <Notice onDismiss={() => balances?.clearMessages()}>
            {formatUnits(funds.arrived.units, funds.arrived.decimals)} {funds.arrived.symbol} arrived.
          </Notice>
        ) : null}
        {TESTNET.tokens.map((token, index) => (
          <Button
            key={token.contract} label={`Get test ${token.symbol}`} kind={empty && index === 0 ? 'primary' : 'secondary'}
            disabled={fundingBusy || funds.status !== 'ready'} busy={fundingBusy && funds.fundingToken === token.contract}
            onPress={() => void balances?.getTestFunds(token)}
          />
        ))}
        {funds.funding === 'requesting' ? (
          <Progress>
            {fundingToken && !fundingToken.native
              ? `Asking the ${fundingToken.symbol} contract for test tokens. This takes a few seconds.`
              : 'Asking the test faucet. This takes about fifteen seconds.'}
          </Progress>
        ) : null}
        {funds.funding === 'confirming' ? <Progress>The request went through. Reading the new balance.</Progress> : null}
        <Button label="Refresh balances" kind="quiet" disabled={funds.refreshing || fundingBusy} busy={funds.refreshing && !fundingBusy} onPress={() => void balances?.refresh()} />
      </Card>

      <Card>
        <Heading>Wallet</Heading>
        <Hint>Wallet {truncateMiddle(wallet.address)}. A smart wallet on the Stellar test network. Settings holds its keys, the recovery code and its spending limits. Signing out closes it on this browser. The wallet and its passkey stay, and the same passkey signs you in again.</Hint>
        <Button label="Settings" onPress={onSettings} />
        <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} />
        <Button label="Sign out" kind="quiet" disabled={state.busy !== null} busy={state.busy === 'signing-out'} onPress={() => void session.signOut()} />
      </Card>
    </Screen>
  );
}
