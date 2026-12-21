// Shared building blocks for the screens. Deliberately plain: brand styling comes in a later step.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ExplainedError, Risk } from '@jayx/core';

export const colors = {
  ink: '#0B1426', card: '#111D36', line: '#22314F', field: '#33466B',
  text: '#F3F5F9', soft: '#B9C3D6', faint: '#9AA7BD', dim: '#7E8BA3',
  primary: '#1F64E5', good: '#5FE0A2', bad: '#FF8A98', note: '#FFD479',
};

export function Screen({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.topLine}>
        <Text style={styles.kicker}>JAYX WALLET</Text>
        <Text style={styles.marker} accessibilityLabel="Test network">TESTNET</Text>
      </View>
      {children}
      <Text style={styles.foot}>Test build. Not audited, use at your own risk. Not associated with the Stellar Development Foundation (SDF).</Text>
    </ScrollView>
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
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: off, busy }} disabled={off} onPress={onPress}
      style={[styles.button, kind === 'primary' && styles.buttonPrimary, kind === 'quiet' && styles.buttonQuiet, off && styles.buttonOff]}
    >
      {busy ? <ActivityIndicator color="#FFFFFF" style={styles.spinner} /> : null}
      <Text style={[styles.buttonText, kind === 'quiet' && styles.buttonQuietText]}>{label}</Text>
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

