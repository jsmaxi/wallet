// Signed in: the first screen. First the one figure it is about, what the wallet is worth in all. Then
// what a wallet is for: send, receive, and approve a transaction made elsewhere. Then the balances, what
// happened lately and what would make the wallet safer. Over it lies the wallet panel, which slides in
// from an edge and holds everything else. The page is one ground: its parts are set apart by thin lines
// and space. The coins of the assets are the only things on it drawn with depth.
import { useEffect, useRef, useState } from 'react';
import { Animated, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { TESTNET, WORTH_DECIMALS, explorerLink, formatUnits, isTiny, orderHoldings, ratesPer, sumWorth, tokenKind, tokenOrigin, truncateMiddle } from '@jayx/core';
import type { SessionState, TokenInfo, Wallet } from '@jayx/core';
import { DEMO_SITE_URL, SUPPORT_URL } from '../config';
import { forgetRecoveredHere, prices, session, wasRecoveredHere } from '../wallet';
import { useBackCloses } from '../back';
import { CoinIcon, Icon, IconButton, useTurn } from '../icons';
import type { IconName } from '../icons';
import { HUB_GROUPS } from '../hubList';
import type { HubGroup, HubGroupId } from '../hubList';
import { networkScreen } from '../networkScreen';
import { ALWAYS_SCROLLBAR } from '../pageHead';
import { dockFor, prefs, usePrefs } from '../prefs';
import { LIFT, colors, figures, fonts, radius, raised, sizes, space, weights } from '../theme';
import { ActivityCard } from '../ActivityList';
import { useActivity } from '../useActivity';
import { useBalances } from '../useBalances';
import { useKeys } from '../useKeys';
import { useTokens } from '../tokenList';
import { useLastSignIn } from '../lastSignIn';
import { useLimits } from '../useLimits';
import { usePrices } from '../usePrices';
import { useWalletName, walletNames } from '../walletName';
import { WalletPicture, usePictureVariation, walletPictures } from '../walletPicture';
import { HIDDEN_AMOUNT, WalletSheet, sheetCovers, sheetRoom } from '../WalletSheet';
import { Button, Card, ErrorNotice, Heading, Hint, Notice, Placeholder, Screen, TextButton } from '../ui';
import { TokenIcon, tokenArtFor } from '../TokenIcon';
import { TestFundsCard } from './TestFunds';

const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const minute = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
// Where prices come from, and how worth is written: a worth with two decimals, the price of one with up to four.
// What worth is counted in is the person's choice, among the tokens that have a price.
const QUOTE = TESTNET.priceFeed;
// What a token is on the network, in one word under its code, and in full for a screen reader.
const KIND_WORDS = { native: 'Native', asset: 'Classic', contract: 'Contract' } as const;
const KIND_SPOKEN = { native: 'the network\'s own token', asset: 'a classic asset', contract: 'a token that is its own contract' } as const;
// The DeFi Hub's tiles: two rows of five places. The last place of the second row is an empty slot,
// kept for one more, with a faint hourglass in it and nothing to press.
const HUB_ROWS: (HubGroup | null)[][] = [HUB_GROUPS.slice(0, 5), [...HUB_GROUPS.slice(5), null]];
// The balance list: every line is this high, this many lines are in view, and this many are put on the
// page at a time. More tokens than fit are reached by scrolling inside the list, which keeps its height.
const BALANCE_LINE = 64;
/** The height of the line that hides or shows tiny balances: a link is as tall as a finger needs. */
const TINY_LINE = 44;
const LINES_IN_VIEW = 3;
const LINES_AT_A_TIME = 20;
// How long the copy button shows that it worked, and its line of words stays.
const COPIED_SHOWS_MS = 4000;
/** Marks the list's own scroller, so that its scrollbar is always there and says that there is more. */
const showScrollbar = (node: any): void => {
  const scroller = node && typeof node.getScrollableNode === 'function' ? node.getScrollableNode() : node;
  if (scroller && typeof scroller.setAttribute === 'function') scroller.setAttribute(ALWAYS_SCROLLBAR, '');
};
// Which held tokens have no price: by name while they are few, as a count when they are many.
const unpricedWords = (symbols: string[]): string => (symbols.length > 3
  ? `${symbols.length} tokens have`
  : `${symbols.join(' and ')} ${symbols.length > 1 ? 'have' : 'has'}`);
/** The demo site, told which wallet to open: this one, at the address it runs on. */
const demoSiteLink = (site: string): string => {
  const here = (globalThis as any).location?.origin;
  return typeof here === 'string' && /^https?:/.test(here) ? `${site}/?wallet=${encodeURIComponent(here)}` : site;
};
const worthText = (units: bigint) => formatUnits(units, WORTH_DECIMALS, { minFraction: 2, maxFraction: 2 });
const priceText = (units: bigint) => formatUnits(units, WORTH_DECIMALS, { minFraction: 2, maxFraction: 4 });
// The large figure is set smaller the longer it is, so that it stays on one line on a narrow phone.
const heroSize = (text: string): number => (text.length <= 8 ? sizes.hero : text.length <= 11 ? sizes.heroLong : sizes.heroLonger);

export function Home({ state, wallet, onSend, onReceive, onPaste, onWallets, onFunds, onContacts, onTokens, onHub, onSettings, onPostQuantum, onAbout, onTerms, onPrivacy }: {
  state: SessionState; wallet: Wallet;
  onWallets: () => void; onSend: () => void; onReceive: () => void; onPaste: () => void; onFunds: () => void; onContacts: () => void; onTokens: () => void; onHub: (group: HubGroupId) => void; onSettings: () => void; onPostQuantum: () => void; onAbout: () => void; onTerms: () => void; onPrivacy: () => void;
}) {
  // The wallet's own token list. Hidden tokens are read like the others and left off this screen.
  const tokenList = useTokens(wallet.address);
  // This screen shows figures and decides nothing by them. So while it reads them again it shows
  // what it last had (`quick`), and coming back from another screen moves nothing.
  const { balances, funds } = useBalances(wallet.address, { quick: true });
  const { activity, state: recent } = useActivity(wallet.address, { quick: true });
  const keys = useKeys(wallet.address, { quick: true }).state;
  // When this wallet was signed in to on this browser before the visit going on now.
  const lastSignIn = useLastSignIn(wallet.address);
  const limits = useLimits(wallet.address, { quick: true }).state;
  const name = useWalletName(wallet.address);
  const picture = usePictureVariation(wallet.address);
  const priced = usePrices();
  const { edge: chosenEdge, density, hidden, theme, look, currency, panelOpen, hideTinyBalances, hideTinyActivity } = usePrefs();
  const deep = look === '3d';
  // After a recovery on this browser, until the person has seen it or opened Settings.
  const [recovered, setRecovered] = useState(() => wasRecoveredHere(wallet.address));
  // The window's width as this screen has it. Zero until it has been laid out.
  const [width, setWidth] = useState(0);
  // Whether a panel that lies over the page is open. It is a layer of this visit to the screen and starts closed.
  // A panel that stands beside the page is kept with the other preferences instead, so it comes back as it was left.
  const [over, setOver] = useState(false);
  // Which of the things that are not built yet was pressed last, to say so right under it.
  // How many balance lines are on the page. More are added at the end of the list, on request.
  const [lines, setLines] = useState(LINES_AT_A_TIME);
  // What the last press on the copy button came to. It goes back to 'no' by itself.
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copyTimer.current !== null) clearTimeout(copyTimer.current); }, []);

  // Copies the whole address, also while it is shown as dots: hiding is for eyes on the screen, and nothing is shown by copying.
  async function copyAddress() {
    let done = false;
    try { await (globalThis as any).navigator.clipboard.writeText(wallet.address); done = true; } catch { done = false; }
    setCopied(done ? 'yes' : 'failed');
    if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied('no'), COPIED_SHOWS_MS);
  }

  const edge = dockFor(chosenEdge, width);
  // A panel that stands beside the page is open unless the person closed it, here or on an earlier visit.
  // One that lies over the page starts closed.
  const covers = sheetCovers(edge, width);
  const open = width > 0 && (covers ? over : panelOpen ?? true);
  const setOpen = (next: boolean) => { if (covers) setOver(next); else prefs.set({ panelOpen: next }); };
  // A panel that lies open over the page is a layer of its own: the browser's Back button closes it.
  useBackCloses(open && covers, () => setOver(false));

  const ready = funds.status === 'ready';
  // The first read of this page is still running. What will be shown then already has its place.
  const pending = funds.status === 'loading' && !funds.error;
  const pricesPending = QUOTE !== null && priced.pricedAt === null && (pending || priced.reading);
  const empty = ready && funds.items.every((item) => item.units === 0n);
  // An empty wallet offers test funds right here. The card then stays until what the request did has been read.
  const fundsCard = empty || funds.funding !== 'idle' || funds.arrived !== null || funds.fundingError !== null;

  // What the balances are worth. Without prices every worth is null and nothing about it is shown.
  const inView = funds.items.filter((item) => !tokenList.hidden.includes(item.token.contract));
  // The feed counts in its own money, US dollars. Counted in another currency, every rate is divided by what
  // one of that currency costs. Without that price there are no rates, and so no worth: nothing is shown in a wrong unit.
  const rates = QUOTE === null ? {} : currency === QUOTE.unit ? priced.rates : ratesPer(priced.rates, priced.currencies[currency]);
  const unitSymbol = currency;
  const worth = sumWorth(inView, rates);
  const worthOf = (contract: string) => worth.lines.find((line) => line.token.contract === contract) ?? null;
  const totalFigure = QUOTE !== null && ready && worth.total !== null ? worthText(worth.total) : null;
  const total = totalFigure !== null ? `${totalFigure} ${unitSymbol}` : null;
  // The figure in two parts: the whole units carry the weight, the part after the point steps back.
  const point = totalFigure === null ? -1 : totalFigure.lastIndexOf('.');
  const totalWhole = totalFigure === null ? '' : point < 0 ? totalFigure : totalFigure.slice(0, point);
  const totalPart = totalFigure === null || point < 0 ? '' : totalFigure.slice(point);

  // What the wallet holds comes first, the largest worth on top. Tokens with nothing in them come last.
  // A token the person added that did not answer has a line too, at the end, so that it is not simply missing.
  const unread: { token: TokenInfo; units: bigint | null }[] = tokenList.shown
    .filter((token) => funds.unread.includes(token.contract)).map((token) => ({ token, units: null }));
  const ordered = orderHoldings(inView, rates);
  // Balances that are empty or tiny can be left off the list. The native token always keeps its line,
  // and so does a token that could not be read. The worth in all still counts every one of them.
  const tinyOnes = ordered.filter((item) => !item.token.native && isTiny(item.token, item.units, rates));
  const kept = hideTinyBalances ? ordered.filter((item) => !tinyOnes.includes(item)) : ordered;
  // Before the first read every token of the list has its line, with the amount still to come.
  const holdings: { token: TokenInfo; units: bigint | null }[] = pending
    ? tokenList.shown.map((token) => ({ token, units: null }))
    : [...kept, ...(ready ? unread : [])];
  const hiddenTokens = tokenList.hidden.length;
  const listed = holdings.slice(0, lines);
  const notListed = holdings.length - listed.length;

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
        {/* Whose wallet this is, in full: the address is what identifies it, the name in brackets is the person's own label. */}
        <View style={styles.ownerLine}>
          {/* The wallet's picture on this browser, small and round here, level with the middle of the address beside it. It marks the wallet for its owner and proves nothing about the address. */}
          {/* The picture is also the way to the other wallets on this browser: the small arrow beside it says that there is more behind it. */}
          <Pressable
            accessibilityRole="button" aria-label="Wallets. Switch to another wallet or add one" onPress={onWallets}
            style={({ pressed }) => [styles.ownerPicture, styles.ownerSwitch, pressed && styles.ownerSwitchDown]}
          >
            <WalletPicture address={wallet.address} variation={picture} size={28} shape="round" />
            <View style={styles.ownerMore}><Icon name="chevron" size={12} tone="soft" /></View>
          </Pressable>
          <Text
            style={styles.owner} selectable
            accessibilityLabel={hidden ? 'Wallet address hidden' : `Wallet address ${wallet.address}${name !== null ? `, named ${name}` : ''}`}
          >
            {hidden ? HIDDEN_AMOUNT : wallet.address}
            {name !== null ? <Text style={styles.ownerName}> ({name})</Text> : null}
          </Text>
          <View style={styles.ownerCopy}>
            <IconButton
              flat icon={copied === 'yes' ? 'check' : 'copy'} label={copied === 'yes' ? 'Address copied' : 'Copy the wallet address'}
              onPress={() => void copyAddress()}
            />
          </View>
        </View>
        {copied !== 'no' ? (
          <Text style={styles.ownerNote} accessibilityLiveRegion="polite">
            {copied === 'yes'
              ? 'Address copied. After pasting, check that the whole address matches.'
              : hidden ? 'Could not copy. Open Receive and copy the address there.' : 'Could not copy. Select the address and copy it by hand.'}
          </Text>
        ) : null}
        {/* The one figure this screen is about: what the wallet is worth in all. Its label is the screen's heading. */}
        <View style={styles.head}>
          <Text style={styles.label} accessibilityRole="header">{QUOTE !== null ? 'WORTH IN ALL' : 'BALANCES'}</Text>
          <IconButton icon={hidden ? 'eye-off' : 'eye'} label={hidden ? 'Show the balances' : 'Hide the balances'} onPress={() => prefs.set({ hidden: !hidden })} />
          <IconButton
            icon="refresh" label="Refresh" turn="full" disabled={funds.refreshing || funds.funding !== 'idle'}
            onPress={() => { void balances?.refresh(); void activity?.read(); void prices?.refresh(); }}
          />
        </View>
        {/* A box of one height for the figure, for the words that stand in for it and for the wait. */}
        {QUOTE === null ? null : (
          <View style={styles.heroBox}>
        {totalFigure !== null ? (
          <Text
            style={[styles.hero, { fontSize: heroSize(hidden ? HIDDEN_AMOUNT : totalFigure), lineHeight: heroSize(hidden ? HIDDEN_AMOUNT : totalFigure) + 4 }]}
            numberOfLines={1} accessibilityLabel={hidden ? 'Worth hidden' : `About ${total}`}
          >
            {hidden ? HIDDEN_AMOUNT : totalWhole}
            {hidden ? null : <Text style={styles.heroPart}>{totalPart}</Text>}
            <Text style={styles.heroUnit}> {unitSymbol}</Text>
          </Text>
        ) : ready && !pricesPending ? (
          // The balances are read and there is no price to count them with. Nothing is shown in a wrong unit.
          <Text style={styles.heroNone}>No prices right now</Text>
        ) : (
          <View style={styles.heroWait} accessibilityRole="progressbar" accessibilityLabel="Reading the balances" />
        )}
          </View>
        )}
        <Hint
          // While the figures are read the hint keeps the lines its final words will take.
          room={pending || pricesPending
            ? `Test funds, no real value. Updated ${clock(Date.now())}.${QUOTE !== null ? ` Worth is what the same amounts of the real tokens would fetch, at ${QUOTE.source}'s prices of ${minute(Date.now())}.` : ''}`
            : undefined}
        >
          {funds.status === 'loading' && !funds.error ? 'Reading the balances from the test network.' : null}
          {funds.updatedAt ? `Test funds, no real value. Updated ${clock(funds.updatedAt)}.` : null}
          {total !== null && QUOTE !== null && priced.pricedAt !== null
            ? ` Worth is what the same amounts of the real tokens would fetch, at ${QUOTE.source}'s prices of ${minute(priced.pricedAt)}.`
              + (worth.leftOut.length > 0 ? ` ${unpricedWords(worth.leftOut)} no price and ${worth.leftOut.length > 1 ? 'are' : 'is'} not counted.` : '')
            : null}
        </Hint>

        {/* What the wallet is for, right under what it holds. You review every payment before your passkey confirms it. */}
        <View style={styles.actions}>
          <ActionTile icon="send" label="Send" onPress={onSend} primary={!empty} disabled={!ready || empty} />
          <ActionTile icon="receive" label="Receive" onPress={onReceive} primary={empty} />
          {/* For a transaction that another site or tool made. It is previewed and explained before anything is signed. */}
          <ActionTile icon="paste" label="Paste" spoken="Paste a transaction" onPress={onPaste} />
        </View>

        {/* The balances, one line for each token. At the end of their title line: where the list is kept,
            to add a token, hide one, or look at what arrived unasked. */}
        <View style={styles.listHead}>
          <Text style={styles.label}>BALANCES</Text>
          <View style={styles.listLink}>
            <TextButton label={hiddenTokens === 0 ? 'Tokens' : `Tokens (${hiddenTokens} hidden)`} icon="sliders" onPress={onTokens} />
          </View>
        </View>
        {listed.length === 0 && QUOTE === null ? <Placeholder label="Reading the balances" /> : null}
        {(() => {
          if (listed.length === 0) return null;
          const rows = listed.map((item) => {
            const line = worthOf(item.token.contract);
            const origin = tokenOrigin(item.token, tokenList.all);
            const kind = tokenKind(item.token);
            const shown = QUOTE !== null && line !== null && line.worth !== null && line.price !== null;
            return (
              // One line for each token: its coin and symbol at the left, how much there is at the right.
              <View key={item.token.contract} style={[styles.balance, styles.balanceNext]}>
                <View style={styles.coin}><TokenIcon art={tokenArtFor(item.token)} size={32} /></View>
                {/* The code is a link to the token's contract on the explorer. Under it: what kind of token it is, and
                    for a token the person added, or one that shares its code with another, where it comes from. */}
                <Pressable
                  accessibilityRole="link"
                  aria-label={`${item.token.symbol}, ${KIND_SPOKEN[kind]}${origin !== null ? (item.token.issuer ? `, of the issuer ${origin}` : `, the contract ${origin}`) : ''}. Opens its contract on the explorer`}
                  onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', item.token.contract))}
                  style={({ pressed }) => [styles.tokenLink, pressed && styles.tokenLinkDown]}
                >
                  <View style={styles.symbolLine}>
                    <Text style={styles.symbol}>{item.token.symbol}</Text>
                    <Icon name="external" size={12} tone="soft" />
                  </View>
                  <Text style={styles.origin} numberOfLines={1}><Text style={styles.kind}>{KIND_WORDS[kind]}</Text>{origin !== null ? ` · ${origin}` : ''}</Text>
                </Pressable>
                <View style={styles.balanceSide}>
                  {item.units === null ? (
                    pending
                      ? <View style={styles.balanceWait} accessibilityRole="progressbar" accessibilityLabel="Reading the balance" />
                      : <Text style={styles.unreadValue}>could not be read</Text>
                  ) : (
                    <Text
                      style={styles.balanceValue} numberOfLines={1}
                      accessibilityLabel={hidden ? 'Balance hidden' : `${formatUnits(item.units, item.token.decimals, { minFraction: 2 })} ${item.token.symbol}`}
                    >
                      {hidden ? HIDDEN_AMOUNT : formatUnits(item.units, item.token.decimals, { minFraction: 2 })}
                    </Text>
                  )}
                  {shown ? (
                    // Short for the eye, in full for a screen reader: the worth of the amount, then the price of one.
                    <Text
                      style={styles.worth}
                      accessibilityLabel={`${hidden ? 'Worth hidden' : `About ${worthText(line.worth as bigint)} ${unitSymbol}`}, at ${priceText(line.price as bigint)} ${unitSymbol} each`}
                    >
                      {`≈ ${hidden ? HIDDEN_AMOUNT : worthText(line.worth as bigint)} ${unitSymbol} @ ${priceText(line.price as bigint)}`}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          });
          // Up to three tokens stand on the page as they are. More than that scroll inside a list of the same height.
          if (holdings.length <= LINES_IN_VIEW) return rows;
          return (
            <ScrollView
              ref={showScrollbar} style={styles.balances} contentContainerStyle={styles.balancesInside}
              nestedScrollEnabled showsVerticalScrollIndicator persistentScrollbar accessibilityLabel={`Balances, ${holdings.length} tokens. Scroll for more`}
            >
              {rows}
              {notListed > 0 ? (
                <View style={styles.balanceMore}>
                  <TextButton label={`Load more (${notListed} left)`} onPress={() => setLines(lines + LINES_AT_A_TIME)} />
                </View>
              ) : null}
            </ScrollView>
          );
        })()}
        {/* Empty and tiny balances, taken off the list or put back with one press. Only there when there are any. */}
        {ready && tinyOnes.length > 0 ? (
          <TextButton
            icon={hideTinyBalances ? 'eye' : 'eye-off'}
            label={`${hideTinyBalances ? 'Show' : 'Hide'} tiny and empty (${tinyOnes.length})`}
            onPress={() => prefs.set({ hideTinyBalances: !hideTinyBalances })}
          />
        ) : pending && tokenList.shown.length > 1 ? (
          // Room for that line while it is not known yet whether there will be one.
          <View style={styles.tinyRoom} />
        ) : null}
        {/* The way to other projects on Stellar, by kind. A tile opens that kind's list inside the wallet.
            The sites themselves open from there, in a new tab. */}
        <View style={styles.laterHead}>
          <Text style={styles.laterTitle}>DEFI HUB</Text>
        </View>
        {HUB_ROWS.map((row, at) => (
          <View key={at} style={styles.laterRow}>
            {row.map((item) => (item === null ? (
              // The empty slot. A faint hourglass says that more is to come. It takes no press.
              <View key="empty" style={[styles.later, styles.laterEmpty]} accessibilityRole="image" accessibilityLabel="More coming later">
                <View style={styles.laterWait}><Icon name="hourglass" size={20} tone="soft" /></View>
              </View>
            ) : (
              <Pressable
                key={item.id} accessibilityRole="button" accessibilityLabel={`${item.label}. Opens a list of projects`}
                onPress={() => onHub(item.id)}
                style={({ pressed: down }) => [styles.later, down && styles.laterOn]}
              >
                <Icon name={item.icon} size={20} tone="soft" />
                <Text style={styles.laterText} numberOfLines={1}>{item.label}</Text>
              </Pressable>
            )))}
          </View>
        ))}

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

        {/* Next to the test funds: with some in the wallet, this is where to use them. It does not wait for
            the balances, so that nothing below it moves. */}
        {DEMO_SITE_URL !== null ? (
          <Card>
            <Heading>Try it on a site</Heading>
            <Hint>
              A demo site for this wallet. Connect it there, then swap test XLM and JTEST. Each request opens here first, and nothing is signed before you confirm.
            </Hint>
            <Button label="Open the demo site" onPress={() => void Linking.openURL(demoSiteLink(DEMO_SITE_URL as string))} />
          </Card>
        ) : null}

        <ActivityCard
          state={recent} hiddenAs={hidden ? HIDDEN_AMOUNT : null} onRead={() => void activity?.read()}
          isTiny={(item) => isTiny(item.token, item.units, rates)}
          hideTiny={hideTinyActivity} onHideTiny={(next) => prefs.set({ hideTinyActivity: next })}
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
                  <View key={step.todo} style={[styles.step, deep && styles.stepDeep]} accessibilityLabel={`Done: ${step.label}`}>
                    <View style={[styles.tile, deep && styles.tileDeep]}>{deep ? <CoinIcon name="check" size={38} face="paper" /> : <Icon name="check" size={20} tone="link" />}</View>
                    <View style={styles.stepBody}>
                      <Text style={styles.stepTitle}>{step.label}</Text>
                      <Text style={styles.stepNote}>Done</Text>
                    </View>
                  </View>
                ) : (
                  <Pressable
                    key={step.todo} accessibilityRole="button" accessibilityLabel={step.todo} onPress={onSettings}
                    // In the 3D look a step is a raised tile with its sign on a coin. Flat, it is a line of the list.
                    style={({ pressed }) => (deep
                      ? [styles.step, styles.stepDeep, raised.plain, pressed && raised.plainDown]
                      : [styles.step, pressed && styles.stepDown])}
                  >
                    <View style={[styles.tile, deep && styles.tileDeep]}>{deep ? <CoinIcon name={step.icon} size={38} face="plain" /> : <Icon name={step.icon} size={20} tone="soft" />}</View>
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

        <Text style={styles.lastSignIn}>
          {lastSignIn === null
            ? 'Last signed in on this browser: this is the first time.'
            : `Last signed in on this browser: ${lastSignIn}.`}
        </Text>
      </Screen>

      <WalletSheet
        open={open} onOpenChange={setOpen}
        // Moving the panel is done from inside it, so it stays as it is, open, on its new edge, whether that edge lies over the page or beside it.
        edge={edge} onEdge={(next) => { setOver(open); prefs.set({ edge: next, panelOpen: open }); }}
        density={density} onDensity={(next) => prefs.set({ density: next })}
        theme={theme} onTheme={(next) => prefs.set({ theme: next })}
        look={look} onLook={(next) => prefs.set({ look: next })}
        address={truncateMiddle(wallet.address)} hidden={hidden}
        currency={currency} onCurrency={(next) => prefs.set({ currency: next })}
        wallet={wallet.address} picture={picture} onPicture={(next) => walletPictures.set(wallet.address, next)}
        name={name} onName={(next) => { walletNames.set(wallet.address, next); }}
        links={[
          // First: which wallet this is about decides what every other line shows.
          { label: 'Wallets', icon: 'wallet', onPress: onWallets },
          { label: 'Test funds', icon: 'drop', onPress: onFunds },
          { label: 'Contacts', icon: 'book', onPress: onContacts },
          // The wallet's keys and limits. "Settings" would say too little, and the panel's own display settings sit right below.
          { label: 'Security', icon: 'shield', onPress: onSettings },
          // A second key of a newer kind that signs beside the passkey. There only when the build names a verifier for it.
          ...(TESTNET.postQuantum ? [{ label: 'Post-quantum', icon: 'atom' as const, onPress: onPostQuantum }] : []),
          // Where the wallet reads the network from, for a person who runs or chose a service of their own.
          { label: 'Network', icon: 'server', onPress: networkScreen.open },
          { label: 'About', icon: 'info', onPress: onAbout },
          { label: 'Terms', icon: 'document', onPress: onTerms },
          { label: 'Privacy Policy', icon: 'lock', onPress: onPrivacy },
          // Where questions and faults are reported, on another site. The line is there only when the build names such a place.
          ...(SUPPORT_URL !== null ? [{ label: 'Support', icon: 'help' as const, onPress: () => void Linking.openURL(SUPPORT_URL as string) }] : []),
        ]}
        onExplorer={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))}
        // Last, and apart from the rest: it is the one line that closes the wallet.
        ending={[{ label: 'Sign out', icon: 'sign-out', onPress: () => void session.signOut(), disabled: state.busy !== null }]}
      />
    </View>
  );
}

