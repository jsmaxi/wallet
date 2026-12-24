# 06 — Architecture, structure and technology

Proposed 2026-12-20. Nothing here is built or installed yet. Items marked **DECIDE** need the owner's call (collected in `07-roadmap.md`).

## As built (2026-12-24)

The text above and below is the proposal of the first day and is kept as written. This picture shows what exists now, on the test network:

![How the wallet fits together](architecture.svg)

- **In the browser:** the app (`apps/mobile`), the engine (`packages/core`, plain TypeScript, no dependencies), the adapters (the only code that reaches the network or the device), the passkey, and what the browser stores
- **Beside it:** the demo site (`demo/dapp`) that asks the wallet in a window of its own, and the fee sponsor (`services/api`), which pays fees and holds no key of any person
- **On the network:** one account contract per wallet, the checks and policies it calls, the tokens, the test pool and the price feeds
- **A payment:** preview, review and sign, hand over, the sponsor pays, the contract decides
- Not built from the proposal: classic accounts, native apps, a key-hiding proxy, remote configuration, notifications

## Positioning (what the architecture must serve)

- Not "another seed-phrase wallet with swap" — Varial, LOBSTR and MetaMask own that
- The edge: **(1) you always see what you are signing**, **(2) you can see and revoke what you have granted**, **(3) programmable security without a seed phrase** (passkeys, limits, recovery), wrapped in neobank-grade UX
- Everything else (swap, discover, NFTs, ramps) is integration work on top of that spine

## System overview

```
┌──────────────────────────── Client (one TypeScript codebase) ─────────────────────────────┐
│  apps/mobile  (Expo: iOS · Android · Web/desktop)                                          │
│  ┌──────────────┐ ┌──────────────────────────────────────────────────────────────────┐   │
│  │ App shell    │ │ Feature modules                                                    │   │
│  │ + WalletSheet│ │ Home · Send · Receive · Assets · Approvals · Activity · Swap ·     │   │
│  │ (dockable)   │ │ Discover · NFTs · Contacts · Security centre · Settings · About    │   │
│  └──────────────┘ └──────────────────────────────────────────────────────────────────┘   │
│  ┌──────────────────────────── packages/core (pure TS, no UI) ───────────────────────┐   │
│  │ Transaction pipeline: build → simulate → decode → risk-check → sign → submit       │   │
│  │ Accounts: Classic (G) · Smart (C) · Muxed (M/W)      Signers: ed25519 · passkey ·  │   │
│  │ Standards: SEP-1/2/5/7/10/23/24/29/41/42/43/45/48/50/53    ML-DSA · hardware · remote│   │
│  └────────────────────────────────────────────────────────────────────────────────────┘   │
│  Secure storage: iOS Keychain / Secure Enclave · Android Keystore · WebCrypto (web)        │
└────────────────────────────────────────────────────────────────────────────────────────────┘
        │ RPC (direct)            │ HTTPS (no secrets, no keys)            │ WalletConnect / SEP-43
        ▼                         ▼                                        ▼
  Stellar RPC providers     services/api  (stateless edge backend)      Dapps
  (+ Horizon adapter,       · key-hiding proxy (Soroswap, indexer, …)
   temporary)               · price cache (Reflector via RPC)
                            · fee sponsor / relayer front (OZ Relayer / Channels)
                            · remote config: Discover list, asset + scam lists
                            · push notifications (later) · recovery helper (later)
```

- **The backend can never move funds.** It holds no user keys; it only proxies, caches and (optionally) pays fees
- **The wallet keeps working if our backend is down**: core send/receive goes straight to public RPC; sponsored fees degrade to "pay your own fee"
- **Server-independent exit**: every account type has an export/recovery path that does not need our servers or domain

## Account model — owner's direction (2026-12-20): passkey smart account first, classic as fallback

