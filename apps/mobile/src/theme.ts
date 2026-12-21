// The look in one place: every colour, type size, distance and time the app uses.
// Shared parts and screens read these names and hold no raw colour of their own.
// The measured contrast of each pair is listed in docs/10-brand.md.
import { Platform } from 'react-native';

const web = Platform.OS === 'web';

export const colors = {
  // Ground, darkest first. The app is dark throughout.
  ink: '#0B1426',
  card: '#111D36',
  raised: '#16233F',
  line: '#22314F',
  /** The outline of a field, a choice or a quiet button: 3 to 1 or more against the ground. */
  edge: '#5A6F99',

  // Text on that ground, strongest first.
  text: '#F3F5F9',
  soft: '#B9C3D6',
  faint: '#9AA7BD',
  dim: '#7E8BA3',
  white: '#FFFFFF',

  /** Jay blue: the one colour of the main action. */
  action: '#1F64E5',
  /** A lighter Jay for text that can be pressed and for the chosen option. */
  link: '#8FB4FF',

  /** Laid over the page while the wallet panel is open over it. */
  cover: 'rgba(4, 9, 18, 0.64)',
};

/**
 * Colours that carry a meaning. Each is always shown together with a word or a sign.
 * Stop is a red of its own: the brand's Cardinal appears in the logo only, so that red in this
 * wallet means one thing.
 */
export const tones = {
  done: { ground: '#123D2A', edge: '#1F6B49', mark: '#5FE0A2' },
  info: { ground: '#16233F', edge: '#33466B', mark: '#8FB4FF' },
  caution: { ground: '#3D3012', edge: '#7A5F1E', mark: '#FFD479' },
  stop: { ground: '#3A1620', edge: '#7A2A3A', mark: '#FF8A98' },
};

/**
 * Type families. The brand's two faces come first, then the device's own face, which is what shows
 * until a font file has loaded and when there is none (see FONT_FACES in pageHead.ts).
 * A native build takes its families from loaded fonts instead and gets the device's face here.
 */
export const fonts = {
  /** Titles and large amounts. */
  display: web ? '"Space Grotesk", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' : undefined,
  /** Everything else. */
  text: web ? 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' : undefined,
  /** Addresses, codes and technical details. */
  mono: web ? 'ui-monospace, Menlo, Consolas, "Liberation Mono", monospace' : undefined,
};

export const sizes = {
  tiny: 11, small: 12, hint: 13, label: 14, body: 15, input: 16, heading: 17, group: 18,
  unit: 20, second: 26, title: 28, amount: 40,
};

export const weights = { regular: '400', medium: '500', strong: '600', bold: '700' } as const;

/** Figures of equal width, so that amounts line up and do not jump while they change. */
export const figures: { fontVariant: 'tabular-nums'[] } = { fontVariant: ['tabular-nums'] };

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 28 };

export const radius = { s: 6, m: 10, l: 12, xl: 14 };

/** The smallest height and width of anything that can be pressed. */
export const TARGET = 44;

/** Times in milliseconds. Nothing in the app moves for longer than `sheet`. */
export const motion = { quick: 150, sheet: 280 };

/**
 * A distance from a screen edge that also keeps clear of a notch, a rounded corner or the home bar.
 * In the browser the device reports those areas through the page's style language. A native build
 * reads them another way and gets the plain distance here.
 */
export function safe(side: 'top' | 'right' | 'bottom' | 'left', base: number): number {
  if (!web) return base;
  return `calc(${base}px + env(safe-area-inset-${side}, 0px))` as unknown as number;
}
