// Shared building blocks for the screens. Their look comes from theme.ts and the brand drawings.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ViewStyle } from 'react-native';
import type { ExplainedError, Risk } from '@jayx/core';
import { useScheme } from './appearance';
import { Icon, IconButton } from './icons';
import type { IconName } from './icons';
import { LOGO_HORIZONTAL, LOGO_HORIZONTAL_ON_LIGHT, LOGO_STACKED, LOGO_STACKED_ON_LIGHT, drawingUri } from './brand';
import { useFieldLine } from './fieldLine';
import { NETWORK_OWN } from './network';
import { networkScreen } from './networkScreen';
import { ENTERS } from './pageHead';
import { useLook } from './prefs';
import { LIFT, TARGET, colors, figures, fonts, motion, radius, raised, safe, sizes, space, tones, weights } from './theme';
import { useReducedMotion } from './useReducedMotion';

/** Said in full on every screen. The long form is on the About screen. */
export const SHORT_DISCLAIMER = 'Test build. Not audited, use at your own risk. Not associated with the Stellar Development Foundation (SDF).';

// The logo is never shown below 24 px high (docs/10-brand.md).
const LOGO_HEIGHT = 26;
const HERO_HEIGHT = 132;
// A drawing cannot take its colours from the scheme, so there is one for each.
const logoUri = { dark: drawingUri(LOGO_HORIZONTAL), light: drawingUri(LOGO_HORIZONTAL_ON_LIGHT) };
const heroUri = { dark: drawingUri(LOGO_STACKED), light: drawingUri(LOGO_STACKED_ON_LIGHT) };

type Edge = 'top' | 'right' | 'bottom' | 'left';
const EDGE_SPACE: Record<Edge, number> = { top: space.xl, right: space.xl, bottom: 48, left: space.xl };

/** Room above or below is added to the content's own, so that the last line can be scrolled clear of it. */
function roomInside(edge: Edge, size: number): ViewStyle | null {
  if (edge === 'top') return { paddingTop: safe('top', EDGE_SPACE.top + size) };
  if (edge === 'bottom') return { paddingBottom: safe('bottom', EDGE_SPACE.bottom + size) };
  return null;
}

/** Room at a side is taken from the whole page, so that the content stays centred in what is left. */
function roomBeside(edge: Edge, size: number): ViewStyle | null {
  if (edge === 'left') return { paddingLeft: size };
  if (edge === 'right') return { paddingRight: size };
  return null;
}

/** Less than this left to scroll counts as the end of the page. */
const END_SLACK = 24;
/** How much of the page's end fades out while there is more below. */
const FADE_HEIGHT = 56;
// From clear to the page's own ground. A browser draws it. A native build has no such drawing
// without a library and shows the bar's line alone.
const FADE = (Platform.OS === 'web'
  ? { backgroundImage: `linear-gradient(to bottom, transparent, ${colors.ink})`, transitionProperty: 'opacity', transitionDuration: '150ms' }
  : {}) as ViewStyle;

// The two networks, in plain words. The test network is the only one this build works on.
const NETWORKS = [
  {
    value: 'testnet', label: 'Testnet', note: NETWORK_OWN.any ? 'In use, with settings of your own' : 'In use', inUse: true, ask: 'What is the testnet?',
    answer: 'A practice copy of the Stellar network. Everything works as on the real one, but its tokens are free and worth nothing, and it can be wiped and started again. It is the place to try things without risk.',
  },
  {
    value: 'mainnet', label: 'Mainnet', note: 'Coming later', inUse: false, ask: 'What is the mainnet?',
    answer: 'The real Stellar network. Tokens there have real value, and a payment that was sent cannot be taken back. This wallet does not work there yet.',
  },
] as const;
type NetworkName = typeof NETWORKS[number]['value'];
// The marker on every screen says so when the network is not read as built in.
const MARKER = NETWORK_OWN.passphrase ? 'CUSTOM NETWORK' : NETWORK_OWN.any ? 'TESTNET · CUSTOM' : 'TESTNET';
const MARKER_SPOKEN = NETWORK_OWN.passphrase ? 'A network set by you' : NETWORK_OWN.any ? 'Test network, read through addresses set by you' : 'Test network';

/**
 * For a part of the page that opens downward and closes again with movement. It is on the page from
 * the press that opens it until it has closed, and grows to its own height, which it measures itself.
 * With less movement asked for on the device, it opens and closes at once.
 */
