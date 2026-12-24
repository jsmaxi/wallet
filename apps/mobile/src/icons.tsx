// The app's own small line icons: drawn here as text, shown as images, nothing loaded from anywhere
// and no icon library. Each is a few strokes on a 24 by 24 grid, in one colour of the scheme in use.
// Icons are flat lines. In the 3D look, which a person may choose in the display settings, the icon of a
// main button sits on a small coin, drawn like the coins in front of the balances. Those coins are white
// or grey: a coin in colour always means an asset.
// An icon never stands alone for a meaning: a button made of one carries a spoken label and a title that shows on hover.
//
// An icon may move a little when it is pressed. That is feedback and nothing else: it says nothing
// that is not also said in words, and it stays still for a person who asked for less movement.
import { useCallback, useRef } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet } from 'react-native';
import { useScheme } from './appearance';
import { useLook } from './prefs';
import { TARGET, coins, colors, motion, palettes, radius } from './theme';
import { useReducedMotion } from './useReducedMotion';
import type { CoinFace, ColorName } from './theme';

const SHAPES = {
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 3l16 18"/>',
  refresh: '<path d="M19 8a8 8 0 1 0 1 4"/><path d="M19 3v5h-5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  key: '<circle cx="8" cy="16" r="4"/><path d="M10.8 13.2L20 4M16.5 7.5l3 3M13.5 10.5l2.5 2.5"/>',
  gauge: '<path d="M4 17a8 8 0 0 1 16 0"/><path d="M12 17l4-6"/><path d="M3 20h18"/>',
  device: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M12 9v6M9 12h6"/>',
  shield: '<path d="M12 3l7 3v5.5c0 4.4-2.9 7.9-7 9.5-4.1-1.6-7-5.1-7-9.5V6l7-3z"/><path d="M9 12l2.2 2.2L15 10.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  warning: '<path d="M12 4.5l8.7 15H3.3z"/><path d="M12 10.5v4M12 17v.01"/>',
  // Six arms that stop short of the middle.
  asterisk: '<path d="M12 3.5v5.3M12 15.2v5.3M14.77 10.4l4.59-2.65M14.77 13.6l4.59 2.65M9.23 10.4L4.64 7.75M9.23 13.6l-4.59 2.65"/>',
  'sign-out': '<path d="M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4"/><path d="M15 8l4 4-4 4M19 12H9"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  send: '<path d="M7 17L17 7M9 7h8v8"/>',
  receive: '<path d="M17 7L7 17M15 17H7V9"/>',
  paste: '<path d="M9 4.5H7a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6.5a2 2 0 0 0-2-2h-2"/><rect x="9" y="2.5" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/>',
  pencil: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z"/><path d="M14.5 6.5l3 3"/>',
  drop: '<path d="M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3z"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  'arrow-down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
  'arrow-up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
  'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15h-.2A1.8 1.8 0 0 1 3 13.2V4.8A1.8 1.8 0 0 1 4.8 3h8.4A1.8 1.8 0 0 1 15 4.8V5"/>',
  book: '<path d="M7 3h11v18H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><circle cx="12" cy="9.5" r="2"/><path d="M8.8 15c.7-1.9 5.7-1.9 6.4 0"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.5-1.2 1-1.2 1.9M12 17h.01"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.4 3 14.6 0 18M12 3c-3 3.4-3 14.6 0 18"/>',
  // What is not built yet: swap, bridge, perps, stocks, NFTs.
  atom: '<circle cx="12" cy="12" r="1.6"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)"/>',
  wallet: '<path d="M5 8V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1"/><rect x="3" y="8" width="18" height="12" rx="2.5"/><path d="M15.5 14h1"/>',
  swap: '<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>',
  bridge: '<path d="M3 17h18M5 17V8M19 17V8M5 8c3 5 11 5 14 0M9 17v-5.6M15 17v-5.6"/>',
  chart: '<path d="M3 17l5-6 4 3 7-8M15 6h4v4"/>',
  bars: '<path d="M6 20V11M12 20V4M18 20v-6"/>',
  hourglass: '<path d="M7 3h10M7 21h10M8 3v3.5a4 4 0 0 0 1.6 3.2L12 12l2.4-2.3A4 4 0 0 0 16 6.5V3M8 21v-3.5a4 4 0 0 1 1.6-3.2L12 12l2.4 2.3a4 4 0 0 1 1.6 3.2V21"/>',
  // Two buildings of different height on one ground line.
  building: '<path d="M3 21h18M5 21V5h8v16M13 21V11h6v10M8 9h2M8 13h2M8 17h2M16 15h.01M16 18h.01"/>',
  percent: '<path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
  vault: '<rect x="3.5" y="4" width="17" height="15" rx="2.5"/><circle cx="12" cy="11.5" r="3.5"/><path d="M12 8v1.2M12 13.8V15M8.5 11.5h1.2M14.3 11.5h1.2M7 19v2M17 19v2"/>',
  gamepad: '<path d="M7.5 7h9a5 5 0 0 1 4.9 6l-.6 3.2a2.3 2.3 0 0 1-4 1.1L15 15.5H9l-1.8 1.8a2.3 2.3 0 0 1-4-1.1L2.6 13A5 5 0 0 1 7.5 7z"/><path d="M7.5 10v3M6 11.5h3M15.5 10.5v.01M17.5 12.5v.01"/>',
  image: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 16l4.5-4.5 4 4 2.5-2.5 5 5"/><circle cx="15" cy="9" r="1.5"/>',
  shrink: '<path d="M4 10h6V4M20 14h-6v6M10 10L3 3M14 14l7 7"/>',
  // A button seen from the front: flat, and standing on an edge.
  flat: '<rect x="4" y="8" width="16" height="8" rx="2.5"/>',
  raised: '<rect x="4" y="5.5" width="16" height="8" rx="2.5"/><path d="M4 13v3a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 16v-3"/>',
  expand: '<path d="M9 3H3v6M15 21h6v-6M3 3l7 7M21 21l-7-7"/>',
  document: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2"/>',
  dollar: '<path d="M12 3v18M16.5 8c-.7-1.5-2.3-2.3-4.4-2.3-2.5 0-4.1 1.2-4.1 3 0 4.2 8.8 2 8.8 6.5 0 1.9-1.8 3.1-4.6 3.1-2.3 0-4-.8-4.7-2.4"/>',
  euro: '<path d="M18 6.6A7 7 0 1 0 18 17.4M4 10.3h9.5M4 13.7h8.5"/>',
  // A list of lines, and a set of cards: the two ways a list of links can be shown.
  rows: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  // A machine that answers for a network: two units, each with its light.
  server: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5v.01M8 16.5v.01M12 7.5h4M12 16.5h4"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 8.5v.01M15.5 8.5v.01M12 12v.01M8.5 15.5v.01M15.5 15.5v.01"/>',
} as const;

