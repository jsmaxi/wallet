// What the browser shows around the app: the page's title and icon, the colour of the browser's own
// bars, and the ground behind the app. Set once from code when the app starts, so that it needs no
// image files and no build step.
import { Platform } from 'react-native';
import { FAVICON, drawingUri } from './brand';
import { appearance } from './appearance';
import { colors, paletteRule, palettes } from './theme';
import type { Scheme } from './theme';

const PAGE_TITLE = 'JAYX Wallet';
const SCHEME_ATTRIBUTE = 'data-jayx-scheme';
/**
 * Put on a scrolling part of the page to keep its upright scrollbar in view, also while there is
 * nothing to scroll. A phone that draws its scrollbars over the content decides for itself when
 * to show them. A native build has its own setting for this.
 */
export const ALWAYS_SCROLLBAR = 'data-jayx-scrollbar';
/**
 * Put on the content of a screen: it fades in and settles when the screen comes onto the page, so that
 * a change of screen reads as a change. Short, and left out where the device asks for less movement.
 * Without the rule below nothing is hidden: the content simply stands there.
 */
export const ENTERS = 'data-jayx-enters';
/**
 * Put on a text field. A field shows where the keyboard is by the line under it, which lights up, so
 * the ring drawn around everything else the keyboard reaches is left out there.
 */
export const FIELD = 'data-jayx-field';
const ENTER_MS = 180;

/**
 * Font files the app serves itself from its own address: they lie in this app's public/fonts folder,
 * next to their licence texts. Nothing is ever loaded from another site. Until a file has arrived, and
 * if it never does, the device's own typeface shows.
 */
const FONT_FACES: { family: string; file: string; weights: string }[] = [
  { family: 'Inter', file: 'inter-latin-wght-normal.woff2', weights: '100 900' },
  { family: 'Space Grotesk', file: 'space-grotesk-latin-wght-normal.woff2', weights: '300 700' },
];

export function setPageHead(): void {
  if (Platform.OS !== 'web') return;
  const page = (globalThis as any).document;
  if (!page || !page.head) return;

  page.title = PAGE_TITLE;

  // Lets the app draw under a notch and the home bar. The screens then keep their content clear of them.
  const viewport = one(page, 'meta[name="viewport"]', 'meta', { name: 'viewport' });
  const current = String(viewport.getAttribute('content') ?? 'width=device-width, initial-scale=1');
  if (!current.includes('viewport-fit')) viewport.setAttribute('content', `${current}, viewport-fit=cover`);

  // The scheme: its name on the page, which gives every colour its value, and what the browser's own
  // bars and controls should match. Set now and again whenever the scheme changes.
  const show = (scheme: Scheme) => {
    page.documentElement.setAttribute(SCHEME_ATTRIBUTE, scheme);
    one(page, 'meta[name="theme-color"]', 'meta', { name: 'theme-color' }).setAttribute('content', palettes[scheme].ink);
    one(page, 'meta[name="color-scheme"]', 'meta', { name: 'color-scheme' }).setAttribute('content', scheme);
  };
  show(appearance.getState());
  appearance.subscribe(() => show(appearance.getState()));

  const icon = one(page, 'link[rel~="icon"]', 'link', { rel: 'icon' });
  icon.setAttribute('type', 'image/svg+xml');
  icon.setAttribute('href', drawingUri(FAVICON));

  const faces = FONT_FACES.map((face) =>
    `@font-face{font-family:"${face.family}";src:url("/fonts/${face.file}") format("woff2");font-weight:${face.weights};font-style:normal;font-display:swap}`);
  const style = one(page, 'style[data-jayx]', 'style', { 'data-jayx': 'page' });
  style.textContent = [
    ...faces,
    // Dark is what shows if the page carries no scheme name at all.
    paletteRule(':root', 'dark'),
    paletteRule(`:root[${SCHEME_ATTRIBUTE}="light"]`, 'light'),
    // The ground behind the app, seen when a page is pulled past its end.
    `html,body{background-color:${colors.ink}}`,
    // A clear ring on whatever the keyboard has reached. A press with a finger or the mouse shows none.
    `:focus-visible{outline:2px solid ${colors.link};outline-offset:2px}`,
    `[${FIELD}]:focus,[${FIELD}]:focus-visible{outline:none}`,
    // A scrollbar that stays: thin, in the scheme's own greys, with room kept for it.
    `[${ALWAYS_SCROLLBAR}]{overflow-y:scroll !important;overflow-x:hidden !important;scrollbar-gutter:stable}`,
    `[${ALWAYS_SCROLLBAR}]::-webkit-scrollbar{width:10px}`,
    `[${ALWAYS_SCROLLBAR}]::-webkit-scrollbar-track{background:${colors.raised}}`,
    `[${ALWAYS_SCROLLBAR}]::-webkit-scrollbar-thumb{background:${colors.edge};border-radius:5px;border:2px solid ${colors.raised}}`,
    // A screen's content arriving. The movement ends where the content stands anyway, and leaves nothing behind.
    `@keyframes jayx-enter{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}`,
    `[${ENTERS}]{animation:jayx-enter ${ENTER_MS}ms ease-out}`,
    `@media (prefers-reduced-motion:reduce){[${ENTERS}]{animation:none}}`,
    // For a browser without those parts.
    `@supports not selector(::-webkit-scrollbar){[${ALWAYS_SCROLLBAR}]{scrollbar-width:thin;scrollbar-color:${colors.edge} ${colors.raised}}}`,
  ].join('\n');
}

/** The element the page already has for this, or a new one in its head. */
function one(page: any, find: string, tag: string, attributes: Record<string, string>): any {
  const existing = page.head.querySelector(find);
  if (existing) return existing;
  const made = page.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  page.head.appendChild(made);
  return made;
}
