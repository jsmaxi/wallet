# Fee sponsor

A small service that pays the network fees for the wallet. A smart wallet cannot pay fees itself, so something else has to send its transactions. This service does that, and only for requests that pass its rules.

**Test network only.** The network is not a setting. This service cannot be pointed at the public network by changing its configuration.

Not audited. Use at your own risk. Not associated with the Stellar Development Foundation.

## What it does

The app sends one contract call together with the wallet's signed authorization. The service then:

1. checks that the caller is the app and is within the request limit
2. checks the call against the rules below, before it reads anything from the network
3. lets the network preview the call, which also runs the wallet's own signature check
4. checks the cost against the fee limit
5. signs the transaction with the paying account, submits it and answers with the transaction hash

The app follows the transaction by its hash. The service keeps no user data.

## What it pays for

Five things, and nothing else:

- **A token transfer out of a wallet.** The token must be on the list: XLM, the project's test token, Circle's test USDC and EURC, and any token named in `EXTRA_TOKENS`. A token that is not on the list is paid for when it is a classic asset, which the sponsor reads from the network: the address must hold the network's built-in asset contract. That contract is the network's own code, the same for every asset, so the transfer runs nothing an issuer wrote. A token that is someone's own contract is never paid for unless it is listed. The paying wallet must run the approved wallet code. The request must carry exactly one authorization, by that wallet, for exactly that transfer.
- **A claim of test tokens.** A call to `claim` on the project's test token, [contracts/test-token/](../../contracts/test-token/), with one argument. The receiving address must be a wallet that runs the approved wallet code. The request must carry no authorization at all, because a claim asks nobody's approval. Only that one token: a `claim` function on any other contract is never paid for.
- **A wallet changing its own rules.** A call to `add_context_rule` or `remove_context_rule` on a wallet, authorized once by that same wallet for exactly that call. The wallet must run the approved wallet code. A new rule may attach the spending-limit policy and no other policy, because attaching a policy runs that policy's code in the paid transaction. This is how the app sets and removes a spending limit.
- **A permission to spend a token.** A call to `approve` on a token of the list, with its four arguments, given by a wallet that runs the approved wallet code and authorized once by that same wallet for exactly that call. Whether the permission is wise is not the sponsor's question. The wallet app reviews that before the passkey is asked, and stops an unlimited one.
- **A trade on the test pool.** A call to `swap` on the project's test pool, [contracts/test-pool/](../../contracts/test-pool/), with its four arguments, made by a wallet that runs the approved wallet code and authorized once by that same wallet for exactly that call, with no further calls under it. Only the pool named in the settings: a `swap` function on any other contract is never paid for. The pool's address is `swapPool` in `src/settings.ts`. With `null` there no swap is paid.
- **Creating a wallet** the way the app creates one: the approved wallet code, one passkey, the approved passkey verifier, an address that belongs to that passkey, no extra rules attached.

Everything else is refused: other functions, other tokens, other code, more than one authorization, an authorization that covers further calls, and any authorization "by the account that sends the transaction". That last one would be an authorization by the paying account itself, so it is never accepted.

Before signing, the service also checks that the transaction carries exactly the authorizations that came with the request. A claim came with none. If the network's preview added one, for example by the paying account, the transaction is not signed.

A refused request costs the paying account nothing. So does a request that the network's preview says would fail, such as a repeated request or a bad signature.

## Routes

| Route | Answer |
|---|---|
| `GET /sponsor` | Status: the network, the paying account's public address, the fee limit. `GET /` answers the same |
| `POST /sponsor` | Body `{ "func": "...", "auth": ["..."] }` in base64. Answers `202` with `{ "hash": "..." }`, or an error |

A host may serve the service under a longer address, such as `/api/sponsor`. Any address that ends in `/sponsor` works.

