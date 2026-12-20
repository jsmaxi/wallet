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

Two things, and nothing else:

- **A token transfer out of a wallet.** The token must be on the list. The paying wallet must run the approved wallet code. The request must carry exactly one authorization, by that wallet, for exactly that transfer.
- **Creating a wallet** the way the app creates one: the approved wallet code, one passkey, the approved passkey verifier, an address that belongs to that passkey, no extra rules attached.

Everything else is refused: other functions, other tokens, other code, more than one authorization, an authorization that covers further calls, and any authorization "by the account that sends the transaction". That last one would be an authorization by the paying account itself, so it is never accepted.

A refused request costs the paying account nothing. So does a request that the network's preview says would fail, such as a repeated request or a bad signature.

## Routes

| Route | Answer |
|---|---|
| `GET /` | Status: the network, the paying account's public address, the fee limit |
| `POST /sponsor` | Body `{ "func": "...", "auth": ["..."] }` in base64. Answers `202` with `{ "hash": "..." }`, or an error |

Errors look like `{ "error": { "code": "...", "message": "..." } }`. Codes: `not-covered`, `token-not-covered`, `wallet-code-not-covered`, `authorization-not-accepted`, `fee-too-high`, `origin-not-allowed` (all 403), `bad-request` (400 or 413), `would-fail` (422), `busy` (429 or 503), `not-accepted` (502), `sponsor-unavailable` (503).

## Settings

| Setting | Meaning | Default |
|---|---|---|
| `SPONSOR_SECRET` | Secret key of the paying account. Required | none |
| `ALLOWED_ORIGINS` | Origins of the app that may call, separated by commas. Required | none, so nothing may call |
| `MAX_FEE_STROOPS` | The most one request may cost. 10,000,000 stroops are 1 XLM | `5000000` |
| `EXTRA_TOKENS` | More token contracts to pay transfers for, besides XLM | none |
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

## Tests

```sh
pnpm test
```

The rules have unit tests in `src/rules.test.ts`. They need Node only.

## Where things are

| File | Role |
|---|---|
| `src/rules.ts` | The rules, the request limit and the settings helpers. Plain data in, a decision out. No network, no dependencies |
| `src/read.ts` | Turns a request into the plain facts the rules decide on. Anything it does not recognise is refused |
| `src/sponsor.ts` | The service itself: a function from a web request to a web response |
| `src/settings.ts` | Builds the configuration from the host's settings, with the test network's values |
| `dev-server.mjs` | Runs the service locally with Node's own web server |

The service is written against the web's standard request and response, so the same code runs on the hosts under consideration. The host entry file is added once the host is chosen.

## Limits of this version

- One paying account, so transactions go out one at a time. Enough for a demo, not for many users at once
- The request limit is counted in memory, per running copy of the service. A host that runs several copies needs a shared counter
- No check of the device or the app build. Those belong to a later step, before any use with real funds
