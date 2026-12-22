// Test funds: asks the public faucet and the project's test token for funds that have no value,
// and points to the faucet of a token that is handed out elsewhere.
// The card is also the first thing an empty wallet shows on its first screen.
import { TESTNET, formatUnits, nativeToken } from '@jayx/core';
import type { Balances, BalancesState, TokenInfo, Wallet } from '@jayx/core';
import { TEST_FUNDS_XLM, TEST_TOKEN_CLAIM } from '../wallet';
import { useBalances } from '../useBalances';
import { Linking, View } from 'react-native';
import { Button, Card, ErrorNotice, Heading, Hint, Notice, Progress, Row, Screen, Title } from '../ui';
import { useBackLock } from '../back';

const xlm = nativeToken(TESTNET);

/** How much one request for test funds adds, in whole tokens. */
const perRequest = (token: TokenInfo): string => formatUnits(BigInt(token.native ? TEST_FUNDS_XLM : TEST_TOKEN_CLAIM), 0);

/** The buttons that ask for test funds, with what the last request did said right next to them. */
export function TestFundsCard({ balances, funds, empty }: { balances: Balances | null; funds: BalancesState; empty: boolean }) {
  const fundingBusy = funds.funding !== 'idle';
  const fundingToken = TESTNET.tokens.find((token) => token.contract === funds.fundingToken) ?? null;
  // The app can ask for XLM and for the project's own token. Any other token comes from its own faucet.
  const asked = TESTNET.tokens.filter((token) => !token.faucetUrl);
  const testTokens = asked.filter((token) => !token.native);
  const elsewhere = TESTNET.tokens.filter((token) => token.faucetUrl);

  return (
    <Card>
      <Heading>{empty ? 'This wallet is empty' : 'Test funds'}</Heading>
      <Hint>
        {empty ? 'Get test funds to try it out. ' : ''}Each request adds {perRequest(xlm)} test {xlm.symbol} from the public faucet.
        {testTokens.map((token) => ` ${token.symbol} is this project's own test token: each request adds ${perRequest(token)}.`).join('')} It costs nothing, and none of it has any value.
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
      {funds.funding === 'requesting' ? (
        <Progress>
          {fundingToken && !fundingToken.native
            ? `Asking the ${fundingToken.symbol} contract for test tokens. This takes a few seconds.`
            : 'Asking the test faucet. This takes about fifteen seconds.'}
        </Progress>
      ) : null}
      {funds.funding === 'confirming' ? <Progress>The request went through. Reading the new balance.</Progress> : null}
      {elsewhere.map((token) => (
        <View key={token.contract}>
          <Hint>
            {token.symbol} ({token.name}) is handed out by its issuer's own faucet, not by this app. Choose the Stellar test network there and give this wallet's address, which Receive shows.
          </Hint>
          <Button label={`Open the ${token.symbol} faucet`} kind="quiet" onPress={() => void Linking.openURL(token.faucetUrl ?? '')} />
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
    <Screen>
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

      <Button label="Back to the wallet" kind="quiet" disabled={busy} onPress={onClose} />
    </Screen>
  );
}
