// Signed in: the balance, test funds, the wallet's address and the way out.
import { Linking } from 'react-native';
import { TESTNET, explorerLink, formatUnits, truncateMiddle } from '@jayx/core';
import type { SessionState, Wallet } from '@jayx/core';
import { TEST_FUNDS_XLM, session } from '../wallet';
import { useBalances } from '../useBalances';
import { Amount, Button, Card, ErrorNotice, Heading, Hint, Notice, Placeholder, Progress, Screen, Title } from '../ui';

const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function Home({ state, wallet, onSend, onReceive }: { state: SessionState; wallet: Wallet; onSend: () => void; onReceive: () => void }) {
  const { balances, funds } = useBalances(wallet.address);

  const main = funds.items[0];
  const empty = funds.status === 'ready' && funds.items.every((item) => item.units === 0n);
  const fundingBusy = funds.funding !== 'idle';

  return (
    <Screen>
      <Title>Balance</Title>
      {main ? (
        <Amount value={formatUnits(main.units, main.token.decimals, { minFraction: 2 })} unit={main.token.symbol} />
      ) : (
        <Placeholder label="Reading the balance" />
      )}
      <Hint>
        {funds.status === 'loading' && !funds.error ? 'Reading the balance from the test network.' : null}
        {funds.updatedAt ? `Test funds, no real value. Updated ${clock(funds.updatedAt)}.` : null}
      </Hint>

      {state.error ? <ErrorNotice error={state.error} onDismiss={() => session.clearError()} /> : null}
      {funds.error ? <ErrorNotice error={funds.error} /> : null}
      {funds.fundingError ? <ErrorNotice error={funds.fundingError} onDismiss={() => balances?.clearMessages()} /> : null}
      {funds.arrived ? (
        <Notice onDismiss={() => balances?.clearMessages()}>
          {formatUnits(funds.arrived.units, funds.arrived.decimals)} {funds.arrived.symbol} arrived.
        </Notice>
      ) : null}

      <Card>
        <Heading>{empty ? 'Receive' : 'Send and receive'}</Heading>
        <Hint>
          {empty ? '' : 'You review every payment before your passkey confirms it. The network fee is paid for you. '}Receive shows your address as a QR code.
        </Hint>
        {!empty ? <Button label="Send" kind="primary" disabled={funds.status !== 'ready'} onPress={onSend} /> : null}
        <Button label="Receive" onPress={onReceive} />
      </Card>

      <Card>
        <Heading>{empty ? 'This wallet is empty' : 'Test funds'}</Heading>
        <Hint>
          {empty ? 'Get test funds to try it out. ' : ''}Each request adds {formatUnits(BigInt(TEST_FUNDS_XLM), 0)} test XLM from the public faucet. It costs nothing.
        </Hint>
        <Button
          label="Get test funds" kind={empty ? 'primary' : 'secondary'}
          disabled={fundingBusy || funds.status !== 'ready'} busy={fundingBusy}
          onPress={() => void balances?.getTestFunds()}
        />
        {funds.funding === 'requesting' ? <Progress>Asking the test faucet. This takes about fifteen seconds.</Progress> : null}
        {funds.funding === 'confirming' ? <Progress>The faucet has paid. Reading the new balance.</Progress> : null}
        <Button label="Refresh balance" kind="quiet" disabled={funds.refreshing || fundingBusy} busy={funds.refreshing && !fundingBusy} onPress={() => void balances?.refresh()} />
      </Card>

      <Card>
        <Heading>Wallet</Heading>
        <Hint>Wallet {truncateMiddle(wallet.address)}. A smart wallet on the Stellar test network. Signing out closes it on this browser. The wallet and its passkey stay, and the same passkey signs you in again.</Hint>
        <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} />
        <Button label="Sign out" kind="quiet" disabled={state.busy !== null} busy={state.busy === 'signing-out'} onPress={() => void session.signOut()} />
      </Card>
    </Screen>
  );
}
