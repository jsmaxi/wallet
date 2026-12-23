// What belongs to the wallet but is not an everyday action, as one surface that slides in from an edge
// of the screen, as a keyboard does: whose wallet this is, its contacts and security, its name and
// picture, its display settings and, last, signing out. The balances, Send, Receive and Paste are on the first screen itself:
// the panel does not repeat them.
// It is given everything it shows: it reads nothing, signs nothing and keeps nothing itself.
// Its handle opens and closes it, by a press or by a pull.
// One layout for all four edges: only the direction changes.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { PanResponderGestureState, ViewStyle } from 'react-native';
import { WALLET_NAME_MAX, nextPictureVariation, typeWalletName } from '@jayx/core';
import { ALWAYS_SCROLLBAR } from './pageHead';
import { WIDE_WINDOW } from './prefs';
import type { Currency, Density, DockEdge, Look, ThemeChoice } from './prefs';
import { TARGET, colors, fonts, motion, radius, safe, sizes, space, weights } from './theme';
import { Icon, useTurn } from './icons';
import type { IconName } from './icons';
import { useReducedMotion } from './useReducedMotion';
import { Button, Choice, Field, Hint, TextButton } from './ui';
import { WalletPicture } from './walletPicture';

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

/** A pull shorter than this, in points, is a press and not a drag. */
const DRAG_STARTS_AT = 6;
/** Faster than this, in points per millisecond, a pull is a flick: its direction alone decides. */
const FLICK = 0.3;
/** A slower pull changes the panel once it has carried it this share of the way. */
const DRAG_CARRIES = 1 / 3;
/** A browser reports a press on the handle when a mouse lets go of it after a drag. For this long, that is not a press. */
const PRESS_AFTER_DRAG_MS = 150;

/** How far a pull went toward open, for a panel docked at this edge. Negative: toward closed. */
const toward = (edge: DockEdge, x: number, y: number): number =>
  edge === 'bottom' ? -y : edge === 'top' ? y : edge === 'left' ? x : -x;
/** How far it went along the edge instead, which a drag of the panel is not. */
const aside = (edge: DockEdge, x: number, y: number): number => Math.abs(upright(edge) ? x : y);
const share = (value: number): number => Math.max(0, Math.min(1, value));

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
// How buttons and their icons are drawn. Nothing else differs between the two.
const LOOKS: { value: Look; label: string; note: string; icon: IconName }[] = [
  { value: '2d', label: '2D', note: 'Flat', icon: 'flat' },
  { value: '3d', label: '3D', note: 'Raised', icon: 'raised' },
];
const EDGES: { value: DockEdge; label: string; icon: IconName }[] = [
  { value: 'bottom', label: 'Bottom', icon: 'arrow-down' }, { value: 'top', label: 'Top', icon: 'arrow-up' },
  { value: 'left', label: 'Left', icon: 'arrow-left' }, { value: 'right', label: 'Right', icon: 'arrow-right' },
];
const DENSITIES: { value: Density; label: string; note: string; icon: IconName }[] = [
  { value: 'condensed', label: 'Condensed', note: 'Words only', icon: 'shrink' },
  { value: 'full', label: 'Full', note: 'With signs beside the choices', icon: 'expand' },
];
// What the worth of the balances is counted in: money, not a token. The price feed counts in US dollars.
const CURRENCIES: { value: Currency; label: string; note: string; icon: IconName }[] = [
  { value: 'USD', label: 'USD', note: 'US dollar', icon: 'dollar' },
  { value: 'EUR', label: 'EUR', note: 'Euro', icon: 'euro' },
];
const LANGUAGES: { value: 'en'; label: string; note: string; icon: IconName }[] = [
  { value: 'en', label: 'EN', note: 'English', icon: 'globe' },
];

