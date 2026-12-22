# 05 — Integrations, data sources and tooling

Researched 2026-12-20 (live registries, public APIs, DefiLlama, official docs). **(unverified)** marks what could not be confirmed. Contract addresses below must be re-checked against the official source before use.

## Findings that change the plan

- **Stellar Expert's API is now mostly paid** on mainnet (accounts, balances, asset price, contracts, transactions return 402 without a plan; ToS requires a paid plan for commercial use). Explorer *links* are free
- **Horizon is "nearing end-of-life"** — no new features, to be replaced by Stellar RPC + third-party Portfolio APIs. No shutdown date
- **Launchtube is retired**; SDF docs recommend OpenZeppelin Relayer and its managed "Stellar Channels" service
- **Zenex is on mainnet but five weeks old with one market** (XLM-USD)
- **XOXNO on Stellar is lending only** and tiny (~$0.13M TVL)
- **Rozo is real** and supports Stellar, including payments to C-addresses
- **No retail tokenised-stock product is confirmed live on Stellar**

## Prices

- **Reflector Pulse** — free on-chain SEP-40 oracle; read by simulating `lastprice` / `price` / `prices` over RPC. 5-minute resolution, ~24h history, MIT. JS client `@reflector/contract-client`
  - Three mainnet feeds: Stellar DEX, external CEX/DEX, fiat FX (addresses listed on SDF's [oracle providers page](https://developers.stellar.org/docs/data/oracles/oracle-providers)); testnet equivalents exist
  - Read precision from `decimals()`; check timestamps for staleness
  - **Risk:** thin-market DEX prices are manipulable (Feb 2026 a Blend pool lost ~$10M after one trade moved Reflector's DEX VWAP) → use the **CEX/DEX feed for majors**, DEX feed only for Stellar-native assets, label low-liquidity prices
  - No public REST price API from Reflector → read on-chain, cache in our backend
  - **Built 2026-12-22 (testnet):** the wallet reads Reflector's free exchange-price feed on the test network by simulating `lastprice` from the app, no backend, display only. Details in `docs/15-shell-plan.md`, "Panel and worth, fourth pass"
- Alternatives: RedStone (free push feeds incl. RWAs), Soroswap price endpoint (API key), Stellar Expert `/asset/price` (paid), Horizon trade aggregations (deprecation path), Chainlink/Pyth (not needed for balances)

## Swap

- **Soroswap aggregator API** (`api.soroswap.finance`): `POST /quote` → `/quote/build` (unsigned XDR) → `/send`. Venues: Soroswap, Aquarius, SushiSwap V3, Comet, Curve, SDEX
  - Needs a server-side `sk_` key (free tier 1 req/s; $25–350/month above)
  - Fees: 10 bps protocol fee with no partner; a partner fee of 25–300 bps replaces it and is split with Soroswap
  - No testnet aggregator with live venues → mainnet-only feature behind a flag
  - Also offers gasless-trustline and bridge endpoints
- **Aquarius** — `amm-api.aqua.network` path finder + router `swap_split`; SDK `@aquariusdefi/sdk`
- **Classic path payments** — no third party, but path-finding lives in Horizon (deprecation path)

## DeFi showcase candidates (DefiLlama, 2026-12-20; Stellar TVL ≈ $185M, volatile)

| Protocol | Type | TVL | Integration | Note |
|---|---|---|---|---|
| Blend v2 | Lending | ~$97M | `@blend-capital/blend-sdk` | Largest; isolated pools → pool-level oracle/config risk |
| Aquarius | AMM + rewards | ~$34M | API + SDK | Mature |
| DeFindex | Yield vaults | ~$17M | REST API (key), partner fee | Strategies over Blend and others |
| Sushi (Stellar) | CL DEX | ~$16M | via aggregator | |
| Templar | Lending | ~$11M | not researched | |
| Soroswap | AMM + aggregator | ~$1M AMM | see above | Value is the aggregator |
| Zenex | Perps | not listed | no integrator SDK found | Mainnet since 2026-11-16, one market, auditor **(unverified)** |
| XOXNO | Lending | ~$0.13M | none found | Very small |

- Discover tab should be **data-driven** (remote list + local favourites), not hard-coded — the list changes fast
- Label everything "third-party, not audited by us"

## Bridge

- **Rozo** — `@rozoai/intent-pay` React SDK (fork of Daimo Pay) + REST APIs. Stellar: USDC pay-in GA, USDT0 beta; payout USDC/EURC/USDT0
  - **Funding API** creates the account, adds a USDC trustline and funds USDC + XLM from one stablecoin payment → useful for onboarding
  - Supports C-address payouts and a beta "fixed G address" so exchanges can deposit to smart accounts
  - Trust model: CCTP route is self-custody; other routes pass through Rozo's deposit address/liquidity. Maturity early; fee card **(unverified)**
- Alternatives: Circle CCTP V2 (Stellar domain 27), USDT0 (LayerZero OFT), Soroswap bridge API (wraps both), Axelar/Squid, NEAR Intents, Allbridge **(liquidity unverified)**

## On/off-ramp ("coming soon")

- SEP-24 / SEP-6 / SEP-10 anchors (directory: anchors.stellar.org); reuse flows from `stellar/stellar-demo-wallet`
- MoonPay (XLM, Stellar USDC; buy + sell), Transak (XLM, USDC, EURC), Mercuryo, MoneyGram Ramps (cash)
- Coinbase Onramp / Onramper / Banxa on Stellar **(unverified)**

## Stocks / RWAs

- No xStocks / Ondo / Dinari on Stellar found; DTCC plans tokenised assets on Stellar in H1 2027
- Live RWAs are funds and treasuries (BENJI, USDY, CETES, PYUSD) → "Stocks" stays "coming soon"

## Stellar Expert

- **Explorer links (free):** `https://stellar.expert/explorer/{public|testnet}/{account|tx|contract|asset|ledger|op|liquidity-pool|claimable-balance}/{id}`; asset id is `XLM`, `CODE-ISSUER` or `C…`
- **Free API:** directory (`/explorer/directory` — tags `malicious`, `unsafe`, `memo-required`), blocked domains, `asset-list/top50`, ticker, all of testnet
- **Paid on mainnet:** everything account/tx/contract related ($40+/month; keys server-side only; content may be cached and displayed, not resold)

## Data access

- **Stellar RPC is the primary API.** ~7-day window; `getLedgerEntries` for balances (trustlines must be known); `getEvents` includes classic asset events since P23; no account listing, path-finding or streaming
- SDF hosts no mainnet RPC. Public endpoints: Gateway.fm, Ankr, Nodies, OnFinality, Lightsail, `mainnet.sorobanrpc.com`; paid: QuickNode, Alchemy, Blockdaemon, Validation Cloud
- **Activity history and token/NFT discovery need an indexer:** Alchemy Stellar Data API or OBSRVR Gateway (Portfolio APIs, pricing **(unverified)**), or self-hosted **SDF `wallet-backend`** (Apache-2.0, GraphQL, needs Postgres + TimescaleDB, ~4 CPU / 16 GiB, pre-1.0), or Mercury / Goldsky / SubQuery
- Horizon: usable today for history, path-finding and streaming — keep behind an interface so it can be swapped
- **Transaction decoding:** SEP-48 contract specs + `inspectTransaction()` in stellar-sdk ≥ 17.5.0 (typed pre-sign summary). Varial uses Blockaid for scanning
- **Asset lists:** SEP-42 lists from Stellar Expert top50 and Soroswap

## NFTs

- SEP-50 (Draft): `balance`, `owner_of`, `token_uri`, transfers, approvals; **no enumeration in the base** → discovery needs an indexer or Alchemy's NFT holdings API
- Metadata JSON via `token_uri` (https / ipfs) → fetch through our proxy, sanitise, never auto-load remote content from unknown collections
- OpenZeppelin `stellar-tokens` implements it; classic-asset NFTs follow SEP-39. No dominant Soroban marketplace **(unverified)**

## Ecosystem developer tooling (not installed)

- **Stellar Docs MCP** (`developers.stellar.org/mcp`) — read-only docs search, no sign-in
- **Raven MCP** (`raven.stellar.org/mcp`) — hosted, OAuth; docs + live ecosystem data
- **stellar-dev-skill** — Apache-2.0 agent skills; repo notes it is AI-generated and under manual review
- **llms.txt** — index of ~250 doc links
- When installs are allowed, the Docs MCP is the lowest-risk first addition (read-only, no auth)

## Client library versions (registries, 2026-12-20)

| Package | Version |
|---|---|
| `@stellar/stellar-sdk` | 17.5.0 (LTS line 16.4.1) |
| expo / react-native | 58.1.4 (59 beta; stable ~Jan 2027) / 0.88 in SDK 58 |
| react-native-web | 0.22.0 |
| react-native-passkeys | 0.4.2 (PRF `evalByCredential`; single maintainer, 0.x) |
| react-native-quick-crypto | 1.1.11 |
| react-native-reanimated / gesture-handler | 4.8.1 / 3.5.1 |
| `@gorhom/bottom-sheet` / keyboard-controller | 5.2.14 / 1.25.1 |
| zustand / TanStack Query | 5.1.0 / 5.108.9 |
| nativewind / tamagui | 4.2.7 / 3.3.3 |
| `@reown/walletkit` | 1.7.0 |
| `@creit.tech/stellar-wallets-kit` | 2.8.0 (3.0 beta) |
| smart-account-kit / passkey-kit | 0.11.1 / 0.20.1 (both in the `stellar` org) |
| `@stellar/typescript-wallet-sdk` | 6.0.0 |

- stellar-sdk on React Native / Hermes: needs global `Buffer` and `crypto.getRandomValues` polyfills loaded **before** any SDK code; Hermes may need a typed-array patch; default HTTP client is fetch; runs on Cloudflare Workers with `nodejs_compat`

## What comparable wallets chose

- **Varial mobile:** bare React Native, stellar-sdk 17, zustand, nativewind, reanimated 4, gorhom bottom-sheet, react-native-keychain + biometrics, vision-camera, quick-crypto, Reown WalletKit, Blockaid, i18next, Jest — 93 runtime deps, Apache-2.0 (public prior art we can study)
- **Phantom, Rainbow:** React Native + Expo modules
- **xBull v1:** Angular + Capacitor (repo quiet since 2025)
- **Meridian Pay:** web app + wallet-backend with fee-bump/channel accounts + two-server recovery

## Supply-chain facts

- Sept 2025 chalk/debug phish (payload swapped crypto addresses); Sept + Nov 2025 Shai-Hulud worms (hundreds of packages, `preinstall` scripts); 2026 incidents reported for dYdX, Axios and Injective SDK packages **(not individually verified)**
- → exact version pins, frozen lockfile, install scripts disabled, release-age delay, SBOM, audited crypto (`@noble/*`), minimal dependency count, treat OTA updates as an attack surface for signing code

## Sources

- https://developers.stellar.org/docs/data/apis.md · https://developers.stellar.org/docs/data/apis/rpc/providers · https://github.com/stellar/wallet-backend
- https://docs.soroswap.finance/ · https://docs.aqua.network/developers/integrating-with-aquarius.md · https://api.llama.fi/protocols
- https://docs.rozo.ai/start/overview.md · https://developers.stellar.org/docs/tokens/cross-chain-transfers.md
- https://stellar.expert/openapi.html · https://stellar.expert/info/tos
- https://github.com/reflector-network/reflector-contract · https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain
- https://developers.stellar.org/docs/build/building-with-ai · https://github.com/stellar/freighter-mobile · https://expo.dev/changelog/sdk-58.md
