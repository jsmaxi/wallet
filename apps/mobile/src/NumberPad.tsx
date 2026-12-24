// The wallet's own number pad, with the field it fills. An amount is typed on keys the app draws
// itself, the same on every device, so the phone's keyboard does not cover the screen while a sum of
// money is entered. The field is still a real one: a keyboard that is plugged in and pasting keep working.
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { pressAmountKey } from '@jayx/core';
import type { AmountKey } from '@jayx/core';
import { useFieldLine } from './fieldLine';
import { useLook } from './prefs';
import { colors, figures, fonts, radius, raised, sizes, space, weights } from './theme';

type PadKey = { key: AmountKey; sign: string; label: string };

const digit = (sign: AmountKey): PadKey => ({ key: sign, sign, label: sign });
const SEPARATOR: PadKey = { key: 'separator', sign: '.', label: 'Decimal point' };
const DELETE: PadKey = { key: 'delete', sign: '\u232B', label: 'Delete the last digit' };

const ROWS: PadKey[][] = [
  [digit('1'), digit('2'), digit('3')],
  [digit('4'), digit('5'), digit('6')],
  [digit('7'), digit('8'), digit('9')],
  [SEPARATOR, digit('0'), DELETE],
];

/** A labelled amount field with the number pad under it. `decimals` is how many the token has. */
export function AmountField(props: {
  label: string; value: string; onChangeText: (text: string) => void; decimals: number;
  placeholder?: string; disabled?: boolean; autoFocus?: boolean;
}) {
  const { value, decimals, disabled = false } = props;
  // In the 3D look the keys stand up from the page, as every button does.
  const deep = useLook() === '3d';
  const line = useFieldLine();
  const press = (key: AmountKey) => {
    const next = pressAmountKey(value, key, decimals);
    if (next !== value) props.onChangeText(next);
  };
  return (
    <View>
      <Text style={styles.label}>{props.label}</Text>
      <TextInput
        ref={line.ref} onFocus={line.onFocus} onBlur={line.onBlur}
        style={[styles.field, ...line.style, disabled ? styles.off : null]}
        value={value} onChangeText={props.onChangeText} editable={!disabled} autoFocus={props.autoFocus}
        placeholder={props.placeholder} placeholderTextColor={colors.dim} accessibilityLabel={props.label}
        autoCapitalize="none" autoCorrect={false} spellCheck={false}
        // No keyboard of the device comes up: the pad below is the keyboard.
        inputMode="none"
      />
      <View style={[styles.pad, disabled ? styles.off : null]} accessibilityLabel="Number pad">
        {ROWS.map((row, index) => (
          <View key={index} style={styles.row}>
            {row.map((item) => {
              const idle = disabled
                || (item.key === 'separator' && (decimals === 0 || /[.,]/.test(value)))
                || (item.key === 'delete' && value === '');
              return (
                <Pressable
                  key={item.label} accessibilityRole="button" accessibilityLabel={item.label}
                  accessibilityState={{ disabled: idle }} disabled={idle}
                  onPress={() => press(item.key)}
                  // Holding the delete key empties the field.
                  onLongPress={item.key === 'delete' ? () => press('clear') : undefined}
                  style={({ pressed }) => (deep
                    ? [styles.key, styles.keyDeep, raised.plain, pressed && raised.plainDown, idle && styles.keyIdle]
                    : [styles.key, pressed && styles.keyDown, idle && styles.keyIdle])}
                >
                  <Text style={[styles.sign, item.key === 'delete' && styles.signDelete]}>{item.sign}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const KEY_HEIGHT = 56;

const styles = StyleSheet.create({
  label: { fontFamily: fonts.text, color: colors.soft, fontSize: sizes.hint, fontWeight: weights.strong, marginTop: 14 },
  // The amount as it is typed. Its line comes from fieldLine, as for every field.
  field: { ...figures, fontFamily: fonts.display, color: colors.text, marginTop: 2, fontSize: sizes.title, fontWeight: weights.bold, lineHeight: 30 },
  off: { opacity: 0.6 },
  pad: { marginTop: space.m, marginHorizontal: -space.xs },
  row: { flexDirection: 'row' },
  key: {
    flex: 1, height: KEY_HEIGHT, alignItems: 'center', justifyContent: 'center', margin: space.xs,
    borderColor: colors.line, borderWidth: 1, borderRadius: radius.m,
  },
  keyDown: { backgroundColor: colors.raised },
  keyDeep: { backgroundColor: colors.button, borderWidth: 0, borderRadius: radius.xl },
  keyIdle: { opacity: 0.35 },
  sign: { ...figures, fontFamily: fonts.display, color: colors.text, fontSize: sizes.second, fontWeight: weights.medium, lineHeight: 32 },
  signDelete: { fontFamily: fonts.text, fontSize: sizes.unit, color: colors.soft },
});
