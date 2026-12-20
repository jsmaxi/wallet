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

## The spike on this machine — Windows, contracts, safety (owner questions, 2026-12-20)

### Windows browser + Windows Hello

- **Expected to work, not yet tested on the owner's PC.** The spike is a web page; Chrome, Edge and Firefox on Windows pass passkey requests to Windows Hello (PIN, fingerprint or face) *(general knowledge)*
- `http://localhost` counts as a secure context, so passkeys work there without HTTPS. The passkey is bound to the name `localhost` → throwaway *(general knowledge)*
- The account's verifier needs a P-256 (ES256) key. Windows' passkey APIs support elliptic-curve algorithms since Windows 11 22H2 ([Microsoft](https://learn.microsoft.com/en-us/windows/security/identity-protection/hello-for-business/webauthn-apis)); owner is on Windows 11 Pro
- A Windows Hello passkey stays on that PC — it does not sync to a phone *(general knowledge)*. Fine for the spike; phone testing needs an HTTPS host and a passkey made on the phone
- PRF is **not** needed: the kit does not use it (`03`). Windows Hello PRF exists only after the Feb 2026 update
- Claude's in-app browser cannot stand in for this: the Windows Hello prompt must be approved by the owner in their own Edge / Chrome
- **Cheapest proof (step A):** a one-file check page with no third-party code — create an ES256 passkey, sign a challenge, verify the signature in the page. Zero installs. Not written yet

### Soroban contracts

- **Used from the first click, written by us: none.** The wallet account *is* a Soroban contract, but creating a wallet deploys an instance of the audited OpenZeppelin account code that is already on testnet; the passkey verifier is already deployed too (see Chain pieces) **(unverified until the spike runs)**
- No Rust, no `stellar-cli`, no contract build for the spike or for the Must scope
- First points where contract tooling could be needed: spending-limit policy, only if no testnet deployment exists (Should); ML-DSA verifier (Stretch)

### Where third-party code runs — keeping the PC safe

- Two different exposures:
  - **Node side** — install scripts, bundler, dev server. Runs with the owner's file access → this is what needs isolating
  - **Page side** — library code inside the browser tab. Confined by the browser: cannot read the disk. The passkey's private key stays inside Windows Hello / the TPM; a page can only ask for a signature, which the owner approves each time. Testnet only → nothing of value to take
- Sponsorship needs a relayer endpoint: the kit takes an optional `relayerUrl`, and Stellar's own tutorial keeps the relayer API key behind a small server route ([Stellar docs](https://developers.stellar.org/docs/build/apps/guestbook/setup-passkeys)). The key is a secret even on testnet: typed in at run time or kept in the host's secret store, never in the repo

| # | Where the dependencies run | Installed on the PC | Windows Hello | Notes |
|---|---|---|---|---|
| 1 | **Browser only** — libraries loaded into the page from a version-pinned CDN address; page served by a zero-dependency Node script | nothing | yes (`localhost`) | No third-party code runs in Node at all. May fail if the kit will not load unbundled **(unverified)**. Proves the chain flow, does not answer Expo-vs-web |
| 2 | **Cloud dev environment** (GitHub Codespaces — repo is already on GitHub): install and dev server in a cloud VM, port forwarded to the PC's browser | nothing | yes (forwarded HTTPS address) | Real toolchain, fully off the PC. Free monthly quota for personal accounts *(general knowledge — check current limits)*. Passkey binds to the forwarded host name → throwaway |
| 3 | **Build on the host** (Vercel): push → host installs and builds → test on its HTTPS address | nothing | yes, and on the phone | Works, but every change is push + build, and nothing can be run or tested before pushing. Use one stable project address — per-deployment preview addresses each get their own passkeys. No secrets in the build environment |
| 4 | **Local container** (Docker / dev container), browser on Windows through forwarded `localhost` | Docker Desktop (needs WSL 2) | yes | Good isolation if only the project folder is mounted. Plain WSL 2 is weaker: it can see the Windows drives by default *(general knowledge)* |
| 5 | **Windows Sandbox** | a Windows feature | no | The sandbox is not `localhost` for the host browser and has no Windows Hello inside **(unverified)** → poor fit |
| 6 | **Directly on the PC**, hardened | pnpm + packages | yes | Fastest loop, least isolation |

- Hardening wherever an install runs (2, 3, 4, 6): pnpm ≥ 10 — dependency install scripts are off by default and need an allow-list; `minimumReleaseAge` so freshly published versions are skipped; exact versions, committed lock file, frozen install; fewest packages (plain Vite pulls far fewer than Expo) ([pnpm](https://pnpm.io/supply-chain-security), [Socket](https://socket.dev/blog/pnpm-10-0-0-blocks-lifecycle-scripts-by-default))
- "Test only once deployed" (3) is safe for the PC but slow and blind; (2) gives the same safety with a normal edit-run loop
- **Recommended order:** step A check page (no third-party code) → spike in mode 1 → if the kit will not load that way, mode 2 → UI work stays in mode 2, with mode 3 for the shared demo link. Mode 6 only if the owner chooses it
- Owner mentioned **Vercel** as host (2026-12-20). It can serve the page and the small `/sponsor` function from one project, so it can replace Cloudflare Workers for the demo — to confirm at step 0

## Minimal backend (one small worker, stateless)

- `/sponsor` — takes the user-signed auth entries, simulates, caps the fee, submits through the hosted OpenZeppelin Channels relayer on testnet, or from our own funded testnet account. Start from the kit's reference `relayer-proxy`
- Test XLM needs **no backend**: the kit's `fundWallet()` does what every project does (Friendbot funds a throwaway `G…` account, which transfers into the smart account). Do not rely on Friendbot paying a `C…` address directly **(unverified on the hosted instance)**
- `/faucet` — only for the test stablecoin: mints a fixed amount to a wallet address, rate-limited (dropped if the stablecoin is cut)
- `/config` — contract IDs, WASM hashes, network passphrase, minimum app version
- No user database. Secrets (relayer key, faucet key) only in the host's secret store
- Host: Cloudflare Workers recommended (free tier is enough for a demo) — needs an account created by the owner. Vercel is an equal alternative the owner has mentioned (page + function in one project)

## Chain pieces

- **No contract of our own** if possible: audited OpenZeppelin account + WebAuthn verifier as deployed for the kit on testnet, pinned by WASM hash
- Spending-limit policy: use an existing testnet deployment if the kit provides one; otherwise deploy the audited OZ policy WASM ourselves (needs `stellar-cli`) **(unverified which applies)**
- Test stablecoin: our own test asset minted by the faucet (simplest), or Circle's testnet USDC if its faucet can pay a `C…` address **(unverified)**
- Data: balances and simulation from Stellar RPC; activity from RPC events (short retention is fine for a demo)
- **Testnet resets** wipe everything *(general knowledge)* → check the reset calendar against demo day; keep a redeploy / re-fund script

## Work order (dates added once the deadline is known)

0. Read the rules; owner lifts "no installs" for the listed tools; create host account
1. **Spike (1 day):** step A, passkey check page with no third-party code → bare page → passkey → smart account → sponsored transfer on testnet, first in browser-only mode (see "The spike on this machine"). Expo-web vs plain web is then decided in an isolated environment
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
- Step A (check page) and a browser-only spike need **none** of the above; a cloud dev environment needs none on the PC

## After the hackathon

- Decide: continue or stop
- If continue → Phase 0 of `07-roadmap.md` resumes; every `deferred` item in `08-open-topics.md` comes back, starting with the permanent passkey domain, name / trademark check and the production stack decision
- Hackathon wallets are not migrated: new domain, new passkeys, fresh accounts

## Shortcuts taken (fill in during the build)

- *(none yet)*
