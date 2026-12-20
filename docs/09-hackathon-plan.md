# 09 — Hackathon plan

Owner direction (2026-12-20): **the wallet is built for a hackathon first**; legal and other heavy topics are settled later if the project continues. This file is the plan for that first version. Nothing is built or installed yet.

**Not known yet (owner to supply):** which hackathon, submission deadline, rules, judging criteria, team size. These decide the final cut — the scope below is ordered so it can be cut from the bottom.

## Can legal and the other heavy topics wait? Yes — under five conditions

1. **Testnet only.** No real funds. The mainnet switch is absent from the build, not merely hidden
2. **No store distribution.** The demo is a web link (plus, optionally, an Android test build handed to judges)
3. **No money for us, no fiat, no user data.** No swap fee, no ramps, no accounts on our side, no analytics
4. **Disclaimers visible** in the app and the README (texts below)
5. **Honest claims.** Say "testnet prototype" and "unaudited"; say "PQ-ready design", not "quantum-safe"

Under those conditions the following are **deferred until the project continues past the hackathon**: legal entity, lawyer review of relayer / sanctions / MiCA, privacy policy and ToS, app-store enrolment and compliance, trademark and name clearance, permanent passkey domain, audit and bug bounty, own relayer infrastructure, indexer choice, support desk, root / jailbreak blocking (native builds only — see Platform).

### What cannot wait, even for a hackathon

- **The hackathon's own rules** — read before writing code: eligibility; what must be built during the event (this repo already holds planning docs and a logo — disclose if required); open-source / licence requirements; IP terms; submission format (video, live link, contract IDs)
- **Licence hygiene** — repo is Apache-2.0. No code copied from AGPL / GPL projects (xBull, Rabet, OpenZeppelin Relayer). Kits we build on: `smart-account-kit` Apache-2.0; confirm the licence of every dependency at install time
- **Secrets hygiene** — testnet keys are still keys: sponsor / faucet secrets live only in the backend's secret store, never in the repo, the client bundle, prompts or logs
- **Throwaway passkey domain** — passkeys bind to the demo domain forever. Treat every hackathon wallet as disposable and say so in the app; the permanent domain is chosen later, on its own (see `08-open-topics.md`)
- **No implied endorsement** — "built on Stellar" in words; no SDF or protocol logos
- **A shortcuts list** — every corner cut for the demo is written down (section at the end), so it is not forgotten if the project goes on

## Disclaimer texts (draft)

- **Short (app footer, onboarding, About):** "Unaudited hackathon build. Use at your own risk. Not affiliated with the Stellar Development Foundation."
- **README:**
  - "JAYX Wallet is an experimental prototype. It has **not been audited**. Use at your own risk."
  - "It runs on the Stellar **testnet** only. Do not send real funds."
  - "JAYX is an independent project and is **not associated with, endorsed by or sponsored by the Stellar Development Foundation**."
  - "Provided as is, without warranty, under the Apache-2.0 licence."
- A permanent **Testnet** badge on every screen

## What to show — the edge in three minutes

1. Open the link on a phone → **Create wallet** → fingerprint / face → a wallet exists. No seed phrase, no fee
2. **Get test funds** → balance appears
3. **Send** to a contact or QR → review screen says in plain words what will happen, from a real simulation
4. Paste a **risky transaction** from "a dapp" (unlimited token approval, or one that adds a signer) → the wallet decodes it and warns
5. Set a **daily spending limit** → try to exceed it → rejected on-chain, not just in the app
6. Flip the **wallet sheet** to another edge / density
7. **About**: protocol version (30, "Bell"), wallet version, disclaimers; links out to Stellar Expert

Fits the first users (Stellar DeFi users): steps 3–5 are exactly what no Stellar wallet does well today (`04-landscape.md`).

## Scope, in cut order

**Must** — the demo breaks without it

- Passkey create + sign in again; smart account (`C…`) on testnet; sponsored fees
- Test-funds button
- Balances (XLM + one test stablecoin); send to `C…` and `G…`; receive (address + QR)
- Sign-review v1: every transaction simulated, plain-language preview for wallet-built transactions
- Disclaimers, testnet badge, About, Stellar Expert links

**Should** — the reason to win

- External transaction intake (paste XDR / QR) → decode + risk flags. First rules: unlimited or large approval · unknown contract · signer or rule change · transfer of most of the balance · destination requires a memo, which a smart account cannot attach (a real loss case is on record — `03`, "First funding")
- Spending limit using the audited OpenZeppelin `spending_limit` policy
- Wallet sheet with dock edge and density
- Second passkey or recovery code, with a lock-out guard (cannot remove the last way in)

**Stretch**

- Approvals list + revoke (track approvals made through the wallet; check `allowance` for known pairs)
- Discover links + local favourites · contacts · hide balance · rename / multiple wallets
- Live XLM price from Reflector
- Native Android build of the same app
- ML-DSA signer experiment (needs a custom verifier contract → Rust work; strong story, real cost)

