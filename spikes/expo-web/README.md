# Expo web spike (step C)

Question this answers: does the passkey → smart account → fee-paid transfer flow still work when the Stellar kit is **bundled by Expo** and the screen is drawn with **React Native components** on the web?

- Same flow as `spikes/smart-account/`, testnet only, unaudited
- Fees are paid by a throwaway testnet account made in the page. Nothing secret is in the repo
- Meant to be installed and run **inside a GitHub Codespace**, not on a personal computer

## Run it

1. Push this folder and `.devcontainer/` to GitHub
2. On the repository page: **Code → Codespaces → Create codespace on main** (the smallest machine is enough)
3. In the Codespace terminal:

   ```sh
   cd spikes/expo-web
   npm install
   npm run web
   ```

4. Open the **Ports** tab, find port **8081**, open it in the browser (globe icon). Stay signed in to GitHub in that browser and leave the port **private**
5. Press steps 1 to 4. Steps 2 and 4 ask for the device passkey (on Windows: Windows Hello)
6. Press **Copy report**

**Pass:** the verdict says "Works under Expo web" and the first card says "All code came from this address".

## If the dev server page stays blank or will not load

Test the exported build instead (this is also closer to what gets deployed):

```sh
npm run build:web
npm run serve:web
```

Then open port **8082** from the Ports tab.

## Known things to try if the bundler stops

- **"Unable to resolve module @creit-tech/stellar-wallets-kit"**: this is an optional part of the kit that the test does not use. Create `metro.config.js` next to `package.json`:

  ```js
  const { getDefaultConfig } = require('expo/metro-config');

  const config = getDefaultConfig(__dirname);
  config.resolver.resolveRequest = (context, moduleName, platform) =>
    moduleName.startsWith('@creit-tech/stellar-wallets-kit')
      ? { type: 'empty' }
      : context.resolveRequest(context, moduleName, platform);

  module.exports = config;
  ```

- **Warnings about package versions**: `npx expo install --check` lists what Expo expects
- **Anything else**: copy the first error from the terminal or the browser page. That error is the result of the spike

## Safety notes

- `.npmrc` here stops dependencies from running install scripts
- Top-level versions are fixed in `package.json`. Deeper dependencies are chosen by npm at install time (no lockfile yet)
- A Codespace can write to the repository it was opened from. Treat it as throwaway: do not push from it without reading `git status` and the diff, and **delete the Codespace** when the test is done
- Expo telemetry is switched off in `.devcontainer/devcontainer.json`
- The passkey made in this test is tied to the Codespace's address and is useless afterwards. It can be deleted from the device's passkey list

## Files

| File | Purpose |
|---|---|
| `App.tsx` | The whole test: one screen, four steps, a verdict and a report |
| `index.ts` | Entry point |
| `package.json`, `app.json`, `tsconfig.json`, `.npmrc` | Project settings (Expo SDK 58) |
| `serve-dist.mjs` | Serves the exported build, using Node built-ins only |
