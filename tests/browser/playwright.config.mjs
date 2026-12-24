// Browser tests of the built wallet and of the demo site.
//
// They run in the repository's checks (.github/workflows/browser.yml) or in a cloud development
// environment, not on a personal computer. See README.md in this folder.
//
// Two servers are started for a run, both with Node's built-in modules only:
//   the wallet as built by `pnpm build:web`, on port 8082
//   the demo site, on port 4180, told where the wallet is
import { defineConfig } from '@playwright/test';

const WALLET = 'http://localhost:8082';
const DEMO = 'http://localhost:4180';

// Tests marked @testnet create a real wallet on the Stellar test network with a simulated passkey.
// They depend on the test network's faucet and fees, so they run only when asked for.
const withTestnet = process.env.RUN_TESTNET === 'true';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  grepInvert: withTestnet ? undefined : /@testnet/,
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    browserName: 'chromium',
    // A phone held upright: the size the wallet is made for first.
    viewport: { width: 390, height: 844 },
    baseURL: WALLET,
    trace: 'off',
  },
  metadata: { wallet: WALLET, demo: DEMO },
  webServer: [
    {
      command: 'node ../../apps/mobile/serve-dist.mjs 8082',
      url: 'http://127.0.0.1:8082',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'node ../../demo/dapp/serve.mjs 4180',
      url: 'http://127.0.0.1:4180',
      env: { WALLET_URL: WALLET },
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