/** One choice out of a few, all of them visible. The chosen one is marked by a filled dot, not by colour alone. */
export function Choice<T extends string>(props: {
  label: string; value: T; onChange: (value: T) => void; disabled?: boolean;
  options: { value: T; label: string; note?: string }[];
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={props.label}>
      <Text style={styles.fieldLabel}>{props.label}</Text>
      <View style={styles.choiceRow}>
        {props.options.map((option) => {
          const on = option.value === props.value;
          return (
            <Pressable
              key={option.value} accessibilityRole="radio" accessibilityLabel={option.note ? `${option.label}, ${option.note}` : option.label}
              accessibilityState={{ checked: on, disabled: props.disabled }} aria-checked={on} disabled={props.disabled}
              onPress={() => props.onChange(option.value)} style={[styles.choice, on && styles.choiceOn]}
            >
              <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{on ? '\u25CF' : '\u25CB'} {option.label}</Text>
              {option.note ? <Text style={styles.choiceNote}>{option.note}</Text> : null}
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
export function Notice({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return (
    <View style={[styles.notice, styles.noticeGood]} accessibilityLiveRegion="polite">
      <Text style={styles.noticeTitle}>{children}</Text>
      {onDismiss ? (
        <Pressable accessibilityRole="button" onPress={onDismiss} style={styles.link}>
          <Text style={styles.linkText}>Dismiss</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Progress({ children }: { children: ReactNode }) {
  return (
    <View style={styles.progress} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.soft} style={styles.spinner} />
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
export function TextButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.link, disabled && styles.buttonOff]}>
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
      accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} disabled={disabled}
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
  return (
    <View style={[styles.notice, tone]} accessibilityRole={risk.level === 'info' ? undefined : 'alert'}>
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

const mono = Platform.OS === 'web' ? 'monospace' : undefined;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.ink },
  content: { padding: 20, paddingBottom: 48, width: '100%', maxWidth: 560, alignSelf: 'center' },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kicker: { color: colors.faint, fontSize: 12, fontWeight: '600', letterSpacing: 1.2 },
  marker: { color: colors.note, backgroundColor: '#4A3A12', fontSize: 11, fontWeight: '700', letterSpacing: 1, paddingVertical: 3, paddingHorizontal: 8, borderRadius: 6, overflow: 'hidden' },
  h1: { color: colors.text, fontSize: 28, fontWeight: '700', marginTop: 12 },
  h2: { color: colors.text, fontSize: 17, fontWeight: '700' },
  body: { color: colors.soft, fontSize: 15, lineHeight: 22, marginTop: 8 },
  hint: { color: colors.faint, fontSize: 13, lineHeight: 19, marginTop: 8 },
  mono: { color: colors.soft, fontSize: 13, lineHeight: 20, marginTop: 8, fontFamily: mono },
  card: { backgroundColor: colors.card, borderColor: colors.line, borderWidth: 1, borderRadius: 14, padding: 16, marginTop: 16 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.line, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 18, marginTop: 12, minHeight: 48 },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonQuiet: { backgroundColor: 'transparent', borderColor: colors.field, borderWidth: 1 },
  buttonOff: { opacity: 0.5 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  buttonQuietText: { color: colors.soft },
  spinner: { marginRight: 10 },
  progress: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  progressText: { color: colors.soft, fontSize: 14, lineHeight: 20, flex: 1 },
  notice: { borderRadius: 12, borderWidth: 1, padding: 14, marginTop: 16 },
  noticeWarn: { backgroundColor: '#3D3012', borderColor: '#7A5F1E' },
  riskWord: { color: colors.text, fontSize: 12, fontWeight: '700', letterSpacing: 1, marginBottom: 4 },
  fieldLabel: { color: colors.soft, fontSize: 13, fontWeight: '600', marginTop: 14 },
  field: { color: colors.text, backgroundColor: colors.ink, borderColor: colors.field, borderWidth: 1, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 12, marginTop: 6, fontSize: 16, minHeight: 48 },
  fieldTall: { minHeight: 96 },
  groups: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  group: { width: '25%', minWidth: 72, paddingVertical: 8, paddingRight: 8 },
  groupNumber: { color: colors.dim, fontSize: 11, lineHeight: 14 },
  groupText: { color: colors.text, fontSize: 18, lineHeight: 24, fontFamily: mono, fontWeight: '700', letterSpacing: 1 },
  fieldBig: { fontSize: 28, fontWeight: '700', paddingVertical: 14 },
  fieldOff: { opacity: 0.6 },
  problem: { color: colors.bad, fontSize: 14, lineHeight: 20, marginTop: 8 },
  check: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginTop: 12 },
  checkBox: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: colors.soft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  checkBoxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkMark: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', lineHeight: 20 },
  checkLabel: { color: colors.text, fontSize: 15, lineHeight: 21, flex: 1 },
  row: { marginTop: 12 },
  rowLabel: { color: colors.faint, fontSize: 12, fontWeight: '600', letterSpacing: 0.6 },
  rowValue: { color: colors.text, fontSize: 16, marginTop: 2 },
  noticeGood: { backgroundColor: '#123D2A', borderColor: '#1F6B49' },
  amount: { color: colors.text, fontSize: 40, fontWeight: '700', marginTop: 8, letterSpacing: -0.5 },
  amountUnit: { color: colors.faint, fontSize: 20, fontWeight: '600', letterSpacing: 0 },
  amountSmall: { fontSize: 26, marginTop: 4 },
  amountUnitSmall: { fontSize: 16 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, marginRight: -8 },
  choice: { flexGrow: 1, flexBasis: 140, minHeight: 48, justifyContent: 'center', borderColor: colors.field, borderWidth: 1, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, marginRight: 8, marginBottom: 8 },
  choiceOn: { borderColor: '#8FB4FF', borderWidth: 2, backgroundColor: '#16233F', paddingVertical: 9, paddingHorizontal: 11 },
  choiceText: { color: colors.soft, fontSize: 16, fontWeight: '600' },
  choiceTextOn: { color: colors.text },
  choiceNote: { color: colors.faint, fontSize: 13, marginTop: 2 },
  placeholder: { height: 44, width: '60%', borderRadius: 10, backgroundColor: colors.line, marginTop: 12 },
  noticeCalm: { backgroundColor: '#16233F', borderColor: colors.field },
  noticeBad: { backgroundColor: '#3A1620', borderColor: '#7A2A3A' },
  noticeTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  noticeAction: { color: colors.soft, fontSize: 14, lineHeight: 20, marginTop: 4 },
  noticeRow: { flexDirection: 'row', marginTop: 4 },
  noticeDetail: { color: colors.soft, fontSize: 12, lineHeight: 17, marginTop: 4, fontFamily: mono },
  link: { minHeight: 44, justifyContent: 'center', marginRight: 20 },
  linkText: { color: '#8FB4FF', fontSize: 14, fontWeight: '600' },
  foot: { color: colors.dim, fontSize: 12, lineHeight: 17, marginTop: 20 },
});
