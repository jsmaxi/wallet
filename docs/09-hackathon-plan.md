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
5. Set a **daily spending limit** in Settings → try to exceed it → the app stops it at the review → press "Let the contract refuse it" → refused by the wallet's own contract, not just by the app (wording per `14-edge-plan.md`, decision 1)
6. **Lose the passkey**: sign out, clear the browser → **Recover with a code** → wallet address + the code from paper → one device prompt makes a new passkey → the wallet opens → remove the lost passkey in Settings (built in slice 13, `14-edge-plan.md`)
7. Flip the **wallet sheet** to another edge / density
8. **About**: protocol version (30, "Bell"), wallet version, disclaimers; links out to Stellar Expert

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
- **Build it as the Expo app with the web target first** (same project later produces Android / iOS) — *if* a one-day spike passes: kit + `stellar-sdk` bundle and a passkey → smart account → sponsored transfer work under Expo web → **passed 2026-12-20** (see "Step C")
- **Fallback, decided on day one, not day five:** if the spike is not green within a day, build the UI as a plain web app (Vite + React + TypeScript). `packages/core` (pipeline, decoder, addresses) is framework-free either way and moves into the native app unchanged; only screens would be redone later
- This does **not** settle the production stack (`07-roadmap.md`, decision 1) — it only picks the fastest honest demo
- Passkeys need HTTPS (or `localhost` on the dev machine). To test on a phone, deploy to a real HTTPS host early; that host name becomes the (throwaway) passkey domain
- **Root / jailbreak blocking** (owner requirement) applies to native builds; a browser has no equivalent check. Not in the web demo; required again the moment a native build is handed out beyond judges

## The spike environment — Windows, contracts, safety (2026-12-20)

### Windows browser + Windows Hello

