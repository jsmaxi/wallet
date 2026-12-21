# Core — plan for work-order step 2

Written 2026-12-20, after the three spikes passed (`09-hackathon-plan.md`, steps A–C). Testnet only. **Status 2026-12-21: all slices, 0 to 8, done. All 34 checks in `apps/mobile/README.md` passed. Slice 7 (fee sponsor) is deployed on the host (Vercel) together with the app, and a real payment went through it. Slice 8 (test token): contract deployed on testnet; the wallet shows, claims and sends the token. Step 2 of the work order (Core) is complete; next is step 3, Edge** (see "Progress").

## Goal

- The first real slice of the wallet: **create or sign in → see balance → get test funds → send with a plain-language review → receive**
- Everything that signs goes through one pipeline in `packages/core`; screens only display what the pipeline produced
- Scope source: "Must" in `09-hackathon-plan.md`. Not in Core: external transaction intake, spending limit, recovery, wallet sheet, brand polish (steps 3–4 of the work order)

## Done when

- On a phone-sized browser over HTTPS: create wallet → get test XLM → send to a `C…` and to a `G…` address, each with a review screen built from a real simulation → status reaches "confirmed" with an explorer link → receive shows address + QR
- Reload keeps the session; signing in again on a fresh browser profile works
- The passkey prompt opens **at once** after Confirm (target: under 0.5 s, measured), because all network work happened before
- Core unit tests pass; no secret, personal detail or machine detail in the repo

## What the spikes fixed in place (design rules)

- **Prepare, then confirm.** Build, simulate, decode and risk-check before the user can press Confirm. Browsers refuse a passkey request when the page lost focus during a wait (step B, second real run)
- A cancelled or refused prompt means "try again", never "payment failed". Nothing was sent
- Never send optional passkey extensions the flow does not need (step A)
- Signatures come back in low or high form; conversion must always run (the kit does it)
- Ship one bundle; no code from a CDN (first CDN load took ~12 s; a CDN build of one sub-library was broken)
- First transfer of a new wallet costs the fee payer ~0.15 XLM, later ones ~0.001 XLM → show "fee: free" to the user, but meter sponsorship per wallet and per transfer
- A wallet can be created with zero balance

## Repository layout for this step

Subset of `06-architecture.md`; nothing else is created yet.

```
apps/mobile/         Expo app, web target (grows out of spikes/expo-web)
packages/core/       wallet engine, plain TypeScript, no React or React Native imports
services/api/        fee sponsor (/sponsor) — written in slice 7; a host account is needed only to deploy it
```