- **Default path:** "Create wallet" → native passkey sheet → smart account (`C…`). No seed phrase, fees sponsored
- **Fallback, always available:** "Use a recovery phrase instead" / "Import existing wallet" → classic account (`G…`). Also addable any time from the wallet list, so users who want to choose still can
- **No account-type choice screen in onboarding** — one primary action, one quiet secondary link (an equal two-button choice forces a newcomer to understand the difference before they have a wallet)
- **Classic is also the compatibility rail** for what smart accounts cannot do yet (below), not just an alternative
- Both types sit behind one `Account` / `Signer` abstraction, so every feature module works with either

### What smart-first costs on day one (be honest in the UI)

- **Receiving from exchanges:** a classic `Payment` cannot target a `C…` address; the sender must do a contract `transfer`. Most exchanges withdraw with classic payments → per-exchange support **(unverified)**
- **Sending to exchanges:** Soroban calls carry no memo → muxed destination, or a classic payment with memo from a G-account
- **Dapps:** SEP-43 and the Wallets Kit assume G-accounts; Blend, Soroswap and Aquarius list no smart-account wallet today
- **Anchors / ramps:** SEP-45 is Draft; SEP-24 for `C…` **(unverified per anchor)**
- **Maturity:** account contracts are 0.x; recovery policy is in an unaudited release candidate → mainnet smart accounts use audited features only (passkeys, ed25519 recovery-code signer, thresholds, spending limit)

### Compatibility rail (design option, to validate in the spike)

- Each smart wallet can have a **companion classic address** whose key lives on the device
- Shown as "Deposit from an exchange" (G + memo-free) and used for "Send to an exchange" (classic payment with memo)
- Incoming funds are swept to the smart account when the app is open; non-custodial throughout
- Cost: the 1 XLM classic minimum balance, taken from the first deposit
- Alternatives: Rozo's beta "fixed G address", or muxed-only sends where the exchange supports them
- Prior art (2026-12-20 research): Manatee ships exactly this as a per-wallet relay account — sweep in, memo payments out, no backend; Rozo's fixed address forwards USDC only. Details in `03-accounts-passkeys-sponsorship.md`, "First funding"

### Comparison

| | Classic account (`G…`) | Smart account (`C…`) |
|---|---|---|
| Role | Fallback + compatibility rail | **Default** |
| Key | Ed25519 seed (SEP-5) generated on device, sealed in Keychain/Keystore behind biometrics | Passkey (secp256r1) verified on-chain; more signers addable |
| Onboarding | Recovery phrase shown and confirmed (the user chose this path) or imported; optional encrypted backup wrapped with a passkey-PRF key or passphrase | Passkey sheet → account exists |
| Compatibility | Everything: exchanges, anchors, SEP-10, SEP-43, WalletConnect, hardware | Gaps today: SEP-43 has no C support, memo-less Soroban sends to exchanges, SEP-45 is Draft |
| Fees | User pays (100 stroops) or we fee-bump; reserves sponsorable (CAP-33) | Needs a relayer with a G source account |
| Spend limits / session keys | Not enforceable on-chain (client-side warnings only) | On-chain policies (OpenZeppelin smart accounts) |
| Recovery | Encrypted backup, seed phrase, optional extra signer | Second passkey, guardians, timelock |
| Post-quantum | Follows SDF Stage 2 (2027, PQ signers via `set_options`) | ML-DSA verification is live (CAP-87, Protocol 30); adding a signer needs a custom verifier contract (none audited yet) |

- Why smart first: it is the edge (no seed, limits, recovery, PQ agility) and the passkey private key never enters our app's memory at all
- Why not smart-only: deposit/withdraw and dapp compatibility gaps would break "send, view, receive" for real users today
- Mainnet risk: if audited smart-account pieces or our relayer are not ready, classic can launch on mainnet first without changing the product story
- The owner's "one or more wallets, switch, rename" requirement makes a mixed list natural
- Details, costs and sponsorship sustainability: `03-accounts-passkeys-sponsorship.md`

