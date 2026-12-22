// What belongs to the wallet but is not an everyday action, as one surface that slides in from an edge
// of the screen, as a keyboard does: whose wallet this is, what it holds, its security, its display
// settings and, last, signing out. Send, Receive and Paste are on the first screen itself.
// It is given everything it shows: it reads nothing, signs nothing and keeps nothing itself.
// One layout for all four edges: only the direction changes.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { WALLET_NAME_MAX, typeWalletName } from '@jayx/core';
import { ALWAYS_SCROLLBAR } from './pageHead';
import { WIDE_WINDOW } from './prefs';
import type { Density, DockEdge, ThemeChoice } from './prefs';
import { TARGET, colors, figures, fonts, motion, radius, safe, sizes, space, weights } from './theme';
import { Icon, useTurn } from './icons';
import type { IconName } from './icons';
import { TokenIcon } from './TokenIcon';
import type { TokenArtName } from './tokenArt';
import { useReducedMotion } from './useReducedMotion';
import { Button, Choice, Field, Hint } from './ui';

/**
 * One token as the sheet shows it. `limitLeft` is what is left of its spending limit, if it has one.
 * `worth` is what the amount is worth, when there is a price for it.
 */
export type SheetToken = { symbol: string; art: TokenArtName; amount: string; limitLeft: string | null; worth?: string | null };
/** One line of the panel's list: a sign and what it opens or does. */
export type SheetLink = { label: string; icon: IconName; onPress: () => void; disabled?: boolean };

/** The closed sheet at the bottom or top: how much of that edge it covers. Screens keep clear of it. */
export const SHEET_BAR = 64;
/** The closed sheet at the left or right. */
export const SHEET_RAIL = 48;

/** What stands in for an amount that is hidden. */
export const HIDDEN_AMOUNT = '\u2022\u2022\u2022\u2022';
const HIDDEN = HIDDEN_AMOUNT;

const upright = (edge: DockEdge): boolean => edge === 'bottom' || edge === 'top';
/** How wide the open part is at the left or right of a window this wide. */
const panelWidthFor = (windowWidth: number): number => Math.max(240, Math.min(360, windowWidth - SHEET_RAIL - space.xl));

/** True when the open sheet lies over the page. On a wide window a side dock stands beside the page instead. */
export const sheetCovers = (edge: DockEdge, windowWidth: number): boolean => upright(edge) || windowWidth < WIDE_WINDOW;

/**
 * How much of its edge the sheet takes from the page: the closed bar or rail, and the whole panel
 * where it stands open beside the page.
 */
export function sheetRoom(edge: DockEdge, open: boolean, windowWidth: number): number {
  if (upright(edge)) return SHEET_BAR;
  return open && !sheetCovers(edge, windowWidth) ? SHEET_RAIL + panelWidthFor(windowWidth) : SHEET_RAIL;
}
// "System" follows the device's own dark or light setting.
const THEMES: { value: ThemeChoice; label: string; icon: IconName }[] = [
  { value: 'system', label: 'System', icon: 'monitor' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'light', label: 'Light', icon: 'sun' },
];
const EDGES: { value: DockEdge; label: string; icon: IconName }[] = [
  { value: 'bottom', label: 'Bottom', icon: 'arrow-down' }, { value: 'top', label: 'Top', icon: 'arrow-up' },
  { value: 'left', label: 'Left', icon: 'arrow-left' }, { value: 'right', label: 'Right', icon: 'arrow-right' },
];
const DENSITIES: { value: Density; label: string; note: string; icon: IconName }[] = [
  { value: 'condensed', label: 'Condensed', note: 'Balances and the list', icon: 'shrink' },
  { value: 'full', label: 'Full', note: 'With limits, details and signs', icon: 'expand' },
];
const LANGUAGES: { value: 'en'; label: string; note: string; icon: IconName }[] = [
  { value: 'en', label: 'EN', note: 'English', icon: 'globe' },
];