Errors look like `{ "error": { "code": "...", "message": "..." } }`. Codes: `not-covered`, `token-not-covered`, `wallet-code-not-covered`, `authorization-not-accepted`, `fee-too-high`, `origin-not-allowed` (all 403), `bad-request` (400 or 413), `would-fail` (422), `over-limit` (422, the wallet's spending-limit contract refused the payment), `busy` (429 or 503), `not-accepted` (502), `sponsor-unavailable` (503).

## Settings

| Setting | Meaning | Default |
|---|---|---|
| `SPONSOR_SECRET` | Secret key of the paying account. Required | none |
| `ALLOWED_ORIGINS` | Origins of the app that may call, separated by commas. Required | none, so nothing may call |
| `MAX_FEE_STROOPS` | The most one request may cost. 10,000,000 stroops are 1 XLM | `5000000` |
| `CLASSIC_ASSETS` | Set to `off` to stop paying for transfers of classic assets that are not on the list | on |
| `EXTRA_TOKENS` | More token contracts to pay transfers for, besides XLM, the test token and Circle's test USDC and EURC. Claims on them are not paid for | none |
| `RATE_PER_CLIENT` | Requests one caller may make in a window | `30` |
| `RATE_OVERALL` | Requests all callers together may make in a window | `600` |
| `RATE_WINDOW_SECONDS` | Length of a window | `600` |
| `RPC_URL` | Another test network RPC server | the public one |

`SPONSOR_SECRET` belongs in the host's secret store. Never put it in a file in this repository, in a command that ends up in shell history, or in a log.

## Run it for development

In the cloud development environment, after `pnpm install`:

```sh
pnpm sponsor
```

It listens on port 8787. With no `SPONSOR_SECRET` it makes a throwaway test account, lets the public faucet fund it and uses that. The key stays in memory and is gone when the server stops.

To use it from the app, see "Fee sponsor" in [apps/mobile/README.md](../../apps/mobile/README.md).

## Deploy on Vercel

One Vercel project serves the app and the sponsor from the same address. The app is the static web build. The sponsor is the function [api/sponsor.mjs](../../api/sponsor.mjs), reached at `/api/sponsor`. The project file is [vercel.json](../../vercel.json).

What the build does on Vercel:

1. `pnpm install --frozen-lockfile`, then `pnpm build:api`. That writes the service as plain JavaScript to `services/api/dist/`, using Node's own type removal. Nothing extra is installed for it
2. `pnpm build:vercel`. That exports the app with the sponsor's address set to `/api`

Steps, once:

1. **Make the paying account.** On your own machine, with the Stellar CLI:

```sh
stellar keys generate sponsor-testnet --network testnet --fund
stellar keys secret sponsor-testnet
```

   The second command prints the secret key. Copy it straight into Vercel in step 3. Do not paste it anywhere else.

2. **Create the project.** In Vercel, import this repository as a new project. Keep the repository root as the root directory. The project file sets everything else.
3. **Add two environment variables** in the project's settings, for all environments:
   - `SPONSOR_SECRET`: the secret key from step 1. Mark it as sensitive
   - `ENABLE_EXPERIMENTAL_COREPACK`: `1`. It makes Vercel use the pnpm version pinned in `package.json`
4. **Deploy**, then check:
   - `/api/sponsor` on the project's address shows the status, with `"network": "testnet"`
   - the app opens at the project's address, a wallet can be created, and a payment shows "The sponsor" under "FEE PAID BY" in the review's details

Optional: add `EXPO_PUBLIC_SUPPORT_URL` with the full `https` address where people report questions and faults, such as the repository's issue list. The app then shows a **Support** line in the wallet panel that opens it. Without the variable the line is not there. It is read when the app is built, so redeploy after setting it.

Optional: add `EXPO_PUBLIC_DEMO_SITE_URL` with the `https` address of the demo site (`demo/dapp`), and nothing after the site's name. The first screen of an open wallet then shows **Try it on a site**, whose button opens the demo site in a new tab, set to this wallet. Without the variable the part is not there. It needs a redeploy as well.

The function allows calls from the project's own addresses, which Vercel provides. `ALLOWED_ORIGINS` is only needed for a further address, such as a custom domain.

A passkey belongs to the address it was created on. Wallets made on the project's address open only there. Use the production address for anything you want to keep, because every preview deployment has an address of its own.

To stop the sponsor at once, remove `SPONSOR_SECRET` and redeploy. The function then answers that it is not set up, and the app says the sponsor is not available.

## Tests

```sh
pnpm test
```

The rules have unit tests in `src/rules.test.ts`. They need Node only, and `pnpm test:quick` runs them without an install.

Three more files need the SDK, so they run after `pnpm install`. `src/read.test.ts` covers how a request is taken apart. `src/sponsor.test.ts` covers the service's answers up to the point where it would reach the network. `src/settings.test.ts` covers the settings.

## Where things are

| File | Role |
|---|---|
| `src/rules.ts` | The rules, the request limit and the settings helpers. Plain data in, a decision out. No network, no dependencies |
| `src/read.ts` | Turns a request into the plain facts the rules decide on. Anything it does not recognise is refused |
| `src/sponsor.ts` | The service itself: a function from a web request to a web response |
| `src/settings.ts` | Builds the configuration from the host's settings, with the test network's values |
| `dev-server.mjs` | Runs the service locally with Node's own web server |
| `build.mjs` | Writes the service as plain JavaScript to `dist/`, for the host |
| `../../api/sponsor.mjs` | The entry point on Vercel. It names the caller and the allowed origins, and hands the request to the service |

The service is written against the web's standard request and response, so the same code runs on the host and in the development server.

## Limits of this version

- One paying account, so transactions go out one at a time. Enough for a demo, not for many users at once
- The request limit is counted in memory, per running copy of the service. The host may run several copies, so the limit is a brake, not a guarantee. A shared counter is needed before real use
- No check of the device or the app build. Those belong to a later step, before any use with real funds
