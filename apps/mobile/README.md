# App

The wallet app: an Expo project with the web target. Right now it can create a wallet with a passkey, keep you signed in after a reload, sign out and sign in again. A build check screen is one link away.

- Testnet only. Not audited, use at your own risk
- Not associated with the Stellar Development Foundation
- Installed and run **inside a cloud development environment**, not on a personal computer

## Run it

1. Push the repository, including `.devcontainer/`
2. On the repository page: **Code → Codespaces → Create codespace on main**. Use a new one so the updated settings are picked up. The smallest machine is enough
3. In its terminal, from the repository root:

   ```sh
   sudo corepack enable
   pnpm --version
   pnpm install
   pnpm test
   pnpm web
   ```

   `sudo` is needed because the image keeps its command links in a system folder. `pnpm --version` should print the version named in the root `package.json`.

4. Open the **Ports** tab, find port **8081** and open it in the browser. Leave the port **private**
5. Walk through the checks below

An existing cloud environment can be reused: `git pull`, then `pnpm install` and `pnpm web`. `pnpm install` changes nothing when `pnpm-lock.yaml` is up to date.

The tests and the type check also run on GitHub for every push and pull request (`.github/workflows/ci.yml`, see the **Actions** tab). A second job checks the dependencies against known security advisories and fails on high or critical ones. In the cloud environment they are only needed when you want the answer before pushing.

## What to check

1. **Create wallet.** The device prompt should open at once. After about ten seconds the wallet opens with a balance of 0.00 XLM
2. **Reload the page.** The same wallet opens again without a prompt
3. **Sign out, then Sign in.** One prompt, the same wallet
4. **A browser that has never seen the wallet.** Sign out, clear the site's data in the browser or open the address in a second browser, then Sign in. One prompt, the same wallet
5. **Close a prompt on purpose.** The page should say that nothing was sent
6. **Build check** (link on the first screen). The verdict says "Workspace works" and the list says "All code came from this address"
7. **Get test funds.** No device prompt. After about fifteen seconds the balance reads 1,000.00 XLM and a note says "1,000 XLM arrived"
8. **Compare with the explorer.** Press "View on the explorer". The XLM balance there should be the same
9. **Reload the page.** The balance is read again and shows the same figure
10. **Get test funds a second time.** The balance reads 2,000.00 XLM
11. **Payment check, prepare.** On Home press "Payment check". Paste an address (a second wallet of yours, or any `G` account you know exists), type a small amount and press Prepare. No device prompt appears. After a few seconds the review shows the amount, the address and "Nothing unusual found" or a note about a first payment
12. **Payment check, confirm.** Press "Confirm with passkey". The device prompt should open at once. After a few seconds the screen says "Confirmed". Under Measurements, the passkey request should be a few milliseconds after the press
13. **Close the prompt on purpose.** Prepare again, press Confirm and close the device prompt. The page says nothing was sent and gets ready again. Confirm once more and let it through
14. **Balance.** Back on Home the balance is lower by exactly what you sent. The wallet paid no fee
15. **A wrong recipient.** Paste the XLM token's own address, `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`. The review says STOP and Confirm stays off
16. **Your own address.** Paste the address of the wallet you are signed in to. The page says it is your own wallet's address and nothing is prepared

If a step fails, press **Details** in the message and copy the text.

Good to know:

- A passkey belongs to the site address it was made on. A new cloud environment has a new address, so wallets made on the old one do not show up there
- The public faucet cannot pay a wallet directly. The page makes a throwaway account, lets the faucet fund it and passes 1,000 test XLM on. Its key is not kept
- The payment check is a test screen. It sends real test XLM. The proper send screens replace it later
- If the faucet refuses, wait a minute and press the button again. It limits how often it pays
- Network fees are paid by a throwaway test account that the page makes for itself. Its key stays in the browser and is worth nothing
- Wallets live on the test network, which is reset from time to time

## If the dev server page stays blank or will not load

Test the exported build instead. It is also closer to what gets deployed.

```sh
pnpm build:web
pnpm serve:web
```

Then open port **8082** from the Ports tab.

## Known things to try

- **`sudo corepack enable` reports an error**: run every command through Corepack instead, for example `corepack pnpm install`. That needs no command links
- **The install stops on a version that is "too new"**: the workspace skips versions published in the last two days. Copy the message. It names the package
- **"Unable to resolve" a file ending in `.ts` inside `packages/core`**: the engine imports its own files with the full file name so that its tests run without a build step. If the bundler rejects that, create `metro.config.js` next to this file:

  ```js
  const { getDefaultConfig } = require('expo/metro-config');

  const config = getDefaultConfig(__dirname);
  config.resolver.resolveRequest = (context, moduleName, platform) =>
    context.resolveRequest(
      context,
      /^\.{1,2}\/.*\.ts$/.test(moduleName) ? moduleName.slice(0, -3) : moduleName,
      platform,
    );

  module.exports = config;
  ```

- **"Unable to resolve module @creit-tech/stellar-wallets-kit"**: an optional part of the smart-account kit that the app does not use. See the snippet in `spikes/expo-web/README.md`
- **Type check**: runs on GitHub for every push. To run it by hand use `pnpm typecheck`, after `pnpm install`. It should print nothing but the two command lines. The exported build in `dist/` is left out of the check on purpose: the checker runs out of stack on a bundled file
- **Anything else**: copy the first error from the terminal or the browser page

## Safety notes

- Settings live in `pnpm-workspace.yaml`: exact versions, a release-age delay, and no dependency may run install scripts
- The package manager version is fixed with a checksum in the root `package.json`
- Delete the cloud environment when the test is done