function useUnfold(open: boolean) {
  const still = useReducedMotion();
  const [onPage, setOnPage] = useState(open);
  const [height, setHeight] = useState(0);
  const amount = useRef(new Animated.Value(open ? 1 : 0)).current;
  useEffect(() => {
    if (open) setOnPage(true);
    const move = Animated.timing(amount, {
      toValue: open ? 1 : 0, duration: still ? 0 : motion.sheet, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    });
    move.start(({ finished }) => { if (finished && !open) setOnPage(false); });
    return () => move.stop();
  }, [open, still, amount]);
  return {
    onPage,
    // The opening is cut to as much of the content's height as is open so far. The content keeps its own size.
    outer: [styles.unfold, { opacity: amount, height: amount.interpolate({ inputRange: [0, 1], outputRange: [0, height] }) }],
    onLayout: (event: LayoutChangeEvent) => setHeight(Math.ceil(event.nativeEvent.layout.height)),
  };
}

/** Marks a screen's content so that the page's own style sheet lets it fade in. Web only: elsewhere it does nothing. */
const enters = (node: any): void => {
  if (Platform.OS === 'web' && node && typeof node.setAttribute === 'function') node.setAttribute(ENTERS, '');
};

/**
 * The frame of every screen: the logo and the test network marker on top, the short disclaimer at the
 * end, and content kept clear of a notch, rounded corners and the home bar.
 * `hero` shows the large logo, for the first screen a visitor sees.
 */
export function Screen({ children, hero = false, clear, foot }: {
  children: ReactNode; hero?: boolean;
  /** Room to leave at one edge for something that sits over the screen there, such as the closed wallet panel. */
  clear?: { edge: Edge; size: number };
  /**
   * Stays in view at the bottom of the screen while the page scrolls: for the one control a long
   * page must not hide, such as the way back. With it, the page fades out toward the bar for as long
   * as there is more of it below.
   */
  foot?: ReactNode;
}) {
  const scheme = useScheme();
  // The network chooser under the marker. It opens and closes with movement, by the marker and by its cross.
  const [choosing, setChoosing] = useState(false);
  // The main network was pressed: the chooser says that it is coming later.
  const [asked, setAsked] = useState(false);
  // Which network's explanation is open, if any.
  const [told, setTold] = useState<NetworkName | null>(null);
  const chooser = useUnfold(choosing);
  const toggleChooser = () => {
    // It opens as it was first seen, whatever was pressed in it the time before.
    if (!choosing) { setAsked(false); setTold(null); }
    setChoosing(!choosing);
  };
  // How far the page has been scrolled, how much of it shows and how long it is: together they say
  // whether there is more below. Only kept for a screen with a foot.
  const seen = useRef({ offset: 0, view: 0, content: 0 });
  const [more, setMore] = useState(false);
  const measure = (patch: { offset?: number; view?: number; content?: number }) => {
    seen.current = { ...seen.current, ...patch };
    const { offset, view, content } = seen.current;
    setMore(view > 0 && content - (offset + view) > END_SLACK);
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    measure({ offset: contentOffset.y, view: layoutMeasurement.height, content: contentSize.height });
  };
  const onLayout = (event: LayoutChangeEvent) => measure({ view: event.nativeEvent.layout.height });
  const onContentSize = (_width: number, height: number) => measure({ content: height });

  const page = (
    <ScrollView
      style={clear ? [styles.page, roomBeside(clear.edge, clear.size)] : styles.page}
      contentContainerStyle={foot ? [styles.content, styles.contentOverFoot] : clear ? [styles.content, roomInside(clear.edge, clear.size)] : styles.content}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={foot ? 100 : undefined}
      onScroll={foot ? onScroll : undefined} onLayout={foot ? onLayout : undefined} onContentSizeChange={foot ? onContentSize : undefined}
    >
      <View style={styles.topLine}>
        {hero ? <View /> : <Image source={{ uri: logoUri[scheme] }} accessibilityLabel="JAYX Wallet" resizeMode="contain" style={styles.logo} />}
        <Pressable
          accessibilityRole="button" accessibilityLabel={`${MARKER_SPOKEN}. Choose the network`} aria-expanded={choosing}
          onPress={toggleChooser} style={styles.markerPress}
        >
          <Text style={styles.marker}>{MARKER}</Text>
        </Pressable>
      </View>
      {chooser.onPage ? (
        <Animated.View style={chooser.outer} aria-hidden={!choosing}>
          <View onLayout={chooser.onLayout} style={styles.unfoldInside}>
            <View style={[styles.card, styles.cardInFold]}>
              <View style={styles.cardHead}>
                <Text style={styles.cardHeadText}>Network</Text>
                <View style={styles.cardClose}><IconButton icon="close" label="Close" size={30} onPress={() => setChoosing(false)} /></View>
              </View>
              {/* The test network stays in use whatever is pressed: there is no other network in this build. */}
              <View accessibilityRole="radiogroup" accessibilityLabel="Network">
                {NETWORKS.map((item, index) => (
                  <View key={item.value} style={index > 0 ? styles.networkNext : null}>
                    <View style={styles.networkLine}>
                      <Pressable
                        accessibilityRole="radio" accessibilityLabel={`${item.label}, ${item.note}`}
                        accessibilityState={{ checked: item.inUse }} aria-checked={item.inUse}
                        onPress={() => setAsked(!item.inUse)}
                        style={({ pressed }) => [styles.networkPress, pressed && styles.networkDown]}
                      >
                        {/* Green for the one in use, grey for the one to come. The words beside the dot say the same. */}
                        <View style={[styles.networkDot, item.inUse ? styles.networkDotLive : styles.networkDotLater]} />
                        <View style={styles.networkWords}>
                          <Text style={styles.networkName}>{item.label}</Text>
                          <Text style={styles.choiceNote}>{item.note}</Text>
                        </View>
                      </Pressable>
                      <IconButton flat icon="info" label={item.ask} onPress={() => setTold(told === item.value ? null : item.value)} />
                    </View>
                    {told === item.value ? <Text style={styles.networkAnswer} accessibilityLiveRegion="polite">{item.answer}</Text> : null}
                  </View>
                ))}
              </View>
              {asked ? (
                <View style={[styles.notice, styles.noticeCalm, styles.noticeClose]} accessibilityLiveRegion="polite">
                  <View style={[styles.noticeBar, styles.barCalm]} />
                  <Text style={styles.noticeTitle}>Mainnet is coming later</Text>
                  <Text style={styles.noticeAction}>This build works on the Stellar test network only. The wallet stays on testnet, where funds have no real value.</Text>
                </View>
              ) : null}
              {/* Where the wallet reads the network from is set on a screen of its own. */}
              {networkScreen.offered ? (
                <TextButton label="Network settings" icon="server" onPress={() => { setChoosing(false); networkScreen.open(); }} />
              ) : null}
            </View>
          </View>
        </Animated.View>
      ) : null}
      {hero ? <Image source={{ uri: heroUri[scheme] }} accessibilityLabel="JAYX Wallet" resizeMode="contain" style={styles.hero} /> : null}
      {/* What the screen is about arrives with a short fade. The top line and the foot stand still. */}
      <View ref={enters}>{children}</View>
      <Text style={styles.foot}>{SHORT_DISCLAIMER}</Text>
    </ScrollView>
  );
  if (!foot) return page;
  return (
    <View style={styles.frame}>
      {page}
      <View style={styles.footBar}>
        {/* The last lines above the bar fade out while the page goes on below, and stand clear at its end. */}
        <View aria-hidden style={[styles.fade, more ? styles.fadeShown : null]} />
        <View style={styles.footInner}>{foot}</View>
      </View>
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.h1} accessibilityRole="header">{children}</Text>;
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text style={styles.h2}>{children}</Text>;
}