export function WalletSheet(props: {
  open: boolean; onOpenChange: (open: boolean) => void;
  edge: DockEdge; onEdge: (edge: DockEdge) => void;
  density: Density; onDensity: (density: Density) => void;
  theme: ThemeChoice; onTheme: (theme: ThemeChoice) => void;
  /** The wallet's address in its short form. */
  address: string;
  /** The name the person gave this wallet on this browser, if any. */
  name: string | null;
  /** Called with the new name, or with `null` to remove it. */
  onName: (name: string | null) => void;
  /** Amounts are shown as dots. */
  hidden: boolean;
  /** The first token is the one the closed sheet shows. `null` while the balances are being read. */
  tokens: SheetToken[] | null;
  /** When the balances were read, as text. */
  updated: string | null;
  /** What everything with a price is worth together. Null or left out: no prices, nothing is shown. */
  total?: string | null;
  links: SheetLink[];
  onExplorer: (() => void) | null;
  /** Shown after everything else, under a line of their own. Signing out belongs here. */
  ending: SheetLink[];
}) {
  const { open, edge, density, hidden, tokens } = props;
  const vertical = upright(edge);
  const full = density === 'full';
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [measured, setMeasured] = useState(0);
  const [tuning, setTuning] = useState(false);
  // The name being typed, while the naming part is open. Null: it is closed.
  const [draft, setDraft] = useState<string | null>(null);
  const saveName = () => {
    if (draft === null) return;
    props.onName(draft === '' ? null : draft);
    setDraft(null);
  };
  const still = useReducedMotion();

  // The open part's size along the dock's direction. Sideways it is chosen, upright it is as tall as
  // its content up to four fifths of the screen.
  const panelWidth = panelWidthFor(box.width);
  const panelHeight = Math.max(200, Math.round(box.height * 0.8) - SHEET_BAR);
  const size = vertical ? measured : panelWidth;

  // 0 is closed, 1 is open. The open part grows from the edge, so the bar rides on it as on a keyboard.
  const openness = useRef(new Animated.Value(open ? 1 : 0)).current;
  useEffect(() => {
    const move = Animated.timing(openness, {
      toValue: open ? 1 : 0, duration: still ? 0 : motion.sheet, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    });
    move.start();
    return () => move.stop();
  }, [open, still, openness]);
  const extent = openness.interpolate({ inputRange: [0, 1], outputRange: [0, size] });

  // While closed, nothing inside can be reached by the keyboard or read out.
  const body = useRef<any>(null);
  useEffect(() => {
    const node = body.current;
    if (!node || typeof node.setAttribute !== 'function') return;
    if (open) node.removeAttribute('inert'); else node.setAttribute('inert', '');
  }, [open]);

  const toggle = () => props.onOpenChange(!open);
  const first = tokens && tokens.length > 0 ? tokens[0] : null;
  const toggleLabel = open ? 'Close the wallet panel' : 'Open the wallet panel';

  const handle = vertical ? (
    <Pressable
      accessibilityRole="button" accessibilityLabel={toggleLabel} aria-expanded={open} onPress={toggle}
      style={[styles.bar, edge === 'top' && styles.barTop]}
    >
      <View style={[styles.grip, edge === 'top' ? styles.gripBelow : styles.gripAbove]} />
      <View style={styles.barSide}><Owner name={props.name} address={props.address} hidden={hidden} /></View>
      {/* Closed, the bar says how much there is. Open, the list right under it does. */}
      {first && !open ? (
        <Text style={styles.barAmount} numberOfLines={1} accessibilityLabel={hidden ? 'Balance hidden' : `${first.amount} ${first.symbol}`}>
          {hidden ? HIDDEN : first.amount}<Text style={styles.barUnit}> {first.symbol}</Text>
        </Text>
      ) : null}
    </Pressable>
  ) : (
    <Pressable accessibilityRole="button" accessibilityLabel={toggleLabel} aria-expanded={open} onPress={toggle} style={styles.rail}>
      {/* Equal room above and below keeps the grip in the middle of the rail. */}
      <View style={styles.railIcon} />
      <View style={styles.gripUpright} />
      <View style={styles.railIcon} />
    </Pressable>
  );

  const content = (
    <View style={[styles.content, edge === 'top' && styles.contentTop, !vertical && styles.contentSide]}>
      {/* Sideways the handle is too narrow for words, so the open part says whose wallet this is. */}
      {vertical ? null : (
        <View style={styles.owner}><Owner name={props.name} address={props.address} hidden={hidden} /></View>
      )}
      {tokens === null ? <Hint>Reading the balances.</Hint> : tokens.map((token) => (
        <View key={token.symbol} style={styles.token}>
          <View style={styles.tokenName}>
            <TokenIcon art={token.art} size={24} />
            <Text style={[styles.tokenSymbol, styles.tokenSymbolBeside]}>{token.symbol}</Text>
          </View>
          <View style={styles.tokenSide}>
            <Text style={styles.tokenAmount} accessibilityLabel={hidden ? 'Hidden' : token.amount}>{hidden ? HIDDEN : token.amount}</Text>
            {full && !hidden && token.worth ? <Text style={styles.tokenNote} accessibilityLabel={`About ${token.worth}`}>≈ {token.worth}</Text> : null}
            {full && token.limitLeft !== null ? (
              <Text style={styles.tokenNote}>{hidden ? 'A spending limit is set' : `${token.limitLeft} left of the spending limit`}</Text>
            ) : null}
          </View>
        </View>
      ))}
      {tokens !== null && props.total ? (
        <View style={styles.token}>
          <Text style={[styles.tokenSymbol, styles.tokenTotal]}>Worth in all</Text>
          <View style={styles.tokenSide}>
            <Text style={styles.tokenAmount} accessibilityLabel={hidden ? 'Hidden' : `About ${props.total}`}>{hidden ? HIDDEN : `≈ ${props.total}`}</Text>
          </View>
        </View>
      ) : null}
      {full && props.updated ? <Hint>Read from the test network at {props.updated}.</Hint> : null}

      <View style={styles.links}>
        {props.links.map((link) => <SheetRow key={link.label} icon={link.icon} label={link.label} disabled={link.disabled} onPress={link.onPress} />)}
        {props.onExplorer ? <SheetRow icon="external" label="View on the explorer" onPress={props.onExplorer} /> : null}
      </View>

      <View style={styles.tune}>
        <SheetRow
          icon="pencil" expanded={draft !== null} onPress={() => setDraft(draft === null ? props.name ?? '' : null)}
          label={props.name === null ? 'Name this wallet' : 'Rename this wallet'}
        />
        {draft !== null ? (
          <>
            {/* The field keeps only what a name can have, so what it holds is empty or a valid name. */}
            <Field label="Wallet name" value={draft} onChangeText={(next) => setDraft(typeWalletName(next))} placeholder="Savings" exact autoFocus />
            <Hint>Up to {WALLET_NAME_MAX} letters and digits. The name is kept on this browser only. It is a label for you and is not part of the wallet.</Hint>
            <Button
              label={draft === '' && props.name !== null ? 'Remove the name' : 'Save the name'} kind="primary"
              disabled={draft === (props.name ?? '')} onPress={saveName}
            />
          </>
        ) : null}
      </View>

      <View style={styles.tune}>
        <SheetRow icon="sliders" label={tuning ? 'Hide the display settings' : 'Display settings'} expanded={tuning} onPress={() => setTuning(!tuning)} />
        {tuning ? (
          <>
            {/* The signs beside the choices belong to the full panel. Condensed shows the words alone. */}
            <Choice label="Colours" value={props.theme} onChange={props.onTheme} options={THEMES} signs={full} />
            <Choice label="Dock to" value={edge} onChange={props.onEdge} options={EDGES} signs={full} />
            <Choice label="Show" value={density} onChange={props.onDensity} options={DENSITIES} signs={full} />
            {/* One language for now. The choice is here so that it has its place when a second one comes. */}
            <Choice label="Language" value={'en' as const} onChange={() => {}} options={LANGUAGES} signs={full} />
          </>
        ) : null}
      </View>

      {/* Set well apart from the lines above it, so that a press meant for one of them does not sign out. */}
      {props.ending.length > 0 ? (
        <View style={styles.ending}>
          {props.ending.map((link) => <SheetRow key={link.label} icon={link.icon} label={link.label} disabled={link.disabled} onPress={link.onPress} />)}
        </View>
      ) : null}
    </View>
  );

  const panel = (
    <Animated.View
      ref={(node: any) => { body.current = node; }} aria-hidden={!open}
      style={vertical
        ? [styles.clip, edge === 'top' && styles.clipEnd, { height: extent }]
        : [styles.clip, styles.clipRow, edge === 'left' && styles.clipEnd, { width: extent }]}
    >
      <ScrollView
        // Its scrollbar always shows, so that it is plain the panel can be longer than the screen.
        ref={(node: any) => {
          const scroller = node && typeof node.getScrollableNode === 'function' ? node.getScrollableNode() : node;
          if (scroller && typeof scroller.setAttribute === 'function') scroller.setAttribute(ALWAYS_SCROLLBAR, '');
        }}
        showsVerticalScrollIndicator persistentScrollbar
        style={vertical ? [styles.scroll, { maxHeight: panelHeight }] : [styles.scroll, { width: panelWidth }]}
        onLayout={(event) => { if (vertical) setMeasured(Math.round(event.nativeEvent.layout.height)); }}
        keyboardShouldPersistTaps="handled"
      >
        {content}
      </ScrollView>
    </Animated.View>
  );

  // On a wide window a side dock is a side panel: the page beside it stays in use, so nothing covers it.
  const covers = sheetCovers(edge, box.width);

  return (
    <View
      style={styles.layer}
      onLayout={(event) => setBox({ width: Math.round(event.nativeEvent.layout.width), height: Math.round(event.nativeEvent.layout.height) })}
    >
      {covers ? (
        <Animated.View style={[styles.cover, { opacity: openness }, !open && styles.through]}>
          {/* Only while open: a closed panel leaves nothing to press or to read out here. */}
          {open ? <Pressable accessibilityRole="button" accessibilityLabel="Close the wallet panel" onPress={() => props.onOpenChange(false)} style={styles.fill} /> : null}
        </Animated.View>
      ) : null}
      <View style={[styles.dock, DOCK[edge], box.width === 0 && styles.unseen]}>
        <View style={[styles.sheet, vertical ? styles.sheetUpright : styles.sheetSideways]}>
          {edge === 'bottom' || edge === 'right' ? <>{handle}{panel}</> : <>{panel}{handle}</>}
        </View>
      </View>
    </View>
  );
}

