// A wallet must not run inside another site's page (a frame): the page around it could cover
// its buttons with its own, or line them up under something else you mean to press. The host
// tells browsers not to show the wallet in a frame at all. This is the same rule kept by the
// app itself, for places where that instruction is not sent, such as a local dev server.

function insideAFrame(): boolean {
  const page = (globalThis as any).window;
  if (!page || !(globalThis as any).document) return false; // not a browser
  try {
    return page.top !== page.self;
  } catch {
    // The browser would not even say. Only a page inside another one gets that answer.
    return true;
  }
}

/** True when this app is being shown inside another page. Decided once, before the first screen. */
export const FRAMED: boolean = insideAFrame();