## Client

### Stack — DECIDE #1

- **React Native + Expo** (SDK 58 → 59), **TypeScript**, New Architecture, Hermes
- Web/desktop from the same code via Expo web (react-native-web)
- Why: native passkeys, Keychain/Keystore, biometrics, QR, NFC and push are first-class; the whole Stellar surface is TypeScript-first (stellar-sdk, smart-account-kit, Wallets Kit, Soroswap/Blend/Reflector clients); Varial, Phantom and Rainbow ship on it, so hard problems have public prior art
- Rejected: PWA + Capacitor/Tauri (passkeys in WebViews are fragile, storage not hardware-backed) · Flutter (cannot reuse the TS kits, single-vendor Stellar SDK) · fully native (best security, too costly for a small team + separate web app)
- Risks: fast Expo cadence; polyfill ordering for stellar-sdk on Hermes; large npm tree; web build has weaker key storage than native; react-native-passkeys is 0.x from one maintainer
- **Hackathon build (2026-12-20):** the same Expo project, web target first, demoed in a phone browser. The spike passed (kit + `stellar-sdk` bundle and run under Expo web with a real passkey), so the plain-web fallback is not needed. `packages/core` stays framework-free either way. Details in `09-hackathon-plan.md`; this does not settle the production stack

### Stack questions answered (2026-12-20; platform facts from general knowledge, not re-verified today)

**Do we need a Mac to build for iOS?**

- iOS binaries can only be compiled with Xcode on macOS — true for React Native, Flutter and native Swift alike
- With Expo, **EAS Build** compiles and signs iOS in Expo's cloud from Windows, so day-to-day work does not need a Mac. Needs an Apple Developer account (paid yearly; wallets must be organisation-enrolled). Free-tier build quota is limited — check current terms
- From Windows: Android is fully local (Android Studio + emulator); iOS is tested on a real iPhone via a development build or TestFlight. The iOS Simulator and Xcode debugging tools need a Mac
- For a wallet, cloud builds mean source and signing credentials pass through a third party → fine for testnet/beta; **get a Mac (a Mac mini is enough) or a CI we control before the iOS mainnet release**
- Native Swift would require a Mac from day one; React Native is the option that needs one latest

**How well does it handle native features?**

- React Native is not a WebView: it renders native views and calls native APIs through modules
- Covered by maintained modules: passkeys, Keychain/Keystore, biometrics, camera/QR, NFC, push, deep/universal links, haptics
- Anything missing can be written by us as an Expo Module in Swift/Kotlin (same language as a native app, just smaller)
- Needs native code regardless of framework: home-screen widgets, Live Activities, browser extensions, custom Secure Enclave key operations

**Does it cover web and desktop?**

- **Web: yes.** Expo builds the same code for the browser through `react-native-web` (0.22.0); the output is an ordinary website / PWA
- **Desktop, three routes:**
  - the web build opened in a desktop browser (no extra work) — our default
  - the web build wrapped in Electron or Tauri for an installable Windows / macOS / Linux app (later, if wanted)
  - React Native Windows / macOS (Microsoft-maintained, native desktop UI) — not an Expo target, most community modules lack desktop support → not planned
- **Browser extension** (what desktop dapp users expect from a wallet) is a separate package: it reuses `packages/core` and the UI, but needs its own provider injection and extension plumbing → later
- Not everything is shared: storage, camera and NFC need per-platform code; animation and gesture libraries do support web
- **Passkey-first helps here:** the same passkey (same domain) opens the same smart wallet on phone and desktop web, and no secret is stored in the browser. A classic seed in a browser is the weak case → on web, classic accounts stay import-at-your-own-risk or watch-only until there is an extension or hardware-wallet path

**What problems can it cause?**

