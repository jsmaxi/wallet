# 17 — Plan: a site asks the wallet (demo dapp)

Written 2026-12-22 on the user's "Plan it", after the question whether the wallet should work with existing dapps and whether a demo dapp is needed. **Status: written 2026-12-22 after the user's "Start, as recommended" (choice A for all five). It passed with a stand-in for the second window and a simulated passkey. Not type-checked, and not yet run with a real browser window and a real passkey. See "Progress" at the end.** It is slice 24 (slices 19 to 23 are the submission, `16-submission-plan.md`). Its checks are 137 to 148 in `apps/mobile/README.md`.

## Why a demo site and not an existing dapp

- Existing dapps (Blend, Aquarius, Soroswap) build a transaction with the user's `G…` account as its source and ask the wallet to sign the envelope. A contract account (`C…`) cannot be a transaction source and cannot sign an envelope (`04-landscape.md`, `06-architecture.md`)
- The web wallet standard, SEP-43, covers `G…` accounts only. Contract accounts are an open draft: [stellar-protocol #2081](https://github.com/stellar/stellar-protocol/pull/2081), read 2026-12-22 (open, draft, last changed 2026-12-19)
- Each dapp chooses its own wallet list. None lists a passkey or smart-account wallet
- So no existing dapp can talk to this wallet without a change on its side. A small site of our own is the honest way to show the idea. It needs **no new contract**: the test token is enough

## Done when

- A page on **another address** than the wallet has a "Connect" button. Pressing it opens the wallet, the wallet names the site and asks, and after "Allow" the page shows the wallet's address
- The page asks for a small permission to spend the test token. The wallet shows the same review as for a pasted transaction, with the site's address on it. One passkey prompt, the sponsor pays, the page shows the transaction
- The page asks for an unlimited permission. The wallet stops it and the device is not asked. The page is told only that the request was refused
- Nothing is signed, shared or sent without a press in the wallet's own window
- The normal app (opened by a person, not by a site) does not listen to any site at all

## Facts read for this plan

- **The draft's answer for contract accounts** (#2081, version 1.3.0 of SEP-43 as proposed):
  - `submitOperations(operations[], opts)`: each item is the base64 XDR of one `Operation`, for a `C…` account a single `InvokeHostFunction`, **without** authorization entries and without a source account. The wallet builds, signs and submits the transaction, by itself or through a relayer, and answers with a `requestId` once the user has approved and the transaction is queued or sent
  - `getOperationsStatus(requestId)` → `pending` / `success` / `failed` and the transaction hash
  - `signTransaction` is not for a `C…` address. New error codes: `-5` not supported for this account, `-6` unknown `requestId` (existing: `-1` internal, `-2` outside service, `-3` invalid request, `-4` refused by the user)
  - An error answer means nothing was sent and nothing ever will be. The wallet signs an entry only if its root call is the call of the operation
  - A memo is not allowed with `InvokeHostFunction`
- This is the same shape as the wallet's "Paste a transaction" flow: one contract call comes in, the network previews it, the wallet explains it, the passkey approves it, the sponsor sends it. The engine already refuses a call whose preview differs from what came in (`outside`, slice 12)
- The draft may still change. It names no transport: how a page reaches a web wallet is left to the wallet **(our transport below is our own, not a standard)**
- The sponsor already pays `approve` on a listed token and accepts requests only from the wallet's own address. A site request is sent by the wallet's window, so the sponsor needs no change
- The host settings (`vercel.json`) set no response headers today

## Design

### A. How the page reaches the wallet: a window of the wallet, opened by the page

- The page opens the wallet's own address in a new window (a new tab on a phone) with `#ask` at the end. The two windows talk with the browser's message channel
- Why a window and not a frame inside the page: browsers give a framed site a separate, empty storage, so the wallet would not find its session, and passkey prompts inside a frame of another site need extra permissions. A window of its own has the wallet's real storage and its real address in the address bar
- The passkey belongs to the wallet's address. A copy of the wallet on another address cannot use it. That is the protection against a fake wallet window
- Steps:
  1. Page: opens the window on a press (a window opened without a press is blocked)
  2. Wallet window: says "ready" to its opener. This carries nothing private
  3. Page: sends one request `{id, method, params}` to the wallet's address only
  4. Wallet: takes the site's address **from the browser** (`event.origin`), never from the message, and checks that the sender is its opener
  5. Wallet: shows the request, the person decides, the wallet answers to that same address only
  6. Wallet window closes itself, or says "You can close this window"
- One request per window. A second message is ignored
- Not chosen: WalletConnect (needs an outside service account and packages), a browser extension (a separate product), SEP-7 links (no answer channel)

### B. What a site may ask (first cut)

| Method | What the wallet shows | Answer |
|---|---|---|
| `getAddress` | "This site asks for your wallet's address", with the site's address. Allow or Refuse | `{address}` or `-4` |
| `getNetwork` | Nothing | The test network's name and passphrase |
| `submitOperations` | The call review, as for a pasted transaction, with "ASKED BY" and the site's address | `{requestId}` and the transaction hash, or `-3`, `-4`, `-5` |
| `getOperationsStatus` | Nothing | Answered while the window is open, from what the wallet saw |
| `signTransaction`, `signMessage`, `signAuthEntry` | Nothing | `-5` |

- A request that a rule stops (unlimited permission, a new key, a call the sponsor does not pay) is answered `-4` with no reason. The reason is on the wallet's screen, for the person, not for the site
- A plain payment asked by a site: `-5` in the first cut. If time is left it goes to the Send review, as a pasted payment does, with the spending limit checked
- Only the test network. Another passphrase is `-3`
- Accepted site addresses: `https://…`, and `http://` only for `localhost`. A page without an address of its own (a local file, a sandboxed frame) is refused

### C. Engine (`packages/core`, tested with Node)

- New module `requests`: reads a message and a site address into a request or a refusal with its code, by plain rules: known method, text sizes within the paste limit, one operation, a `requestId` of 1 to 128 characters, the network's passphrase
- `intake`: a fourth form, `operation`, beside whole transaction, fee bump and bare call. Refused: more than one operation, another operation kind (`-5`), carried authorization entries or a source account (`-3`)
- `risk`: an optional `askedBy` on a call. It adds a note, not a caution: "Asked by <address>. The wallet cannot know who runs that site."
- No new error kinds are expected. Answer codes live in `requests`

### D. App

- `App.tsx`: decided once at load: is this an "ask window" (`#ask` and an opener)? If so the first screen is never shown. Signed out: the sign-in screen with a line that a site is waiting. Signed in: the request
- New `adapters/siteWindow.ts`: the message channel (ready, one request, one answer, the sender and address checks)
- New `screens/SiteRequest.tsx`: the address question, and the call review
- The review itself moves out of `Paste.tsx` into a shared part used by both screens. Its words about "the pasted text" become a setting. Checks 48 to 56 (paste) are run again after this
- `stellar.ts`: `takeApart` learns to read one `Operation`
- Host: two response headers that forbid showing the wallet inside a frame of another site (`Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`). No header that cuts the tie between the page and the window it opened **(unverified what the host and the development address send today)**

### E. The demo site

- Folder `demo/dapp/`: one page, one small script, `serve.mjs` with Node's built-ins, as the spikes. Not part of the workspace, no packages
- The page says in its first line that it is a demo for a test network and that its "account" is an address nobody holds
- A small client object in the shape of SEP-43 with the draft's additions (`getAddress`, `getNetwork`, `submitOperations`, `getOperationsStatus`). Later the same code could sit inside a Stellar Wallets Kit module. Not now
- Buttons: **Connect**, **Ask for a small permission** (1 JTEST for a day), **Ask for everything** (the largest amount). If time: **Ask to add a key**
- The call is encoded by hand: one `Operation` with `InvokeHostFunction`, `approve(from, spender, amount, live_until_ledger)`. About 80 lines: address text to bytes, three value kinds. The latest ledger is read with one request to the network
- The wallet's address is not written into the page. It is given as `?wallet=…` once and kept in the page's storage, default `http://localhost:8081`. No host address goes into a tracked file

### F. Where things run

- Engine tests: locally, no installs
- Both pages in the test harness on two local ports, which are two addresses to a browser
- The user's run: the wallet in the cloud environment as now, the demo page with `node demo/dapp/serve.mjs` on a second forwarded port
- A public demo needs the page on a second address (choice 1)

## Order of work

1. **Prove first, before any app code** (harness and a real browser):
   - A window opened from another address keeps its tie to the opener, and messages pass both ways, with the development server and with the host **(unverified)**
   - The wallet in that window finds its session without a prompt **(unverified)**
   - A passkey prompt opens from a press in that window, in the browser that refused prompts from a background tab before **(unverified, needs the user's real passkey)**
   - A window opened by a page can close itself **(unverified on a phone)**
   - The hand-made bytes are equal to what the SDK makes for the same call, and the command line tool decodes them
   - What an `approve` costs today. The test network's fees were about 400 times normal on 2026-12-22. If it is over the sponsor's limit, the demo needs the limit raised or a wallet that already has an allowance entry
2. Engine: `requests`, the `operation` form, the `askedBy` note, tests
3. App: shared review, ask window, the two request screens, host headers
4. Demo page and its client
5. Harness run on the test network, both fee payers, phone width
6. README checks from 137, `09` and `16` updated (demo step, shortcuts taken), this file's progress

Cut order if time runs out: the "add a key" button, payments from a site, the host headers (kept as a noted gap).

## Not in this slice

- Any existing dapp working with the wallet. That needs the standard to settle, a Wallets Kit module and each dapp's own decision
- Remembered sites, a list of connected sites, sessions without a prompt
- `signAuthEntry` for a site that sends the transaction itself
- WalletConnect, an in-app browser, a browser extension
- More than one operation, and the status of a request after the window is closed

## Risks

- **Pop-up blockers and phones.** A window opened on a press is normally allowed. In-app browsers of chat and social apps often open no window at all. The demo is shown in a normal browser
- **Two windows of the wallet at once** (the person's own tab and the ask window) share one storage. Reads are safe. Two changes at the same moment are not expected in a demo and are not guarded
- **A site that asks again and again.** Each request needs a press, and anything that costs the sponsor needs the passkey. The sponsor's request limit stays as it is
- **The draft changes.** Method names and codes are kept in one place in the engine and one in the demo client
- **The shared review** touches a screen whose checks passed. Its checks are run again
- **Testnet fees** as under "Prove first"

## Choices for the user

1. **Where the demo page lives for a public demo**
   - A. A second project at the host, from this repository's `demo/dapp` folder, with an address of its own. The user creates it, as with the first (recommended)
   - B. The repository's own pages service at the code host
   - C. Nowhere public: local and cloud environment only, shown in the recording
2. **Does the wallet remember a site**
   - A. No. Every request asks, nothing is stored (recommended)
   - B. Yes, with a list in Security where a site can be removed
3. **What the demo page offers**
   - A. Connect, a small permission, an unlimited permission, on the test token. No new contract (recommended)
   - B. A as well as a small contract of our own that takes a deposit. Needs a cloud build, a deployment and a new sponsor rule
4. **The demo page's code**
   - A. No libraries. The call is encoded by hand and checked against the SDK and the command line tool (recommended)
   - B. The SDK loaded from a code delivery site at a fixed version, as the second spike did
5. **Place in the demo**
   - A. It replaces step 4 of the demo ("Paste"). Paste stays in the app and is the fallback if a window will not open (recommended)
   - B. An extra step after Paste

## Progress

### Slice 24, written 2026-12-22

Choices taken (all A): the demo page lives in `demo/dapp` for a second host project, nothing is remembered about a site, the demo asks to connect plus a small and an unlimited permission (and to add a key), the page has no library, and it replaces demo step 4 with Paste as the fallback.

**What was built**

- Engine, new module `requests` (`packages/core/src/requests`): `readSite` (a site is the address the browser reports: `https`, or `http` on this computer only, never a page without an address), `readSiteRequest` (the four methods, answer codes -1 to -6), `checkAsked` (one bare contract call for this wallet, nothing else), answer builders. 14 tests
- Engine, small additions: `intake` knows the form `operation` and notes a sender the operation named. `outside` passes on `askedBy`. `risk` adds the note `asked-by-site`. 362 tests in all
- App: `src/adapters/siteWindow.ts` (the messages), `src/screens/SiteRequest.tsx` (the screens of a window a site opened), `src/CallReview.tsx` (the review card, moved out of the Paste screen so both show the same), `Welcome` shows "A site is waiting" when no wallet is open, `stellar.ts` reads one lone operation after the three forms it already knew
- App, frame rule: `src/framed.ts`. Shown inside another page, the app draws one sentence and a button to open itself in a tab, and starts nothing. The host headers below say the same to the browser
- Host: `vercel.json` sends `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY` with every page **(unverified until the next deploy)**
- Demo site on the host: the first deploy failed with "No Output Directory named dist found". The project expected the output of a build, and this folder has none. `demo/dapp/vercel.json` now sets no framework, no install, no build and the folder itself as the output, which takes precedence over the project settings **(unverified until the next deploy)**
- Demo site, second pass: top line "JAYX DAPP DEMO" with a TESTNET badge and a light or dark button (`theme.js` sets it before the page is drawn, kept in the browser, colours unchanged). A refused or closed connect shows "Not connected" next to the button. The shared address is kept in the browser together with the wallet it came from, so a reload stays connected, and **Disconnect** forgets it. A kept address is dropped when the page is pointed at another wallet. The wallet still keeps nothing about a site (choice 2A) and asks every time. Run in the two-frame stand-in: refuse, closed window, blocked window, share, reload, a stopped request, disconnect, reload. Checks 149 to 151
- Demo site: `demo/dapp` (`index.html`, `page.css`, `page.js`, `wallet-client.js`, `encode.js`, `serve.mjs`, `README.md`). Node built-ins only, its own content rule in the page, no address of a host in it

**Rules the wallet keeps**

- An ask window is one that has an opener and whose address ends in `#ask`. Every other window ignores messages entirely
- Only the opener is listened to, and it gets one request. A second message is ignored
- Who asks is `event.origin`. Answers go to that address only. The first "ready" goes to `*` because the address is not known yet, and it carries nothing
- A call that a rule blocks is never signed and the device is not asked, as for a pasted call
- A no is answered as -4 with one fixed sentence. The site is not told why
- **Nothing about the wallet is answered before the person presses.** Answered without a press: which network (public), a malformed request, a method or form the wallet does not take. Held for a press and then answered as a plain no: a request that names another account, a payment out of this wallet, a call whose preview fails. Otherwise a site could test a guessed address by how a request fails. This was found while testing and fixed the same day
- After the person has confirmed, the outcome is told at once: `success` with the transaction, `pending` when it is not certain that nothing was sent. An error answer after that point means for certain that nothing was sent
- **`failed` is never answered (changed 2026-12-22).** The passkey signs the call, not the transaction. When the network turns the transaction down, the signed approval is public and stays usable until it runs out (60 ledgers, about five minutes), so anyone may send it again. A site that hears `failed` would ask again and the call could happen twice. The open proposal says the same: a wallet must not report `failed` while an approval it signed can still be used ([discussion of 2026-12-18](https://github.com/stellar/stellar-protocol/issues/1928)). This wallet answers once and closes its window, so it cannot wait for the approval to run out: it answers `pending` and tells the person on screen not to approve the same request again for about five minutes. Tried in the two-frame stand-in with a forced failure. A real failure on the network has not been seen **(unverified)**
- Not changed: when the fee sponsor refuses, or the network turns the call down before sending, the site gets an error ("nothing was sent"). The signed approval then never left the wallet and its own sponsor
- The answer to `submitOperations` carries `status` and `txHash` next to `requestId`. The draft has only `requestId` there. The demo's client keeps them and answers `getOperationsStatus` from that, because the wallet keeps no list between windows and answers -6 to a status question in a new window

**Checked, and how**

- The three hand-made operations of the demo page are byte for byte what the SDK builds, and the network's command-line tool decodes them to the expected calls. An address with a typing error is refused by the page's own reader
- Two addresses on this computer, the demo page on one and the wallet on the other, real test network, simulated passkey, the sponsor running in the page with a raised fee limit:
  - connect: the wallet names the site by its address, shares after a press, the page shows the address
  - small permission: review with CAUTION and the "Asked by" note, Confirm off until the tick, signed and confirmed, the page gets `success` and the transaction
  - unlimited permission and new key: STOP, no Confirm button, no prompt, the page gets -4
  - closed prompt: the review stays, nothing is answered, a second Confirm then succeeds and the site's own `requestId` comes back
  - no wallet open: "A site is waiting", then sign in, then the request
  - hostile or wrong messages, each answered once: a whole transaction (-3), an operation with a sender (-3), two operations (-5), a classic payment operation (-5), another network (-5), `signTransaction` (-5), a status question (-6)
  - two requests at once: only the first is shown and answered
  - a message from a window that did not open the wallet: ignored
  - no request within 20 seconds: "Nothing to answer"
- Paste still works as before with the moved review card, and now also reads a lone operation
- Shown inside a frame of another page, with and without `#ask`: the app shows "Open the wallet in its own tab" and nothing else
- 375 px wide, both colour schemes: nothing runs off the side, no control under 44 points

**Not checked**

- **A real second window.** The test browser used here turns "open a window" into a plain page change with no opener, so the two sides ran as two frames of a test page, with the frame of the demo page standing in for the opener. Opening, the tie between the windows, the window closing itself, and "closed without an answer" are therefore unseen. So is the passkey prompt in an opened window with a real passkey
- A message the wallet sends while its window is closing did not arrive in the test arrangement. The demo's client does not rely on it: it notices the closed window
- The type check. Nothing written here has been through it
- The host headers, and the demo page on a host
- A phone

**Fees**

- The network's preview reserved about 45.5 XLM for the small permission on 2026-12-22 (test network state is over its target, see `15-shell-plan.md`). A sponsor limit below that refuses it. The demo depends on the limit set on the host for as long as fees stay there

**Not covered, known**

- The page that opened the wallet can point the opened window at another address at any time. That is how browser windows work. The address bar of the window is the only sign
- Nothing is remembered: no list of sites, no list of requests
- One operation per request. No payment on a site's request. No `signMessage`
- `docs/16` and `docs/09` still describe demo step 4 as Paste. They change with the submission work
