// The look in one place: every colour, type size, distance and time the app uses.
// Shared parts and screens read these names and hold no raw colour of their own.
// The measured contrast of each pair is listed in docs/10-brand.md.
import { Platform } from 'react-native';
import type { ViewStyle } from 'react-native';

const web = Platform.OS === 'web';

export type Scheme = 'dark' | 'light';

// Five colours carry the look: the red of the logo, Ultramarine, black, white and grey.
// The page is one ground. Its parts are told apart by a thin line and by space, not by a grey panel.
// A grey ground is kept for three things: a message, something chosen or held down, and a layer over the page.
// Nothing is drawn with depth but the coin of an asset, unless the person chose the 3D look in the
// display settings: then buttons stand up from the page and the icons on the main ones sit on small coins.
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
  /** Green, for one thing only: the dot beside what is in use right now. Never the only sign: the words say it too. */
  live: '#3DD68C',

  /** Ultramarine: the one colour of the main action, and there is one such action on a screen. Lifted a little here, so that the button stands off the dark ground. */
  action: '#3F4CF5',
  /** A clear blue for text that can be pressed and for the chosen option. */
  link: '#78A2FF',
  /** The ground of a small plain button on the test screen, and the text on any button that is not the main action. */
  button: '#2E2E2E',
  buttonText: '#FFFFFF',
  // The 3D look: the top and the foot of a button's face, and the edge that shows under it.
  actionTop: '#5560FA', actionLow: '#3540E0', actionEdge: '#1B2187',
  buttonTop: '#3D3D3D', buttonLow: '#292929', buttonEdge: '#1A1A1A',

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
  live: '#1A8F4C',

  action: '#2B2FD9',
  link: '#1A46CC',
  button: '#E2E2E2',
  buttonText: '#000000',
  actionTop: '#4347EC', actionLow: '#2327C4', actionEdge: '#14177A',
  buttonTop: '#F4F4F4', buttonLow: '#DCDCDC', buttonEdge: '#A3A3A3',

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
  text: named('text'), soft: named('soft'), faint: named('faint'), dim: named('dim'), white: named('white'), live: named('live'),
  action: named('action'), link: named('link'), button: named('button'), buttonText: named('buttonText'),
  actionTop: named('actionTop'), actionLow: named('actionLow'), actionEdge: named('actionEdge'),
  buttonTop: named('buttonTop'), buttonLow: named('buttonLow'), buttonEdge: named('buttonEdge'),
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
  /** The one figure a screen is about, in three steps: the longer the figure, the smaller it is set. */
  hero: 56, heroLong: 44, heroLonger: 34,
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

// ---- Depth ----
// For the 3D look, which a person chooses in the display settings. The flat look uses none of this.
// Buttons and icons are drawn as things that stand up from the page, the way the coins in front of
// the balances do: a face that is lighter at the top, an edge that shows under it, a little gloss.
// A pressed button sinks by most of its edge. It is drawn with the page's own style language, so it
// costs no image. A native build has no such language here and keeps the flat face.

/** How far a button stands up, and so how much room it needs under it. */
export const LIFT = 4;

const drawn = (style: Record<string, unknown>): ViewStyle => (web ? style : {}) as ViewStyle;
const face = (top: string, low: string): string =>
  `linear-gradient(180deg, rgba(255,255,255,0.14), rgba(255,255,255,0) 46%), linear-gradient(180deg, ${top}, ${low})`;
const edge = (color: string, depth: number): string =>
  `0 ${depth}px 0 ${color}, 0 ${depth + 2}px ${depth * 2 + 2}px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.2)`;
const sunk = { transform: [{ translateY: LIFT - 1 }] };

/** The looks of a raised button: at rest, and while it is held down. `quiet` is an outline that stands up a little. */
export const raised = {
  main: drawn({ backgroundImage: face(colors.actionTop, colors.actionLow), boxShadow: edge(colors.actionEdge, LIFT) }),
  mainDown: drawn({ boxShadow: edge(colors.actionEdge, 1), ...sunk }),
  plain: drawn({ backgroundImage: face(colors.buttonTop, colors.buttonLow), boxShadow: edge(colors.buttonEdge, LIFT) }),
  plainDown: drawn({ boxShadow: edge(colors.buttonEdge, 1), ...sunk }),
  quiet: drawn({ boxShadow: `0 ${LIFT - 1}px 0 ${colors.line}` }),
  quietDown: drawn({ boxShadow: `0 1px 0 ${colors.line}`, transform: [{ translateY: LIFT - 2 }] }),
};

/** The colours of one small coin that carries an icon. */
export type CoinColors = {
  light: string; base: string; dark: string; edgeTop: string; edgeLow: string; rim: string;
  sign: string; under: string; underOpacity: number;
};
/** `plain` is a grey coin, `paper` a white one with a blue sign. Neither is in colour: a coin in colour means an asset. */
export type CoinFace = 'plain' | 'paper';

export const coins: Record<Scheme, Record<CoinFace, CoinColors>> = {
  dark: {
    plain: { light: '#8C8C8C', base: '#555555', dark: '#363636', edgeTop: '#303030', edgeLow: '#181818', rim: 'rgba(255,255,255,0.2)', sign: '#FFFFFF', under: '#0D0D0D', underOpacity: 0.5 },
    paper: { light: '#FFFFFF', base: '#ECECF4', dark: '#C4C6DA', edgeTop: '#9EA1C4', edgeLow: '#6F7299', rim: 'rgba(255,255,255,0.7)', sign: '#2B2FD9', under: '#FFFFFF', underOpacity: 0.8 },
  },
  light: {
    plain: { light: '#FFFFFF', base: '#E4E4E4', dark: '#BABABA', edgeTop: '#989898', edgeLow: '#6C6C6C', rim: 'rgba(255,255,255,0.7)', sign: '#141414', under: '#FFFFFF', underOpacity: 0.8 },
    paper: { light: '#FFFFFF', base: '#ECECF4', dark: '#C4C6DA', edgeTop: '#9EA1C4', edgeLow: '#6F7299', rim: 'rgba(255,255,255,0.7)', sign: '#2B2FD9', under: '#FFFFFF', underOpacity: 0.8 },
  },
};
