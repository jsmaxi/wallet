# 07 — Priorities, phases and open decisions

Proposed 2026-12-20; reordered the same day after the owner chose **passkey smart account first, classic as fallback**. Phases are ordered by dependency and edge, not dated. Nothing is built yet.

## The edge, in one line each

1. **Security without a seed phrase** — passkey onboarding, spend limits, recovery, on a native mobile app (existing attempts are web popups, testnet or unaudited)
2. **See what you sign** — every transaction simulated, decoded and risk-checked in plain language (no Stellar wallet does this well yet)
3. **See and revoke what you granted** — allowances, trustlines, signers, connected dapps in one place (no Stellar wallet has it)
4. **Neobank feel** — money first, chain last; the dockable wallet sheet as signature interaction

Parity features (swap, discover, earn) are needed but are not the reason someone switches — Varial, LOBSTR and MetaMask already cover them.

## Verdict on every wishlist item

| Feature | Verdict | Phase | Note |
|---|---|---|---|
| Passkey smart account | **Edge** | 1 | Default path; OZ accounts; testnet first |
| Fee sponsorship | Core | 1 | Relayer; abuse controls grow with each phase |
| Send, view, receive | Core | 1 | G, M, C, W addresses; memo-required; muxed rules |
| Multi-wallet, switch, rename | Core | 1 | One key per account |
| Testnet first | Core | 1 | Mainnet in phase 5 |
| Stellar Expert links | Core | 1 | Free; API is paid — links only |
| Fees explained | Core | 1 | "Free" when sponsored; fiat otherwise |
| Hide/show balance, contacts, settings | Core | 1 | Local only |
| Protocol version + wallet version | Core | 1 | Read from RPC |
| QR scan + show | Core | 1 | SEP-7 `pay` |
| Wallet sheet (dock edge, density) | **Edge** | 1 | Foundation of the UI |
| Recent activity | Core | 1 → 5 | Basic from RPC events; full history needs an indexer |
| Decode + simulate transactions | **Edge** | 1 → 2 | Basic preview in 1; external XDR + risk rules in 2 |
| Classic account (seed phrase, import/export) | Core | 2 | Fallback and compatibility rail |
| Biometric unlock + encrypted backup | Core | 2 | For classic seeds; native key vault |
| Trustlines, claimable balances | Core | 2 | Quarantine unknown claimable balances |
| Approvals + revocations | **Edge** | 2 | Allowance manager |
| Live prices (Reflector) | Core | 2 | On-chain read, backend cache |
| Spend limits | **Edge** | 3 | On-chain policy (smart accounts only) |
| Recovery | **Edge** | 1 → 3 | Second passkey + recovery code in 1; guardian rule + delay in 3 when the OZ policy is audited |
| Exchange-safe send / receive | Core | 3 | Companion classic address, muxed, or relay |
| PQ-ready | Differentiator | 3 | Signer abstraction from the start; ML-DSA signer opt-in on testnet |
| Dapp connectivity (WalletConnect, in-app browser, Wallets Kit) | Core | 4 | Required to matter in the ecosystem |
| Discover + local favourites | Core | 4 | Remote list; Blend, Aquarius, Soroswap, DeFindex, Zenex, XOXNO as links |
| Multi-signer | Later | 4–6 | Refractor + SEP-7 interop (works with Stratum); native screens later |
| Swap (Soroswap) | Core | 5 | Mainnet only (no testnet aggregator) |
| Legal pages (privacy, ToS, disclaimers) | Required | 5 | Before mainnet; needs a lawyer |
| Buy / sell | Later | 5 → 6 | "Coming soon" tile first; then SEP-24 / MoonPay / Transak |
| NFTs | Later | 6 | SEP-50; needs an indexer |
| Bridge (Rozo) | Later | 6 | Also useful for onboarding funding |
| Perps (Zenex) | Link only | 4 | Five weeks old, one market — Discover link, no native integration yet |
| Stocks | Coming soon | — | Nothing retail is live on Stellar |
| NFC | Later | — | Tap-to-share address first; payments acceptance is thin |
| SEP-30 | Optional | — | Dormant standard; revisit if an operator appears |
| MPC | Not planned | — | No production use on Stellar; no longer a differentiator elsewhere |
| Card / IBAN | Not planned | — | Partner-fragile (see 2026 shutdowns); revisit after traction |

