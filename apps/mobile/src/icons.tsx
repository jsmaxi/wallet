// The app's own small line icons: drawn here as text, shown as images, nothing loaded from anywhere
// and no icon library. Each is a few strokes on a 24 by 24 grid. An icon never stands alone for a
// meaning: a button made of one carries a spoken label and a title that shows on hover.
import { Image, Pressable, StyleSheet } from 'react-native';
import { useScheme } from './appearance';
import { TARGET, colors, palettes, radius } from './theme';
import type { ColorName } from './theme';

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
  'sign-out': '<path d="M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4"/><path d="M15 8l4 4-4 4M19 12H9"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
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
 * A button that shows only an icon. `label` is what it does, in words: read out by a screen reader
 * and shown as the title when a pointer rests on it.
 */
export function IconButton({ icon, label, onPress, disabled = false, size = 28 }: {
  icon: IconName; label: string; onPress: () => void; disabled?: boolean; size?: number;
}) {
  return (
    <Pressable
      // The browser's own hover title. A native build has no such thing and keeps the spoken label.
      ref={(node: any) => { if (node && typeof node.setAttribute === 'function') node.setAttribute('title', label); }}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.down, disabled && styles.off]}
    >
      <Icon name={icon} size={size} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: TARGET + 4, height: TARGET + 4, alignItems: 'center', justifyContent: 'center', borderRadius: radius.l },
  down: { backgroundColor: colors.raised },
  off: { opacity: 0.4 },
});
