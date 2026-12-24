// What every text field of the app shares: no box, one line under the text, and that line lights up
// while the field is typed in. A field for longer text grows with what is in it, up to a height from
// which it scrolls inside.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { FIELD } from './pageHead';
import { TARGET, colors, space } from './theme';

/** A field for longer text is at least this high, which is room for two lines. */
export const TALL_FIELD_MIN = 64;
/** It grows to this height and scrolls inside from there on. */
export const TALL_FIELD_MAX = 240;

const LINE = 1;
const LINE_ON = 2;

/**
 * The line under one field. Spread what comes back onto the field: `ref`, `onFocus`, `onBlur`, and
 * `style` after the field's own text style. With `grows`, the field is as high as its text needs.
 */
export function useFieldLine(grows?: { text: string }) {
  const [focused, setFocused] = useState(false);
  const [height, setHeight] = useState(TALL_FIELD_MIN);
  const node = useRef<any>(null);
  // The mark lets the page's style sheet leave out the ring it draws around whatever the keyboard
  // has reached: on a field the lit line says the same.
  const ref = useCallback((made: any) => {
    node.current = made;
    if (made && typeof made.setAttribute === 'function') made.setAttribute(FIELD, '');
  }, []);

  const text = grows ? grows.text : null;
  useEffect(() => {
    if (text === null || Platform.OS !== 'web') return;
    const box = node.current;
    if (!box || !box.style || typeof box.scrollHeight !== 'number') return;
    // Measured with the height let go for a moment, so that the field can also get lower again.
    const kept = box.style.height;
    box.style.height = 'auto';
    const wanted = box.scrollHeight + LINE_ON;
    box.style.height = kept;
    setHeight(Math.min(TALL_FIELD_MAX, Math.max(TALL_FIELD_MIN, wanted)));
  }, [text]);

  const size = text === null ? null : Platform.OS === 'web' ? { height } : { minHeight: TALL_FIELD_MIN };
  return {
    ref,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    style: [fieldLine.idle, focused ? fieldLine.on : null, size],
  };
}

export const fieldLine = StyleSheet.create({
  idle: {
    backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0,
    borderBottomWidth: LINE, borderBottomColor: colors.edge,
    paddingHorizontal: 0, paddingTop: space.s, paddingBottom: space.s, minHeight: TARGET,
  },
  // One point thicker, and one point less room under the text, so that nothing moves.
  on: { borderBottomWidth: LINE_ON, borderBottomColor: colors.link, paddingBottom: space.s - (LINE_ON - LINE) },
});
