// Signed in: the first screen. The balances, then what a wallet is for: send, receive, and approve a
// transaction made elsewhere. Then what happened lately and what would make the wallet safer. Over it
// lies the wallet panel, which slides in from an edge and holds everything else.
import { useState } from 'react';
import { Animated, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { TESTNET, explorerLink, formatUnits, truncateMiddle } from '@jayx/core';
import type { SessionState, Wallet } from '@jayx/core';
import { forgetRecoveredHere, session, wasRecoveredHere } from '../wallet';
import { useBackCloses } from '../back';
import { Icon, IconButton, useTurn } from '../icons';
import type { IconName } from '../icons';
import { dockFor, prefs, usePrefs } from '../prefs';
import { colors, fonts, radius, sizes, space, weights } from '../theme';
import { ActivityCard } from '../ActivityList';
import { useActivity } from '../useActivity';
import { useBalances } from '../useBalances';
import { useKeys } from '../useKeys';
import { useLimits } from '../useLimits';
import { useWalletName, walletNames } from '../walletName';
import { HIDDEN_AMOUNT, WalletSheet, sheetCovers, sheetRoom } from '../WalletSheet';
import type { SheetToken } from '../WalletSheet';
import { Amount, Button, Card, ErrorNotice, Heading, Hint, Notice, Placeholder, Screen, Title } from '../ui';
import { TokenIcon, tokenArtFor } from '../TokenIcon';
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
  const name = useWalletName(wallet.address);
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
      art: tokenArtFor(item.token),
      amount: formatUnits(item.units, item.token.decimals, { minFraction: 2 }),
      limitLeft: limit ? `${formatUnits(limit.left, item.token.decimals)} ${item.token.symbol}` : null,
    };
  });

  // What would make the wallet safer, read from its own rules. Each open step leads to Settings.
  const rulesRead = keys.status === 'ready' && limits.status === 'ready';
  const steps: { done: boolean; icon: IconName; label: string; todo: string; why: string }[] = [
    { done: keys.hasCode, icon: 'key', label: 'A recovery code is set', todo: 'Add a recovery code', why: 'A way back in if this device is lost' },
    { done: limits.items.some((entry) => entry.limit !== null), icon: 'gauge', label: 'A spending limit is set', todo: 'Set a spending limit', why: 'Caps what can leave in a day' },
    { done: keys.keys.filter((key) => key.kind === 'passkey' && key.opens).length > 1, icon: 'device', label: 'A second passkey is set', todo: 'Add another passkey', why: 'A second key that opens the wallet' },
  ];
  const stepsDone = steps.filter((step) => step.done).length;

  return (
    <View style={styles.root} onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}>
      <Screen clear={{ edge, size: sheetRoom(edge, open, width) }}>
        <View style={styles.head}>
          <View style={styles.headTitle}><Title>{TESTNET.tokens.length > 1 ? 'Balances' : 'Balance'}</Title></View>
          <IconButton icon={hidden ? 'eye-off' : 'eye'} label={hidden ? 'Show the balances' : 'Hide the balances'} onPress={() => prefs.set({ hidden: !hidden })} />
          <IconButton
            icon="refresh" label="Refresh" turn="full" disabled={funds.refreshing || funds.funding !== 'idle'}
            onPress={() => { void balances?.refresh(); void activity?.read(); }}
          />
        </View>
        {funds.items.length > 0 ? (
          funds.items.map((item, index) => (
            // Each balance with its coin in front. The first is the large one.
            <View key={item.token.contract} style={styles.balance}>
              <View style={index > 0 ? styles.coinSmall : styles.coin}><TokenIcon art={tokenArtFor(item.token)} size={index > 0 ? 28 : 40} /></View>
              <View style={styles.balanceAmount}>
                <Amount
                  small={index > 0}
                  value={hidden ? HIDDEN_AMOUNT : formatUnits(item.units, item.token.decimals, { minFraction: 2 })} unit={item.token.symbol}
                />
              </View>
            </View>
          ))
        ) : (
          <Placeholder label="Reading the balances" />
        )}
        <Hint>
          {funds.status === 'loading' && !funds.error ? 'Reading the balances from the test network.' : null}
          {funds.updatedAt ? `Test funds, no real value. Updated ${clock(funds.updatedAt)}.` : null}
        </Hint>

        {/* What the wallet is for, right under what it holds. You review every payment before your passkey confirms it. */}
        <View style={styles.actions}>
          <ActionTile icon="send" label="Send" onPress={onSend} primary={!empty} disabled={!ready || empty} />
          <ActionTile icon="receive" label="Receive" onPress={onReceive} primary={empty} />
          {/* For a transaction that another site or tool made. It is previewed and explained before anything is signed. */}
          <ActionTile icon="paste" label="Paste" spoken="Paste a transaction" onPress={onPaste} />
        </View>

        {state.error ? <ErrorNotice error={state.error} onDismiss={() => session.clearError()} /> : null}
        {recovered ? (
          <Card>
            <Heading>Recovered</Heading>
            <Notice onDismiss={() => { forgetRecoveredHere(wallet.address); setRecovered(false); }}>
              This wallet now has a new passkey on this device. The passkey it had before can still use the wallet. If that passkey is lost or no longer yours, remove it in Security. Put the recovery code back where you keep it: it still works.
            </Notice>
            <Button label="Open Security" onPress={onSettings} />
          </Card>
        ) : null}
        {funds.error ? <ErrorNotice error={funds.error} /> : null}

        {fundsCard ? <TestFundsCard balances={balances} funds={funds} empty={empty} /> : null}

        <ActivityCard
          state={recent} hiddenAs={hidden ? HIDDEN_AMOUNT : null} onRead={() => void activity?.read()}
          onExplore={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))}
        />

        {ready && !empty ? (
          <Card>
            <Heading>Make this wallet safer</Heading>
            {rulesRead ? (
              <>
                <View style={styles.meter} accessibilityLabel={`${stepsDone} of ${steps.length} done`}>
                  {steps.map((step, index) => <View key={step.todo} style={[styles.part, index < stepsDone && styles.partDone]} />)}
                  <Text style={styles.count}>{stepsDone} of {steps.length} done</Text>
                </View>
                {steps.map((step) => (step.done ? (
                  <View key={step.todo} style={styles.step} accessibilityLabel={`Done: ${step.label}`}>
                    <View style={[styles.tile, styles.tileDone]}><Icon name="check" size={20} tone="white" /></View>
                    <View style={styles.stepBody}>
                      <Text style={styles.stepTitle}>{step.label}</Text>
                      <Text style={styles.stepNote}>Done</Text>
                    </View>
                  </View>
                ) : (
                  <Pressable
                    key={step.todo} accessibilityRole="button" accessibilityLabel={step.todo} onPress={onSettings}
                    style={({ pressed }) => [styles.step, pressed && styles.stepDown]}
                  >
                    <View style={styles.tile}><Icon name={step.icon} size={20} tone="link" /></View>
                    <View style={styles.stepBody}>
                      <Text style={styles.stepTitle}>{step.todo}</Text>
                      <Text style={styles.stepNote}>{step.why}</Text>
                    </View>
                    <Icon name="chevron" size={18} tone="faint" />
                  </Pressable>
                )))}
                <Hint>Read from the wallet's own rules on the network.</Hint>
              </>
            ) : keys.error ?? limits.error ? (
              <Hint>The wallet's rules could not be read just now. Security shows them and can read them again.</Hint>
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
        name={name} onName={(next) => { walletNames.set(wallet.address, next); }}
        tokens={tokens} updated={funds.updatedAt ? clock(funds.updatedAt) : null}
        links={[
          { label: 'Test funds', icon: 'drop', onPress: onFunds },
          // The wallet's keys and limits. "Settings" would say too little, and the panel's own display settings sit right below.
          { label: 'Security', icon: 'shield', onPress: onSettings },
          { label: 'About', icon: 'info', onPress: onAbout },
        ]}
        onExplorer={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))}
        // Last, and apart from the rest: it is the one line that closes the wallet.
        ending={[{ label: 'Sign out', icon: 'sign-out', onPress: () => void session.signOut(), disabled: state.busy !== null }]}
      />
    </View>
  );
}