- Upgrade churn: several Expo/React Native releases a year, some breaking; native modules can lag new OS versions
- Polyfills for stellar-sdk on Hermes (`Buffer`, `crypto.getRandomValues`, typed arrays) must load first
- Large npm dependency tree (Varial mobile: 93 direct runtime deps)
- Bugs that cross the JS ↔ native boundary are harder to debug
- Web/desktop target is not free: some native modules have no web version → platform-specific code paths
- Key libraries with a single maintainer (e.g. `react-native-passkeys`) → be ready to fork or replace

**Compared with native Kotlin + Swift**

| | React Native + Expo | Native Kotlin + Swift |
|---|---|---|
| Codebases | One (iOS, Android, web/desktop) | Two, plus a third for web |
| Mac required | Before iOS mainnet release | From day one |
| Stellar tooling | First-class: stellar-sdk, smart-account-kit, Wallets Kit, protocol SDKs are TypeScript | Kotlin/Swift SDKs from one vendor (Soneso); SDF's Kotlin wallet SDK is archived; smart-account client must be rewritten twice |
| Platform security APIs | Via modules; own native module where it matters | Direct |
| Dependency surface | Large (npm) | Small |
| Performance / polish | Very good with Reanimated on the UI thread; needs care | Best |
| New OS features | After module support | Day one |
| Effort for a small team | Lowest | Roughly 2–3× |

- Who ships on React Native: Varial, Phantom, Rainbow, MetaMask mobile, Ledger Live mobile. Trust Wallet is native with a shared C++/Rust core

**How vulnerable is it?**