/** Whose wallet this is: its name where it has one, and its address. With the balances hidden the address is hidden too: it leads to everything the wallet ever did. */
function Owner({ name, address, hidden }: { name: string | null; address: string; hidden: boolean }) {
  return (
    <>
      {name === null ? <Text style={styles.barLabel}>WALLET</Text> : <Text style={styles.barName} numberOfLines={1}>{name}</Text>}
      <Text style={styles.barAddress} numberOfLines={1} accessibilityLabel={hidden ? 'Address hidden' : address}>{hidden ? HIDDEN : address}</Text>
    </>
  );
}

/** One line of the panel's list: a sign, then the words. The whole line is the button. */
function SheetRow({ icon, label, onPress, disabled = false, expanded }: {
  icon: IconName; label: string; onPress: () => void; disabled?: boolean;
  /** For a line that opens something right under it: whether that is open now. */
  expanded?: boolean;
}) {
  const moving = useTurn();
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled }} aria-expanded={expanded} disabled={disabled}
      onPress={() => { moving.turn(); onPress(); }}
      style={({ pressed }) => [styles.row, pressed && styles.rowDown, disabled && styles.off]}
    >
      <Animated.View style={moving.style}><Icon name={icon} size={20} tone="link" /></Animated.View>
      <Text style={styles.rowText}>{label}</Text>
    </Pressable>
  );
}

