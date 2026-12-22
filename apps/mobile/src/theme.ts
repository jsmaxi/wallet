// The look in one place: every colour, type size, distance and time the app uses.
// Shared parts and screens read these names and hold no raw colour of their own.
// The measured contrast of each pair is listed in docs/10-brand.md.
import { Platform } from 'react-native';

const web = Platform.OS === 'web';

export type Scheme = 'dark' | 'light';

// Five colours carry the look: the red of the logo, Ultramarine, black, white and grey.
// Grey comes in steps, so that a card, a line and a quiet text can each be told from the ground.
// The red is the logo's own, in the form the brand gives for a dark and for a light ground.
// Ultramarine is the app's own blue, deeper than the blue of the logo, which stays in the logo.
// It fills the main button. Text that can be pressed is a plainer blue, so that it reads as blue and not as violet.
const DARK = {
  // Ground, from the page to what lies on it.
  ink: '#000000',
  card: '#141414',
  raised: '#1F1F1F',
  line: '#2E2E2E',
  /** The outline of a field, a choice or a quiet button: 3 to 1 or more against the ground. */
  edge: '#757575',

  // Text on that ground, strongest first.
  text: '#FFFFFF',
  soft: '#CFCFCF',
  faint: '#A8A8A8',
  dim: '#8F8F8F',
  /** White that stays white: text on the blue of the main action, and the paper of a QR code. */
  white: '#FFFFFF',

  /** Ultramarine: the one colour of the main action. Lifted a little here, so that the button stands off the dark ground. */
  action: '#3F4CF5',
  /** A clear blue for text that can be pressed and for the chosen option. */
  link: '#78A2FF',
  /** A button that is not the main action, and the text on it. */
  button: '#2E2E2E',
  buttonText: '#FFFFFF',

  /** Laid over the page while the wallet panel is open over it. */
  cover: 'rgba(0, 0, 0, 0.7)',

  // Colours that carry a meaning: for each the ground, the edge (the bar down a notice's side) and the mark.
  doneGround: '#1F1F1F', doneEdge: '#78A2FF', doneMark: '#78A2FF',
  infoGround: '#1F1F1F', infoEdge: '#5A5A5A', infoMark: '#CFCFCF',
  cautionGround: '#1F1F1F', cautionEdge: '#FFFFFF', cautionMark: '#FFFFFF',
  stopGround: '#1F1F1F', stopEdge: '#F2495C', stopMark: '#F2495C',
};

const LIGHT: typeof DARK = {
  ink: '#FFFFFF',
  card: '#F4F4F4',
  raised: '#EBEBEB',
  line: '#D4D4D4',
  edge: '#767676',

  text: '#000000',
  soft: '#2B2B2B',
  faint: '#555555',
  dim: '#6A6A6A',
  white: '#FFFFFF',

  action: '#2B2FD9',
  link: '#1A46CC',
  button: '#E2E2E2',
  buttonText: '#000000',

  cover: 'rgba(0, 0, 0, 0.45)',

  doneGround: '#EBEBEB', doneEdge: '#1A46CC', doneMark: '#1A46CC',
  infoGround: '#EBEBEB', infoEdge: '#A8A8A8', infoMark: '#2B2B2B',
  cautionGround: '#EBEBEB', cautionEdge: '#000000', cautionMark: '#000000',
  // Red words are not set on this ground: the red would fall below 4.5 to 1. The red is the bar.
  stopGround: '#EBEBEB', stopEdge: '#D7263D', stopMark: '#D7263D',
};

export type ColorName = keyof typeof DARK;

/** Every colour of both schemes, by name. */
export const palettes: Record<Scheme, Record<ColorName, string>> = { dark: DARK, light: LIGHT };

const VARIABLE = '--jx-';

/**
 * In the browser a colour is a name the page gives a value to, so that the whole app changes scheme
 * at once and no screen has to be drawn again. A native build has no such names and gets the dark values.
 */
const named = (name: ColorName): string => (web ? `var(${VARIABLE}${name})` : DARK[name]);

/** The page's style rule that gives every colour name its value in one scheme. */
export function paletteRule(selector: string, scheme: Scheme): string {
  const values = palettes[scheme];
  return `${selector}{${(Object.keys(values) as ColorName[]).map((name) => `${VARIABLE}${name}:${values[name]}`).join(';')}}`;
}

export const colors = {
  ink: named('ink'), card: named('card'), raised: named('raised'), line: named('line'), edge: named('edge'),
  text: named('text'), soft: named('soft'), faint: named('faint'), dim: named('dim'), white: named('white'),
  action: named('action'), link: named('link'), button: named('button'), buttonText: named('buttonText'),
  cover: named('cover'),
};

/**
 * Colours that carry a meaning. Each is always shown together with a word or a sign, never alone:
 * with five colours a caution and a note differ by their word, their sign and the weight of their edge.
 * Red means stop and nothing else.
 */
export const tones = {
  done: { ground: named('doneGround'), edge: named('doneEdge'), mark: named('doneMark') },
  info: { ground: named('infoGround'), edge: named('infoEdge'), mark: named('infoMark') },
  caution: { ground: named('cautionGround'), edge: named('cautionEdge'), mark: named('cautionMark') },
  stop: { ground: named('stopGround'), edge: named('stopEdge'), mark: named('stopMark') },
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