- **Works on Windows** (confirmed by the runs under step A below). The spike is a web page; Chrome, Edge and Firefox on Windows pass passkey requests to Windows Hello (PIN, fingerprint or face) *(general knowledge)*
- `http://localhost` counts as a secure context, so passkeys work there without HTTPS. The passkey is bound to the name `localhost` → throwaway *(general knowledge)*
- The account's verifier needs a P-256 (ES256) key. Windows' passkey APIs support elliptic-curve algorithms since Windows 11 22H2 ([Microsoft](https://learn.microsoft.com/en-us/windows/security/identity-protection/hello-for-business/webauthn-apis))
- A Windows Hello passkey stays on that PC — it does not sync to a phone *(general knowledge)*. Fine for the spike; phone testing needs an HTTPS host and a passkey made on the phone
- PRF is **not** needed: the kit does not use it (`03`). Windows Hello PRF exists only after the Feb 2026 update
- An automated or embedded test browser cannot stand in for this: the Windows Hello prompt must be approved by a person in a regular browser
- **Cheapest proof (step A):** a one-file check page with no third-party code — create an ES256 passkey, sign a challenge, verify the signature in the page. Zero installs
  - **Written 2026-12-20:** `spikes/passkey-check/index.html` + `serve.mjs` (Node built-ins only; serves that one page on `127.0.0.1`). Run `node spikes/passkey-check/serve.mjs`, open `http://localhost:4174` in a browser on the same computer
  - Browsers *(general knowledge; what was confirmed is in the runs below — the page reports its own result per browser)*: Edge, Chrome and Brave share one engine and all hand passkeys to Windows Hello; Firefox on Windows does too. Chrome may offer Google Password Manager first — pick Windows Hello to test Windows Hello. Safari on an iPhone or Mac is tested later from an HTTPS address (the page needs no change for that: it takes its passkey name from the address it is opened on)
  - A Windows Hello passkey is shared by every browser on the PC, but each browser remembers its own test data → run steps 1–3 again in each browser tested; one browser is enough for the spike, one Chromium browser plus Firefox is a fuller check
  - Steps in the page: browser checks → create → sign and verify → sign in again without naming the passkey → optional PRF. Also reports whether the passkey syncs, where it is stored and whether the signature is in "low" form. Ends in a verdict and a copyable report
  - The page blocks all network use by its own content-security policy
  - **First real run (Firefox on Windows, 2026-12-20): creation failed with `UnknownError`.** Most likely cause: the page asked for the PRF extension with an empty request, which Windows Hello is reported to reject for the whole passkey ([Mozilla accounts note](https://mozilla.github.io/fxa/storybooks/pr-20786/)) (confirmed by the second run). The simulated passkey could not catch this — it accepts anything
  - Page changed the same day: creation no longer asks for PRF (the wallet's main path does not use it); PRF at creation is an opt-in tick box and is sent with a value; if creation fails for a reason other than a cancel, the next click retries with simpler settings (no extras → any authenticator) and the report says which settings worked
  - **Second run (Firefox on Windows, 2026-12-20): all steps pass, first try.** Verdict "Ready". From the page's report:
    - ES256 key created by Windows Hello, user verified, findable without a saved identifier; provider reported as Windows Hello
    - Passkey **stays on this device** (not synced) → confirms the wallet needs a second way in (second passkey or recovery code is in the Should scope)
    - Both signatures came back in **"high" form** → the conversion to low form before sending to the contract is needed in practice, not just in theory (the kit does it; our own client would have to)
    - Sign-in without naming the passkey returned the account identifier
    - PRF returned 32 bytes, identical on two runs, **although PRF was not asked for at creation** — matches the community reports for Windows Hello; one device only
    - Removing the empty PRF request was the only change between the failed and the passing run → the cause is confirmed for that setup
  - **Third run (Edge on Windows, 2026-12-20): all steps pass.** Same provider (Windows Hello), passkey stays on device, PRF stable on two runs. One signature came back in low form and one in high form → either can occur on the same passkey, so the conversion must always run
  - **Fourth run (a second Chromium-based browser on Windows, 2026-12-20): all steps pass**, same provider, both signatures in low form, PRF stable
  - → Step A holds for Firefox, Edge and a second Chromium browser on Windows. Not yet run: any phone (needs an HTTPS address)
  - → **Step A is done.** Next: the bare spike page (passkey → smart account → sponsored transfer), browser-only mode first
  - → **Lesson for the wallet:** never send optional passkey extensions the flow does not need; if PRF is ever requested at creation, send it with a value and be ready to retry without it
  - Before the real runs the page was exercised with a **simulated** passkey in an automated browser (all paths, plus tampered signature, wrong passkey, cancelled prompt). A simulated passkey accepts anything, so it does not replace a real-device run

### Step B — the browser-only spike (2026-12-20)

- `smart-account-kit` 0.11.1: Apache-2.0, browser module, three dependencies (`@stellar/stellar-sdk` ^17.4, `@simplewebauthn/browser` ^13.3, `smart-account-kit-bindings` 0.6.0) ([npm](https://www.npmjs.com/package/smart-account-kit))
- Public CDNs already serve it as a ready browser module at a pinned version (esm.sh, jsDelivr) → a page can import it with no install and no bundler. It runs after one fix, see the results below
- Testnet settings are published in the kit's demo config ([`demo/.env.example`](https://github.com/stellar/smart-account-kit/blob/main/demo/.env.example)): account code hash `c514d35e…b9e1` (stellar-accounts v0.8.0), WebAuthn verifier `CC7EKIHQ…OM3F`, native XLM token contract `CDLZFC3S…CYSC`, and a **spending-limit policy already deployed** (`CC3CEYQA…YPA5`) → no `stellar-cli` needed for the Should scope either
- Fees: the kit's default deployer key is public and sign-only, so something else must pay. Three routes in the kit's README:
  - a relayer (`relayerUrl`) — SDF runs a public testnet proxy for the demo, but it answered **403 to a request from a `localhost` page**, so assume it only serves its own demo site **(unverified beyond that one probe)**
  - `createWallet(…, { autoSubmit: false })` and submit the returned payload from any funded account
  - **a dedicated deployer key** (`deployerSecret`) that pays the fees — for the spike: a throwaway testnet key generated in the page and funded by Friendbot. No relayer, no API key, nothing secret in the repo. Wallet addresses then differ from default-deployer ones → fine for a throwaway
- → Spike order: first prove passkey → account → transfer with the throwaway fee payer (the wallet itself pays nothing); put a real relayer behind our own `/sponsor` afterwards
- The kit's own README states the SDK, demo and relayer proxy are **unaudited** and the deployed account code is a later revision than the audited one → matches our disclaimer; keep testnet only
- The kit accepts a custom WebAuthn implementation "primarily for testing" → the spike can be exercised with a simulated passkey before a real run with Windows Hello

- **Step B page (2026-12-20), works with a simulated and with a real passkey:** `spikes/smart-account/index.html` + `serve.mjs` (Node built-ins only). Run `node spikes/smart-account/serve.mjs`, open `http://localhost:4176`
  - Steps: load libraries → fee payer (throwaway testnet key made in the page, funded by Friendbot) → create wallet → test funds → send 1 XLM back to the fee payer. Ends in a verdict and a copyable report (public addresses and transaction identifiers only)
  - The page's own content-security policy allows only esm.sh, the testnet RPC, Horizon and Friendbot; the kit's indexer lookup is switched off
  - **Load failure found and fixed:** esm.sh builds `bignumber.js` 11.1.4 from its plain-script browser file, which gives an empty module, so `@stellar/stellar-sdk` 17.x stops at load (`r.clone is not a function`). Fix: an import-map line that points that address at the package's real module file (`dist/bignumber.mjs`). A bundler resolves this correctly, so it is a CDN-only problem
  - Versions fixed at the top level only (kit 0.11.1, bindings 0.6.0, stellar-sdk 17.5.0, simplewebauthn 13.3.0); the libraries' own dependencies are resolved by the CDN at load time → not reproducible, acceptable for a throwaway testnet page only. The real build needs a lockfile
  - **Results on testnet, simulated passkey in an automated browser** (one run each unless noted):
    - Libraries load in ~0.4 s; fee payer ready in ~5 s
    - **Wallet created in ~3 s**; the wallet's balance is 0 afterwards → creating it cost the wallet nothing
    - Test funds (the kit's `fundWallet`) arrive in ~15 s
    - **Transfer of 1 XLM in ~7 s; the wallet went down by exactly 1 and the fee payer paid the fee** → fee sponsorship works in principle (here by a plain funded key, not yet a relayer)
    - Fee for the transfer: ~0.15 XLM, far above a classic payment → sponsorship cost per transfer matters for the relayer budget **(one measurement; whether part is refunded and what mainnet charges is unverified)**
    - Signatures in low and in high form were both accepted → the kit converts them
    - Cancelled device prompt → the kit returns error 5002 and nothing is sent; reloading the page restores the wallet without a prompt
  - What the kit asks the device for: ES256 only, user verification required, discoverable credential "preferred", no extensions, no restriction to the built-in authenticator → a real browser may also offer a phone or security key; no PRF request is sent
  - **Real-device run (Firefox on Windows, Windows Hello, 2026-12-20): all four steps pass, first try.** Verdict "Works"
    - Wallet created with a real passkey; balance 0 afterwards → creation cost the wallet nothing
    - 1 XLM sent; the wallet went down by exactly 1; the fee payer paid ~0.153 XLM → same fee as the simulated run, so the figure is stable across two measurements
    - Times include the person answering the device prompt: create ~16 s, send ~14 s. Libraries took ~12 s on the first, uncached load from the CDN → a real build must ship its own bundle
    - Not yet run: other browsers, any phone
  - **Second real-device run, same day: step 4 failed with `[5002] CredentialsContainer request is not allowed`**; steps 1–3 passed. The page had not changed since the passing run
    - Firefox refuses a passkey request when the page is not the active, focused tab at that moment ([Firefox source](https://sources.debian.org/src/firefox/149.0-1/dom/credentialmanagement/CredentialsContainer.cpp)). On send, the kit first talks to the network (token details, build, simulate) and only then asks for the passkey → a gap of several seconds in which a switch to another window makes the request fail **(most likely cause; not reproduced on the device)**
    - Nothing was sent; pressing the button again is safe
    - Page changed: balances are read ahead of time instead of between the press and the prompt (measured gap now ~2.7 s, all of it inside the kit), the step says to keep the window in front, and this error gets a plain-words explanation. Same change in `spikes/expo-web/`
    - → **Lesson for the wallet:** do all preparation (build, simulate, decode for the review screen) *before* the user presses Confirm, so the passkey prompt opens at once; treat this error as "try again", never as a failed payment
  - **Fee, more data:** a second transfer from the same wallet cost the fee payer ~0.0013 XLM, against ~0.153 XLM for the first (three first transfers measured, one second transfer) → the first transfer carries a one-time cost **(cause unverified — likely first-use storage)**. Budget sponsorship per new wallet and per transfer separately
  - → **Step B is done: passkey → smart account → fee-paid transfer works on testnet with a real device passkey, with no code installed locally and no contract of our own.** Still open from this step: a real relayer instead of the throwaway fee payer; the cost per sponsored transfer

### Step C — the same flow under Expo web (2026-12-20: passed)

- Question: does the flow still work when the kit is bundled by Expo (Metro) and drawn with React Native components on the web? Decides Expo-web vs plain web app
- Project: `spikes/expo-web/` — Expo SDK 58.1.4, React 19.3.0, React Native 0.88.2, react-native-web 0.21.4, kit 0.11.1, stellar-sdk 17.5.0, all fixed at the top level; one screen (`App.tsx`) with the four steps, a verdict and a report. Steps to run are in its `README.md`
- **Runs in a GitHub Codespace** (`.devcontainer/devcontainer.json`: Node 22 image, telemetry off, ports 8081 / 8082) → nothing is installed on a personal computer. The passkey prompt still happens in the tester's own browser, on the Codespace's HTTPS address
- Written without installing anything, so **the bundling itself is untested** — that is the point of the run. Checked beforehand: config files parse; the screen's code runs end to end on testnet in a browser harness (react-native-web and the libraries from a CDN, simulated passkey), including the cancelled-prompt path and a phone-width layout
- Known risks, with the first thing to try in the README: the kit's optional wallet-adapter import (inside a `try`, so Metro should skip it **(unverified)**); the dev server behind the Codespace's forwarded address (fallback: export the static build and serve it)
- The page reports which addresses it loaded code from → a real Expo build must show only its own
- **Run in a Codespace with a real device passkey (Firefox on Windows, Windows Hello, 2026-12-20): all four steps pass.** Verdict "Works under Expo web"
  - Expo's bundler (Metro) accepted the kit and `stellar-sdk`; no bundler error was reported, and the page shows "All code came from this address" → nothing from a CDN
  - Passkey created and used on the Codespace's forwarded HTTPS address, through the dev server on port 8081 → passkeys are not limited to `localhost`; the fallback (static export) was not needed
  - Wallet created at no cost to itself; 1 XLM sent; the fee payer paid ~0.153 XLM for this first transfer, matching step B
  - Not established: whether the exported static build behaves the same; other browsers; any phone
- → **Stack for the hackathon build is settled: the Expo project with the web target.** The plain-web fallback is not needed. This still does not settle the production stack (`07-roadmap.md`, decision 1)
- → **Step 1 of the work order (the spike) is complete.** Next: step 2, Core
- Residual risk: a Codespace can write to the repo it was opened from → install scripts are blocked (`.npmrc`), do not push from it unread, delete it after the test. No lockfile yet → deeper dependencies float

### Soroban contracts

- **Used from the first click, written by us: none.** The wallet account *is* a Soroban contract, but creating a wallet deploys an instance of the audited OpenZeppelin account code that is already on testnet; the passkey verifier is already deployed too (see Chain pieces) — confirmed by the step B spike
- No Rust, no `stellar-cli`, no contract build for the spike or for the Must scope
- First points where contract tooling could be needed: spending-limit policy, only if no testnet deployment exists (Should); ML-DSA verifier (Stretch)

### Where third-party code runs — keeping the PC safe

- Two different exposures:
  - **Node side** — install scripts, bundler, dev server. Runs with the developer's file access → this is what needs isolating
  - **Page side** — library code inside the browser tab. Confined by the browser: cannot read the disk. The passkey's private key stays inside Windows Hello / the TPM; a page can only ask for a signature, which the user approves each time. Testnet only → nothing of value to take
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

- **No wallet contract of our own**: audited OpenZeppelin account + WebAuthn verifier as deployed for the kit on testnet, pinned by WASM hash
- Spending-limit policy: the kit's demo config lists a testnet deployment (see "Step B" above) → use it; no deployment of our own needed **(to confirm when first called)**
- Test stablecoin (owner, 2026-12-20): **our own token contract built from the OpenZeppelin Stellar library**, minted by the faucet; a classic asset with its built-in token contract is the fallback. Details in `12-core-plan.md`, "Test token"
- Data: balances and simulation from Stellar RPC; activity from RPC events (short retention is fine for a demo)
- **Testnet resets** wipe everything *(general knowledge)* → check the reset calendar against demo day; keep a redeploy / re-fund script

## Work order (dates added once the deadline is known)

0. Read the rules; owner lifts "no installs" for the listed tools; create host account
1. **Spike (1 day):** step A, passkey check page with no third-party code → bare page → passkey → smart account → sponsored transfer on testnet, first in browser-only mode (see "The spike environment"). Expo-web vs plain web is then decided in an isolated environment
2. **Core:** build → simulate → decode → preview pipeline; send / receive; faucet; balances → planned in `12-core-plan.md`; **started 2026-12-20, complete 2026-12-21** (slices 0 to 8 done: engine basics, workspace, account with a real passkey, balances and test funds, the signing pipeline, the Send screens with real payments, Receive with a QR code that scans, the fee sponsor service, deployed with the app on Vercel 2026-12-21 with a real sponsored payment; the test token, deployed on testnet, which the wallet shows, claims and sends; all 34 checks in `apps/mobile/README.md` passed). Next: step 3
3. **Edge:** external XDR + risk rules; spending limit; recovery signer + lock-out guard → planned in `14-edge-plan.md` (2026-12-21; decisions taken, spike passed, slices 10 to 12 of 14 done; slice 13, recovery code and guard, written and passed in the test page, the user's run pending; slice 14: the second passkey (14a) written and passed in the test page, "Lock the limit" (14b) planned, not started)
4. **Shell:** brand (`brand/`, `10-brand.md`), wallet sheet, About, disclaimers; UI/UX top picks from `11-ui-ux.md` → `15-shell-plan.md` (2026-12-21: all five choices as recommended; slices 15 to 17, the look, canvas and wallet sheet, About and Back, are written and wait for their checks; slice 18, extras, was not chosen; 2026-12-22 added on request: five-colour scheme with dark / light / system, the brand fonts, an own number pad, an activity list of the past 7 days)
5. **Submission:** demo script, 2–3 minute video, README with screenshots, live link, list of testnet contract IDs and transaction hashes as proof → planned in `16-submission-plan.md` (2026-12-22; plan only, waits for five choices and for the hackathon's rules)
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
