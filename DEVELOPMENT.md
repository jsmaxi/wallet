# Development

For developers and contributors. This page lists what you need and the main commands.

The project is a testnet-only prototype. Nothing here touches real funds.

Contribution guidelines will be added later. Until then, please open an issue before starting larger work.

## What you need

- **Node.js 22, version 22.13 or newer.** Version 22 is what the project is developed, checked and hosted with.
- **Corepack**, which ships with Node 22. It fetches the exact pnpm version named in the root `package.json` and verifies its checksum. Do not install pnpm separately.
- **Git.**
- For the wallet screens: a browser with passkey support and a device with a screen lock (fingerprint, face or PIN).

## Set up

From the repository root:

```sh
corepack enable
pnpm --version
pnpm install
```

- `corepack enable` may need administrator rights (`sudo` on Linux and macOS). If you cannot use them, run every command through Corepack instead, for example `corepack pnpm install`.
- `pnpm --version` should print the version named in `package.json` under `packageManager`.
- `pnpm install` installs both packages of the workspace from the lockfile.

## Main commands

All commands run from the repository root.

| Command | What it does |
|---|---|
| `pnpm test` | Runs all unit tests: the engine, the fee sponsor and the demo site. The sponsor's tests that read transaction data need the SDK, so run `pnpm install` first |
| `pnpm test:quick` | Runs the tests that need Node only and no install: the engine, the fee sponsor's rules and the demo site |
| `pnpm typecheck` | Type-checks the engine, the app and the fee sponsor |
| `pnpm web` | Starts the app's development server on port 8081 |
| `pnpm sponsor` | Starts the fee sponsor for development on port 8787 |
| `pnpm build:api` | Writes the fee sponsor as plain JavaScript to `services/api/dist/`. The host runs this |
| `pnpm build:vercel` | Exports the app the way the host does, with the sponsor at `/api` |
| `pnpm build:web` | Exports a static build of the app to `apps/mobile/dist/` |
| `pnpm serve:web` | Serves that static build on port 8082 |
| `pnpm audit` | Lists known security advisories for the dependencies |
| `pnpm install --frozen-lockfile` | Installs exactly what the lockfile says and fails if it is out of date. This is what CI runs |

The quick tests also run without pnpm and without an install:

```sh
node --experimental-strip-types --test "packages/*/src/**/*.test.ts" "services/*/src/rules.test.ts" "demo/tests/*.test.mjs"
```

## Run the app

```sh
pnpm web
```

Then open `http://localhost:8081` in a browser.

- **Passkeys need a secure address.** `localhost` counts as one, and so does any HTTPS address. A plain `http://` address on another host does not.
- **A passkey belongs to the address it was made on.** A wallet created on `localhost:8081` shows up there and nowhere else.
- Wallets live on the Stellar test network, which is reset from time to time.
- The app's own README has a list of things to check by hand: [apps/mobile/README.md](apps/mobile/README.md).

## Dev container

The repository includes a dev container definition in [.devcontainer/](.devcontainer/). It works with GitHub Codespaces and with other tools that read that format. The commands are the same inside it. In that image `corepack enable` needs `sudo`.

When the app runs in a cloud environment, open the forwarded port 8081 and keep it private.

The image is pinned to a digest, so every new environment starts from the same files. It contains Node 22.23.5, and CI uses that exact version too.

## Hosting

The app and the fee sponsor are deployed to Vercel as one project, described by `vercel.json` in the repository root. The steps are in [services/api/README.md](services/api/README.md), section "Deploy on Vercel". The host reads the Node version from `engines` in the root `package.json`, which names version 22.

## Updating pinned versions

Pinned things do not update themselves. That is the point, and it means updates are a deliberate change:

- **Dev container image:** look up the current digest of the `22-bookworm` tag and replace the part after `@` in `.devcontainer/devcontainer.json`. Rebuild the container afterwards.
- **Node in CI:** set `NODE_VERSION` in `.github/workflows/ci.yml` to the Node version inside the new image (`node --version` in the rebuilt container).
- **GitHub actions:** replace the commit after `@` in the workflow and keep the version comment next to it in step.
- **pnpm:** change `packageManager` in the root `package.json`, version and checksum together.
- **Dependencies:** change the exact version in the `package.json`, run `pnpm install`, read the lockfile diff and commit both files together.

## Checks on every push

GitHub Actions runs two jobs for every push to `main` and every pull request, defined in [.github/workflows/ci.yml](.github/workflows/ci.yml):

- **Install, test, type check:** `pnpm install --frozen-lockfile`, `pnpm test`, `pnpm typecheck`.
- **Dependency audit:** `pnpm audit`, which fails on advisories rated high or critical. An advisory that does not apply is listed under `audit.ignore` in `pnpm-workspace.yaml`, with the reason in a comment. Check first whether the affected code exists in the version the lockfile holds. Where a fixed release exists that asks for the same packages, prefer pinning it under `overrides` in the same file, with a comment that says when the line can go. The lockfile has to change with it: run `pnpm install` and commit the result.

Run the same commands before you push.

A second file, [.github/workflows/contracts.yml](.github/workflows/contracts.yml), runs `cargo test --locked` for both contracts. It needs the Rust toolchain and a few minutes, so it runs only when something under `contracts/` changes. It can also be started by hand from the **Actions** tab.

A third file, [.github/workflows/browser.yml](.github/workflows/browser.yml), builds the wallet and runs the browser tests in [tests/browser](tests/browser/README.md) against the built files and the demo site. It runs when the app, the engine, the demo site or the tests change. Started by hand, it has a box that adds a run on the real test network with a simulated passkey. The test tool is installed there from a lockfile of its own, with install scripts off, and is not part of the workspace. Do not run these tests on a personal computer: the tool downloads a browser.

## Where things are

- [packages/core/](packages/core/): the wallet engine. Plain TypeScript with no dependencies and no network code. Its README lists the modules and the code rules.
- [apps/mobile/](apps/mobile/): the app. Network access lives in `src/adapters/`, screens in `src/screens/`.
- [services/api/](services/api/): the fee sponsor, a small service that pays the network fees for requests that pass its rules. Its README lists the rules and the settings.
- [contracts/test-token/](contracts/test-token/): the test token contract, in Rust. It is built and deployed in a cloud environment only. Its README has the steps. It is not part of the pnpm workspace.
- [contracts/test-pool/](contracts/test-pool/): the test pool contract for the demo site's swap example, in Rust. The same rules apply: cloud environment only, steps in its README, not part of the pnpm workspace.
- [demo/dapp/](demo/dapp/): a small demo site that asks the wallet for things, the way any site would. Static files and a server made of Node's built-in modules, with no dependencies. Run it with `node demo/dapp/serve.mjs`. It is not part of the pnpm workspace.
- [docs/](docs/): planning notes. [docs/12-core-plan.md](docs/12-core-plan.md) describes the current step and its progress.
- [spikes/](spikes/): the feasibility tests that came first. They are not part of the app.

## Ground rules

- **Testnet only.** There is no mainnet configuration, on purpose.
- **No secrets in the repository.** No keys, seeds, tokens or personal details in code, tests, docs or commit messages.
- **Dependencies are added sparingly.** Versions are pinned exactly, install scripts are blocked and very new releases are held back for two days. These settings are in `pnpm-workspace.yaml`. Please raise a new dependency in an issue first.
- **The engine stays free of platform code.** It is type-checked without browser or Node typings. Imports carry the full `.ts` file name so that the tests run without a build step.
- **The Stellar SDK and the smart-account library are each imported in one adapter file only.**
- Keep the lockfile in the same commit as any change to a `package.json`.