export function Body({ children }: { children: ReactNode }) {
  return <Text style={styles.body}>{children}</Text>;
}

/**
 * `room`: words that are not shown but whose space is kept. For a hint whose final words are still
 * being read: the hint already takes the lines it will need, so nothing under it moves when they arrive.
 */
export function Hint({ children, room }: { children: ReactNode; room?: string }) {
  if (room === undefined) return <Text style={styles.hint}>{children}</Text>;
  return (
    <View>
      <Text style={[styles.hint, styles.hintRoom]} aria-hidden>{room}</Text>
      <Text style={[styles.hint, styles.hintOverRoom]}>{children}</Text>
    </View>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <Text style={styles.mono} selectable>{children}</Text>;
}

type ButtonProps = { label: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'quiet'; disabled?: boolean; busy?: boolean };

export function Button({ label, onPress, kind = 'secondary', disabled = false, busy = false }: ButtonProps) {
  const off = disabled || busy;
  // The 3D look: every button stands up from the page and sinks while it is held down.
  const deep = useLook() === '3d';
  const up = kind === 'primary' ? raised.main : kind === 'quiet' ? raised.quiet : raised.plain;
  const down = kind === 'primary' ? raised.mainDown : kind === 'quiet' ? raised.quietDown : raised.plainDown;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: off, busy }} disabled={off} onPress={onPress}
      // Flat: the main action is the one filled button, the others are an outline. Held down, each shows it by its ground.
      style={({ pressed }) => (deep
        ? [styles.button, styles.buttonDeep, kind === 'primary' && styles.buttonPrimaryDeep, kind === 'quiet' && styles.buttonQuietDeep, up, pressed && down, off && styles.buttonOff]
        : [styles.button, kind === 'primary' && styles.buttonPrimary, kind === 'quiet' && styles.buttonQuiet, pressed && (kind === 'primary' ? styles.buttonPrimaryDown : styles.buttonDown), off && styles.buttonOff])}
    >
      {busy ? <ActivityIndicator color={kind === 'primary' ? colors.white : colors.buttonText} style={styles.spinner} /> : null}
      <Text style={[styles.buttonText, kind === 'primary' && styles.buttonPrimaryText, kind === 'quiet' && styles.buttonQuietText]}>{label}</Text>
    </Pressable>
  );
}