export type IconName = keyof typeof SHAPES;

const made = new Map<string, string>();

/** The icon in one colour, as an address an image can show. */
function iconUri(name: IconName, color: string): string {
  const id = `${name} ${color}`;
  let uri = made.get(id);
  if (uri === undefined) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SHAPES[name]}</svg>`;
    uri = `data:image/svg+xml;base64,${(globalThis as any).btoa(svg)}`;
    made.set(id, uri);
  }
  return uri;
}

/** One icon in a colour of the scheme in use. Decoration: what it means is said by the text or the label beside it. */
export function Icon({ name, size = 24, tone = 'text' }: { name: IconName; size?: number; tone?: ColorName }) {
  const scheme = useScheme();
  return <Image source={{ uri: iconUri(name, palettes[scheme][tone]) }} style={{ width: size, height: size }} />;
}

/**
 * The icon on a coin: a shadow, an edge that shows under the face, the face, a rim line, the sign with
 * a copy of itself just under it, and a gloss. The same parts as the token coins, so both read as one family.
 */
function coinUri(name: IconName, face: CoinFace, scheme: 'dark' | 'light'): string {
  const id = `coin ${name} ${face} ${scheme}`;
  let uri = made.get(id);
  if (uri === undefined) {
    const c = coins[scheme][face];
    // The 24-grid sign, made larger and set on the middle of the face.
    const sign = (color: string) => `<g transform="translate(14.6 12.6) scale(1.45)" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${SHAPES[name]}</g>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>`
      + `<linearGradient id="f" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="${c.light}"/><stop offset="0.55" stop-color="${c.base}"/><stop offset="1" stop-color="${c.dark}"/></linearGradient>`
      + `<linearGradient id="e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.edgeTop}"/><stop offset="1" stop-color="${c.edgeLow}"/></linearGradient>`
      + `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.45"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs>`
      + `<ellipse cx="32" cy="59.5" rx="19" ry="2.5" fill="#000000" opacity="0.2"/>`
      + `<circle cx="32" cy="34" r="27" fill="url(#e)"/><circle cx="32" cy="30" r="27" fill="url(#f)"/>`
      + `<circle cx="32" cy="30" r="26.6" fill="none" stroke="#000000" stroke-opacity="0.12" stroke-width="0.8"/>`
      + `<circle cx="32" cy="30" r="24.4" fill="none" stroke="${c.rim}" stroke-width="1"/>`
      + `<g transform="translate(0 1.3)" opacity="${c.underOpacity}">${sign(c.under)}</g>${sign(c.sign)}`
      + `<ellipse cx="32" cy="15.5" rx="19" ry="9.5" fill="url(#g)"/></svg>`;
    uri = `data:image/svg+xml;base64,${(globalThis as any).btoa(svg)}`;
    made.set(id, uri);
  }
  return uri;
}