## Phases

### Phase 0 — Foundations (decisions and spikes; no user-facing product)

- Owner decisions below — above all the **name and permanent domain** (passkeys bind to it forever)
- Monorepo scaffold, lint/type/test tooling, dependency policy (exact pins, install scripts off, release-age delay)
- **Spike A — smart-account client on React Native:** create a passkey natively and sign a testnet transfer through the hosted relayer (kit adapter vs own thin client)
- **Spike B — `WalletSheet`** prototype on a real device (the riskiest UI piece)
- **Spike C — stellar-sdk 17 on Hermes** (polyfill order)
- Threat model v0
- Exit: spikes A–C pass on Android (and on an iPhone via a cloud build), or we know exactly what blocks them

### Phase 1 — Passkey smart wallet on testnet (the default path)

- Onboarding: one action → passkey → smart account, deployed lazily, fees sponsored
- Home (balances, hide), Send, Receive, QR, Contacts, Settings, About, multi-wallet
- Address engine: G / M / C / W, SEP-29, federation, muxed rules
- Pipeline v1: simulate every transaction, plain-language preview for wallet-built transactions
- Backend v0: `/sponsor` (relayer front with fee caps, allow-lists, quotas), `/config`
- Recovery v1: second passkey, recovery-code signer; lockout guards
- Stellar Expert links; basic activity from RPC events
- Exit: a tester onboards in under 30 seconds without a seed phrase and sends/receives on testnet; cost per user measured

### Phase 2 — Safety spine and classic fallback

- Pipeline v2: external XDR intake (paste / QR / SEP-7), SEP-48 decoding, risk rules (`info` / `caution` / `block`)
- Classic account: create with recovery phrase, import/export, biometric unlock, native key vault, encrypted backup
- Trustline manager; claimable balances with quarantine; reserves explained
- Approvals: allowances, signers, sponsorships; revoke
- Prices via Reflector (testnet feeds), `/prices`
- Exit: any transaction from a test corpus renders a correct, readable preview, for both account types

### Phase 3 — Limits, recovery and compatibility

- Spending limit; scoped session rule for a trusted dapp
- Guardian recovery with delay (when the upstream policy is audited)
- Exchange-safe paths: companion classic address / muxed / relay; test against real exchanges on mainnet with small amounts
- Abuse controls complete: device attestation, budgets, kill switch, cost telemetry
- Optional: ML-DSA signer experiment
- Exit: a smart-account user can do everything a classic user can, or the UI says clearly what needs the classic address

### Phase 4 — Connectivity and Discover

- WalletConnect (Reown WalletKit); in-app browser with SEP-43 + SEP-60; Wallets Kit module + upstream PR
- Discover list (remote, signed) + local favourites
- Multi-signer via Refractor / SEP-7
- Contribute to SEP-43 contract-account PR and clear-signing discussion

### Phase 5 — Mainnet beta

- Security review / audit of signing path and relayer; reproducible build; incident runbook
- Release builds on hardware or CI we control (a Mac for iOS)
- Legal pages; store listings (Apple requires an **organisation-enrolled** developer account for wallet apps)
- Indexer for full history; swap via Soroswap; on-ramp "coming soon" → first partner
- Smart accounts on audited contract features only, with our own relayer limits and a published standalone recovery tool
- Fallback plan: if those gates slip, classic accounts go to mainnet first

### Phase 6 — Neobank layer