export function WalletSheet(props: {
  open: boolean; onOpenChange: (open: boolean) => void;
  edge: DockEdge; onEdge: (edge: DockEdge) => void;
  density: Density; onDensity: (density: Density) => void;
  theme: ThemeChoice; onTheme: (theme: ThemeChoice) => void;
  look: Look; onLook: (look: Look) => void;
  currency: Currency; onCurrency: (currency: Currency) => void;
  /** The wallet's whole address. Only its picture is drawn from it here. */
  wallet: string;
  /** Which variation of its picture the wallet has on this browser. */
  picture: number;
  onPicture: (variation: number) => void;
  /** The wallet's address in its short form. */
  address: string;
  /** The name the person gave this wallet on this browser, if any. */
  name: string | null;
  /** Called with the new name, or with `null` to remove it. */
  onName: (name: string | null) => void;
  /** The balances are hidden on the first screen. Here the address is shown as dots too. */
  hidden: boolean;
  links: SheetLink[];
  onExplorer: (() => void) | null;
  /** Shown after everything else, under a line of their own. Signing out belongs here. */
  ending: SheetLink[];
}) {
  const { open, edge, density, hidden } = props;
  const vertical = upright(edge);
  const full = density === 'full';
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [measured, setMeasured] = useState(0);
  const [tuning, setTuning] = useState(false);
  // The name being typed, while the part for the name and the picture is open. Null: it is closed.
  const [draft, setDraft] = useState<string | null>(null);
  // The picture being tried there. It becomes the wallet's picture only when it is saved.
  const [tried, setTried] = useState(props.picture);
  const unchanged = draft === (props.name ?? '') && tried === props.picture;
  const saveOwner = () => {
    if (draft === null) return;
    if (draft !== (props.name ?? '')) props.onName(draft === '' ? null : draft);
    if (tried !== props.picture) props.onPicture(tried);
    setDraft(null);
  };
  const whose = { name: props.name, address: props.address, hidden, wallet: props.wallet, picture: props.picture };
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

  // The handle can be pulled as well as pressed. The panel follows the finger, and letting go either
  // finishes the move or takes it back. The handlers are made once, so they read what is current from here.
  const live = useRef({ open, edge, size, still, change: props.onOpenChange });
  live.current = { open, edge, size, still, change: props.onOpenChange };
  const pulledFrom = useRef(0);
  const pulling = useRef(false);
  const drag = useRef((() => {
    const wanted = (gesture: PanResponderGestureState): boolean => {
      const along = Math.abs(toward(live.current.edge, gesture.dx, gesture.dy));
      return live.current.size > 0 && along > DRAG_STARTS_AT && along > aside(live.current.edge, gesture.dx, gesture.dy);
    };
    const letGo = (gesture: PanResponderGestureState, taken: boolean) => {
      const now = live.current;
      setTimeout(() => { pulling.current = false; }, PRESS_AFTER_DRAG_MS);
      const reached = share(pulledFrom.current + toward(now.edge, gesture.dx, gesture.dy) / now.size);
      const speed = toward(now.edge, gesture.vx, gesture.vy);
      let next = now.open;
      if (!taken) {
        if (Math.abs(speed) > FLICK) next = speed > 0;
        else next = now.open ? reached > 1 - DRAG_CARRIES : reached > DRAG_CARRIES;
      }
      // A change is carried on by the effect above, from wherever the pull left the panel.
      if (next !== now.open) { now.change(next); return; }
      Animated.timing(openness, {
        toValue: now.open ? 1 : 0, duration: now.still ? 0 : motion.quick, easing: Easing.out(Easing.cubic), useNativeDriver: false,
      }).start();
    };
    return PanResponder.create({
      // Only a pull across the edge is taken from the button under it. A press stays a press.
      onMoveShouldSetPanResponder: (_event, gesture) => wanted(gesture),
      onMoveShouldSetPanResponderCapture: (_event, gesture) => wanted(gesture),
      onPanResponderGrant: () => {
        pulling.current = true;
        pulledFrom.current = live.current.open ? 1 : 0;
        openness.stopAnimation((at) => { pulledFrom.current = at; });
      },
      onPanResponderMove: (_event, gesture) => {
        const now = live.current;
        if (now.size > 0) openness.setValue(share(pulledFrom.current + toward(now.edge, gesture.dx, gesture.dy) / now.size));
      },
      onPanResponderRelease: (_event, gesture) => letGo(gesture, false),
      onPanResponderTerminate: (_event, gesture) => letGo(gesture, true),
      onPanResponderTerminationRequest: () => false,
    });
  })()).current;

  // While closed, nothing inside can be reached by the keyboard or read out.
  const body = useRef<any>(null);
  useEffect(() => {
    const node = body.current;
    if (!node || typeof node.setAttribute !== 'function') return;
    if (open) node.removeAttribute('inert'); else node.setAttribute('inert', '');
  }, [open]);

  const toggle = () => { if (!pulling.current) props.onOpenChange(!open); };
  const toggleLabel = open ? 'Close the wallet panel' : 'Open the wallet panel';

  const handle = vertical ? (
    <View style={styles.puller} {...drag.panHandlers}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={toggleLabel} aria-expanded={open} onPress={toggle}
        style={[styles.bar, edge === 'top' && styles.barTop]}
      >
        <View style={[styles.grip, edge === 'top' ? styles.gripBelow : styles.gripAbove]} />
        <View style={styles.barSide}><Owner {...whose} /></View>
      </Pressable>
    </View>
  ) : (
    <View style={styles.puller} {...drag.panHandlers}>
      <Pressable accessibilityRole="button" accessibilityLabel={toggleLabel} aria-expanded={open} onPress={toggle} style={styles.rail}>
        {/* Equal room above and below keeps the grip in the middle of the rail. */}
        <View style={styles.railIcon} />
        <View style={styles.gripUpright} />
        <View style={styles.railIcon} />
      </Pressable>
    </View>
  );

  const content = (
    <View style={[styles.content, edge === 'top' && styles.contentTop, !vertical && styles.contentSide]}>
      {/* Sideways the handle is too narrow for words, so the open part says whose wallet this is. */}
      {vertical ? null : (
        <View style={styles.owner}><Owner {...whose} /></View>
      )}
      <View style={styles.links}>
        {props.links.map((link) => <SheetRow key={link.label} icon={link.icon} label={link.label} disabled={link.disabled} onPress={link.onPress} />)}
        {props.onExplorer ? <SheetRow icon="external" label="View on the explorer" onPress={props.onExplorer} /> : null}
      </View>

      <View style={styles.tune}>
        {/* The wallet's own labels on this browser: a name and a picture. Neither is part of the wallet. */}
        <SheetRow
          icon="pencil" expanded={draft !== null} label="Name and picture"
          onPress={() => { setTried(props.picture); setDraft(draft === null ? props.name ?? '' : null); }}
        />
        {draft !== null ? (
          <>
            <View style={styles.pictureLine}>
              <WalletPicture address={props.wallet} variation={tried} size={72} />
              <View style={styles.pictureSide}>
                {/* Another one by chance, as often as wanted. Nothing is kept until it is saved. */}
                <TextButton label="Another picture" icon="dice" onPress={() => setTried(nextPictureVariation(tried, Math.random()))} />
                {tried !== 0 ? <TextButton label="The first picture" onPress={() => setTried(0)} /> : null}
              </View>
            </View>
            {/* The field keeps only what a name can have, so what it holds is empty or a valid name. */}
            <Field label="Wallet name" value={draft} onChangeText={(next) => setDraft(typeWalletName(next))} placeholder="Savings" exact />
            <Hint>Up to {WALLET_NAME_MAX} letters and digits. The name and the picture are kept on this browser only. They are labels for you and are not part of the wallet.</Hint>
            <Hint>The picture helps you tell your own wallets apart. It does not prove an address: for that, compare the whole address.</Hint>
            <Button label="Save the name and picture" kind="primary" disabled={unchanged} onPress={saveOwner} />
          </>
        ) : null}
      </View>

      <View style={styles.tune}>
        <SheetRow icon="sliders" label={tuning ? 'Hide the display settings' : 'Display settings'} expanded={tuning} onPress={() => setTuning(!tuning)} />
        {tuning ? (
          <>
            {/* The signs beside the choices belong to the full panel. Condensed shows the words alone. */}
            <Choice label="Colours" value={props.theme} onChange={props.onTheme} options={THEMES} signs={full} />
            <Choice label="Buttons and icons" value={props.look} onChange={props.onLook} options={LOOKS} signs={full} />
            <Choice label="Dock to" value={edge} onChange={props.onEdge} options={EDGES} signs={full} />
            <Choice label="Show" value={density} onChange={props.onDensity} options={DENSITIES} signs={full} />
            {/* What the worth of the balances and the price of a token are counted in on the first screen. */}
            <Choice label="Currency" value={props.currency} onChange={props.onCurrency} options={CURRENCIES} signs={full} />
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
function Owner({ name, address, hidden, wallet, picture }: { name: string | null; address: string; hidden: boolean; wallet: string; picture: number }) {
  return (
    <View style={styles.whose}>
      {/* The picture stays when the address is hidden: it tells the person which wallet this is, and no one else. */}
      <WalletPicture address={wallet} variation={picture} size={36} />
      <View style={styles.whoseWords}>
        {name === null ? <Text style={styles.barLabel}>WALLET</Text> : <Text style={styles.barName} numberOfLines={1}>{name}</Text>}
        <Text style={styles.barAddress} numberOfLines={1} accessibilityLabel={hidden ? 'Address hidden' : address}>{hidden ? HIDDEN : address}</Text>
      </View>
    </View>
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

// In a browser the layer is pinned to what is visible, not to the page's box. A phone's browser slides
// its address bar away while the page is scrolled and measures the page again only afterwards. Until
// then the page's box is shorter than the screen, and a sheet pinned to the box would hang above the
// bottom edge by the height of that bar. A native build has no such bar and keeps the plain form.
const PINNED = (Platform.OS === 'web' ? { position: 'fixed' } : {}) as ViewStyle;
// A pull on the handle belongs to the panel. Without this a phone's browser would also scroll or
// reload the page with it, and a mouse would select the words on the bar.
const PULLED = (Platform.OS === 'web' ? { touchAction: 'none', userSelect: 'none' } : {}) as ViewStyle;

const styles = StyleSheet.create({
  // Fills the screen and lets presses through to the page wherever the sheet is not.
  layer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, pointerEvents: 'box-none', ...PINNED },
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

  // Around the handle: it takes the pulls, the button inside it takes the presses.
  puller: { ...PULLED },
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

  rail: { flexGrow: 1, width: SHEET_RAIL, alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.l },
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
  // Whose wallet: its picture, then its name over its address.
  whose: { flexDirection: 'row', alignItems: 'center' },
  whoseWords: { flexShrink: 1, marginLeft: space.m },
  // The picture being tried, with what can be done to it beside it.
  pictureLine: { flexDirection: 'row', alignItems: 'center', marginTop: space.s },
  pictureSide: { flex: 1, marginLeft: space.l },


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