/**
 * One of the wallet's main actions. Flat: a line sign beside a word. In the 3D look: a raised tile with
 * the sign on a white coin over the word. `spoken` is the longer label a screen reader says.
 */
function ActionTile({ icon, label, spoken, onPress, primary = false, disabled = false }: {
  icon: IconName; label: string; spoken?: string; onPress: () => void; primary?: boolean; disabled?: boolean;
}) {
  const moving = useTurn();
  const deep = usePrefs().look === '3d';
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={spoken ?? label} accessibilityState={{ disabled }} disabled={disabled}
      onPress={() => { moving.turn(); onPress(); }}
      // The main action is the one filled button of the screen. The others are an outline.
      style={({ pressed }) => (deep
        ? [styles.action, styles.actionDeep, primary ? raised.main : raised.plain, primary && styles.actionMainDeep, pressed && (primary ? raised.mainDown : raised.plainDown), disabled && styles.actionOff]
        : [styles.action, primary && styles.actionMain, pressed && (primary ? styles.actionMainDown : styles.actionDown), disabled && styles.actionOff])}
    >
      <Animated.View style={moving.style}>
        {deep ? <CoinIcon name={icon} size={36} face="paper" /> : <Icon name={icon} size={18} tone={primary ? 'white' : 'text'} />}
      </Animated.View>
      <Text style={[styles.actionText, deep && styles.actionTextDeep, primary && styles.actionMainText]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // The title with the two icon buttons at its end. They sit on the title's line, a little out to the edge.
  // The full address breaks where the line ends. It is small and quiet: it is there to be checked and copied, not read.
  // The copy button stands after it. Its press area is larger than the two lines of text, so it reaches out of the line a little.
  ownerLine: { flexDirection: 'row', alignItems: 'center', marginTop: space.s },
  // Without a least width of zero the address, one long word, would keep its full width and push the button off the page.
  owner: { flex: 1, minWidth: 0, fontFamily: fonts.mono, color: colors.soft, fontSize: sizes.small, lineHeight: 18 },
  ownerCopy: { marginVertical: -6, marginRight: -space.m },
  ownerPicture: { marginRight: space.s },
  // Tall enough for a finger, without making the line taller than the address beside it.
  ownerSwitch: { flexDirection: 'row', alignItems: 'center', minHeight: 44, minWidth: 44, marginVertical: -4 },
  ownerSwitchDown: { opacity: 0.6 },
  ownerMore: { marginLeft: 2, transform: [{ rotate: '90deg' }] },
  // The last line of the page, right above the disclaimer and in its quiet tone.
  lastSignIn: { fontFamily: fonts.text, color: colors.dim, fontSize: sizes.small, lineHeight: 17, marginTop: space.xl },
  ownerNote: { fontFamily: fonts.text, color: colors.soft, fontSize: sizes.small, lineHeight: 18, marginTop: 2 },
  ownerName: { fontFamily: fonts.text, color: colors.text, fontWeight: weights.strong },
  // The label of the large figure, with the two icon buttons at the end of its line.
  head: { flexDirection: 'row', alignItems: 'center', marginTop: space.l, marginRight: -space.m },
  // A small label in capitals, set wide: the page's own way to name a part.
  label: { flex: 1, fontFamily: fonts.text, color: colors.faint, fontSize: sizes.small, fontWeight: weights.strong, letterSpacing: 0.8 },
  // The figure the screen is about. The whole units are the strongest thing on the page, the part after the point and the unit step back.
  // One figure alone needs no figures of equal width: it takes the face's own, which are the better drawn.
  heroBox: { height: sizes.hero + 4, justifyContent: 'center' },
  heroWait: { height: 40, width: '55%', borderRadius: radius.m, backgroundColor: colors.line },
  balanceWait: { height: 18, width: 88, borderRadius: radius.s, backgroundColor: colors.line },
  tinyRoom: { height: TINY_LINE },
  hero: { fontFamily: fonts.display, color: colors.text, fontWeight: weights.strong, letterSpacing: -1.5 },
  heroPart: { color: colors.dim },
  heroUnit: { fontFamily: fonts.text, color: colors.dim, fontSize: sizes.input, fontWeight: weights.strong, letterSpacing: 0 },
  heroNone: { fontFamily: fonts.display, color: colors.faint, fontSize: sizes.second, lineHeight: 34, fontWeight: weights.medium },
  // The title line of the balance list, with the way to the token list at its end.
  listHead: { flexDirection: 'row', alignItems: 'center', marginTop: space.xl },
  listLink: { marginRight: -space.xl },

  // A balance line. The coins share one column, so the amounts start at the same place. The space
  // above a coin is the space the amount beside it keeps above itself.
  balance: { flexDirection: 'row', alignItems: 'center', height: BALANCE_LINE },
  // The list of more than three tokens: as high as three lines, whatever it holds.
  balances: { height: BALANCE_LINE * LINES_IN_VIEW, flexGrow: 0 },
  balancesInside: { paddingRight: space.s },
  balanceMore: { borderTopWidth: 1, borderTopColor: colors.line, alignItems: 'center' },
  // Every line has a thin line above it, the first one too: it closes the list's title line.
  balanceNext: { borderTopWidth: 1, borderTopColor: colors.line },
  coin: { width: 32, alignItems: 'center', marginRight: space.m },
  symbol: { fontFamily: fonts.text, color: colors.text, fontSize: sizes.body, fontWeight: weights.strong },
  origin: { fontFamily: fonts.mono, color: colors.soft, fontSize: 11, lineHeight: 14 },
  kind: { fontFamily: fonts.text },
  // The link takes the whole height of its line, so that a finger has room.
  tokenLink: { alignSelf: 'stretch', justifyContent: 'center', minWidth: 44, flexShrink: 1 },
  tokenLinkDown: { opacity: 0.6 },
  symbolLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  unreadValue: { fontFamily: fonts.text, color: colors.faint, fontSize: sizes.hint },
  tokensLine: { alignItems: 'flex-start', marginTop: space.xs },
  balanceSide: { flex: 1, alignItems: 'flex-end', marginLeft: space.m },
  balanceValue: { fontFamily: fonts.display, color: colors.text, fontSize: sizes.unit, lineHeight: 26, fontWeight: weights.strong, ...figures },
  worth: { fontFamily: fonts.text, color: colors.faint, fontSize: sizes.small, lineHeight: 18, ...figures, textAlign: 'right' },
  // The DeFi Hub's tiles: two rows of small tiles. The empty slot has a broken outline, the others a whole one.
  laterHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.l },
  laterTitle: { fontFamily: fonts.text, color: colors.soft, fontSize: sizes.small, fontWeight: weights.strong, letterSpacing: 0.8 },
  laterRow: { flexDirection: 'row', marginTop: space.s, marginRight: -space.s },
  later: {
    flexGrow: 1, flexBasis: 0, minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingVertical: space.s, marginRight: space.s,
    borderRadius: radius.l, borderWidth: 1, borderColor: colors.line,
  },
  laterOn: { backgroundColor: colors.raised },
  // The empty slot: the same outline, fainter.
  laterEmpty: { borderStyle: 'dashed' },
  laterWait: { opacity: 0.4 },
  laterText: { fontFamily: fonts.text, color: colors.soft, fontSize: sizes.small, fontWeight: weights.strong, marginTop: 2 },

  // The main actions, side by side and equally wide.
  actions: { flexDirection: 'row', marginTop: space.l, marginRight: -space.s },
  action: { flexGrow: 1, flexBasis: 0, flexDirection: 'row', minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xs, marginRight: space.s, borderRadius: radius.m, borderWidth: 1, borderColor: colors.edge },
  actionMain: { backgroundColor: colors.action, borderColor: colors.action },
  actionDown: { backgroundColor: colors.raised },
  actionMainDown: { opacity: 0.85 },
  // The 3D look: a taller tile with no outline, the coin over the word, and room under it for its edge.
  actionDeep: { flexDirection: 'column', minHeight: 72, paddingVertical: space.m, marginBottom: LIFT, borderRadius: radius.xl, borderWidth: 0, backgroundColor: colors.button },
  actionMainDeep: { backgroundColor: colors.action },
  actionTextDeep: { marginLeft: 0, marginTop: space.xs },
  actionOff: { opacity: 0.5 },
  actionText: { color: colors.text, fontFamily: fonts.text, fontSize: sizes.label, fontWeight: weights.strong, marginLeft: 6 },
  actionMainText: { color: colors.white },

  // How far along: one short bar for each step, filled for those that are done.
  meter: { flexDirection: 'row', alignItems: 'center', marginTop: space.m, marginBottom: space.m },
  part: { width: 28, height: 6, borderRadius: 3, marginRight: 6, backgroundColor: colors.line },
  partDone: { backgroundColor: colors.action },
  count: { color: colors.faint, fontFamily: fonts.text, fontSize: sizes.hint, fontWeight: weights.strong, marginLeft: space.xs },

  // One step: a line with its sign, what it is and why, and an arrow where there is something to do.
  step: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingVertical: space.s, borderTopWidth: 1, borderTopColor: colors.line },
  stepDown: { backgroundColor: colors.raised },
  stepDeep: { marginTop: space.s, paddingHorizontal: space.m, marginBottom: LIFT, borderTopWidth: 0, borderRadius: radius.l, backgroundColor: colors.raised },
  tileDeep: { width: 38, height: 38 },
  tile: { width: 32, alignItems: 'center', justifyContent: 'center', marginRight: space.m },
  stepBody: { flex: 1, marginRight: space.s },
  stepTitle: { color: colors.text, fontFamily: fonts.text, fontSize: sizes.body, fontWeight: weights.strong, lineHeight: 21 },
  stepNote: { color: colors.faint, fontFamily: fonts.text, fontSize: sizes.small, lineHeight: 17 },
});
