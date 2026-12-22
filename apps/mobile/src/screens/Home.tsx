// Signed in: the first screen. A calm page with the balances and what would make the wallet safer,
// and over it the wallet panel, which holds every action and slides in from an edge.
import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { TESTNET, explorerLink, formatUnits, truncateMiddle } from '@jayx/core';
import type { SessionState, Wallet } from '@jayx/core';
import { forgetRecoveredHere, session, wasRecoveredHere } from '../wallet';
import { useBackCloses } from '../back';
import { dockFor, prefs, usePrefs } from '../prefs';
import { colors, fonts, sizes, space, tones, weights } from '../theme';
import { ActivityCard } from '../ActivityList';
import { useActivity } from '../useActivity';
import { useBalances } from '../useBalances';
import { useKeys } from '../useKeys';
import { useLimits } from '../useLimits';
import { HIDDEN_AMOUNT, WalletSheet, sheetCovers, sheetRoom } from '../WalletSheet';
import type { SheetToken } from '../WalletSheet';
import { Amount, Button, Card, ErrorNotice, Heading, Hint, Notice, Placeholder, Screen, TextButton, Title } from '../ui';
import { TestFundsCard } from './TestFunds';

const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function Home({ state, wallet, onSend, onReceive, onPaste, onFunds, onSettings, onAbout }: {
  state: SessionState; wallet: Wallet;
  onSend: () => void; onReceive: () => void; onPaste: () => void; onFunds: () => void; onSettings: () => void; onAbout: () => void;
}) {
  const { balances, funds } = useBalances(wallet.address);
  const { activity, state: recent } = useActivity(wallet.address);
  const keys = useKeys(wallet.address).state;
  const limits = useLimits(wallet.address).state;
  const { edge: chosenEdge, density, hidden, theme } = usePrefs();
  // After a recovery on this browser, until the person has seen it or opened Settings.
  const [recovered, setRecovered] = useState(() => wasRecoveredHere(wallet.address));
  // The window's width as this screen has it. Zero until it has been laid out.
  const [width, setWidth] = useState(0);
  // Null: the person has not opened or closed the panel yet.
  const [pressed, setPressed] = useState<boolean | null>(null);

  const edge = dockFor(chosenEdge, width);
  // A panel that stands beside the page starts open. One that would lie over the page starts closed.
  const open = pressed ?? (width > 0 && !sheetCovers(edge, width));
  // A panel that lies open over the page is a layer of its own: the browser's Back button closes it.
  useBackCloses(open && width > 0 && sheetCovers(edge, width), () => setPressed(false));

  const ready = funds.status === 'ready';
  const empty = ready && funds.items.every((item) => item.units === 0n);
  // An empty wallet offers test funds right here. The card then stays until what the request did has been read.
  const fundsCard = empty || funds.funding !== 'idle' || funds.arrived !== null || funds.fundingError !== null;

  const tokens: SheetToken[] | null = funds.items.length === 0 ? null : funds.items.map((item) => {
    const limit = limits.items.find((entry) => entry.token.contract === item.token.contract)?.limit ?? null;
    return {
      symbol: item.token.symbol,
      amount: formatUnits(item.units, item.token.decimals, { minFraction: 2 }),
      limitLeft: limit ? `${formatUnits(limit.left, item.token.decimals)} ${item.token.symbol}` : null,
    };
  });

  // What would make the wallet safer, read from its own rules. Each open step leads to Settings.
  const rulesRead = keys.status === 'ready' && limits.status === 'ready';
  const steps = [
    { done: keys.hasCode, label: 'A recovery code is set', todo: 'Add a recovery code' },
    { done: limits.items.some((entry) => entry.limit !== null), label: 'A spending limit is set', todo: 'Set a spending limit' },
    { done: keys.keys.filter((key) => key.kind === 'passkey' && key.opens).length > 1, label: 'A second passkey is set', todo: 'Add another passkey' },
  ];
  const stepsDone = steps.filter((step) => step.done).length;

  return (
    <View style={styles.root} onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}>
      <Screen clear={{ edge, size: sheetRoom(edge, open, width) }}>
        <Title>{TESTNET.tokens.length > 1 ? 'Balances' : 'Balance'}</Title>
        {funds.items.length > 0 ? (
          funds.items.map((item, index) => (
            <Amount
              key={item.token.contract} small={index > 0}
              value={hidden ? HIDDEN_AMOUNT : formatUnits(item.units, item.token.decimals, { minFraction: 2 })} unit={item.token.symbol}
            />
          ))
        ) : (
          <Placeholder label="Reading the balances" />
        )}
        <Hint>
          {funds.status === 'loading' && !funds.error ? 'Reading the balances from the test network.' : null}
          {funds.updatedAt ? `Test funds, no real value. Updated ${clock(funds.updatedAt)}.` : null}
        </Hint>
        <View style={styles.line}>
          <TextButton label={hidden ? 'Show the balances' : 'Hide the balances'} onPress={() => prefs.set({ hidden: !hidden })} />
          <TextButton label="Refresh" disabled={funds.refreshing || funds.funding !== 'idle'} onPress={() => { void balances?.refresh(); void activity?.read(); }} />
        </View>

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

        {fundsCard ? <TestFundsCard balances={balances} funds={funds} empty={empty} /> : null}

        <ActivityCard state={recent} hiddenAs={hidden ? HIDDEN_AMOUNT : null} onRead={() => void activity?.read()} />

        {ready && !empty ? (
          <Card>
            <Heading>Make this wallet safer</Heading>
            {rulesRead ? (
              <>
                <Hint>{stepsDone} of {steps.length} done. Read from the wallet's own rules on the network.</Hint>
                {steps.map((step) => (
                  <View key={step.todo} style={styles.step}>
                    <Text style={[styles.mark, step.done && styles.markDone]} accessibilityLabel={step.done ? 'Done' : 'Not done'}>{step.done ? '\u2713' : '\u25CB'}</Text>
                    {step.done ? <Text style={styles.stepText}>{step.label}</Text> : <TextButton label={step.todo} onPress={onSettings} />}
                  </View>
                ))}
              </>
            ) : keys.error ?? limits.error ? (
              <Hint>The wallet's rules could not be read just now. Settings shows them and can read them again.</Hint>
            ) : (
              <Hint>Reading the wallet's rules from the network.</Hint>
            )}
          </Card>
        ) : null}

        <Card>
          <Heading>Not in this build</Heading>
          <Hint>Swap, bridge, buying and selling, and the main network are not part of this test build.</Hint>
        </Card>
      </Screen>

      <WalletSheet
        open={open} onOpenChange={setPressed}
        // Moving the panel is done from inside it, so it stays as it is, open, on its new edge.
        edge={edge} onEdge={(next) => { setPressed(open); prefs.set({ edge: next }); }}
        density={density} onDensity={(next) => prefs.set({ density: next })}
        theme={theme} onTheme={(next) => prefs.set({ theme: next })}
        address={truncateMiddle(wallet.address)} hidden={hidden}
        tokens={tokens} updated={funds.updatedAt ? clock(funds.updatedAt) : null}
        actions={[
          // You review every payment before your passkey confirms it.
          { label: 'Send', onPress: onSend, primary: !empty, disabled: !ready || empty },
          { label: 'Receive', onPress: onReceive },
          // For a transaction that another site or tool made. It is previewed and explained before anything is signed.
          { label: 'Paste a transaction', short: 'Paste', onPress: onPaste },
          { label: 'Test funds', short: 'Funds', onPress: onFunds, primary: empty },
        ]}
        links={[
          { label: 'Settings', onPress: onSettings },
          { label: 'About', onPress: onAbout },
          { label: 'Sign out', onPress: () => void session.signOut(), disabled: state.busy !== null },
        ]}
        onExplorer={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  line: { flexDirection: 'row', flexWrap: 'wrap' },
  step: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  mark: { width: 28, color: colors.faint, fontFamily: fonts.text, fontSize: sizes.heading, fontWeight: weights.bold },
  markDone: { color: tones.done.mark },
  stepText: { flex: 1, color: colors.text, fontFamily: fonts.text, fontSize: sizes.body, lineHeight: 21, marginRight: space.s },
});
