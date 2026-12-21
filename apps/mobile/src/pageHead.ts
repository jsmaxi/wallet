// What the browser shows around the app: the page's title and icon, the colour of the browser's own
// bars, and the ground behind the app. Set once from code when the app starts, so that it needs no
// image files and no build step.
import { Platform } from 'react-native';
import { FAVICON, drawingUri } from './brand';
import { colors } from './theme';

const PAGE_TITLE = 'JAYX Wallet';

/**
 * Font files the app serves itself from its own address. Empty until the files are in the
 * repository: the device's own typeface shows meanwhile. Nothing is ever loaded from another site.
 */
const FONT_FACES: { family: string; file: string; weights: string }[] = [];

export function setPageHead(): void {
  if (Platform.OS !== 'web') return;
  const page = (globalThis as any).document;
  if (!page || !page.head) return;

  page.title = PAGE_TITLE;

  // Lets the app draw under a notch and the home bar. The screens then keep their content clear of them.
  const viewport = one(page, 'meta[name="viewport"]', 'meta', { name: 'viewport' });
  const current = String(viewport.getAttribute('content') ?? 'width=device-width, initial-scale=1');
  if (!current.includes('viewport-fit')) viewport.setAttribute('content', `${current}, viewport-fit=cover`);

  one(page, 'meta[name="theme-color"]', 'meta', { name: 'theme-color' }).setAttribute('content', colors.ink);
  one(page, 'meta[name="color-scheme"]', 'meta', { name: 'color-scheme' }).setAttribute('content', 'dark');

  const icon = one(page, 'link[rel~="icon"]', 'link', { rel: 'icon' });
  icon.setAttribute('type', 'image/svg+xml');
  icon.setAttribute('href', drawingUri(FAVICON));

  const faces = FONT_FACES.map((face) =>
    `@font-face{font-family:"${face.family}";src:url("/fonts/${face.file}") format("woff2");font-weight:${face.weights};font-style:normal;font-display:swap}`);
  const style = one(page, 'style[data-jayx]', 'style', { 'data-jayx': 'page' });
  style.textContent = [
    ...faces,
    // The ground behind the app, seen when a page is pulled past its end.
    `html,body{background-color:${colors.ink}}`,
    // A clear ring on whatever the keyboard has reached. A press with a finger or the mouse shows none.
    `:focus-visible{outline:2px solid ${colors.link};outline-offset:2px}`,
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
