// Settings that come from the build, not from the person using the app.

// The app's build tool replaces `process.env.EXPO_PUBLIC_…` with the value it was started with.
// Outside such a build there is no `process` at all, which is why reading it is guarded.
declare const process: { env: { EXPO_PUBLIC_SPONSOR_URL?: string } };

function sponsorUrl(): string | null {
  let value: string | undefined;
  try {
    value = process.env.EXPO_PUBLIC_SPONSOR_URL;
  } catch {
    value = undefined;
  }
  const trimmed = (value ?? '').trim().replace(/\/+$/, '');
  // A full web address, or a path on the app's own address such as "/api".
  // Anything else leaves the sponsor switched off.
  return /^https?:\/\/[^\s/]+/.test(trimmed) || /^\/[\w\-/]+$/.test(trimmed) ? trimmed : null;
}

/** The wallet app's version, as in this folder's package.json. Changed by hand, together with it. */
export const APP_VERSION = '0.1.0';

/** Address of the fee sponsor service. Null when none is set: then a test account in this browser pays. */
export const SPONSOR_URL: string | null = sponsorUrl();