/** The headline figure of a screen. `small` is for a second figure beneath the first. */
export function Amount({ value, unit, small = false }: { value: string; unit: string; small?: boolean }) {
  return (
    <Text style={[styles.amount, small && styles.amountSmall]} accessibilityLabel={`${value} ${unit}`} selectable>
      {value}<Text style={[styles.amountUnit, small && styles.amountUnitSmall]}> {unit}</Text>
    </Text>
  );
}

/**
 * One choice out of a few, all of them visible. The chosen one is marked by a filled dot, not by colour alone.
 * An option may carry a sign at its end. The sign is decoration: the label says what the option is.
 */
export function Choice<T extends string>(props: {
  label: string; value: T; onChange: (value: T) => void; disabled?: boolean;
  /** The label is said by a screen reader but not shown, for a group that stands under a title of its own. */
  spokenLabelOnly?: boolean;
  options: { value: T; label: string; note?: string; icon?: IconName }[];
  /** Whether the options' signs are shown. Without them the words stand alone. */
  signs?: boolean;
}) {
  const signs = props.signs !== false;
  const deep = useLook() === '3d';
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={props.label}>
      {props.spokenLabelOnly ? null : <Text style={styles.fieldLabel}>{props.label}</Text>}
      <View style={styles.choiceRow}>
        {props.options.map((option) => {
          const on = option.value === props.value;
          return (
            <Pressable
              key={option.value} accessibilityRole="radio" accessibilityLabel={option.note ? `${option.label}, ${option.note}` : option.label}
              accessibilityState={{ checked: on, disabled: props.disabled }} aria-checked={on} disabled={props.disabled}
              onPress={() => props.onChange(option.value)}
              // The chosen one has a heavier outline and a ground. One that is held down shows the ground.
              // In the 3D look a choice stands up like a key and the chosen one stays down.
              style={({ pressed }) => (deep
                ? [styles.choice, raised.quiet, on && styles.choiceOn, (on || pressed) && raised.quietDown]
                : [styles.choice, pressed && styles.choiceDown, on && styles.choiceOn])}
            >
              <View style={styles.choiceLine}>
                <View style={styles.choiceWords}>
                  <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{on ? '\u25CF' : '\u25CB'} {option.label}</Text>
                  {option.note ? <Text style={styles.choiceNote}>{option.note}</Text> : null}
                </View>
                {signs && option.icon ? <Icon name={option.icon} size={20} tone={on ? 'text' : 'faint'} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A grey bar shown where a value will appear once it has been read. */
export function Placeholder({ label }: { label: string }) {
  return <View style={styles.placeholder} accessibilityLabel={label} accessibilityRole="progressbar" />;
}

/** A calm, positive or neutral message that is not an error. */
export function Notice({ children, onDismiss, tone = 'good', icon }: {
  children: ReactNode; onDismiss?: () => void;
  /** `caution` for something to keep in mind, in the colours of a caution. */
  tone?: 'good' | 'caution';
  /** A sign in front of the words. */
  icon?: IconName;
}) {
  return (
    <View style={[styles.notice, tone === 'caution' ? styles.noticeWarn : styles.noticeGood]} accessibilityLiveRegion="polite">
      <View style={[styles.noticeBar, tone === 'caution' ? styles.barWarn : styles.barGood]} />
      {icon ? (
        <View style={styles.noticeLine}>
          <View style={styles.noticeSign}><Icon name={icon} size={20} tone="text" /></View>
          <Text style={[styles.noticeTitle, styles.noticeWords]}>{children}</Text>
        </View>
      ) : <Text style={styles.noticeTitle}>{children}</Text>}
      {onDismiss ? (
        <Pressable accessibilityRole="button" onPress={onDismiss} style={styles.link}>
          <Text style={styles.linkText}>Dismiss</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Says what is being waited for. `spinner={false}` leaves the turning sign out, for a line that
 * sits under a button which already shows one.
 */
export function Progress({ children, spinner = true }: { children: ReactNode; spinner?: boolean }) {
  return (
    <View style={styles.progress} accessibilityLiveRegion="polite">
      {spinner ? <ActivityIndicator color={colors.soft} style={styles.spinner} /> : null}
      <Text style={styles.progressText}>{children}</Text>
    </View>
  );
}

/** A labelled text field. */
export function Field(props: {
  label: string; value: string; onChangeText: (text: string) => void;
  placeholder?: string; tall?: boolean; decimal?: boolean; big?: boolean; disabled?: boolean;
  /** Put the cursor here when the field appears. */
  autoFocus?: boolean;
  /** For text where capital and small letters differ, such as transaction data: the keyboard changes nothing. */
  exact?: boolean;
  /** For a secret: what is typed shows as dots, and the browser is asked not to remember it. */
  hidden?: boolean;
}) {
  // A field for longer text grows with what is typed or pasted into it.
  const line = useFieldLine(props.tall ? { text: props.value } : undefined);
  return (
    <View>
      <Text style={styles.fieldLabel}>{props.label}</Text>
      <TextInput
        ref={line.ref} onFocus={line.onFocus} onBlur={line.onBlur}
        style={[styles.field, ...line.style, props.big ? styles.fieldBig : null, props.disabled ? styles.fieldOff : null]}
        value={props.value} onChangeText={props.onChangeText} editable={!props.disabled} autoFocus={props.autoFocus}
        placeholder={props.placeholder} placeholderTextColor={colors.dim} accessibilityLabel={props.label}
        autoCapitalize={props.decimal || props.exact ? 'none' : 'characters'} autoCorrect={false} spellCheck={false}
        inputMode={props.decimal ? 'decimal' : 'text'} multiline={props.tall}
        secureTextEntry={props.hidden} autoComplete={props.hidden ? 'off' : undefined}
      />
    </View>
  );
}

/** A code in numbered groups, to be written down and compared group by group. Not selectable on purpose: it is copied by its own button or by hand. */
export function Groups({ groups }: { groups: string[] }) {
  return (
    <View style={styles.groups} accessibilityLabel={`A code in ${groups.length} groups`}>
      {groups.map((group, index) => (
        <View key={index} style={styles.group}>
          <Text style={styles.groupNumber}>{index + 1}</Text>
          <Text style={styles.groupText}>{group}</Text>
        </View>
      ))}
    </View>
  );
}

/** A small action that sits next to other content: paste, change, details. */
export function TextButton({ label, onPress, disabled = false, icon, spoken }: {
  label: string; onPress: () => void; disabled?: boolean;
  /** A sign in front of the words. */
  icon?: IconName;
  /** What a screen reader says, where the short words need what they are about. */
  spoken?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={[styles.link, icon ? styles.linkWithIcon : null, disabled && styles.buttonOff]}
    >
      {icon ? <View style={styles.linkIcon}><Icon name={icon} size={18} tone="link" /></View> : null}
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

/** Says why what was typed cannot be used. */
export function Problem({ children }: { children: ReactNode }) {
  return <Text style={styles.problem} accessibilityLiveRegion="polite">{children}</Text>;
}

/** A statement the person ticks to say they have read it. */
export function Check({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} aria-checked={checked} disabled={disabled}
      onPress={() => onChange(!checked)} style={[styles.check, disabled && styles.buttonOff]}
    >
      <View style={[styles.checkBox, checked && styles.checkBoxOn]}>
        <Text style={styles.checkMark}>{checked ? '\u2713' : ''}</Text>
      </View>
      <Text style={styles.checkLabel}>{label}</Text>
    </Pressable>
  );
}

/** One label and its value, for review lists. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} selectable>{children}</Text>
    </View>
  );
}

const RISK_WORD: Record<Risk['level'], string> = { block: 'STOP', caution: 'CAUTION', info: 'NOTE' };

/** A risk finding. The level is said in words and by a mark, never by colour alone. */
export function RiskNote({ risk }: { risk: Risk }) {
  const tone = risk.level === 'block' ? styles.noticeBad : risk.level === 'caution' ? styles.noticeWarn : styles.noticeCalm;
  const bar = risk.level === 'block' ? styles.barBad : risk.level === 'caution' ? styles.barWarn : styles.barCalm;
  return (
    <View style={[styles.notice, tone]} accessibilityRole={risk.level === 'info' ? undefined : 'alert'}>
      <View style={[styles.noticeBar, bar]} />
      <Text style={styles.riskWord}>{risk.level === 'block' ? '\u2716' : risk.level === 'caution' ? '\u26A0' : '\u2139'} {RISK_WORD[risk.level]}</Text>
      <Text style={styles.noticeTitle}>{risk.title}</Text>
      <Text style={styles.noticeAction}>{risk.detail}</Text>
    </View>
  );
}

/** Says what happened and what to do. The technical text is one press away, never the headline. */
export function ErrorNotice({ error, onDismiss }: { error: ExplainedError; onDismiss?: () => void }) {
  const [open, setOpen] = useState(false);
  const calm = error.kind === 'prompt-cancelled' || error.kind === 'prompt-blocked';
  return (
    <View style={[styles.notice, calm ? styles.noticeCalm : styles.noticeBad]} accessibilityRole="alert">
      <View style={[styles.noticeBar, calm ? styles.barCalm : styles.barBad]} />
      <Text style={styles.noticeTitle}>{error.title}</Text>
      <Text style={styles.noticeAction}>{error.action}</Text>
      <View style={styles.noticeRow}>
        <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={styles.link}>
          <Text style={styles.linkText}>{open ? 'Hide details' : 'Details'}</Text>
        </Pressable>
        {onDismiss ? (
          <Pressable accessibilityRole="button" onPress={onDismiss} style={styles.link}>
            <Text style={styles.linkText}>Dismiss</Text>
          </Pressable>
        ) : null}
      </View>
      {open ? <Text style={styles.noticeDetail} selectable>{error.detail}</Text> : null}
    </View>
  );
}

const body = { fontFamily: fonts.text };
const display = { fontFamily: fonts.display };
/** The width of the bar down the side of a notice. */
const NOTICE_BAR = 4;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.ink },
  content: {
    width: '100%', maxWidth: 560, alignSelf: 'center',
    paddingTop: safe('top', EDGE_SPACE.top), paddingBottom: safe('bottom', EDGE_SPACE.bottom), paddingLeft: safe('left', EDGE_SPACE.left), paddingRight: safe('right', EDGE_SPACE.right),
  },
  // A screen with a foot: the page scrolls above a bar that stays.
  frame: { flex: 1, backgroundColor: colors.ink },
  contentOverFoot: { paddingBottom: space.xl },
  footBar: { backgroundColor: colors.ink, borderTopWidth: 1, borderTopColor: colors.line },
  footInner: {
    width: '100%', maxWidth: 560, alignSelf: 'center',
    paddingBottom: safe('bottom', space.m), paddingLeft: safe('left', EDGE_SPACE.left), paddingRight: safe('right', EDGE_SPACE.right),
  },
  // Lies over the end of what shows, just above the bar, and lets presses through to the page.
  fade: { position: 'absolute', left: 0, right: 0, bottom: '100%', height: FADE_HEIGHT, opacity: 0, pointerEvents: 'none', ...FADE },
  fadeShown: { opacity: 1 },
  // The title line of a card that can be closed: the cross sits in the corner without making the line taller.
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 },
  cardHeadText: { ...body, color: colors.soft, fontSize: sizes.hint, fontWeight: weights.strong },
  cardClose: { marginVertical: -10, marginRight: -10 },
  // A part that opens downward: the opening is cut, the content inside keeps its size and its room above.
  unfold: { overflow: 'hidden' },
  unfoldInside: { paddingTop: space.l, paddingBottom: space.s },
  // The chooser has no ground of its own, so a line closes it as one opens it: what follows is the page again.
  cardInFold: { marginTop: 0, paddingBottom: space.m, borderBottomWidth: 1, borderBottomColor: colors.line },
  // The network chooser: one line for each network, a dot, its name, and a sign that explains it.
  networkNext: { borderTopWidth: 1, borderTopColor: colors.line },
  networkLine: { flexDirection: 'row', alignItems: 'center' },
  networkPress: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 56, borderRadius: radius.m, paddingHorizontal: space.s, marginLeft: -space.s },
  networkDown: { backgroundColor: colors.raised },
  networkDot: { width: 14, height: 14, borderRadius: 7, marginRight: space.m },
  networkDotLive: { backgroundColor: colors.live },
  networkDotLater: { backgroundColor: colors.dim },
  networkWords: { flex: 1 },
  networkName: { ...body, color: colors.text, fontSize: sizes.input, fontWeight: weights.strong },
  networkAnswer: { ...body, color: colors.soft, fontSize: sizes.label, lineHeight: 20, paddingBottom: space.m, paddingLeft: 14 + space.m },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  logo: { width: Math.round(LOGO_HEIGHT * LOGO_HORIZONTAL.ratio), height: LOGO_HEIGHT },
  hero: { width: Math.round(HERO_HEIGHT * LOGO_STACKED.ratio), height: HERO_HEIGHT, alignSelf: 'center', marginTop: space.l, marginBottom: space.s },
  // The marker looks as it did. The press area around it is as large as any other control's.
  markerPress: { minHeight: TARGET, minWidth: TARGET, justifyContent: 'center', alignItems: 'flex-end', marginVertical: -6 },
  marker: { ...body, color: tones.caution.mark, backgroundColor: tones.caution.ground, fontSize: sizes.tiny, fontWeight: weights.bold, letterSpacing: 1, paddingVertical: 3, paddingHorizontal: space.s, borderRadius: radius.s, overflow: 'hidden' },
  h1: { ...display, color: colors.text, fontSize: sizes.title, fontWeight: weights.bold, letterSpacing: -0.3, marginTop: space.m },
  h2: { ...body, color: colors.text, fontSize: sizes.heading, fontWeight: weights.bold },
  body: { ...body, color: colors.soft, fontSize: sizes.body, lineHeight: 22, marginTop: space.s },
  hint: { ...body, color: colors.faint, fontSize: sizes.hint, lineHeight: 19, marginTop: space.s },
  hintRoom: { opacity: 0, userSelect: 'none' },
  hintOverRoom: { position: 'absolute', top: 0, left: 0, right: 0 },
  mono: { color: colors.soft, fontSize: sizes.hint, lineHeight: 20, marginTop: space.s, fontFamily: fonts.mono },
  // A part of the page, not a box: a thin line above it and room around it. It has the page's own ground.
  card: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.l, paddingBottom: space.xs, marginTop: space.xl },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderColor: colors.edge, borderWidth: 1, borderRadius: radius.m, paddingVertical: 13, paddingHorizontal: 18, marginTop: space.m, minHeight: 48 },
  buttonPrimary: { backgroundColor: colors.action, borderColor: colors.action },
  buttonQuiet: { borderColor: colors.line },
  buttonDown: { backgroundColor: colors.raised },
  // The 3D look: a filled face with no outline, and room under it for the edge it stands on.
  buttonDeep: { backgroundColor: colors.button, borderWidth: 0, borderRadius: radius.l, paddingVertical: 14, marginBottom: LIFT },
  buttonPrimaryDeep: { backgroundColor: colors.action },
  buttonQuietDeep: { backgroundColor: 'transparent', borderColor: colors.edge, borderWidth: 1, paddingVertical: 13 },
  buttonPrimaryDown: { opacity: 0.85 },
  buttonOff: { opacity: 0.5 },
  buttonText: { ...body, color: colors.buttonText, fontSize: sizes.input, fontWeight: weights.strong },
  buttonPrimaryText: { color: colors.white },
  buttonQuietText: { color: colors.soft },
  spinner: { marginRight: 10 },
  progress: { flexDirection: 'row', alignItems: 'center', marginTop: space.m },
  progressText: { ...body, color: colors.soft, fontSize: sizes.label, lineHeight: 20, flex: 1 },
  // No outline. A bar down the side says what kind of notice it is, together with its word and sign.
  notice: { borderRadius: radius.l, overflow: 'hidden', paddingVertical: 14, paddingRight: 14, paddingLeft: 14 + NOTICE_BAR, marginTop: space.l },
  noticeBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: NOTICE_BAR },
  // A notice with a sign: the sign stands at the first line of the words.
  noticeLine: { flexDirection: 'row', alignItems: 'flex-start' },
  noticeSign: { marginRight: space.s, marginTop: 1 },
  noticeWords: { flex: 1, minWidth: 0 },
  noticeClose: { marginTop: space.s },
  noticeGood: { backgroundColor: tones.done.ground },
  noticeCalm: { backgroundColor: tones.info.ground },
  noticeWarn: { backgroundColor: tones.caution.ground },
  noticeBad: { backgroundColor: tones.stop.ground },
  barGood: { backgroundColor: tones.done.edge },
  barCalm: { backgroundColor: tones.info.edge },
  barWarn: { backgroundColor: tones.caution.edge },
  barBad: { backgroundColor: tones.stop.edge },
  noticeTitle: { ...body, color: colors.text, fontSize: sizes.body, fontWeight: weights.bold },
  noticeAction: { ...body, color: colors.soft, fontSize: sizes.label, lineHeight: 20, marginTop: space.xs },
  noticeRow: { flexDirection: 'row', marginTop: space.xs },
  noticeDetail: { color: colors.soft, fontSize: sizes.small, lineHeight: 17, marginTop: space.xs, fontFamily: fonts.mono },
  riskWord: { ...body, color: colors.text, fontSize: sizes.small, fontWeight: weights.bold, letterSpacing: 1, marginBottom: space.xs },
  fieldLabel: { ...body, color: colors.soft, fontSize: sizes.hint, fontWeight: weights.strong, marginTop: 14 },
  // The text of a field. Its line, and how that lights up, come from fieldLine.
  field: { ...body, color: colors.text, marginTop: 2, fontSize: sizes.input, lineHeight: 22 },
  fieldBig: { ...display, ...figures, fontSize: sizes.title, fontWeight: weights.bold, lineHeight: 30 },
  fieldOff: { opacity: 0.6 },
  groups: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.s },
  group: { width: '25%', minWidth: 72, paddingVertical: space.s, paddingRight: space.s },
  groupNumber: { ...body, color: colors.dim, fontSize: sizes.tiny, lineHeight: 14 },
  groupText: { color: colors.text, fontSize: sizes.group, lineHeight: 24, fontFamily: fonts.mono, fontWeight: weights.bold, letterSpacing: 1 },
  problem: { ...body, color: tones.stop.mark, fontSize: sizes.label, lineHeight: 20, marginTop: space.s },
  check: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginTop: space.m },
  checkBox: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: colors.soft, alignItems: 'center', justifyContent: 'center', marginRight: space.m },
  checkBoxOn: { backgroundColor: colors.action, borderColor: colors.action },
  checkMark: { color: colors.white, fontSize: sizes.input, fontWeight: weights.bold, lineHeight: 20 },
  checkLabel: { ...body, color: colors.text, fontSize: sizes.body, lineHeight: 21, flex: 1 },
  row: { marginTop: space.m },
  rowLabel: { ...body, color: colors.faint, fontSize: sizes.small, fontWeight: weights.strong, letterSpacing: 0.6 },
  rowValue: { ...body, ...figures, color: colors.text, fontSize: sizes.input, marginTop: 2 },
  // A large amount stands alone and takes the face's own figures. The small one stands in a column and keeps figures of equal width.
  amount: { ...display, color: colors.text, fontSize: sizes.amount, fontWeight: weights.strong, marginTop: space.s, letterSpacing: -1 },
  amountUnit: { ...body, color: colors.faint, fontSize: sizes.unit, fontWeight: weights.strong, letterSpacing: 0 },
  amountSmall: { ...figures, fontSize: sizes.second, marginTop: space.xs, letterSpacing: -0.5 },
  amountUnitSmall: { fontSize: sizes.input },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, marginRight: -space.s },
  choice: { flexGrow: 1, flexBasis: 140, minHeight: 48, justifyContent: 'center', borderColor: colors.edge, borderWidth: 1, borderRadius: radius.m, paddingVertical: 10, paddingHorizontal: space.m, marginRight: space.s, marginBottom: space.s },
  choiceOn: { borderColor: colors.link, borderWidth: 2, backgroundColor: colors.raised, paddingVertical: 9, paddingHorizontal: 11 },
  choiceDown: { backgroundColor: colors.raised },
  choiceLine: { flexDirection: 'row', alignItems: 'center' },
  choiceWords: { flex: 1, marginRight: space.xs },
  choiceText: { ...body, color: colors.soft, fontSize: sizes.input, fontWeight: weights.strong },
  choiceTextOn: { color: colors.text },
  choiceNote: { ...body, color: colors.faint, fontSize: sizes.hint, marginTop: 2 },
  placeholder: { height: 44, width: '60%', borderRadius: radius.m, backgroundColor: colors.line, marginTop: space.m },
  // As wide as its words, not as wide as the card: a press beside it does nothing.
  link: { minHeight: TARGET, minWidth: TARGET, justifyContent: 'center', alignSelf: 'flex-start', marginRight: space.xl },
  linkWithIcon: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' },
  linkIcon: { marginRight: space.s },
  linkText: { ...body, color: colors.link, fontSize: sizes.label, fontWeight: weights.strong },
  foot: { ...body, color: colors.dim, fontSize: sizes.small, lineHeight: 17, marginTop: space.xl },
});
