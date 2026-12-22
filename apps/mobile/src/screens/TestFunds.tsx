// Test funds: asks the public faucet and the project's test token for funds that have no value,
// and points to the faucet of a token that is handed out elsewhere.
// The card is also the first thing an empty wallet shows on its first screen.
import { TESTNET, formatUnits } from '@jayx/core';
import type { Balances, BalancesState, TokenInfo, Wallet } from '@jayx/core';
import { TEST_FUNDS_XLM, TEST_TOKEN_CLAIM } from '../wallet';
import { useBalances } from '../useBalances';
import { Linking, View } from 'react-native';
import { Button, Card, ErrorNotice, Heading, Hint, Notice, Progress, Row, Screen, Title } from '../ui';
import { useBackLock } from '../back';


/** How much one request for test funds adds, in whole tokens. */
const perRequest = (token: TokenInfo): string => formatUnits(BigInt(token.native ? TEST_FUNDS_XLM : TEST_TOKEN_CLAIM), 0);

/** The buttons that ask for test funds, with what the last request did said right next to them. */
export function TestFundsCard({ balances, funds, empty }: { balances: Balances | null; funds: BalancesState; empty: boolean }) {
  const fundingBusy = funds.funding !== 'idle';
  const fundingToken = TESTNET.tokens.find((token) => token.contract === funds.fundingToken) ?? null;
  // The app can ask for XLM and for the project's own token. Any other token comes from its own faucet.
  const asked = TESTNET.tokens.filter((token) => !token.faucetUrl);
  // One line and one button per outside faucet, however many of its tokens are listed here.
  const elsewhere = Array.from(new Set(TESTNET.tokens.map((token) => token.faucetUrl ?? '').filter((url) => url !== ''))).map((url) => ({
    url, symbols: TESTNET.tokens.filter((token) => token.faucetUrl === url).map((token) => token.symbol).join(' and '),
    several: TESTNET.tokens.filter((token) => token.faucetUrl === url).length > 1,
  }));

  return (
    <Card>
      <Heading>{empty ? 'This wallet is empty' : 'Test funds'}</Heading>
      <Hint>
        Free test funds, with no real value. Each request adds {asked.map((token) => `${perRequest(token)} ${token.symbol}`).join(' or ')}.
      </Hint>
      {funds.fundingError ? <ErrorNotice error={funds.fundingError} onDismiss={() => balances?.clearMessages()} /> : null}
      {funds.arrived ? (
        <Notice onDismiss={() => balances?.clearMessages()}>
          {formatUnits(funds.arrived.units, funds.arrived.decimals)} {funds.arrived.symbol} arrived.
        </Notice>
      ) : null}
      {asked.map((token, index) => (
        <Button
          key={token.contract} label={`Get test ${token.symbol}`} kind={empty && index === 0 ? 'primary' : 'secondary'}
          disabled={fundingBusy || funds.status !== 'ready'} busy={fundingBusy && funds.fundingToken === token.contract}
          onPress={() => void balances?.getTestFunds(token)}
        />
      ))}
      {/* The pressed button already shows that it is working, so these lines carry words only. */}
      {funds.funding === 'requesting' ? (
        <Progress spinner={false}>
          {fundingToken && !fundingToken.native
            ? `Asking the ${fundingToken.symbol} contract for test tokens. This takes a few seconds.`
            : 'Asking the test faucet. This takes about fifteen seconds.'}
        </Progress>
      ) : null}
      {funds.funding === 'confirming' ? <Progress spinner={false}>The request went through. Reading the new balance.</Progress> : null}
      {elsewhere.map((faucet) => (
        <View key={faucet.url}>
          <Hint>
            {faucet.symbols} {faucet.several ? 'come from their' : 'comes from its'} issuer's faucet. Choose Stellar testnet there and paste this wallet's address.
          </Hint>
          <Button label={`Open the ${faucet.symbols} faucet`} kind="quiet" onPress={() => void Linking.openURL(faucet.url)} />
        </View>
      ))}
    </Card>
  );
}

export function TestFunds({ wallet, onClose }: { wallet: Wallet; onClose: () => void }) {
  const { balances, funds } = useBalances(wallet.address);
  const busy = funds.funding !== 'idle';
  useBackLock(busy);

  return (
    <Screen foot={<Button label="Back to the wallet" kind="quiet" disabled={busy} onPress={onClose} />}>
      <Title>Test funds</Title>
      <Hint>Funds for trying the wallet on the test network. They are not real money.</Hint>

      <Card>
        <Heading>You have</Heading>
        {funds.items.length > 0
          ? funds.items.map((item) => (
            <Row key={item.token.contract} label={item.token.symbol}>{formatUnits(item.units, item.token.decimals, { minFraction: 2 })}</Row>
          ))
          : <Progress>Reading the balances from the test network.</Progress>}
        {funds.error ? <ErrorNotice error={funds.error} /> : null}
      </Card>

      <TestFundsCard balances={balances} funds={funds} empty={false} />

    </Screen>
  );
}