const text = { fontFamily: fonts.text };
const corner = 18;

/** Where the sheet sits, which sides keep clear of a notch or home bar, and which side faces the page. */
const DOCK = StyleSheet.create({
  bottom: {
    left: 0, right: 0, bottom: 0, alignItems: 'center', borderTopWidth: 1, borderTopLeftRadius: corner, borderTopRightRadius: corner,
    paddingBottom: safe('bottom', 0), paddingLeft: safe('left', 0), paddingRight: safe('right', 0),
  },
  top: {
    left: 0, right: 0, top: 0, alignItems: 'center', borderBottomWidth: 1, borderBottomLeftRadius: corner, borderBottomRightRadius: corner,
    paddingTop: safe('top', 0), paddingLeft: safe('left', 0), paddingRight: safe('right', 0),
  },
  left: {
    top: 0, bottom: 0, left: 0, borderRightWidth: 1, borderTopRightRadius: corner, borderBottomRightRadius: corner,
    paddingLeft: safe('left', 0), paddingTop: safe('top', 0), paddingBottom: safe('bottom', 0),
  },
  right: {
    top: 0, bottom: 0, right: 0, borderLeftWidth: 1, borderTopLeftRadius: corner, borderBottomLeftRadius: corner,
    paddingRight: safe('right', 0), paddingTop: safe('top', 0), paddingBottom: safe('bottom', 0),
  },
});

