// Where the two sites of a test run are. The same values as in playwright.config.mjs.
export const WALLET = 'http://localhost:8082';
export const DEMO = 'http://localhost:4180';

/** Collects what a page reports as broken, so a test can say that nothing was. */
export function watchForFaults(page) {
  const faults = [];
  page.on('pageerror', (error) => faults.push(String(error)));
  return faults;
}
