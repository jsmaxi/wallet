// Entry point of the fee sponsor on Vercel: /api/sponsor.
// The service itself lives in services/api. This file only connects it to the host.
// It imports the plain JavaScript that `pnpm build:api` writes during the install step.
import { configFromSettings } from '../services/api/dist/settings.js';
import { createSponsor } from '../services/api/dist/sponsor.js';

let handle = null;

function sponsor() {
  if (handle) return handle;
  // The app and this function are served from the same project, so the project's own
  // addresses are the origins that may call. The host provides them without the scheme.
  const own = [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL]
    .filter(Boolean).map((host) => `https://${host}`);
  const listed = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  handle = createSponsor(configFromSettings(
    { ...process.env, ALLOWED_ORIGINS: [...new Set([...own, ...listed])].join(',') },
    {
      // The host sets this header itself and replaces whatever the caller sent.
      clientOf: (request) => request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown',
      log: (line) => console.log(line),
    },
  ));
  return handle;
}

export default {
  async fetch(request) {
    let run;
    try {
      run = sponsor();
    } catch (error) {
      // A missing or wrong setting. The message names the setting, never its value.
      console.error(`Sponsor not configured: ${error instanceof Error ? error.message : 'unknown reason'}`);
      return new Response(
        JSON.stringify({ error: { code: 'sponsor-unavailable', message: 'The sponsor is not set up yet.' } }),
        { status: 503, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } },
      );
    }
    return run(request);
  },
};