const styles = StyleSheet.create({
  // Fills the screen and lets presses through to the page wherever the sheet is not.
  layer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, pointerEvents: 'box-none' },
  fill: { flex: 1 },
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.cover },
  through: { pointerEvents: 'none' },
  dock: { position: 'absolute', backgroundColor: colors.card, borderColor: colors.edge, overflow: 'hidden' },
  // Until the screen's size is known, so that the sheet never shows in a wrong place first.
  unseen: { opacity: 0 },
  sheet: { flexGrow: 1 },
  sheetUpright: { width: '100%', maxWidth: 560 },
  // As tall as the window and no taller, however long the content: the part inside scrolls.
  sheetSideways: { flexDirection: 'row', flexShrink: 1, flexBasis: 0, minHeight: 0 },

  bar: { minHeight: SHEET_BAR, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xl, paddingTop: space.m, paddingBottom: space.xs },
  barTop: { paddingTop: space.xs, paddingBottom: space.m },
  grip: { position: 'absolute', alignSelf: 'center', left: '50%', marginLeft: -20, width: 40, height: 4, borderRadius: 2, backgroundColor: colors.edge },
  gripAbove: { top: space.s },
  gripBelow: { bottom: space.s },
  barSide: { flexShrink: 1, marginRight: space.m },
  barLabel: { ...text, color: colors.faint, fontSize: sizes.tiny, fontWeight: weights.bold, letterSpacing: 1 },
  // A name is the person's own word, so it is shown as written and in the text colour.
  barName: { ...text, color: colors.text, fontSize: sizes.label, fontWeight: weights.bold },
  barAddress: { color: colors.soft, fontSize: sizes.hint, fontFamily: fonts.mono, marginTop: 2 },
  barAmount: { ...figures, color: colors.text, fontFamily: fonts.display, fontSize: sizes.unit, fontWeight: weights.bold },
  barUnit: { ...text, color: colors.faint, fontSize: sizes.hint, fontWeight: weights.strong },

  rail: { width: SHEET_RAIL, alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.l },
  railIcon: { width: 28, height: 28 },
  gripUpright: { width: 4, height: 40, borderRadius: 2, backgroundColor: colors.edge },

  // The open part. It keeps its own size while the opening around it grows, so nothing inside reflows.
  clip: { overflow: 'hidden' },
  clipRow: { flexDirection: 'row' },
  clipEnd: { justifyContent: 'flex-end' },
  scroll: { flexGrow: 0, flexShrink: 0 },
  content: { paddingHorizontal: space.xl, paddingTop: space.xs, paddingBottom: space.l },
  contentTop: { paddingTop: space.l, paddingBottom: space.xs },
  contentSide: { paddingTop: space.l },
  owner: { marginBottom: space.s },

  token: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', minHeight: 36, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.line },
  tokenName: { flexDirection: 'row', alignItems: 'center' },
  tokenSymbolBeside: { marginLeft: space.s },
  tokenSymbol: { ...text, color: colors.soft, fontSize: sizes.body, fontWeight: weights.strong, lineHeight: 24 },
  tokenSide: { alignItems: 'flex-end', flexShrink: 1, marginLeft: space.m },
  tokenAmount: { ...text, ...figures, color: colors.text, fontSize: sizes.heading, fontWeight: weights.strong, lineHeight: 24 },
  tokenTotal: { color: colors.faint },
  tokenNote: { ...text, color: colors.faint, fontSize: sizes.small, lineHeight: 17 },

  off: { opacity: 0.5 },

  // One under the other, each as wide as the panel. A line reaches a little past the text on both sides
  // so that its pressed ground has room around the sign.
  links: { marginTop: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: TARGET, paddingHorizontal: space.s, marginHorizontal: -space.s, borderRadius: radius.m },
  rowDown: { backgroundColor: colors.raised },
  rowText: { ...text, flexShrink: 1, color: colors.text, fontSize: sizes.body, fontWeight: weights.strong, marginLeft: space.m },
  tune: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: space.xs },
  ending: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: space.xxl, paddingTop: space.m },
});