- Most wallet losses come from phishing, malicious signatures and compromised dependencies — not from the UI framework's runtime
- React Native-specific exposure, and the mitigation:
  - **npm supply chain** (the real one — 2025's chalk/debug hijack swapped crypto addresses) → exact pins, frozen lockfile, install scripts off, release-age delay, minimal deps, SBOM, review of every update
  - **Secrets in JS memory** (JS strings cannot be wiped) → passkey accounts have no secret in the app at all; for classic seeds, sign inside a small **native key vault module** so the seed never enters JS
  - **Over-the-air JS updates** bypass store review → disabled for this app
  - **JS bundle is easier to read and repackage** than compiled code → irrelevant for open-source; mitigated by store signing; a rooted/jailbroken device is at risk in any stack
- Same in every stack: in-app browser/WebView isolation, clipboard hijacking, screen overlays, backend compromise

**Are keys in JS memory, and is native immune?**

- Not a JS-vs-native split: any app that signs with a seed holds it in its own process memory at the moment of signing. Phone secure hardware generally cannot sign with Stellar's Ed25519 (the iOS Secure Enclave does P-256 only), so a native Swift app decrypts the seed into memory too
- On a normal (non-rooted) phone other apps cannot read our process memory, whatever the language; on a rooted or jailbroken phone both are readable
- What is actually worse in JS: (1) secrets cannot be reliably wiped (immutable strings, garbage collector), (2) every npm dependency shares the same runtime and could read them
- **Our design keeps keys out of JS entirely:**
  - Passkey account (default): the key lives in the OS authenticator; neither our JS nor our native code ever holds it
  - Classic seed (fallback): read from Keychain/Keystore → sign → wipe, all inside a small native module; only the signature returns to JS
  - Recovery-phrase display and entry screens: render with native views so the phrase does not pass through JS
- Residual risk in JS: a compromised dependency cannot take the key but could change what is shown or what is sent for signing → dependency policy, plus optional hardening: the native signer decodes the transaction itself and shows amount and destination in a native confirmation before signing
- Net: with the mitigations above the residual gap to native is mostly dependency hygiene, which is a process cost, not an architectural flaw

### Libraries (candidates, all to be pinned exactly; none installed)

- Stellar: `@stellar/stellar-sdk` 17.x · `smart-account-kit` · `@reflector/contract-client`
- Keys/crypto: `expo-secure-store`, `expo-local-authentication`, `react-native-passkeys`, `react-native-quick-crypto`, `@noble/*` (audited)
- UI/motion: `react-native-reanimated` 4, `react-native-gesture-handler`, `react-native-keyboard-controller`, own sheet component (or `@gorhom/bottom-sheet` as base), NativeWind or own token-based styles — **DECIDE with first UI spike**
- State/data: `zustand` (local state), TanStack Query (server cache), MMKV or SQLite for non-secret local data (contacts, favourites, settings)
- Connectivity: `@reown/walletkit`, own SEP-43 provider + Wallets Kit module
- Other: `expo-camera` (QR), `i18next`, Jest + React Native Testing Library, Maestro (E2E), Fonts: Space Grotesk + Inter (both OFL)

### App shell and the "soft keyboard" wallet sheet

- The wallet surface is one component, **`WalletSheet`**, that slides in like a keyboard
- Settings: **dock edge** (bottom default; top / left / right) and **density** (condensed / full); snap points; spring animation; haptics; respects reduced-motion
- Behind the sheet: the **canvas** — home, Discover / in-app browser, scanner. The sheet rises over a dapp to review and sign, exactly like a keyboard rises over a text field
- On web/desktop the same sheet docks right as a side panel
- Built on Reanimated + gesture-handler; one layout engine parameterised by edge, so all four docks are the same code
- Interpretation to confirm with the owner — **DECIDE #5**

### Feature modules (each a folder with screens, hooks, tests)

- **Home** — fiat total (hide/show), assets, quick actions
- **Send** — recipient resolver (G / M / C / W, federation, contacts, QR), memo-required check, muxed rules, poisoning/first-time-recipient warnings, review, sign
- **Receive** — address + QR, G+memo default, optional M address, SEP-7 `pay` link
- **Assets** — trustlines add/remove, claimable balances (quarantine unknown senders), reserves explained ("available" vs "reserved")
- **Approvals** — list SEP-41 allowances, trustline authorisations, signers, sponsorships; one-tap revoke
- **Activity** — statement-style feed, Stellar Expert links, event details
- **Swap** — Soroswap aggregator (mainnet), path payments fallback
- **Discover** — remote curated list + local favourites (name, URL), in-app browser
- **NFTs** — SEP-50 / SEP-39 gallery
- **Contacts** — local address book, never uploaded
- **Security centre** — backup status, signers, limits, recovery setup, connected dapps
- **Settings / About / Legal** — network (testnet/mainnet), sheet dock + density, currency, language, protocol version (from RPC `getNetwork`/`getVersionInfo`), wallet version, privacy, ToS, disclaimers

## Core library (`packages/core`) — the spine

Pure TypeScript, no React Native imports, fully unit-testable, reusable by a future extension or web wallet.

### Transaction pipeline (every signature goes through it)

1. **Build** — from an intent (send, trust, approve, swap…) or from external XDR (dapp, SEP-7, WalletConnect)
2. **Simulate** — `simulateTransaction` (Soroban) or local effect computation (classic): fees, state changes, auth entries, restore preamble
3. **Decode** — XDR → typed summary (`inspectTransaction()`), contract calls named via SEP-48 specs, tokens via SEP-41/SEP-42 lists
4. **Risk-check** — rules engine → `info` / `caution` / `block`: unknown contract, unlimited or long-lived allowance, new signer / threshold change, account merge, trustline to flagged issuer, flagged destination (Stellar Expert directory), memo missing, muxed+memo conflict, balance-change mismatch, fee anomaly, expired/absent time bounds, V1 auth credentials
5. **Present** — "You send / You receive / You allow / This changes who controls your account", all-in fee in fiat
6. **Sign** — via the account's signer(s); V2 auth credentials; never blind-sign without an explicit "unverified" screen
7. **Submit** — direct, fee-bump, or relayer; track to finality; surface failure reasons in plain language

### Other core parts

- `address/` — strkey parse/validate for G, M, C, W, B, L; muxed helpers (unsigned ID as string); SEP-23 test vectors
- `accounts/` — `ClassicAccount`, `SmartAccount`, shared `Account` interface
- `signers/` — `Signer` interface: `ed25519`, `passkey-p256`, `ml-dsa`, `hardware`, `remote` → crypto-agility lives here
- `sep/` — SEP-1 toml, SEP-2 federation, SEP-5 derivation, SEP-7 URIs (verify signature), SEP-10 / SEP-45 auth, SEP-24 flows, SEP-29, SEP-53 messages
- `fees/` — base fee and surge stats, reserve math, Soroban resource fees
- `data/` — interfaces `LedgerSource` (RPC), `HistorySource` (indexer / Horizon), `PriceSource` (Reflector) so providers can be swapped

## Backend (`services/api`)

- Stateless edge functions (Cloudflare Workers recommended: stellar-sdk runs there) — **DECIDE #3**
- Endpoints: `/prices` (Reflector read + cache), `/proxy/*` (Soroswap, indexer; API keys server-side), `/config` (Discover list, asset lists, scam lists, feature flags — signed), `/sponsor` (classic fee-bump and CAP-33 onboarding; smart-account relay via OZ Relayer / Channels), later `/push`, `/recovery`
- Abuse controls on `/sponsor`: simulate first, fee cap per request, device attestation (App Attest / Play Integrity), per-account / per-device / per-IP quotas, allow-list of WASM hashes, contracts and functions, daily budget cap, kill switch (template: `relayer-proxy` in `stellar/smart-account-kit`)
- Hosted OZ Channels for testnet and early beta only; own relayer limits before mainnet (the hosted free tier has an undisclosed cap)
- No user database at launch; no PII; logs without addresses where possible
- Sponsor key in KMS / secret store, low balance, auto-top-up alerts

## Contracts (`contracts/`)

- Start with **none of our own**: use audited OpenZeppelin `stellar-accounts` releases (v0.8.0 today) and its WebAuthn verifier, pinned by version and WASM hash
- Likely needed later: a **multicall** contract (Soroban allows one invocation per transaction), an **ML-DSA verifier** (none ships in the OZ package), possibly a factory/deployer
- Wait for audited upstream rather than fork: `social_recovery` and `recipient_guard` policies are in the unaudited 0.9.0 release candidate
- Deployer key is chosen once — smart-account addresses derive from it
- Anything we write: Rust + Soroban SDK, tests, external audit before mainnet

## Connectivity (how dapps reach the wallet)

- **WalletConnect v2** (Reown WalletKit) — primary on mobile: `stellar_signXDR`, `stellar_signAndSubmitXDR`, `stellar_signMessage`, `stellar_signAuthEntry`
- **In-app browser** — injected SEP-43 provider + SEP-60 discovery events; `isPlatformWrapper()` in our Wallets Kit module so dapps auto-select us
- **Stellar Wallets Kit module** — own package (`@stellar-wallets-kit/core` peer), then a PR upstream
- **SEP-7** — incoming `web+stellar:` links and QR (verify signature before showing origin)
- **Smart-account connectivity** — follow/contribute to SEP-43 PR #2081 and the clear-signing discussion #2026
- **Multi-signer** — interoperate through **Refractor** (pending-transaction store) and SEP-7 so the wallet works with Stratum, Stellar Lab and LOBSTR Vault; no protocol of our own

## Smart-account client — spike needed

- `smart-account-kit` assumes a browser (IndexedDB, `navigator.credentials`) and has no recovery or PRF support
- Option A: run the kit under React Native with a custom storage adapter and a WebAuthn shim over `react-native-passkeys`
- Option B: a thin client of our own in `packages/core` over the OZ contracts (auth digest, rule selection, DER → low-S r‖s)
- Decide after a testnet spike; either way pin the account WASM hash and refuse unknown ones
- Client-side **lockout guards** are ours to build: never remove the last admin path, simulate every rule change

## Repository layout (monorepo, pnpm workspaces + Turborepo)

```
apps/
  mobile/            Expo app — iOS, Android, web/desktop
  site/              landing + legal pages; hosts apple-app-site-association and assetlinks.json
services/
  api/               edge backend (proxy, prices, config, sponsor)
packages/
  core/              pure-TS wallet engine (pipeline, accounts, signers, SEPs, address)
  integrations/      reflector, soroswap, blend, rozo, ramps, stellar-expert links
  connect/           WalletConnect, SEP-43 provider, Wallets Kit module
  ui/                design tokens (colour, type, motion), primitives, WalletSheet
  config/            shared tsconfig, eslint, prettier
contracts/           Soroban (Rust) — empty until needed
spikes/              throwaway experiments, one folder each; not part of the app (first: passkey-check/)
docs/                these notes
```

## Security architecture

- Passkey accounts: the private key stays in the platform authenticator; the app only ever sees signatures
- Classic seeds: generated on device with the OS CSPRNG, held in hardware-backed storage, biometric-gated, and used inside a small native key vault module (Swift/Kotlin) so the seed does not enter the JS runtime; never in logs, analytics, crash reports or clipboard without an explicit, timed action
- **One key per account** (security notice #1899: no key reuse across accounts)
- **Compromised devices (owner requirement, 2026-12-20): detect rooted / jailbroken phones and prevent wallet use on them**
  - Two layers: on-device checks at launch and before every signature (root/jailbreak indicators, hooking frameworks, debugger, emulator in release builds) + OS attestation verified by our backend (Play Integrity on Android, App Attest on iOS)
  - Prevent = no wallet creation, no key import, no signing; sponsored fees refused without a valid attestation
  - Detection is best-effort — determined attackers can hide root — so it lowers risk, it does not remove it; say so honestly in the security page
  - Never strand funds: a blocked user keeps a view-only screen and clear instructions to move to a clean device (synced passkey, second passkey, recovery code, or recovery phrase)
  - To settle: handling of false positives (custom ROMs, developer devices) and whether testnet builds are exempt for development
  - Mobile only — there is no equivalent check for the web build
- Signing code is never delivered over-the-air; OTA updates disabled or limited to non-signing assets
- Screens with secrets block screenshots/screen recording (where the OS allows) and blur in the app switcher
- Supply chain: exact pins, frozen lockfile, install scripts disabled, release-age delay, minimal dependencies, SBOM per release, reproducible builds as a goal
- Remote config is signed; a compromised backend can hide features but cannot change what a signature screen shows
- Threat model, audit plan and incident runbook are written before mainnet

## Post-quantum readiness (honest version)

- `Signer` abstraction makes algorithms swappable; accounts can add/rotate signers without changing address
- Smart accounts: optional ML-DSA signer once verifier contracts and the context-string convention settle (#2091)
- Classic accounts: adopt SDF Stage 2 PQ signers when they ship (2027); keep the seed available because proposed frozen-account recovery schemes need it
- Backups: symmetric encryption (already PQ-safe at 256-bit); consider hybrid key exchange for any server transport
- Wording: "post-quantum ready", never "quantum-proof"; never prompt users to move funds for PQ reasons

## Design system

- Tokens first: colour (cardinal red, jay blue, neutral scale, semantic info/caution/block), type (Space Grotesk display, Inter text, tabular numerals for amounts), spacing, radius, motion (spring presets shared by the sheet)
- Light + dark; WCAG AA contrast; dynamic type; RTL-ready; i18n from day one
- Red is a brand colour **and** the conventional danger colour → reserve a distinct semantic "block" treatment (icon + label + pattern), never colour alone
- Banking verbs in copy; chain jargon one level down
- **Edge-to-edge** layout with safe-area insets read in one place; bottom is the default dock on phones because side and top edges belong to system gestures → `11-ui-ux.md` (full mobile UI/UX checklist); brand tokens → `10-brand.md`