**Out** — say "coming soon" in the UI, do not build

- Mainnet · swap (no testnet aggregator exists) · ramps · bridge · perps · NFTs · WalletConnect / dapp browser · classic seed-phrase accounts · guardian recovery · push notifications

## Platform for the hackathon

- **Demo on the web, phone-sized.** The smart-account kit is written for browsers; passkeys work in any modern mobile browser over HTTPS; judges open a link, nothing to install
- **Build it as the Expo app with the web target first** (same project later produces Android / iOS) — *if* a one-day spike passes: kit + `stellar-sdk` bundle and a passkey → smart account → sponsored transfer work under Expo web **(unverified)**
- **Fallback, decided on day one, not day five:** if the spike is not green within a day, build the UI as a plain web app (Vite + React + TypeScript). `packages/core` (pipeline, decoder, addresses) is framework-free either way and moves into the native app unchanged; only screens would be redone later
- This does **not** settle the production stack (`07-roadmap.md`, decision 1) — it only picks the fastest honest demo
- Passkeys need HTTPS (or `localhost` on the dev machine). To test on a phone, deploy to a real HTTPS host early; that host name becomes the (throwaway) passkey domain
- **Root / jailbreak blocking** (owner requirement) applies to native builds; a browser has no equivalent check. Not in the web demo; required again the moment a native build is handed out beyond judges

## Minimal backend (one small worker, stateless)

- `/sponsor` — takes the user-signed auth entries, simulates, caps the fee, submits through the hosted OpenZeppelin Channels relayer on testnet, or from our own funded testnet account. Start from the kit's reference `relayer-proxy`
- Test XLM needs **no backend**: the kit's `fundWallet()` does what every project does (Friendbot funds a throwaway `G…` account, which transfers into the smart account). Do not rely on Friendbot paying a `C…` address directly **(unverified on the hosted instance)**
- `/faucet` — only for the test stablecoin: mints a fixed amount to a wallet address, rate-limited (dropped if the stablecoin is cut)
- `/config` — contract IDs, WASM hashes, network passphrase, minimum app version
- No user database. Secrets (relayer key, faucet key) only in the host's secret store
- Host: Cloudflare Workers recommended (free tier is enough for a demo) — needs an account created by the owner

## Chain pieces

- **No contract of our own** if possible: audited OpenZeppelin account + WebAuthn verifier as deployed for the kit on testnet, pinned by WASM hash
- Spending-limit policy: use an existing testnet deployment if the kit provides one; otherwise deploy the audited OZ policy WASM ourselves (needs `stellar-cli`) **(unverified which applies)**
- Test stablecoin: our own test asset minted by the faucet (simplest), or Circle's testnet USDC if its faucet can pay a `C…` address **(unverified)**
- Data: balances and simulation from Stellar RPC; activity from RPC events (short retention is fine for a demo)
- **Testnet resets** wipe everything *(general knowledge)* → check the reset calendar against demo day; keep a redeploy / re-fund script

## Work order (dates added once the deadline is known)

0. Read the rules; owner lifts "no installs" for the listed tools; create host account
1. **Spike (1 day):** bare page → passkey → smart account → sponsored transfer on testnet. Decides Expo-web vs plain web
2. **Core:** build → simulate → decode → preview pipeline; send / receive; faucet; balances
3. **Edge:** external XDR + risk rules; spending limit; recovery signer + lock-out guard
4. **Shell:** brand (`brand/`, `10-brand.md`), wallet sheet, About, disclaimers; UI/UX top picks from `11-ui-ux.md`
5. **Submission:** demo script, 2–3 minute video, README with screenshots, live link, list of testnet contract IDs and transaction hashes as proof
6. Always: a recorded fallback in case testnet or the RPC is down during judging

## Installs the owner would run (nothing has been installed)

- Already on the machine: Node 22 (≥ 22.13 needed)
- Package manager: pnpm (via Corepack, which ships with Node)
- Project scaffold: Expo app (or Vite app if the spike says so) + `@stellar/stellar-sdk` ≥ 17.4, `smart-account-kit` — exact pinned versions chosen at install time
- Backend: `wrangler` as a project dev-dependency (not global)
- **Not** needed for the web demo: Android Studio, Xcode / a Mac, Rust, `stellar-cli` (unless we deploy the policy ourselves), EAS
- Exact commands are given when the owner says installs are allowed

## After the hackathon

- Decide: continue or stop
- If continue → Phase 0 of `07-roadmap.md` resumes; every `deferred` item in `08-open-topics.md` comes back, starting with the permanent passkey domain, name / trademark check and the production stack decision
- Hackathon wallets are not migrated: new domain, new passkeys, fresh accounts

## Shortcuts taken (fill in during the build)

- *(none yet)*