/** One icon on a small coin, in the scheme in use. Decoration, as `Icon` is. Meant for 24 points and more. */
export function CoinIcon({ name, size = 32, face = 'plain' }: { name: IconName; size?: number; face?: CoinFace }) {
  const scheme = useScheme();
  return <Image source={{ uri: coinUri(name, face, scheme) }} style={{ width: size, height: size }} />;
}

/** How an icon moves when pressed: a short twist and back, one whole turn, or a turn about its upright axis as a coin spins. */
export type Turn = 'nudge' | 'full' | 'flip';

/**
 * The movement of one icon. Put `style` on an `Animated.View` around the icon and call `turn` when
 * it is pressed. A press during the movement starts it again from rest.
 */
export function useTurn(kind: Turn = 'nudge') {
  const still = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;
  const turn = useCallback(() => {
    if (still) return;
    value.stopAnimation();
    value.setValue(0);
    Animated.timing(value, {
      toValue: 1, duration: kind === 'nudge' ? motion.quick * 2 : motion.sheet * 2, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    }).start(({ finished }) => { if (finished) value.setValue(0); });
  }, [still, kind, value]);
  const angle = kind === 'nudge'
    ? value.interpolate({ inputRange: [0, 0.4, 1], outputRange: ['0deg', '28deg', '0deg'] })
    : value.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const style = kind === 'flip' ? { transform: [{ rotateY: angle }] } : { transform: [{ rotate: angle }] };
  return { style, turn };
}

/**
 * A button that shows only an icon. `label` is what it does, in words: read out by a screen reader
 * and shown as the title when a pointer rests on it.
 */
export function IconButton({ icon, label, onPress, disabled = false, size, turn = 'nudge', flat = false }: {
  icon: IconName; label: string; onPress: () => void; disabled?: boolean; size?: number;
  /** A smaller and quieter icon, for a button beside a line of text. It stays a line icon in the 3D look too. */
  flat?: boolean;
  /** How the icon moves when the button is pressed. */
  turn?: Turn;
}) {
  const moving = useTurn(turn);
  // In the 3D look the icon sits on a grey coin, and the coin sinks a little while it is held down.
  const deep = useLook() === '3d' && !flat;
  return (
    <Pressable
      // The browser's own hover title. A native build has no such thing and keeps the spoken label.
      ref={(node: any) => { if (node && typeof node.setAttribute === 'function') node.setAttribute('title', label); }}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={() => { moving.turn(); onPress(); }}
      style={({ pressed }) => [styles.button, pressed && (deep ? styles.sunk : styles.down), disabled && styles.off]}
    >
      <Animated.View style={moving.style}>
        {deep ? <CoinIcon name={icon} size={size ?? 36} face="plain" /> : <Icon name={icon} size={size ?? (flat ? 20 : 22)} tone="soft" />}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: TARGET + 4, height: TARGET + 4, alignItems: 'center', justifyContent: 'center', borderRadius: radius.l },
  // Held down, the button shows the ground of something pressed.
  down: { backgroundColor: colors.raised },
  // The coin has its own edge drawn under it. Held down, it sinks by about that much.
  sunk: { transform: [{ translateY: 2 }] },
  off: { opacity: 0.4 },
});
