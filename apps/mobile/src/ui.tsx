// Shared building blocks for the screens. Their look comes from theme.ts and the brand drawings.
import { useRef, useState } from 'react';
import type { ComponentRef, ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ViewStyle } from 'react-native';
import type { ExplainedError, Risk } from '@jayx/core';
import { useScheme } from './appearance';
import { Icon, IconButton } from './icons';
import { useReducedMotion } from './useReducedMotion';
import type { IconName } from './icons';
import { LOGO_HORIZONTAL, LOGO_HORIZONTAL_ON_LIGHT, LOGO_STACKED, LOGO_STACKED_ON_LIGHT, drawingUri } from './brand';
import { LIFT, TARGET, colors, figures, fonts, radius, raised, safe, sizes, space, tones, weights } from './theme';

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
   * page must not hide, such as the way back. With it, a sign shows for as long as there is more
   * of the page below.
   */
  foot?: ReactNode;
}) {
  const scheme = useScheme();
  const still = useReducedMotion();
  // The network chooser under the marker: closed, open, or open after the main network was asked for.
  const [network, setNetwork] = useState<'closed' | 'open' | 'asked'>('closed');
  // How far the page has been scrolled, how much of it shows and how long it is: together they say
  // whether there is more below. Only kept for a screen with a foot.
  // The type of what a ScrollView hands to its ref: the component itself is a function here, not that object.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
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
  const further = () => scroller.current?.scrollTo({ y: seen.current.offset + seen.current.view * 0.8, animated: !still });

  const page = (
    <ScrollView
      ref={scroller}
      style={clear ? [styles.page, roomBeside(clear.edge, clear.size)] : styles.page}
      contentContainerStyle={foot ? [styles.content, styles.contentOverFoot] : clear ? [styles.content, roomInside(clear.edge, clear.size)] : styles.content}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={foot ? 100 : undefined}
      onScroll={foot ? onScroll : undefined} onLayout={foot ? onLayout : undefined} onContentSizeChange={foot ? onContentSize : undefined}
    >
      <View style={styles.topLine}>
        {hero ? <View /> : <Image source={{ uri: logoUri[scheme] }} accessibilityLabel="JAYX Wallet" resizeMode="contain" style={styles.logo} />}
        <Pressable
          accessibilityRole="button" accessibilityLabel="Test network. Choose the network" aria-expanded={network !== 'closed'}
          onPress={() => setNetwork(network === 'closed' ? 'open' : 'closed')} style={styles.markerPress}
        >
          <Text style={styles.marker}>TESTNET</Text>
        </Pressable>
      </View>
      {network !== 'closed' ? (
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardHeadText}>Network</Text>
            <View style={styles.cardClose}><IconButton icon="close" label="Close" size={30} onPress={() => setNetwork('closed')} /></View>
          </View>
          {/* The test network stays chosen whatever is pressed: there is no other network in this build. */}
          <Choice
            label="Network" spokenLabelOnly value={'testnet' as 'testnet' | 'mainnet'}
            onChange={(next) => setNetwork(next === 'mainnet' ? 'asked' : 'open')}
            options={[{ value: 'testnet', label: 'Testnet', note: 'In use' }, { value: 'mainnet', label: 'Mainnet', note: 'Coming later' }]}
          />
          {network === 'asked' ? (
            <View style={[styles.notice, styles.noticeCalm, styles.noticeClose]} accessibilityLiveRegion="polite">
              <View style={[styles.noticeBar, styles.barCalm]} />
              <Text style={styles.noticeTitle}>Mainnet is coming later</Text>
              <Text style={styles.noticeAction}>This build works on the Stellar test network only. The wallet stays on testnet, where funds have no real value.</Text>
            </View>
          ) : (
            <Hint>This wallet runs on the Stellar test network. Funds here have no real value.</Hint>
          )}
        </View>
      ) : null}
      {hero ? <Image source={{ uri: heroUri[scheme] }} accessibilityLabel="JAYX Wallet" resizeMode="contain" style={styles.hero} /> : null}
      {children}
      <Text style={styles.foot}>{SHORT_DISCLAIMER}</Text>
    </ScrollView>
  );
  if (!foot) return page;
  return (
    <View style={styles.frame}>
      {page}
      <View style={styles.footBar}>
        {/* Floats over the end of what shows, and goes once the end of the page is in view. */}
        {more ? (
          <Pressable accessibilityRole="button" accessibilityLabel="More below. Scroll down" onPress={further} style={styles.more}>
            <Icon name="arrow-down" size={16} tone="text" />
            <Text style={styles.moreText}>More below</Text>
          </Pressable>
        ) : null}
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

export function Hint({ children }: { children: ReactNode }) {
  return <Text style={styles.hint}>{children}</Text>;
}

export function Mono({ children }: { children: ReactNode }) {
  return <Text style={styles.mono} selectable>{children}</Text>;
}

type ButtonProps = { label: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'quiet'; disabled?: boolean; busy?: boolean };

export function Button({ label, onPress, kind = 'secondary', disabled = false, busy = false }: ButtonProps) {
  const off = disabled || busy;
  // Every button stands up from the page and sinks while it is held down.
  const up = kind === 'primary' ? raised.main : kind === 'quiet' ? raised.quiet : raised.plain;
  const down = kind === 'primary' ? raised.mainDown : kind === 'quiet' ? raised.quietDown : raised.plainDown;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: off, busy }} disabled={off} onPress={onPress}
      style={({ pressed }) => [styles.button, kind === 'primary' && styles.buttonPrimary, kind === 'quiet' && styles.buttonQuiet, up, pressed && down, off && styles.buttonOff]}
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
              // A choice stands up like a key. The chosen one stays down.
              style={({ pressed }) => [styles.choice, raised.quiet, on && styles.choiceOn, (on || pressed) && raised.quietDown]}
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
export function Notice({ children, onDismiss, tone = 'good' }: {
  children: ReactNode; onDismiss?: () => void;
  /** `caution` for something to keep in mind, in the colours of a caution. */
  tone?: 'good' | 'caution';
}) {
  return (
    <View style={[styles.notice, tone === 'caution' ? styles.noticeWarn : styles.noticeGood]} accessibilityLiveRegion="polite">
      <View style={[styles.noticeBar, tone === 'caution' ? styles.barWarn : styles.barGood]} />
      <Text style={styles.noticeTitle}>{children}</Text>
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
  return (
    <View>
      <Text style={styles.fieldLabel}>{props.label}</Text>
      <TextInput
        style={[styles.field, props.tall ? styles.fieldTall : null, props.big ? styles.fieldBig : null, props.disabled ? styles.fieldOff : null]}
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
export function TextButton({ label, onPress, disabled = false, icon }: {
  label: string; onPress: () => void; disabled?: boolean;
  /** A sign in front of the words. */
  icon?: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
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
  more: {
    position: 'absolute', bottom: '100%', alignSelf: 'center', marginBottom: space.s,
    flexDirection: 'row', alignItems: 'center', minHeight: TARGET, paddingHorizontal: space.l,
    borderRadius: TARGET / 2, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.edge,
  },
  moreText: { ...body, color: colors.text, fontSize: sizes.hint, fontWeight: weights.strong, marginLeft: space.s },
  // The title line of a card that can be closed: the cross sits in the corner without making the line taller.
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 },
  cardHeadText: { ...body, color: colors.soft, fontSize: sizes.hint, fontWeight: weights.strong },
  cardClose: { marginVertical: -10, marginRight: -10 },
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
  mono: { color: colors.soft, fontSize: sizes.hint, lineHeight: 20, marginTop: space.s, fontFamily: fonts.mono },
  // No outline: a card is told from the page by its ground alone.
  card: { backgroundColor: colors.card, borderRadius: radius.xl, padding: space.l, marginTop: space.l },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.button, borderRadius: radius.l, paddingVertical: 14, paddingHorizontal: 18, marginTop: space.m, marginBottom: LIFT, minHeight: 48 },
  buttonPrimary: { backgroundColor: colors.action },
  buttonQuiet: { backgroundColor: 'transparent', borderColor: colors.edge, borderWidth: 1 },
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
  field: { ...body, color: colors.text, backgroundColor: colors.ink, borderColor: colors.edge, borderWidth: 1, borderRadius: radius.m, paddingVertical: space.m, paddingHorizontal: space.m, marginTop: 6, fontSize: sizes.input, minHeight: 48 },
  fieldTall: { minHeight: 96 },
  fieldBig: { ...display, ...figures, fontSize: sizes.title, fontWeight: weights.bold, paddingVertical: 14 },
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
  amount: { ...display, ...figures, color: colors.text, fontSize: sizes.amount, fontWeight: weights.bold, marginTop: space.s, letterSpacing: -0.5 },
  amountUnit: { ...body, color: colors.faint, fontSize: sizes.unit, fontWeight: weights.strong, letterSpacing: 0 },
  amountSmall: { fontSize: sizes.second, marginTop: space.xs },
  amountUnitSmall: { fontSize: sizes.input },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, marginRight: -space.s },
  choice: { flexGrow: 1, flexBasis: 140, minHeight: 48, justifyContent: 'center', borderColor: colors.edge, borderWidth: 1, borderRadius: radius.m, paddingVertical: 10, paddingHorizontal: space.m, marginRight: space.s, marginBottom: space.s },
  choiceOn: { borderColor: colors.link, borderWidth: 2, backgroundColor: colors.raised, paddingVertical: 9, paddingHorizontal: 11 },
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