/** One of the wallet's main actions: a sign over a word. `spoken` is the longer label a screen reader says. */
function ActionTile({ icon, label, spoken, onPress, primary = false, disabled = false }: {
  icon: IconName; label: string; spoken?: string; onPress: () => void; primary?: boolean; disabled?: boolean;
}) {
  const moving = useTurn();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={spoken ?? label} accessibilityState={{ disabled }} disabled={disabled}
      onPress={() => { moving.turn(); onPress(); }}
      style={({ pressed }) => [styles.action, primary && styles.actionMain, pressed && !primary && styles.actionDown, disabled && styles.actionOff]}
    >
      <Animated.View style={moving.style}><Icon name={icon} size={24} tone={primary ? 'white' : 'link'} /></Animated.View>
      <Text style={[styles.actionText, primary && styles.actionMainText]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // The title with the two icon buttons at its end. They sit on the title's line, a little out to the edge.
  head: { flexDirection: 'row', alignItems: 'flex-end', marginRight: -space.s },
  headTitle: { flex: 1 },

  // A balance line. The coins share one column, so the amounts start at the same place. The space
  // above a coin is the space the amount beside it keeps above itself.
  balance: { flexDirection: 'row', alignItems: 'center' },
  coin: { width: 40, alignItems: 'center', marginRight: space.m, marginTop: space.s },
  coinSmall: { width: 40, alignItems: 'center', marginRight: space.m, marginTop: space.xs },
  balanceAmount: { flex: 1 },

  // The main actions, side by side and equally wide.
  actions: { flexDirection: 'row', marginTop: space.l, marginRight: -space.s },
  action: { flexGrow: 1, flexBasis: 0, minHeight: 72, alignItems: 'center', justifyContent: 'center', paddingVertical: space.m, paddingHorizontal: space.xs, marginRight: space.s, borderRadius: radius.xl, backgroundColor: colors.card },
  actionMain: { backgroundColor: colors.action },
  actionDown: { backgroundColor: colors.raised },
  actionOff: { opacity: 0.5 },
  actionText: { color: colors.text, fontFamily: fonts.text, fontSize: sizes.label, fontWeight: weights.strong, marginTop: space.xs },
  actionMainText: { color: colors.white },

  // How far along: one short bar for each step, filled for those that are done.
  meter: { flexDirection: 'row', alignItems: 'center', marginTop: space.m, marginBottom: space.xs },
  part: { width: 28, height: 6, borderRadius: 3, marginRight: 6, backgroundColor: colors.line },
  partDone: { backgroundColor: colors.action },
  count: { color: colors.faint, fontFamily: fonts.text, fontSize: sizes.hint, fontWeight: weights.strong, marginLeft: space.xs },

  // One step: a tile with its sign, what it is and why, and an arrow where there is something to do.
  step: { flexDirection: 'row', alignItems: 'center', minHeight: 60, marginTop: space.s, paddingVertical: space.s, paddingHorizontal: space.m, borderRadius: radius.l, backgroundColor: colors.raised },
  stepDown: { backgroundColor: colors.button },
  tile: { width: 36, height: 36, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', marginRight: space.m, backgroundColor: colors.card },
  tileDone: { backgroundColor: colors.action },
  stepBody: { flex: 1, marginRight: space.s },
  stepTitle: { color: colors.text, fontFamily: fonts.text, fontSize: sizes.body, fontWeight: weights.strong, lineHeight: 21 },
  stepNote: { color: colors.faint, fontFamily: fonts.text, fontSize: sizes.small, lineHeight: 17 },
});