- pnpm workspaces; no Turborepo for the hackathon (fewer packages)
- One lockfile, committed; exact versions; install scripts off; release-age delay (`06-architecture.md`, supply chain)
- As built: settings in `pnpm-workspace.yaml` (pnpm 11 reads them there, not from `.npmrc`) ([settings](https://pnpm.io/settings)): `saveExact`, `minimumReleaseAge` 2 days, no entry under `allowBuilds` → no dependency runs install scripts, `overrides` for one copy of the SDK
- `nodeLinker: hoisted` for the first run: the layout the Expo bundler is most used with. The stricter default layout is supported since SDK 54 and can be tried once the build is green ([Expo monorepo guide](https://docs.expo.dev/guides/monorepos/))
- pnpm itself is pinned with a checksum in the root `package.json` (`packageManager`), fetched through Corepack

## `packages/core` — modules for this step

| Module | Does | Depends on |
|---|---|---|
| `address` | Parse and validate `G…` / `C…`; classify; middle truncation; reject `M…` and memo-needing destinations for now | nothing (own strkey code, SEP-23 test vectors) |
| `amount` | Text ⇄ integer units, 7 decimals, no floating point; Max; rounding rule | nothing |
| `network` | Testnet constants: RPC, passphrase, pinned account code hash, verifier, native token contract, explorer links | nothing |
| `pipeline` | Intent → **Prepared** → Signed → Submitted; state machine with plain states; defines the `TransferPort` the app implements | `ledger`, `fees` interfaces, `decode`, `risk`, `errors` |
| `decode` | The network's preview, as plain data → "You send / To / what the passkey approves"; anything it cannot tie to the payment is listed as **unverified** | nothing (the SDK adapter turns the preview into plain data) |
| `send` | Checks for what a person types: recipient (valid, not the wallet itself) and amount (form, above zero, within the balance) | `address`, `amount` |
| `qr` | Text → QR code modules → SVG drawing. Versions 1 to 6, level M | nothing |
| `risk` | Rules → `info` / `caution` / `block` (first set below) | nothing |
| `errors` | Kit, RPC and passkey errors → what happened + what to do; codes one level down | nothing |
| `ledger` (interface) | Balances, latest ledger, simulate, submit status | implemented with the Stellar SDK |
| `session` | Sign-in state store: starting / signed out / signed in; one action at a time; never opens a wallet whose address fails the address check | `account` interface, `errors` |
| `ledger` (interfaces) | Read a token balance; ask for test funds | implemented with the SDK, **in the one SDK adapter file** |
| `balances` | One store per open wallet: loading / ready, last known values kept when a refresh fails, test-funds request with a measured "arrived" amount | `ledger` interfaces, `errors` |
| `account` (interface) | Create, sign in, sign out, prepare transfer, sign and submit | implemented with the smart-account kit, **in one adapter file** |
| `fees` (interface) | Who pays: development fee payer or `/sponsor` | — |

- **The kit and the SDK are each imported in one adapter only.** Everything else is plain data in, plain data out → testable without a network and replaceable later (own client, native passkeys — `06-architecture.md`, "Smart-account client")
- The **Prepared** object carries all a signature needs: built transaction, simulation result, signature expiry ledger, rule ids, decoded summary, risk results, fee estimate, time prepared. It goes stale after about a minute → the app re-prepares before enabling Confirm
- The kit accepts a pre-computed expiry and a rule-id resolver as signing options, so both can be fetched during Prepare. Whether the rule ids can be pre-fetched through the kit's public surface is **(unverified)**; if not, the adapter calls the kit's internal resolver at one pinned version, covered by a test
- First risk rules (wallet-built sends only): first time paying this address · amount is most of the balance · recipient is a contract that is not a known wallet or token · destination account does not exist (tested in slice 5: a payment of 1 XLM or more opens the account, less fails) · simulation failed or changed between Prepare and Confirm → block

## `apps/mobile` — screens for this step

- **Welcome** — Create wallet (one action; passkey explained in one sentence) · Sign in
- **Home** — balance, last updated, Send / Receive / Get test funds, testnet marker, empty state
- **Send** — recipient (paste, validate, truncation) → amount keypad → review (from the pipeline) → hold to confirm → passkey → status line with explorer link
- **Receive** — address, copy, QR, note that this is a testnet smart-account address
- **About (stub)** — versions, protocol number, disclaimers
- Layout rules from `11-ui-ux.md`: safe areas, 44 px targets, risk by icon + label, signing view not dismissible by accident
- Deliberately plain for now: Ink header, light surface, system fonts; brand and the wallet sheet arrive in step 4

## Dependencies to add (each needs the owner's go-ahead; none installed)

| Package | Why | Note |
|---|---|---|
| Expo SDK 58 set, React, React Native, react-native-web | The app | As in step C, exact versions |
| `@stellar/stellar-sdk`, `smart-account-kit` | Chain access, smart account | As in step C |
| `@simplewebauthn/browser` | Pass the kit's own device-prompt functions through, so that a prepared signature can be held until Confirm (slice 4) | Approved 2026-12-20. Same version the kit already depends on, so nothing new is downloaded |
| `expo-router` | Screens, back button and addresses on the web | Expo's standard router **(version to pick at install)** |
| A QR generator | Receive | **Chosen in slice 6: own code in `packages/core`, no dependency** |
| TypeScript | Type checks | Dev only |

- No state library, no data-fetching library, no UI kit, no styling library in this step: React state plus one small store written by hand
- Tests for `packages/core` use **Node's built-in test runner and type stripping** → no test framework to install Confirmed locally on Node 22 (flag `--experimental-strip-types`; on by default from 22.18). It dictates the code style in core: imports carry the `.ts` file name, `import type` for types, no enums or namespaces ([Node docs](https://nodejs.org/api/typescript.html)). The app's bundler accepted the same source in the first cloud run of slice 0 (default bundler settings; the resolver fallback in `apps/mobile/README.md` was not needed)

## Slices, in order

Each ends in something that runs and a check that can fail.

| # | Slice | Ends with | Check |
|---|---|---|---|
| 0 | Workspace skeleton | `apps/mobile` + `packages/core`, app shows a value from core; lockfile | Builds and runs in the cloud environment; core test runs with no installs |
| 1 | Core basics | `address`, `amount`, `network`, `errors` | Unit tests, incl. SEP-23 vectors and amount edge cases |
| 2 | Account | Create, reload-restore, sign out, sign in again; development fee payer behind `fees` | Real passkey: create → reload → still in; fresh profile → sign in **(sign-in without the kit's indexer is unverified — the riskiest item in this plan)** |
| 3 | Balances and test funds | Home with XLM balance, Get test funds, skeleton and empty states | Balance matches the explorer; funds arrive |
| 4 | Pipeline | Prepare → Prepared → sign → submit, with decode and risk | Unit tests on recorded simulations; press-to-prompt gap measured |
| 5 | Send | Recipient → amount → review → confirm → status | Real sends to `C…` and `G…`; cancelled prompt; lost-focus prompt; missing destination |
| 6 | Receive | Address, copy, QR | QR scans to the same address on a second device |
| 7 | Sponsor endpoint | `/sponsor` on the chosen host; app switches fee payer | Wallet with zero XLM sends a token; fee cap and allow-list refuse a foreign call |
| 8 | Test token | Our own test token on testnet, listed next to XLM; "Get test tokens" | Balance, send and receive work for it with no token-specific code in the app |

- Status: see "Progress" below
- Slices 1 and 4 need no browser and no network → they can be built and tested first and independently
- Slice 8 can start any time after slice 5 and does not block the others: the wallet treats every token through the same SEP-41 calls (`balance`, `decimals`, `name`, `symbol`, `transfer`), so XLM and the test token differ only by an entry in `network`
- Slice 7 is written so that it runs on either host and locally; the host account is needed only to deploy it. Without a sponsor address in the build, the development fee payer (throwaway testnet key, as in the spikes) keeps paying

## Progress

- **Slice 1 — done 2026-12-20.** `packages/core/src`: `address` (own strkey code), `amount`, `network`, `errors`. 38 unit tests pass locally with Node alone, and the same 38 pass in the cloud environment (Linux)
  - Address tests use all 10 valid and all 20 invalid examples from the specification ([SEP-23](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0023.md)), plus: every single-character change of an address is caught
  - Accepted as a destination: `G…` and `C…`. Named and refused: secret key (with a warning), `M…` / `W…` (not supported yet), other key kinds, checksum failures ("mistyped or cut off")
  - Typed input is forgiving where it is safe: spaces, line breaks and lower case are accepted, because the checksum still decides
  - Amounts: integers only (`bigint`); "." or "," as decimal separator; no signs, exponents or thousands separators; limit is the token's 128-bit maximum
  - **The rounding rule:** extra decimals are cut off for display, never rounded up → a balance is never shown larger than it is
  - Errors: cancelled prompt, prompt refused because the page was not in front, device refusal, no passkey support, network, faucet, not signed in, invalid input, unknown — each with "what happened", "what to do" and "safe to retry"
  - Not built yet from the module table: memo-needing destinations (needs a network lookup → slice 5)
- **Slice 0 — done 2026-12-20 (passed in the cloud environment).** Root workspace files, `apps/mobile` (same pinned versions as step C) with one check screen: engine values, SDK and kit present in the bundle, where the code was loaded from, passkey availability, and two fields to try the address and amount rules
  - Pre-checked in a local browser harness (libraries from a CDN, engine source with types removed): all checks pass, messages for wrong input appear, phone width has no sideways scroll, no console errors
  - Cloud environment so far: the pinned pnpm version is active through Corepack (the image needs `sudo corepack enable`)
  - Cloud run, dev server on the forwarded HTTPS address: all seven checks OK — engine in the bundle, address and amount rules, SDK and kit present, **all code from the app's own address**, passkeys usable there. Verdict "Workspace works"
  - Proven by that run: pnpm workspace install with install scripts blocked and the release-age delay; the Expo bundler resolving `packages/core` from TypeScript source through the workspace link
  - Also passed there: the static export (`pnpm build:web` wrote `dist/`) and the type check for both packages (`pnpm typecheck`, no errors). Lockfile committed
  - Not done: opening the exported build in a browser (`pnpm serve:web`)

- **Slice 2 — done 2026-12-20. Passed with a real passkey in the cloud environment:** create, reload, sign out and sign in, sign in after the site's data was cleared, a prompt closed on purpose, build check. Before that it passed locally with a simulated passkey
  - Engine: `session` store plus the `account` and `fees` interfaces; new error kinds for "no wallet for this passkey", "wallet could not be confirmed right now" and "wallet failed a safety check". 52 unit tests pass
  - App: `apps/mobile/src/adapters/kitAccount.ts` (the only file that imports the kit), `stellar.ts` (the only file that imports the SDK), `devFeePayer.ts`; screens Welcome and Home (address, copy, explorer link, sign out); the slice 0 screen moved to "Build check"
  - **Design change against the spikes: the wallet address now comes from the kit's shared deployer, not from a per-browser key.** The address is a function of the deployer and the passkey identifier. With a per-browser deployer a second browser could never find the wallet. The shared deployer is public, sign-only, holds nothing and cannot act for the wallet ([kit security notes](https://github.com/stellar/smart-account-kit/blob/main/docs/security-deterministic-deployer.md))
  - Consequence: the kit refuses to pay for a deployment from the shared deployer, so creation runs with `autoSubmit: false`. The kit returns the call and its signed authorization (`{func, auth}`), the fee payer wraps it in a transaction and submits it, the adapter records the creation transaction in the kit's storage, and the kit then verifies and opens the wallet. `{func, auth}` is also the shape the kit's relayer protocol uses → the same `fees` interface fits `/sponsor` in slice 7
  - The fee payer is made ready before "Create wallet" can be pressed. Press-to-prompt gap measured in the harness: under 20 ms for create and for sign-in
  - A creation that fails after the passkey was made is finished on the next press with the same passkey (no second passkey)
  - **Sign-in on a browser that has never seen the wallet — the riskiest item — works, but not the way the kit intends.** The kit asks its lookup service for the wallet's creation data. The public testnet service knows the wallet but answered without creation data (`complete: false`, reason `reducer_errors`, 2026-12-20), which the kit rejects by design
  - What is built instead: during sign-in only, the adapter finds the creation transaction itself (wallet address from deployer + passkey identifier → ledger from the wallet record's last-modified ledger, second guess the lookup service's first-seen ledger → that ledger's transactions from Horizon → the one that creates a contract from this deployer and salt) and puts it in the kit's storage as a hint. **The kit still verifies everything**: creation transaction, deployer, salt, code hash, the live signer and a fresh passkey signature. A hint that fails is deleted
  - Limits of that finder: it needs Horizon history; the first guess fails once the wallet's record has been rewritten (then it depends on the lookup service's first-seen ledger). Proper fix later: our own lookup endpoint that speaks the kit's indexer format, next to `/sponsor`
  - Checked in the harness (simulated passkey, testnet): create → reload restores without a prompt → sign out → sign in (one prompt) → all browser storage wiped, sign in (one prompt, same wallet) → cancelled prompts → passkey without a wallet → failed submission then retry → phone width, no console errors
  - Type check passes in the cloud environment for both packages, once the exported build folder (`dist/`) is excluded: the base settings include JavaScript files, and the checker overflowed its stack on the minified bundle
  - **Found later (2026-12-20): "Create wallet" could fail with "User ID was not between 1 and 64 characters".** The kit builds the passkey's user ID from the wallet label, a timestamp and a random number, and a user ID may be at most 64 bytes ([WebAuthn](https://www.w3.org/TR/webauthn-2/#dom-publickeycredentialuserentity-id)). Our label carried a date, so the total depended on the browser's date format and on chance. Fix: the label is now a fixed short text, and the adapter cuts any label to 24 plain characters, which always fits. The kit already adds date and time to the name shown in the device prompt
  - Not checked: a second physical device with a synced passkey; a phone
  - To know when testing: a passkey belongs to the site address it was created on. A new cloud environment has a new address, so earlier wallets do not appear there. A fixed address arrives with the host build

- **Slice 3 — done 2026-12-20. Passed in the cloud environment:** test funds arrive (1,000.00 XLM, no device prompt), the balance matches the explorer, a reload shows it again, a second request gives 2,000.00. Type check passes there too. Before that it passed locally with a simulated passkey
  - Engine: `ledger` interfaces (read a balance, ask for test funds) and the `balances` store. 66 unit tests pass
  - App: Home now leads with the balance, then "Get test funds" and "Refresh balance", then address and sign out. `stellar.ts` gained `tokenBalance` and `sendTestFunds`. No new dependencies, lockfile unchanged
  - **Balance = the token contract's own `balance` call, run as a simulation.** Nothing is submitted, nothing is signed and no fee is paid. The simulation's source account is the all-zero address, which belongs to no one. The same call works for any token contract, so slice 8 needs no new balance code ([SEP-41](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0041.md))
  - **Test funds:** the public faucet can only pay classic accounts, not a wallet contract. So the page makes a throwaway account, the faucet funds it, and it transfers 1,000 test XLM to the wallet. Its key is never stored. The rest of its test funds are left behind. No passkey prompt is involved
  - "Arrived" is measured, not assumed: the store reads the balance before and after, waits a few seconds if the new balance does not show at once, and reports the difference. A faucet that reports success without a higher balance is shown as a faucet problem
  - A refresh that fails keeps the last known balance on screen with its time and shows the reason. A first read that fails shows a placeholder, never a zero
  - One balances store per open wallet, disposed when the wallet closes → a late answer cannot appear under another wallet. The page also reads again when it becomes visible
  - Checked in the harness: new wallet reads 0.00 → Get test funds → 1,000.00 XLM after about twelve seconds, no passkey call → reload shows it again → **a public explorer's figure for the same wallet matched** → second request gives 2,000.00 → faucet answering 429 leaves the balance alone and can be retried → unreachable network keeps the old balance and time, and the notice clears on the next good read → sign out and into another wallet never showed the first wallet's balance → phone width, no console errors beyond the harness's own
  - Not checked: the faucet's rate limit in practice
  - Left for later: automatic refresh on a timer or on new ledgers; fiat value; more than one token on screen (slice 8)

- **Slice 4 — done 2026-12-20. Passed with a real passkey in the cloud environment:** a payment prepared with no device prompt, confirmed and arrived; the screen showed the passkey request 0.0 ms after the press (Prepare took 3.6 s); a prompt closed on purpose sent nothing and the next Confirm went through; the balance fell by exactly the amount sent; the token's own address was stopped; the wallet's own address was refused with its own message. Creating a wallet, signing in and signing out still work. The device's own prompt window sometimes takes a moment to appear after the request: that part is the browser and the operating system, outside the app. Two things found in that run were fixed (closed or refused prompt, own address; below). Before that it passed locally with a simulated passkey on testnet
  - Engine: `decode`, `risk`, `pipeline`, four new error kinds. 113 unit tests pass (66 before)
  - App: `stellar.ts` builds the payment and turns the network's preview into plain data; `kitAccount.ts` gained a two-step signer; new `transfers.ts` joins the two; new test screen "Payment check" (from Home). The real Send screens are slice 5
  - **How the prompt opens at once.** The kit lets an app supply the function that shows the device prompt (config option `webAuthn`). During Prepare the kit runs its whole signing routine: it finds the wallet's rules and signer, works out the exact bytes to sign and calls that function. Our function does not show a prompt then. It keeps the request and waits. Confirm hands exactly that request to the browser, inside the press, with no network call in between. Only public options of the kit are used (`sign`, `webAuthn`)
  - Measured in the harness: Prepare 2.5 to 3.7 s. **Press to passkey request: 0.2 to 1.5 ms, with zero network requests in between.** One device prompt per payment, none during Prepare
  - Consequence: what is signed is fixed at Prepare. The review shows the preview of that same transaction, and the signature expires 60 ledgers (about five minutes) after Prepare
  - A review older than 90 seconds is not signed. Confirm prepares it again and says so, and the person presses once more
  - **Decode works from what the network says, not from what was typed.** It accepts exactly one shape as a payment: the call `transfer(from, to, amount)`, one approval asked of the wallet for exactly that call with nothing beneath it, no other party that must approve, and, when the preview reports token movements, exactly that one movement. Everything else is listed as unverified, and unverified blocks ([SEP-41](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0041.md) for the call and event shape)
  - Risk rules as built: block for a preview that differs from the request, anything unverified, own address, more than the balance, a token contract as recipient. Caution for the whole balance, 90 percent or more of it, an unknown contract, a contract address with nothing at it, an account that does not exist, a recipient that could not be checked. Note for a first payment to an address (list kept per wallet in the browser)
  - Recipient check: `G…` exists or not, `C…` is one of our wallets (code hash matches), a token, another contract, or nothing
  - Submission: the fee payer wraps the call and its signed approval in its own transaction, as for wallet creation. The network's second preview there runs the wallet's signature check, so a refused signature stops before anything is sent
  - Errors now tell apart: would fail (nothing sent), refused or failed on the network (nothing moved), and **not confirmed in time (may still go through, check before sending again)**
  - A closed device prompt sends nothing. The payment is prepared again by itself and Confirm works again
  - **Own address (2026-12-20, from the cloud run):** pasting the wallet's own address gave the general "not valid" message. It now has its own: "This is your own wallet's address", refused before the network is asked. Unit-tested, not yet seen in a browser
  - **Closed or refused (fixed 2026-12-20, found in the cloud run with a real passkey).** Closing the prompt showed "The browser did not open the device prompt". Browsers report a closed prompt and a refused one with the same error, and in at least one browser the wording for a closed prompt contains the phrase the engine took for a refusal. Now the passkey adapter tells them apart by time: a failure within 400 ms of the request is a refusal, a later one is a person closing the prompt. It renames the error and keeps the original text. The engine's wording rule was narrowed to the exact refusal text. Covers create, sign-in and payments. Checked with a simulated passkey, both cases. The 400 ms line is a judgement: a refusal that takes longer would read as "closed", which gives the milder of the two messages
  - **Rule ids: resolved by the kit itself during Prepare, and it worked although the public lookup service returns incomplete data** (open risk closed)
  - One dependency declared: `@simplewebauthn/browser` 13.3.0 in `apps/mobile`, to pass the kit's own prompt functions through. It was already in the lockfile as the kit's dependency, same version. The lockfile's app section was edited by hand to match (3 lines) and needs confirming by an install in the cloud environment
  - Checked in the harness on testnet: payment to an existing account confirmed (12.5 XLM, then 1 XLM), balance went from 2,000.00 to 1,986.50 so the wallet paid no fee, cancelled prompt then success, second payment to the same address shows no first-payment note, each recipient kind gives the expected level, too much and own address are refused before the network is asked, phone width
  - Not checked: a real passkey; a real payment to a wallet (`C…`) or to a missing account; the type check for the new code; the not-confirmed path against the real network; the 90-second refresh in the browser (unit-tested)
  - A payment to an account that does not exist previewed without error. Whether it really goes through is for slice 5

- **Slice 5 — done 2026-12-20. Passed with a real passkey in the cloud environment (checks 11 to 20):** payments to an existing account and to a second smart wallet, a prompt closed on purpose, an account that does not exist (too small refused, 1.5 XLM opened it after the tick), the token address stopped, own address and a secret key refused, the whole balance cautioned, a narrow window. Three things from that run were changed: the closed-prompt message now sits next to Confirm, the smart wallet line was reworded, the amount field takes the cursor. Before that it passed locally with a simulated passkey on testnet
  - Screen `Send` replaces the payment test screen (removed): recipient → amount → review → passkey → result. Home shows Send once the wallet holds something
  - Engine: new module `send` (form checks), recipient kind "needs a memo", error kinds for "account not opened" and "network busy". 125 unit tests pass (115 before)
  - **Recipient step:** paste button (asks the browser for the clipboard only on a press), validation with the engine's messages, the address shown in groups of four, a short list of addresses paid before from this browser
  - **A pasted secret key is removed from the field at once**, with a warning. It is never kept in the screen's state
  - **Amount step:** balance shown, "Use the whole balance", checked against the balance before the network is asked
  - **Review:** amount and recipient from the network's preview, what kind of address it is, fee free, cautions and stops. What the passkey approves, the fee figure and the signature's expiry sit one press down under Details
  - **One deliberate action, scaled to the risk:** with nothing unusual, Confirm opens the device prompt. With a caution, a box must be ticked first. With a stop there is no Confirm button
  - **Decision: no hold-to-confirm for now.** The device prompt is already a deliberate second step, and the passkey request has to start inside a real press. A hold that ends on a timer is not a press on touch screens, so browsers may refuse the prompt. Can be revisited with the wallet sheet
  - **Decision: the phone's own number keyboard for the amount.** Our own keypad comes with the wallet sheet in step 4
  - **Missing account, tested on testnet:** XLM sent to a `G…` address that does not exist opens the account when the amount is 1 XLM or more (the account's minimum of two base reserves). Below that the network's preview fails. The wallet says so in plain words before anything is signed. At 1 XLM or more the review shows a caution and asks for the tick ([minimum balance](https://developers.stellar.org/docs/learn/fundamentals/lumens#minimum-balance))
  - **Memo-required accounts are stopped.** An account with the data entry `config.memo_required` asks for a memo with every payment, as exchanges do. The wallet cannot add one yet, so the payment would not be credited. Read from the network during Prepare ([SEP-29](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0029.md)). Any such entry counts, whatever its value
  - **Busy network, found while testing:** the public test network answered "preflight queue full; retry later" to a preview, and the app showed a general error. Now reads and previews are tried up to three times, a little apart. If that does not help the message is "The network is busy right now. Nothing was sent", with a Try again button
  - **Closed-prompt message moved (2026-12-20, from the cloud run):** it was shown at the top of the review, out of sight for someone looking at the Confirm button, so a closed prompt seemed to do nothing. It now sits directly above Confirm and inside the "getting ready again" card
  - Result screen: amount, recipient, ledger, explorer link, Done, Send another. Details hold the transaction id and the two timings (preparing, press to passkey request)
  - A submitted payment with no confirmation says that it may still go through and links to the wallet on the explorer
  - Checked in the harness on testnet: payments to an existing account, to a smart wallet of ours (the explorer showed the 3 XLM there) and to a missing account (1.5 XLM opened it, 0.5 XLM was refused with the right message); a closed prompt and a refused prompt each sent nothing and the next Confirm went through; memo account, token address, unknown contract and empty contract address each gave the expected level; first-payment note gone on the second payment; busy answers simulated, once (retried unnoticed) and many (message, then Try again worked); phone width with no sideways scroll and all targets at least 44 px. Press to passkey request 0.9 to 1.4 ms
  - Not checked: a real passkey; the type check for the new code; a real lost-focus refusal (simulated only); the paste button's clipboard permission in a real browser; a phone

- **Slice 6 — done 2026-12-20. Passed in the cloud environment (checks 21 to 23):** Receive shows the code and the address, Copy gives the same address, a scan of the code reads the same address, and a payment to it arrived. Before that it passed locally
  - Screen `Receive`: QR code, the address shortened and in groups of four, Copy address with a confirmation that names the start and the end, Share address where the browser offers it, notes on what the address is
  - Home: Send and Receive sit together. The copy button moved to Receive. Home keeps the explorer link and Sign out in one "Wallet" card
  - **Decision: our own QR encoder, no dependency** (`packages/core/src/qr`, about 250 lines). Versions 1 to 6, error-correction level M, alphanumeric or byte mode ([ISO/IEC 18004](https://www.iso.org/standard/62021.html)). An address is 56 upper-case characters → version 3, 29 modules a side, in the compact alphanumeric mode
  - **The code holds the plain address and nothing else.** No payment link: plain addresses are what wallets scan most widely. A payment-request link ([SEP-7](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0007.md)) can be added later **(whether other wallets accept a `C…` address from a scan is unverified)**
  - **Decided 2026-12-20: no logo inside the code for now. It is left for the brand step** (work-order step 4). What it needs then: the next error-correction level up (about 25 percent recoverable, 33 modules a side for an address), the symbol alone at about a fifth of the code's width on a white patch, and a fresh read-back with the logo in place by the independent reader and a real phone
  - Drawn as one SVG image made by the engine, black on white with the four-module light border, edges kept crisp. A first version built from many small views showed hairlines between rows at some zoom levels and was dropped
  - The image is passed as base64. The app framework's image component re-encodes the other common form of an SVG address, which gave a blank square
  - A native build cannot show an SVG this way → it will need a drawing library or the views approach (noted in the component)
  - 136 unit tests pass (125 before). The QR tests include the textbook example ("HELLO WORLD", data and error-correction codewords), the published format-bit table, and a reader written for the tests that takes the modules apart again: format bits, mask, block order, error correction, text
  - **Independent check:** a separate open-source QR reader, loaded in the test harness only, read the code exactly as the page shows it back to the wallet's address, at the shown size and scaled down to 111 px
  - Checked in the harness: Receive opens from Home and returns, Copy puts the exact address on the clipboard, the code fits at 320, 375 and desktop widths with no sideways scroll, all targets at least 44 px
  - Not checked: a scan with a phone camera or another wallet; Share (the test browser does not offer it); the type check for the new code
  - Said on the screen and worth knowing: some exchanges and older wallets cannot pay a `C…` address yet *(general knowledge)*

- **Slice 7 — done 2026-12-21: deployed on the host with the app, the deployment checks passed.** Written 2026-12-20
  - **First deployment, run by the user 2026-12-21, both checks passed:** the status at `/api/sponsor` answers with `"network": "testnet"`; the app opens at the project's address, a wallet can be created there, and a payment's review shows "The sponsor" under "FEE PAID BY"
    - This is the first run of: the install step on the host with the pinned pnpm version, the build of the service to plain JavaScript, the function finding that build, the app export on the host, the sponsor address `/api` reaching the app through the bundler, and the origin rule with the project's own address
    - Not checked on the host: the refusals (checked locally only), the request limit across several running copies, a phone, ~~the development sponsor in the cloud environment~~ (checks 24 to 27 passed 2026-12-21, see slice 8)
    - **Check 26 passed (2026-12-21):** with a very low fee limit the app says "The fee sponsor does not pay for this request. Nothing was sent.", and the details carry the sponsor's reason, that the request costs more than it pays for one request
  - New package `services/api` (`@jayx/api`): the fee sponsor. Its one dependency is the Stellar SDK at the version the app already pins, so no new package enters the lockfile
  - Written against the web's standard request and response → the same code runs on a host and under Node's own web server for development
  - **Decision taken while building: the paying account is our own funded testnet account**, its key in the host's secret store. No third-party account or API key is needed. A hosted relayer service ([OpenZeppelin Relayer](https://docs.openzeppelin.com/relayer)) stays the option for many users at once
  - **Pays for two request kinds only:** a token `transfer` out of a wallet, and creating a wallet the way the app does. Rules modelled on the smart-account kit's reference relayer proxy ([repository](https://github.com/stellar/smart-account-kit)), stricter in places: no other wallet calls, an explicit token list, one fixed passkey verifier, no rules attached at creation
  - What a request must show: exactly one authorization, by a named address, for exactly the requested call, covering nothing further. An authorization "by the sending account" is never accepted, because the sending account is the paying account
  - Order of checks: caller's origin → request limit → rules on the request alone → the paying wallet's code, read from the network → the network's preview, which also runs the wallet's signature check → fee limit (default 0.5 XLM per request) → the transaction to sign carries the checked authorizations and no others → sign and submit
  - The service answers with the transaction hash as soon as the network has taken the transaction. The app waits for the final result itself. Short requests suit hosted functions, and the hash is known early
  - A simulation that needs expired data restored is refused for now (`03-accounts-passkeys-sponsorship.md` asks for this to be handled before mainnet)
  - Engine: error kinds `sponsor-refused` and `sponsor-unavailable`. App: adapter `sponsorFeePayer`, build setting `EXPO_PUBLIC_SPONSOR_URL`. Without the setting nothing changes: the development fee payer pays
  - 150 unit tests pass (136 before): the rules, the request limit and the settings helpers have 13, the new error kinds 1
  - **Checked locally, with the service running inside the test page against the real test network and a simulated passkey:**
    - A payment through the sponsor confirmed. The wallet's balance fell by exactly the amount sent. The sponsor was charged about 0.0013 XLM, although the preview had reserved about 0.084 XLM: the unused part is refunded. The fee limit applies to the reserved amount
    - A new wallet created through the sponsor: charged about 0.077 XLM
    - Refused with the expected code, each leaving the paying account's balance unchanged: a repeat of a paid request, a call from another site or with no origin, another function (`balance`, `approve`), a transfer from the sponsor's own account, an authorization by the sending account, no authorization, two authorizations, an authorization by another address, one that covers a further call, a changed amount under an old signature, another token, a paying contract that is not a wallet, an empty signature, unreadable data, an oversized request, uploading code
    - Refused creations: the same wallet again, other wallet code, a token contract in place of code, another deployer, an address that belongs to another passkey, two signers, another verifier, a rule attached, no arguments
    - Fee limit set to 1,000 stroops: the app showed "The fee sponsor does not pay for this request", nothing was sent
    - Limit of 2 requests per caller: the third and fourth were answered "busy"
  - **Vercel entry added 2026-12-21** (decision 3): `vercel.json` in the repository root and the function `api/sponsor.mjs`, reached at `/api/sponsor`. The app is built with the sponsor at `/api`, so both share one address and one origin
    - Vercel compiles TypeScript itself and does not keep `.ts` file names in imports, so the function imports plain JavaScript. `services/api/build.mjs` writes it during the install step, with Node's own type removal and no extra dependency **(the import problem is deduced, not seen; the build step avoids the question)**
    - From Vercel's documentation, read 2026-12-21: a function may export `{ fetch(request) }` ([functions reference](https://vercel.com/docs/functions/functions-api-reference)); the pinned pnpm version is used only with `ENABLE_EXPERIMENTAL_COREPACK=1` ([package managers](https://vercel.com/docs/package-managers)); the Node version follows `engines.node`, and an open range means the newest version, so the root `package.json` now names `22.x` ([Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)); the caller's address is in `x-forwarded-for`, which Vercel overwrites itself ([request headers](https://vercel.com/docs/headers/request-headers)); the project's own addresses come from system environment variables without the scheme ([list](https://vercel.com/docs/environment-variables/system-environment-variables))
    - The service names no caller by default any more. Each host entry says which header to trust. Before, a header from another host was read first, which a caller could have set
    - Status is also answered at `GET …/sponsor`, so one function address is enough. Checked locally under `/api`: status, refusals and one more real payment through the sponsor
    - ~~Not checked: anything on Vercel~~ → the first deployment passed 2026-12-21, see the top of this slice
  - **Checks on GitHub passed for this code (2026-12-21):** the install from the lockfile as committed, the tests and the type check, which includes `services/api`
  - **Not checked:** the development server under Node (it needs the SDK installed), calls between two forwarded ports of the cloud environment. The build setting reaching the app and a real host: passed with the first deployment
  - Limits of this version: one paying account, so one transaction at a time; the request counter lives in memory, per running copy; no check of the device or the app build (listed for later in `03-accounts-passkeys-sponsorship.md`, "Abuse controls")

- **Slice 8 — done 2026-12-21. Contract deployed on testnet. Wallet side written, checked locally against the real token, then all 34 checks in `apps/mobile/README.md` were run and passed.** Research and plan in `13-test-token.md`
  - Decided: test tokens come from an open `claim(to)` function in the contract, 1,000 per call, with no key and no server route. This replaces the `/faucet` route and the admin key in the section "Test token" below
  - Written: `contracts/test-token/` (the contract, nine tests, exact dependency versions, a pinned Rust version, a deploy script for the test network, a README with the cloud steps). Name and symbol are given at deployment
  - Checked locally without building: the Rust files parse and are formatted
  - **First cloud run, by the user 2026-12-21:** Rust and the Stellar CLI 30.1.0 set up as the README says, after one correction to the steps (package lists first). `cargo test`: 9 passed, 0 failed. The code compiled as written, with no change
  - **Deployed by the user 2026-12-21** with `deploy.sh`: "JAYX Test Token", symbol `JTEST`, at `CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG`. Name, symbol and decimals read back from the network
  - **Claim and balance checked on testnet by the user 2026-12-21**, from the command line: both work
  - **Wallet side, written 2026-12-21:**
    - Engine: the token is the second entry of the token list. Test funds are asked for per token, and "arrived" is measured on that token alone. The caution for an account that does not exist says, for any token but XLM, that the payment will not open it
    - App: Home shows one balance per token and one "Get test …" button per token, with the result shown next to the buttons. Send has a token choice on the amount step, which starts on the first token the wallet holds. The fee in the review's details is always in XLM
    - Test JTEST is a call to the token's `claim`, submitted by whoever pays the fees. No key and no server route is involved
    - Sponsor: the token is on its transfer list. One new rule pays for `claim` on this one token, with one argument, for a wallet that runs the approved wallet code, and only when the request carries no authorization
    - 158 unit tests pass (150 before): 5 new in the engine, 3 new for the sponsor's rules
  - **Checked locally, in the test page against the real test network and the real token, with a simulated passkey:**
    - A new wallet shows 0.00 XLM and 0.00 JTEST. "Get test JTEST" added exactly 1,000, with the test fee account and with the sponsor
    - A JTEST payment to an account that does not exist: the review decoded it from the network's preview with nothing unexplained, showed the new caution, and confirmed. The recipient address then held exactly the amount, and the account still did not exist. So a contract token does reach an unopened account and does not open it
    - A JTEST payment through the sponsor to an existing account: the recipient got exactly the amount. An XLM payment afterwards still works
    - Cost to the sponsor: about 0.0004 XLM for a claim, about 0.014 XLM for the first JTEST payment to an address
    - Refused by the sponsor, each without any charge: a claim for an account, for the token's own address, for the XLM contract, for an address with nothing at it, a claim on the XLM contract or on an unknown contract, with two arguments, with none, with a number in place of the address, with an authorization by the sending account, `burn`, a transfer without authorization, and a claim from another origin
    - On a phone-sized window the token choice sits in one row and nothing scrolls sideways
  - **Seen on the way, in code from an earlier slice:** right after a wallet was created, opening it failed once with "No wallet was found for this passkey". The wallet existed, and "Sign in" opened it. The network had confirmed the creation, and the read that followed was answered from an older state. **Fixed the same day:** after the creation is confirmed, opening the wallet is tried up to five times, 1.5 seconds apart, and only for that one answer. Checked in the test page by answering the first two reads with "nothing there": the wallet opened. With every read answered that way the old message appears after about six seconds, and "Sign in" then opens the wallet. A creation with no forced answers is as fast as before
  - **The run of all 34 checks (2026-12-21): all passed.** That includes the test token checks 28 to 34 and the development sponsor checks 24 to 27. Seen in the run: the caution for JTEST sent to an account that does not exist ("The JTEST will wait at this address…"), the STOP for the token's own address ("This address is a token, not a wallet."), and the sponsor's answer to a claim for the token's own address, `wallet-code-not-covered`
  - **Not reported yet:** the type check of the new code, the deployed sponsor with the token, a phone

## Where things run

- **Checks on every push and pull request (added 2026-12-20):** `.github/workflows/ci.yml` installs from the lockfile (`--frozen-lockfile`, install scripts blocked as everywhere), runs the engine tests and the type check for both packages. Read-only permissions, no secrets, actions pinned to a commit. Not covered there: anything that needs a browser or a passkey, and the web export
  - **Runtime pinned too (2026-12-20):** the dev container image by digest, and CI to the exact Node version inside that image (22.23.5). A newer Node 22 release (22.24.0, marked as a security release) exists and is not in the image tag yet → update both when the image moves ([Node releases](https://nodejs.org/en/about/previous-releases))
  - Second job, **dependency audit** (`pnpm audit`, reads the lockfile, installs nothing): prints every known advisory, fails on high or critical. Also runs weekly, since advisories appear without a code change. What it reports for the current lockfile is not known until the first run

| What | Where | Installs on a personal computer |
|---|---|---|
| Core unit tests (slices 1, 4) | Local, Node built-ins | None |
| Screen logic pre-check | Local browser harness with a simulated passkey (as before step C) | None |
| App install, bundle, dev server | Cloud development environment | None |
| Real passkey runs | The tester's own browser, on the cloud environment's HTTPS address | None |
| Shared demo link | Host build (step 0 decision) | None |
| Test token build and deploy (slice 8) | Cloud development environment (Rust, `stellar-cli`) | None |

- Cost of this arrangement: every app-level check is a push, a pull and a manual run in the cloud environment; bundler errors are only seen there
- **Decided 2026-12-20: cloud only.** The faster alternative (a hardened local install) was not chosen

## Test token (slice 8) — owner's direction, 2026-12-20

- **Researched 2026-12-21: findings, a contract sketch, the code changes and the cloud steps are in `13-test-token.md`.** Where that file differs from the bullets below, it is the newer one. Open there: how test tokens are handed out (an open claim in the contract is recommended over the `/faucet` route below), name and symbol
- **Our own token contract, built from OpenZeppelin's Stellar library, shown alongside XLM** as the wallet's stand-in stablecoin
- Source: `stellar-tokens` 0.8.0, the fungible-token module (same release family as the account contract we use) ([docs](https://docs.openzeppelin.com/stellar-contracts/tokens/fungible/fungible)). Extensions on offer: burnable, capped, allowlist, blocklist ([overview](https://developers.stellar.org/docs/tools/openzeppelin-contracts)). Since 0.8.0 allowlist and blocklist can be combined (corrected 2026-12-21)
- Our part is a few lines of Rust that wire the library together: name, symbol, 7 decimals (as Stellar assets use), an admin that can mint. **No logic of our own** → lives in `contracts/test-token/`
- Honest labelling (condition 5 in `09-hackathon-plan.md`): the name and symbol say **test**; it has no value and no peg; it must not look like an existing stablecoin
- Build and deploy happen in the cloud environment: Rust, the wasm target and `stellar-cli` are installed there only. OpenZeppelin's Contract Wizard can generate the starting code (it has a Stellar "Stablecoin" kind for library 0.8.0, seen in its source 2026-12-21)
- "Get test tokens" needs the admin to sign a mint → a `/faucet` route next to `/sponsor` (fixed amount, rate-limited). The admin key is a testnet secret: host secret store only, never in the repo. During development: a throwaway admin key in the development build
- Worth showing later (Edge): a token with a blocklist lets the review screen say "the issuer can freeze this token" — a real property of regulated stablecoins
- Fallback if the Rust build costs more than half a day: a classic Stellar asset with its built-in token contract. No Rust, two transactions, same SEP-41 calls for the wallet — and it is how existing stablecoins on Stellar are issued. The wallet code is identical either way
- This is the first contract of our own in the repo. It is not part of the wallet's security: the account and verifier contracts stay the audited upstream ones

## Decisions

1. **Where the app is installed and built** — **decided 2026-12-20: cloud environment only**
2. **Test stablecoin** — **decided 2026-12-20: our own token contract from the OpenZeppelin library, alongside XLM** (slice 8, above). Slices 0–5 run on XLM alone
3. **Host for `/sponsor`** — **decided 2026-12-21: Vercel**, one project for the app and the sponsor at one fixed address, which is also what passkeys and phone testing need. Account and project are created by the owner
4. **Hackathon rules and deadline** — still open; decides how far past slice 5 Core goes before Edge starts

## Open risks

- ~~Sign-in again without an indexer~~ → works with the adapter's own finder (slice 2, simulated and real passkey)
- The public lookup service returned incomplete data for a new wallet (2026-12-20) → do not depend on it; own lookup endpoint later
- ~~The kit's rule ids for sends may also come from that lookup service~~ → sends work with the incomplete service (slice 4, harness)
- ~~Pre-fetching rule ids through the kit's public surface~~ → not needed: the kit runs its own signing routine during Prepare and is held at the prompt (slice 4)
- The held-prompt design relies on the kit calling the supplied prompt function exactly once per signature and last. A kit upgrade must re-run the payment check
- ~~pnpm workspace + the Expo bundler resolving `packages/core` from source~~ → works (slice 0, 2026-12-20)
- Node refuses to remove types from files under `node_modules` → anything that runs core under Node (later: `services/api`) must import it by path or bundle it, not through the workspace link ([Node docs](https://nodejs.org/api/typescript.html))
- Kit is unaudited and pre-1.0: pin exactly, one adapter, upgrade deliberately
- Testnet reset wipes wallets → Welcome must handle "your wallet no longer exists" plainly; the test token must be redeployable by one script
- Rust toolchain and contract build in the cloud environment (slice 8) **(not tried yet)**

## Not in this step

- External transaction intake and its risk rules · spending limit · second passkey and recovery code · wallet sheet · contacts · QR scanning · activity history beyond the current session · price display · native builds