- On/off-ramp partners, bridge (Rozo), earn (Blend / DeFindex) with clear risk labels, NFTs, native multisig screens, notifications, P&L

## Decisions

### Made

- **Account model (owner, 2026-12-20):** passkey smart account first, classic as fallback. Recommended form: smart is the default action, classic is a secondary link and addable any time — no equal-choice screen in onboarding

### Still needed from the owner

1. **Client stack** — recommended: React Native + Expo + TypeScript monorepo (questions on Mac, native features and security answered in `06-architecture.md`)
2. **Name and permanent domain** — the passkey rpId is fixed forever once the first passkey exists. Name/trademark/domain availability for "JAYX" has **not** been checked (not searched, to keep the name private) — owner to check or approve a search
3. **Backend host** — recommended: Cloudflare Workers (stateless, no user database)
4. **Compatibility rail** — companion classic address per smart wallet (recommended to prototype) vs third-party relay vs muxed-only
5. **Wallet sheet meaning** — assumed: the whole wallet is a dockable sheet over a canvas (home / dapp browser), dock edge + density in settings. Confirm, or is it meant as an embeddable widget for other sites?
6. **Sustainability** — sponsorship budget ceiling, and whether swap partner fees are acceptable (legal review needed, especially EU)
7. **Stratum** — is reuse meant as interop (Refractor / SEP-7 links, recommended) or embedding its code?
8. **Indexer** — vendor Portfolio API (fast, paid) vs self-hosted SDF `wallet-backend` (free, heavier ops)
9. **Legal entity** — needed for Apple App Store wallet distribution and for partner contracts (ramps, Soroswap partner fee)
10. **iOS hardware** — cloud builds until mainnet, then a Mac (or CI we control) for release builds

## Things to verify before relying on them

- V1 vs V2 Soroban auth credential acceptance on Protocol 30 (sources contradict) — test on testnet
- PRF output consistency across synced devices and platforms — build a test matrix
- Exchange and anchor acceptance of `C…`, `M…`, `W…` addresses — test the top exchanges individually
- OZ Channels real limits; rent-rate headroom; our own cost per user (re-measure)
- Contents of the OZ v0.8.0 audit; timeline for 0.9.0 (recovery policy)
- Portfolio API pricing (Alchemy, OBSRVR); Rozo fee card; Zenex and XOXNO audits
- EAS Build quotas and terms; Apple organisation-enrolment requirements
- MiCA treatment of fee-earning swaps in a non-custodial wallet (lawyer, not research)

## Main risks

- **Smart-first compatibility gaps** (exchanges, dapps, anchors) → classic fallback and compatibility rail; say plainly in the UI what each address can receive
- **OZ accounts are 0.x**; every minor release has broken clients → pin WASM hashes, isolate behind our account interface
- **Rent can rise up to 10×**; sponsorship abuse → quotas, attestation, kill switch, budget alarms
- **Varial closes the preview/allowance gaps** (on its roadmap) → ship the safety spine early and go deeper
- **Horizon end-of-life; Stellar Expert API paid** → data layer behind interfaces; RPC first
- **Passkey lock-in and rpId permanence** → second signer early; choose the domain once
- **Supply chain** (npm incidents hit wallets repeatedly) → dependency policy from day one
- **Regulatory and app-store** exposure for swap/ramp/earn features → partners + legal review before enabling
- **Small team vs broad wishlist** → phases 1–3 are the product; everything after is integration

## When installs are allowed (commands for the owner; nothing run so far)

- Lowest-risk first step (read-only docs access, no sign-in): `claude mcp add --transport http --scope user stellar-docs "https://developers.stellar.org/mcp"`
- Toolchain for phase 0: Node ≥ 22.13, pnpm, Android Studio, then the Expo scaffold; Rust + `stellar-cli` only when contracts are needed
- Raven MCP and `stellar-dev-skill` are optional; the skill repo notes it is AI-generated and still under manual review
