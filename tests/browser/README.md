# Browser tests

Tests that open the built wallet and the demo site in a real browser and press what a person would press. They cover what the unit tests cannot: the screens themselves, the Back button, a reload, the frame notice, and the second window a site opens to ask the wallet.

They run in the repository's checks, in the workflow `.github/workflows/browser.yml`, and can be run in a cloud development environment. They are not meant to be run on a personal computer: the test tool downloads a browser of its own.

## What is tested

| File | What it covers | Needs |
|---|---|---|
| `wallet-signed-out.spec.mjs` | The first screen, the network chooser, the name field, About with Back and a reload, Terms and Privacy, the notice inside a frame, dark and light | Nothing |
| `demo-site.spec.mjs` | The demo site's page, its theme, its lower bar, and a request to the wallet in a second window that is refused or closed | Nothing |
| `testnet-wallet.spec.mjs` | Create a wallet with a simulated passkey, get test funds, reload, share the address with the demo site, sign out and sign in | The Stellar test network |

The third file is left out of an ordinary run. It depends on the test network, its faucet and the fees of the day, so a failure there can be the network's and not the wallet's. It runs when asked for.

## How the tool is kept apart

- This folder is not part of the pnpm workspace. Installing the wallet never fetches the test tool.
- The tool is one package, `@playwright/test`, at one exact version. It brings two more packages by the same publisher and nothing else. `package-lock.json` holds the checksum of all three.
- Install scripts are switched off for the install.

## Run them in a cloud development environment

From the repository root, build the wallet first. The tests open the built files, not the development server.

```sh
pnpm install
pnpm build:web
```

Then, in this folder:

```sh
cd tests/browser
npm ci --ignore-scripts
npx playwright install --with-deps chromium
npx playwright test
```

With the test network included:

```sh
RUN_TESTNET=true npx playwright test
```

The run starts two small servers by itself and stops them at the end: the built wallet on port 8082 and the demo site on port 4180. Both use Node's built-in modules only.

## Good to know

- The simulated passkey is a feature of the test browser. It keeps its keys in memory and confirms every request by itself. It says nothing about how a real device behaves, so the hand checks in `apps/mobile/README.md` stay.
- The test-network run builds on a wallet without a fee sponsor. A throwaway key made in the page, funded by the test network's faucet, pays the fees.
- A new test presses controls by the name a screen reader would say. If a button's words change in the app, the test that presses it must change with them.
- To update the tool, change the version in `package.json`, then the three entries in `package-lock.json` (version, address and checksum, as the registry publishes them), and run the workflow.
