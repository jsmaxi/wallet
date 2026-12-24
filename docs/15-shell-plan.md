# 15 — Shell plan (work-order step 4)

Written 2026-12-21 after slices 13 and 14a. **Status: all five choices were taken as recommended the same day ("Build as recommended"): 1A, 2A, 3A, 4A, 5A. Slice 15 is written and committed. Slice 16 (canvas and wallet sheet) was wired on 2026-12-21 after the user's "Wire it" and is committed. Slice 17 (About and Back) was written on 2026-12-22 after "start slice 17" and waits for its checks. See "Progress".** Scope source: step 4 in `09-hackathon-plan.md` ("brand, wallet sheet, About, disclaimers; UI/UX top picks"), the brand notes in `10-brand.md`, the checklist in `11-ui-ux.md`, the shell section of `06-architecture.md`.

The step changes how the app looks and how its first screen is laid out. It changes nothing about keys, signing, rules or the sponsor.

## Done when

- The app looks like the brand: logo, colours, type, one set of tokens used by every screen
- The first screen is the canvas with the **wallet sheet** on it. The sheet can be docked to another edge and switched between two densities, and both settings are kept
- **About** shows the network's protocol version as read from the network, the wallet's version, the contracts it relies on and the disclaimers in full
- The page behaves on a phone: safe areas, moving browser bars, the Back button, 44 px targets, reduced motion
- Every check from 1 to 82 in `apps/mobile/README.md` still passes with its wording adjusted where a label moved
- The demo script of `09` can be run from start to end on a phone

## What is already there

- `src/ui.tsx`: every screen is built from the same few parts (`Screen`, `Card`, `Button`, `Amount`, `Row`, `RiskNote`, …) and one `colors` table. A new look is mostly a change in this one file
- A testnet marker and the short disclaimer on every screen, through `Screen`
- Risk is shown with a word and a sign, not by colour alone. Progress texts, empty states, a balance placeholder, "updated at" exist
- Signing reviews are full screens that close only by a button
- `brand/`: eleven SVG files, pure paths
- The technique for showing an SVG without a library: an image with a base64 data address (the QR code does this)
- A build check screen from slice 0, linked from the first screen

## What is missing

- The app is one long page of cards per screen, system fonts, no logo, one accent colour
- Screens are switched by flags in `App.tsx`. The browser's **Back** button knows nothing of them: on a phone it leaves the site in the middle of a payment
- No safe-area handling, no page title, icon or theme colour of our own
- No About screen, no hide-balance, no wallet sheet
- `Check` has no `aria-checked` on the web (known since slice 8)

## Design

### A. Tokens and type

- One file with the tokens: colours, type sizes, spacing, radius, motion times. `ui.tsx` reads them, screens never use raw values. The few raw colours left in screens move there
- Colours from `10-brand.md`, on-dark tints on Ink. Semantic colours are named for what they mean (info, caution, stop, done), each checked for 4.5 : 1 on its surface. The measured pairs go into `10-brand.md`
- STOP is never Cardinal, as `10` already says. Which colour the primary button gets is choice 3
- Type: Space Grotesk for titles and large amounts, Inter for text, tabular figures for amounts. Where the files come from is choice 4. Until a font has loaded, and if it never loads, the system font shows
- Font scaling: large amounts shrink to fit instead of being cut off

### B. Brand in the app

- Header: the symbol and the wordmark in place of the text "JAYX WALLET", the testnet marker beside it
- First screen for a new visitor: the stacked logo, one sentence, the three existing cards
- Page title, icon and theme colour, set once at start. The icon is the SVG favicon. No PNG icons: they need a build tool, and an installable app is not part of the demo
- The brand files are read into one small module of strings. Nothing loads from another site
- The logo in the Receive QR code is choice 5

### C. The canvas and the wallet sheet

- **What it is here** (choice 1): the first screen is a calm canvas, and the wallet's controls live in one surface that slides in from an edge, as a keyboard does
- **Canvas**: the balance as the headline, with a hide-balance switch. Notices (recovered, errors). A short "make it safer" list after the first funds arrived: add a recovery code, set a limit, add another passkey, each ticked off from the wallet's own rules and each opening Settings. One plain line for what is not built: swap, bridge and the rest, "coming soon", no names and no logos
- **Sheet**
  - Closed: a bar at its edge with a handle, the wallet's short address and, unless hidden, the main balance
  - Open: one row per token with its balance, then at most four actions (Send, Receive, Paste a transaction, Test funds), then Settings, About and Sign out
  - **Density**: condensed shows tokens as single lines and the actions as a compact row. Full adds what is left of a spending limit, the time of the last reading and the explorer link
  - **Dock edge**: bottom by default. Top, left and right are the same code with another edge. On a wide window the default is right, as a side panel
  - Opened and closed by pressing the handle or the bar. Dragging is an extra, never the only way. No swipe from the screen's edge: those belong to the system (`11`)
  - One spring-like movement of at most 300 ms. With reduced motion it appears without moving
  - It keeps inside the safe areas on its own edge
- Send, Receive, Paste, Settings, Recover and About stay full screens. The sheet starts them, it does not contain them
- Dock edge, density and hide-balance are kept in the browser, per browser. They are preferences, not secrets
- Built with what the app already has (the animation and layout parts of React Native). **No new library**

### D. About

- Reached from the sheet and from the first screen
- Shows: wallet version and engine version · network name and passphrase · **protocol version, read from the network at that moment** (a number, and no code name unless the network gives one) · the contracts the wallet relies on (wallet code hash, the two verifiers, the limit policy, the test token), each with an explorer link · who pays the fees right now (sponsor or test fee account) · the disclaimers in full (texts in `09`) · the licence
- The build check screen moves here
- A link to the source is shown only if the user gives the address to print

### E. Phone behaviour

- **Back closes one layer.** Each full screen is one step in the browser's history. Back closes the top one and never leaves the site from inside a flow. While something is being signed or sent, Back does nothing, like the Cancel button
- Safe areas and the moving browser bars are handled in `Screen` and in the sheet, nowhere else
- 44 px targets, visible focus, labels for controls that show only a sign, `aria-checked` on the tick box
- The first run on a real phone belongs to this step: nothing so far has been opened on one

## Slices

Numbering continues after 14. Each slice ends with checks in the app README, run in the test page first.

| # | Slice | Delivers | Risk |
|---|---|---|---|
| 15 | **Look** | Tokens, type, logo, page head, safe areas in `Screen`, contrast and target sizes, the tick box fix. No screen changes its content or its flow | Low. Wording of the checks stays |
| 16 | **Canvas and wallet sheet** | The new first screen, the sheet with dock edge and density, hide-balance, the "make it safer" list. First as a mock with no wallet behind it, shown as pictures, then wired | The largest piece. The first screen's checks get new wording |
| 17 | **About and Back** | The About screen, the protocol version from the network, the build check moved, Back closing one layer | Back touches every screen's way out |
| 18 | **Extras, cut first** | What choice 5 picks: the logo in the QR code, an own number pad for amounts | Each can break something that works |

- Order: 15, then 16, then 17. Slice 18 only if time is left. "Lock the limit" (14b) stays where it is, after this step
- Where things run: test page on the PC with no installs, then the cloud environment, then the host, **then a phone**

### To prove first, in the test page

- Safe-area and moving-bar values pass through the styles of the web layer unchanged
- The page head (title, icon, theme colour, viewport) can be set at start from code
- A font declared from code loads and applies, and the fallback shows without it
- The built-in animation part runs in the web layer, and reduced motion is readable
- What the network answers for its protocol version, and in which field
- In the cloud environment only: whether the export keeps files from a `public/` folder

## Risks

- A new look touches every screen at once. Slice 15 changes one file's values and adds nothing else, so that a fault is easy to find
- The sheet is the piece `07` called the riskiest. It is built without the usual sheet libraries, so dragging will be plainer than in a native app
- Back can end a flow by accident if it is wrong. It is a slice of its own for that reason, and can be left out
- README checks 1 to 82 name buttons and headings. Where the first screen changes, each affected check is reworded in the same slice
- No picture of the screens was agreed before this plan (`08`, "UX design step"). The mock at the start of slice 16 is that step, late
- The hackathon's deadline is still not known. The slices are ordered so that stopping after any one of them leaves a whole app

## Choices

**Taken 2026-12-21: A for all five.**

1. **What the wallet sheet is** (open since `07-roadmap.md`, question 5)
   - A, recommended: the wallet's own controls as a surface that docks to an edge of this app, over a canvas
   - B: a widget to embed in other sites. That is another product and is not planned here
2. **Surface**
   - A, recommended: dark Ink throughout, as now. Every screen is already tuned for it
   - B: an Ink header over a light surface, as `11-ui-ux.md` once said. Every colour pair has to be chosen and checked again
3. **Colour of the primary button**
   - A, recommended: Jay blue, as now. Cardinal appears in the logo and small marks only, so red keeps one meaning in a wallet: stop
   - B: Cardinal, as the brand notes say ("primary action")
4. **Fonts**
   - A, recommended: the two font files kept in the repository and served by the app itself. I name each file, its source and its size before anything is downloaded
   - B: system fonts only. Nothing to download, less of the brand
   - C: loaded from a font service. Every visit then tells a third party. Not recommended for a wallet
5. **Extras** (slice 18)
   - A, recommended: neither for now
   - B: the logo in the Receive QR code. Needs a stronger error-correction level in the encoder and new scan tests
   - C: an own number pad on the amount step
   - D: both

## Progress

### Slice 15, the look: written 2026-12-21

- New: `apps/mobile/src/theme.ts` (colours, meanings, type, distances, times, the safe-area helper), `src/brand.ts` (three drawings from `brand/` as text), `src/pageHead.ts` (title, icon, bar colour, ground, focus ring, font list)
- Changed: `src/ui.tsx` reads the tokens and holds no raw colour. `Screen` shows the logo, keeps clear of the safe areas and can leave room at one edge. The first screen shows the large logo. The build check screen uses the shared frame. Text buttons are as wide as their words. The tick box says its state on the web
- No screen changed what it says or does. No new dependency. The lockfile is untouched
- Run in the test page on the test network, phone size and wide: every screen opened, no sideways scrolling, nothing below 44 px, a pasted permission signed and confirmed through the in-page sponsor, sign out and sign in, the build check verdict. The 330 unit tests pass (no engine file changed)
- **Not type-checked.** The first check is the type check on push
- Checks 83 to 90 in `apps/mobile/README.md`, "The look"

Proved in the test page first (section "To prove first"):

| Point | Result |
|---|---|
| Safe-area values in styles | Pass through unchanged, also inside `calc()` and `max()` |
| Page head set from code | Title, icon as a data address, bar colour and `viewport-fit=cover` are all in place after start |
| A font named in a style | Applied as written, with the fallback after it. Tabular figures apply |
| Animation and reduced motion | The built-in animation runs. Reduced motion is readable |
| Protocol version | `getNetwork()` answers `protocolVersion` (30 on the test network that day). `getVersionInfo()` adds the node's own version and build date |
| `public/` folder in the export | **Not checked yet (cloud only)** |

Not done in slice 15, on purpose:

- Distances use the scale where they sit on it. Odd values (2, 3, 6, 10, 14) stay as numbers inside `ui.tsx`
- A large amount wraps onto a second line when it does not fit. It is not shrunk
- Nothing was opened on a phone. Whether a phone's browser takes `viewport-fit=cover` when it is added after the page has loaded is **(unverified)**

### Fonts: files named (added 2026-12-22, see "After slice 17")

Choice 4A says the files are named before anything is fetched. These two, both variable fonts, Latin letters only, licence SIL OFL 1.1:

| Font | File | Size | Source | SHA-256 (base64) |
|---|---|---|---|---|
| Inter, weights 100 to 900 | `inter-latin-wght-normal.woff2` | 48,368 bytes | npm package `@fontsource-variable/inter` 5.3.2, folder `files/` | `dgc1Txx8Ov+qg9XvvHCzVSjV9KnSl29VN8IaX/ycqpA=` |
| Space Grotesk, weights 300 to 700 | `space-grotesk-latin-wght-normal.woff2` | 22,288 bytes | npm package `@fontsource-variable/space-grotesk` 5.3.1, folder `files/` | `BkCJBHb8EZirTeVx+2WN5EPE2FtmRm7AlTSoc3qxzp0=` |

- Plan: the two files and the two licence texts go to `apps/mobile/public/fonts/`, fetched once from the package registry's file mirror and compared with the checksums above. Two entries in `FONT_FACES` (`pageHead.ts`) then switch them on. No package is installed
- "Latin only" covers English and Western European text. Signs such as ✓ and ⚠ come from the device's own face, as now
- Open until the cloud run: whether the web export copies `public/`. If it does not, the device's face keeps showing and nothing breaks

### Slice 16, canvas and wallet sheet: mock first

- `apps/mobile/src/WalletSheet.tsx` is written as a part that is given everything it shows. At that point no screen used it. The mock page that fills it with made-up figures is not in the repository
- What the mock shows: the bar with handle, address and balance · open in both densities · docked to all four edges, one layout · on a wide window a side dock is a side panel and the page beside it stays in use · balances hidden · the panel's own settings (dock, density) inside the panel · the canvas with the balance, the "make it safer" list and one line for what is not built
- Behaviour run in the mock: opens and closes by the bar and by pressing the dimmed page · an action closes the panel · while closed, nothing inside can be reached by the keyboard or read out · nothing below 44 px · 280 ms, none with reduced motion (the setting is read, the still path was not watched)
- Not in the mock: dragging, the wallet behind it, remembering the settings
- Decided while drawing, to confirm with the pictures: the dock and density settings live inside the panel, not in Settings · "Test funds" becomes a screen of its own, and stays a card on the canvas only while the wallet is empty · condensed uses short labels ("Paste", "Funds") with the full label for screen readers

### Slice 16, wired: written 2026-12-21

The pictures of the mock were accepted ("Wire it"). What was built on top of the mock:

- New: `apps/mobile/src/prefs.ts` (dock edge, density, hidden balances, kept in the browser, only known values are read back), `src/screens/TestFunds.tsx` (the test funds card and a screen around it)
- `src/screens/Home.tsx` is the canvas now: balances with **Hide the balances** and **Refresh**, the recovery notice, the test funds card while the wallet is empty and until its result has been read, "Make this wallet safer" read from the wallet's keys and limits, one card for what is not built. Over it the wallet panel with Send, Receive, Paste, Funds, Settings, Sign out and the explorer link
- `WalletSheet.tsx`: helpers for whether the open panel lies over the page and how much room it takes. The explorer link shows in both densities, which differs from the plan: without it the default density had no way to the explorer
- `Screen`: room above or below is added inside the content, room at a side is taken from the whole page
- No engine change, no new dependency, the lockfile is untouched. The 330 unit tests pass. **Not type-checked**
- Checks 91 to 102 in `apps/mobile/README.md`, "The wallet panel". Checks 7, 8, 10, 11, 21 and 28 and two section intros were reworded, and "What to check" starts with where things are now

Run in the test page on the test network, phone size and wide, in-page sponsor:

| What | Result |
|---|---|
| Every action from the panel and back | Each opens its screen. The panel is closed again on return |
| A payment started from the panel | Confirmed. The first screen shows the lower balance |
| Test funds screen | A request arrives, the line under "You have" changes, the first screen agrees |
| Hide the balances | Dots on the page and the bar. Kept over a reload and a sign-out |
| Density and dock | Kept over a reload. Moving the panel from its own settings keeps it open |
| A limit set from the "safer" list | The line gets its tick. Full density shows what is left of the limit |
| Wide window, docked right | Stands open beside the page, the page is centred in what is left and is not dimmed |
| A new, empty wallet | The test funds card on the first screen, Send off, Funds as the main button. The arrival note stays until dismissed |
| Closed panel | Nothing inside is reachable. The dimmed page's close control exists only while the panel is open |

Found and fixed during the run:

- Room for a side panel was taken from inside the page's centre column and squeezed it. It is taken from the whole page now
- Moving the panel to another edge closed it when it had only been open by default. It stays as it is now
- The arrival note vanished with the card as soon as the wallet was no longer empty. The card stays until the note has been read

Known, not done:

- No dragging. The panel opens and closes by a press
- While the panel lies open over the page, the keyboard can still reach the links on the dimmed page
- The slide itself could not be watched: the test page draws frames only when a picture is taken. Start and end states were checked, the movement and the reduced-motion path were not
- Once a dock edge has been chosen there is no way back to "pick by window width"
- The first screen now reads the wallet's keys and limits as well as its balances, so it asks the network more than before
- "About" was not in the panel at this point. It came with slice 17

### Slice 17, About and Back: written 2026-12-22

- New: `apps/mobile/src/back.ts` (`useBackCloses(active, close)`, `useBackLock(active)`), `src/screens/About.tsx`
- **Back.** Every layer that is open holds one step in the browser's history. Back closes the top layer. A layer closed on the screen takes its step out again. Layers are: About, the build check, Send, Receive, Paste, Test funds, Settings, Recover, and the wallet panel while it lies open over the page. A panel that stands beside the page is no layer
- **Lock.** While a payment, a rule change or a pasted call is prepared, signed or sent, while a recovery is checked or worked on, while test funds are on their way and while a new passkey is being made, Back closes nothing. The step it took is put back
- **About** shows the four disclaimers, the network's name and passphrase, the protocol version and latest ledger **read from the network at that moment** (`getNetwork` and `getLatestLedger`), the app and engine versions, who pays the fees, and what the wallet relies on (wallet code hash, both verifiers, the limit policy, both tokens) with explorer links for the contracts. If the network gives another passphrase than the build expects, the screen says so
- The build check moved behind About. The first screen, signed out, has an About link in its place. The panel has an About link
- The app's version is a constant in `src/config.ts`, kept equal to the package file by hand
- No source link in About: no address has been given to print
- No engine change, no new dependency. The 330 unit tests pass. **Not type-checked**
- Checks 103 to 113 in `apps/mobile/README.md`, "About and Back". Check 6 was reworded

Run in the test page on the test network, phone size and wide:

| What | Result |
|---|---|
| About signed out and signed in | Opens. Protocol version 30 and a ledger number, read from the network |
| About, then build check, then Back twice | Build check, About, the screen before |
| Back from Send, Receive, Paste, Test funds, Settings, About, Recover | Each closes. The site is not left. The history does not grow |
| Back with the panel open over the page | The panel closes |
| Back while a payment is prepared, signed and sent | Nothing closes, also on a second press. The payment ends with "Sent" |
| Back after "Sent" | The first screen |
| A pasted transfer that becomes a payment review | One step, and Back closes it |
| Forward after a screen was closed | The screen does not come back |
| Reload inside Settings | The first screen, and the step left over is taken out |
| Sign out from the open panel | The first screen for signing in, no step left over |

Known, not done:

- Back closes a whole screen, not one step inside it. Back on a review closes Send or Settings
- A browser may treat a step that a page puts back without a press as one it can skip. Then a second Back during a lock could leave the site. **(unverified)**, seen in no test here
- The phone's own Back button and gesture have not been tried. A native Android build would need its own Back handling
- The explorer has no page for a code hash that this was checked against, so the wallet code has no link

### One ground: a tenth pass (2026-12-23)

- Asked for by the owner after a mock: a stricter look, with choices of our own, the coins of the assets kept and the logo where it is. Rules and values in `10-brand.md`, "One ground"
- **Shared parts** (`theme.ts`, `ui.tsx`, `icons.tsx`, `NumberPad.tsx`): a card is a part of the page with a line above it and no fill. Buttons are flat: one filled, the others an outline. Choices and pad keys are an outline. Icon buttons show a line icon. The gradients, edges and icon coins of the raised look are removed. Every screen follows, since all of them use these parts
- **First screen** (`Home.tsx`), in this order: address line, label WORTH IN ALL with the eye and Refresh at its end, the sum as one large figure, the note on the funds and the prices, Send / Receive / Paste, then the label BALANCES with the Tokens link at its end and the balance rows with their coins, the DeFi Hub tiles, notices, Activity, the steps to a safer wallet as plain lines, the last sign-in
- The sum is no longer a line under the balances. Without prices the label reads BALANCES and the words "No prices right now" stand where the figure would be
- Seen in the test page at phone size with a simulated passkey, every screen: the first screen top to bottom, Send (all three steps), Receive, Tokens, Paste with a review, Wallets, Test funds, Contacts, Security, Post-quantum, About, the network chooser, the open panel and the signed-out screen. Both schemes for the first screen, Security, Contacts, Send and the signed-out screen. No sideways scrolling, no press area under 44 points, no errors. At 1280 points wide the places were measured (page column, panel beside it), not looked at
- Two things found on that pass and changed: the network chooser has no ground now, so a line closes it and what follows stands a little lower. The large amount on a payment's review takes the display face's own figures, as the large sum does
- **Not seen (unverified):** a figure long enough to step down a size, a picture of the wide window, a phone
- **DeFi Hub, the lists (same day, asked for by the owner).** A tile opens the screen `Hub` at its kind: a caution first, with a warning sign (other projects' sites, not audited or checked, not endorsed, not sponsored, own risk), the nine kinds as tabs in two rows of five and four (first tried as one row that scrolled sideways with fading edges, then changed at the owner's word so that every kind is in view), the listed projects (name, a few words where the name is not enough, the site's name in fixed-width type, the sign for a new tab), a line that the wallet cannot connect there, the person's own links and a form to add one. Decisions:
  - **A new tab, not a page inside the wallet.** Inside the wallet a site has no address bar, so nobody can see which site it is, and a framed site could imitate the wallet around it. About half of the listed addresses also refuse to be framed (read from their answers). The tab is opened with `noopener,noreferrer`
  - **App pages, not landing pages**, each opened once on 2026-12-23. The list is in `apps/mobile/src/hubList.ts`. Every listed address goes through the same check as a typed link
  - **Own links** (`packages/core/src/hub`, 12 tests; storage `jayx/hub/v1`, one list per browser, at most 40): https only, a plain site name with a letter ending, no name before an `@`, no letters outside a to z in the site's name, no spaces. A hand-made reader, because the engine uses no platform parts
  - **A person's own links come first** in a kind's list, under the words ADDED BY YOU, and the wallet's follow under LISTED BY THE WALLET (the second label only where there are both). The button under an own line says Remove, and a screen reader hears the name with it. What was removed is said in that place
  - **No logos, by decision of the owner.** A redrawn logo is still the project's mark and its brand rules usually forbid changing it. The official one suggests a tie that the caution denies, and a person's own link could never have one. Every line, listed or added, starts with the same small asterisk of ours instead
  - **Changed at the owner's word the same day:** StellarX opens its swap page, SushiSwap joined Swap, Curve's pools page joined Vaults, and NEAR Intents opens `intents.near.org` (the address listed first, `near-intents.org`, says that it is being closed)
  - **Left out of the list:** Circle CCTP (a protocol with no app of its own, the listed bridges use it). Stocks is empty and says so. XOXNO stands under NFTs with its page of collections, which lists collections on Stellar (the owner pointed to one)
  - **Not checked (unverified):** whether each listed project serves Stellar on the page that opens. The owner named them. Seen for Stellar: Curve (own address for Stellar), Stargate (its page's settings name Stellar), Squid (Axelar's announcement), Rozo (page title), the projects checked earlier in `docs/18`
  - The mark COMING LATER is gone from the first screen and the tiles have a whole outline now. The empty slot keeps the broken one
  - Seen in the test page at phone size, dark and light: a tile opens its list, a line calls for a new tab with the right address, three bad links refused with their reasons, add, remove, a saved list read back after a reload with a planted bad entry left out, Back. Not type-checked
- **DeFi Hub, a second row (same day, asked for by the owner):** RWAs, Loans, Vaults, Games and an empty slot, under Swap, Bridge, Perps, Stocks and NFTs. Four new line icons (`building`, `percent`, `vault`, `gamepad`). The empty slot is a tile with a fainter outline and a faint hourglass (icon `hourglass` at 40 percent), which takes no press and is read out as "More coming later". The line a pressed tile shows now says "are" for a plural name. Seen at phone size in the test page
- **2D or 3D, a choice (same day, asked for by the owner).** `prefs.look` ('2d' by default, '3d'), chosen under Display settings as "Buttons and icons" and kept with the other display settings. 3D brings back the raised drawing of buttons, choices, pad keys, the three main tiles (coin over word) and the "safer" steps, and the coins under the two icon buttons at the top. The structure of the pages is the same in both. Seen in the test page at phone size: the choice, the first screen top to bottom in 3D in both schemes, Send's amount step and review in 3D, the look kept across a reload, and the switch back to flat without a reload. Not type-checked
- **Tiny amounts off the lists, and screens that fade in (same day, asked for by the owner).**
  - Engine: `isTiny(token, units, rates)` in the prices module. Tiny is nothing at all, or worth under a hundredth of the money the rates count in, or, for a token without a price, under a hundredth of one token. Display only
  - First screen: a link under the balances, "Hide tiny and empty (N)" or "Show tiny and empty (N)", only there when N is not zero. The native token always keeps its line, and so does a token that could not be read. The worth in all is not changed by it
  - Activity: the same kind of link under the list, "Hide tiny amounts (N)". "Show all" counts what is left. When only tiny lines exist, a line says so
  - Both are kept in `prefs` (`hideTinyBalances`, `hideTinyActivity`), both start off
  - Screens: the content of every `Screen` carries a mark, and the page's own style sheet lets it fade in and rise six points in 180 ms. The logo line and the foot bar stand still. Left out under "reduce motion". Without the rule the content simply stands there, so nothing can stay hidden. Steps inside one screen, such as the three of Send, do not fade: they are one screen
  - Seen in the test page at phone size: three empty tokens hidden and shown, kept across a reload, seven planted activity lines of which three tiny, the fade running on a newly opened screen and ended with nothing left on the content. Not type-checked
- Not type-checked

### Network settings, hub cards, fields with one line: an eleventh pass (2026-12-24)

- **Network settings (asked for by the owner).** A screen "Network" with three fields: RPC address, Horizon address, network passphrase. Empty means what is built in, which shows as the grey text in the field. Reached from the wallet panel, from the card under the network marker and from About
  - A caution stands first: the addresses are the person's own responsibility, the service sees the wallet's address and what it does and can show wrong balances and previews, and the wallet cannot check who runs it
  - The engine (`network/settings`, pure, 13 tests) checks the text: https only (http for this computer is read by the engine and refused by the screen for now), no sign-in part, no look-alike letters, no bare number address, the Horizon address without a query. The main network's passphrase is refused
  - Before anything is kept, each changed address is asked which network it serves (`getNetwork` on the RPC, the root of Horizon). No answer or another network: not kept, with no way round it
  - Kept in the browser, one set for all wallets, read once at page load (`src/network.ts`, `NETWORK`). A change needs a reload, which the screen offers. Every adapter reads `NETWORK` in place of the built-in values, so the account library, previews, balances, activity, the wallet's creation lookup and the answer to a site's `getNetwork` all follow
  - The marker reads "TESTNET · CUSTOM" with addresses of one's own and "CUSTOM NETWORK" with a passphrase of one's own. Screens show only the site's name of a kept address, since an address may carry an access key
  - Decisions: reload to apply (no half-switched state), no "keep anyway", the hosted fee sponsor is not changed by it, the screen is not offered in a site's request window or inside a frame
  - Seen in the test page: the refusals (not an address, no answer, another network, main network passphrase, sign-in part, plain http), a marked address kept and then carried by all 22 requests of a session including a fresh sign-in, the reset. Not seen: another operator's service, another network, a real passkey, a phone
- **Hub links as a list or as cards (asked for by the owner).** Two small buttons at the end of a kind's heading line. Cards stand two beside each other with the asterisk, the name, the note and the site's name. One choice for the whole hub, kept in the display preferences (`hubView`). It was first kept per kind, as asked, and the owner then chose one shared setting: changing tabs should not change how the links look. Own links become cards too, with Remove under the card. Seen at phone size, kept across a reload. Own links as cards were not seen
- **Fields with one line (asked for by the owner).** Every field for typing lost its box: one thin line under the text, which turns to the link colour and two points while the field has the focus. The padding gives the point back, so nothing moves. The page's focus ring is switched off for fields, since the line says the same. One hook (`src/fieldLine.ts`) serves the shared field, the amount field and the build check
  - A field for longer text grows with its text from 64 to 240 points and scrolls inside from there. It shrinks again when the text goes
  - Seen at phone size in both colour schemes: line, focus, growth, shrinking, the amount field

- **The same screen after a reload (asked by the owner as a question, then "Build both").** Which screen is open lived only in the page's memory, so a reload ended on the first screen. Now it is kept for the tab (`src/openScreen.ts`, the tab's own storage) and the app shell starts from it
  - Kept: the hub with its kind, Tokens, Contacts, Security, Post-quantum, Wallets, Test funds, Receive, and over them About, Terms, Privacy Policy and Network. Two layers are kept as two, so Back still closes the upper one first
  - Never kept: Send, Paste, a pasted payment, the recovery, the build check. A reload there starts clean, so nothing half-prepared comes back
  - A wallet's screen is kept with the wallet's address. It comes back only when that wallet opens again by itself. It goes on sign-out and when another wallet opens
  - Found while checking: after a reload both layers open in the same moment, and the Back steps were taken in the order the shell names them, which put the hub over Network. The shell now names the overlying screens last
  - Seen in the test page: hub at its kind, Tokens, Send not kept, Network over the hub with two Back presses, another wallet's screen not shown, About on the signed-out screen. Not seen: a phone
- **Contract tests in the checks (same day).** `.github/workflows/contracts.yml` runs `cargo test --locked` for both contracts, only when something under `contracts/` changes or by hand. The checks of every push stay short. The step that ran all JavaScript tests was still named after the engine and is now named "Tests"

- **A first screen that stands still (reported by the owner: on coming back from another screen the elements move, mostly the total and the activity).** Cause: each visit of the first screen made its balances, activity, keys and limits stores anew, so it stood empty for a second and then grew. Measured at phone size: the main buttons moved by 55 points, the hub tiles and the activity by 291
  - Coming back: `src/lastSeen.ts` keeps, in the page's memory, the last complete state of each of the four stores for a wallet. The hooks take an option `quick`, and with it the screen gets that state while the first read of the visit runs. Only the first screen asks for it: Send, Security, Tokens and Test funds decide by what they read and always wait
  - The hooks set their store before the first paint (`useLayoutEffect`), so there is no frame without a store, and the activity list kept from the last visit is in the first frame after a reload
  - Fresh load: the total has a box of one height, with a grey bar while it is read. The hint keeps the lines its final words will take (`Hint room`). Every token of the list has its line from the start, with a small bar for the amount. The link that hides tiny balances has its room
  - Activity: the note of a running read moved into the title line ("Reading 40%"). With an empty list it stands where "Nothing came in" will stand
  - Send reads the balances again when a payment has gone through, so the first screen has the new figure when it comes back
  - Not removed: the 6-point slide of the fade that every screen arrives with. Still able to change height once on a fresh load: the tiny-balances link when there is none, the list when tiny balances are hidden, and the safety card at the end
  - Seen in the test page by reading positions every 30 ms: no movement on coming back and none on a fresh load, apart from the fade

### Panel state, all tokens at once, token kinds, where the passkey is kept: a ninth pass (2026-12-23)

- **The panel comes back as it was left.** Reported by the owner: closing the side panel, opening another screen and pressing Back showed it open again. The open or closed state lived in the first screen, which is built anew on every return. Now a panel that stands **beside** the page keeps its state with the other display settings (`panelOpen`, in the browser, also across a reload). A panel that lies **over** the page is a layer of the visit and still starts closed, so that the page is what a person sees first on a phone
- **Hide all, show all** in Tokens, above the list. One change in the engine (`setAllHidden`), kept once. The network's own token is never hidden
- **A token's code is a link** to its contract on the explorer, with a small arrow, the whole height of the line as its press area
- **What a token is**, one word under the code: Native, Classic (an issuer's asset the network keeps, reached through the asset's built-in contract) or Contract (a token that is its own program). Engine: `tokenKind`. Short words on the first screen, "Classic asset" and "Custom contract" in Tokens, the full words for a screen reader. The standards' names are left out of the screen: both kinds answer the same token calls, so the name of that interface would not tell them apart
- **Where the passkey is kept** is said on the create card, and the page of the recovery code says to keep the code apart from a password manager that keeps the passkey. Reasons and what is not built: `docs/03`

### Network chooser, wallet picture, terms, currency: an eighth pass (2026-12-23)

- **Network chooser.** Opens and closes with movement (the card's height and its opacity, 280 ms, at once with "reduce motion"), by the marker and by its cross. Two lines instead of the radio keys: a green dot and "In use" for Testnet, a grey dot and "Coming later" for Mainnet, no outline on either. Each line ends in an "i" that opens a few plain sentences about that network, one at a time. Pressing Mainnet still says that it is coming later. The helper `useUnfold` in `ui.tsx` measures the content and can open any other part the same way
- **Wallet picture.** Engine module `pictures`: `walletPicture(address, variation)` gives a mirrored 5 by 5 pattern and two hues, the same for the same input on any device, with no platform calls. The app draws it as a tile (`walletPicture.tsx`) and keeps the chosen variation per wallet in local storage. Shown in front of the address on the first screen, there as a disc of 28 points level with the middle of the address, and on the wallet bar as a tile of 36 points level with the middle of the name and address. Measured in a test browser: the middles agree to the point, with and without a name, with the address on one line and on two. The panel part **Name and picture** (was "Name this wallet") shows it larger, offers **Another picture** by chance and **The first picture**, and saves the name and the picture together
- **Only the open wallet has a picture.** Contacts, recipients and reviews have none: a picture must never stand in for comparing an address, and an address with a look-alike picture can be searched for
- **Terms and Privacy Policy.** Two short pages (`screens/Legal.tsx`) that say what is true of this build: a test wallet for a hackathon, test network only, not audited, no account and no analytics, what stays in the browser and what leaves it, more information soon. The signed-out screen says "By continuing you agree to the Terms and the Privacy Policy" with both links, above everything that creates or opens a wallet. Both are panel lines too. They lie over whatever is open, like About. They are plain statements, not legal texts: those are deferred with the other legal work
- **Display currency.** A preference `currency` under Display settings. First built as a choice of the tokens USDC and EURC. Changed the same day, after the owner asked whether the feed counts in tokens: it does not, it counts in US dollars. Now **USD** (the default) or **EUR**, as money. The engine keeps every rate in the feed's own dollars (`rates`) and beside them what one of another currency costs (`currencies`), read from Reflector's feed of currency prices. For EUR every rate is divided by the euro's (`ratesPer`, whole numbers only). Every priced token has a worth line, USDC and EURC too. With no euro price, no worth is shown while EUR is chosen. A euro price may be up to four days old, because currency markets close over weekends. A choice of USDC or EURC stored by the first form reads as USD or EUR. The second feed is listed in About
- **Answered, not built:** a payment to several recipients at once. One payment is one contract call with one approval, and the fee sponsor pays for exactly that shape. Several recipients would be several prompts or a new contract that pays out in one call

### Contacts and a sixth pass (2026-12-22)

- **Contacts.** Engine module `contacts` (names of 1 to 20 letters, digits and single spaces; at most 100; no two with one name or one address; a secret key is named and never kept; a saved list is re-checked entry by entry). App: one list per browser in local storage, screen **Contacts** behind a panel line (add, change, remove with a second press, remove all), a **Contacts** card in Send's first step, a row IN YOUR CONTACTS AS in the payment review, the name in front of the short address in Activity. The checks of a payment do not read the list
- **Back stays on every screen.** Each screen hands its Back, Cancel or Done button to `Screen({foot})`, so it is in view at once and the page fades out above it while it goes on (a "More below" sign stood there until 2026-12-23). Send, Paste and Security reviews keep "Change the payment" and the like inside the card
- **First screen.** Balances are a list: coin and symbol at the left, amount at the right, a line between tokens. A row COMING LATER with five tiles (Swap, Bridge, Perps, Stocks, NFTs) that only say they are not built. Not sticky: the three main buttons stay the only filled ones. **Renamed DEFI HUB on 2026-12-23** at the owner's wish, as the place where other protocols will be reached from (a list of protocols to explore may join it). The words COMING LATER moved to the right end of the title line, so the row still says that none of it is built
- **Balance list made for many tokens (2026-12-23).** Order from the engine (`orderHoldings`): held and priced by worth, then held without a price, then empty ones. Up to three tokens stand on the page as before. More than three scroll inside a list that keeps the height of three lines (3 × 64), with a scrollbar that is always there. 20 lines are put on the page, then **Load more** at the end of the list. The panel and its closed bar use the same order. Tried in a test browser with 25 made-up entries, since tokens cannot be added yet
- **Raised buttons and icons on coins (2026-12-23).** Asked for as a try: "custom 3d to match the style" of the token coins. See `10-brand.md`, "Depth". Shared parts only: `theme.ts` (`raised`, `coins`, `LIFT`), `icons.tsx` (`CoinIcon`, the icon button), `ui.tsx` (`Button`, `Choice`, the sign of a text button), the first screen's tiles and steps, the panel's lines, the number pad's keys. Seen at phone size in both schemes, and a held key read back as sunk. Second pass the same day: coins only on the main buttons, in white or grey, plain line icons everywhere else (reasons in `10-brand.md`)
- **A fourth default token (2026-12-23).** Circle's test EURC, see `13-test-token.md`. The balance list therefore scrolls from the start
- **The panel is pinned to what is visible (2026-12-23).** First report from a real phone: with the bottom dock the wallet bar hung a little above the bottom edge while the page was scrolled, and dropped into place afterwards. Read as: the browser's address bar slides away during a scroll and the page is measured again only afterwards, and the panel's layer was placed inside the page's box. In a browser the layer is now `position: fixed`. Shown in a test browser by making the page's box 56 px shorter than the window: the old form hangs 56 px up, the new one stays on the edge. All four docks, the dim layer and a side panel on a wide window behave as before. **Not confirmed on a phone yet.** A screen's own sticky Back button is placed by the page's box too and may show the same for a moment
- **The panel's handle can be pulled (2026-12-23).** The bar or rail takes a drag as well as a press: the panel follows the finger, a pull past a third of the way or a quick flick finishes the move, a shorter slow pull goes back. Made with the core gesture parts, no library. In a browser the handle does not let the page scroll or reload under the pull. Tried on all four edges at phone size with a mouse and with made-up touch input, **not on a phone**. Only the handle is pulled: the open panel's content scrolls, and the dimmed page behind it closes on a press as before
- **A fade in place of "More below" (2026-12-23).** On a screen with a button that stays, the last 56 points above the bar fade into the page's ground while there is more below, and stand clear at the end. Drawn by the browser from the page's own colour, so it follows the scheme. Presses go through it. A native build has no such drawing without a library and shows the bar's line alone
- **The copy icon after the address is grey (2026-12-23)**, in the soft text tone. Blue stays for links
- **Last sign-in (2026-12-23).** The last line of the first screen, above the disclaimer: "Last signed in on this browser: 25th December, 14:05 (UTC+9)", or "this is the first time". Told on the device's own clock, which is named by its distance from UTC. The year is said only when it is another year. Kept per wallet in the browser: the times in lasting storage, the mark of the visit going on in the tab's own storage, so a reload is the same visit and a new tab or a sign-out begins a new one. Engine module `signins` (reading, moving on, the words) with tests. Honest limit, said in the README: it knows this browser only
- **Copy button after the address (2026-12-23).** A small line icon after the full address on the first screen copies it. It turns into a tick for four seconds and a line under the address says what happened, also when the browser refuses. It copies while the address is hidden too: hiding is for eyes on the screen. A plain icon, not a coin, by the rule in `10-brand.md`
- **Full address on the first screen (2026-12-23).** Above the balances: the whole address in the fixed-width type, small and quiet, the wallet's name in brackets after it, selectable. The eye turns the address into dots and leaves the name
- **No balances in the panel (2026-12-23).** The token list, the sum, the "read at" line and the amount on the closed bar are gone from the panel: the first screen shows all of it. Condensed and Full now differ only in the signs beside the choices
- **Panel.** Line **Support**, shown only when the build setting `EXPO_PUBLIC_SUPPORT_URL` holds an `https` address (so the code names no account), **Language** with EN alone under Display settings, no logo on the side rail, the eye also hides the address on the bar
- **Signed out.** New opening line, **About** with a sign right under the opening text, the wallet name goes into the passkey's label ("JAYX <name> (test)", 24 characters at most, which is all a label may have)
- Passed in a test browser at 375 px with a simulated passkey. Not type-checked on the PC. Not seen: a phone, a real device prompt
- Planned, not built: adding tokens from a list and several wallets on one browser, see `docs/19-assets-and-accounts-plan.md`

### Small things, fifth pass (2026-12-22)

- **Sign out stands apart.** The last part of the panel has its own style with about fifty points of clear space above the line, so a press meant for a line above it does not sign out
- **Arrows for the dock sides.** Down, up, left and right, in place of the screen-with-a-bar drawings, which were hard to tell apart at 20 points
- **A foot for a long screen.** `Screen` takes `foot`: a bar that stays at the bottom while the page scrolls above it. About puts its Back button there. With a foot, a sign "More below" with a down arrow floats just above the bar for as long as more than 24 points of the page are below what shows. Pressing it moves the page down by four fifths of what shows (at once for a person who asked for less movement). It is found from the scroll position, the size of the view and the length of the content, so it also goes when the content happens to fit
- **Only About has a foot.** Other long screens (Security, Send) keep their buttons in the flow, because their main button belongs under what it acts on
- **Shorter texts** on the test funds card: one line for what a request gives, one for where USDC comes from. That JTEST is this project's own token is still said on About
- **A cross closes the network card**, in its top right corner, with the spoken name "Close". `Choice` can keep its label for a screen reader only (`spokenLabelOnly`), since the card now has a title line of its own
- Seen at phone size with a simulated passkey: all of the above, no control under 44 points, no error in the console. Not type-checked. 378 tests

### Panel and worth, fourth pass (2026-12-22)

- **The open panel always scrolls and shows it.** Its scrolling part carries a mark (`data-jayx-scrollbar`) that the page's one stylesheet turns into `overflow-y: scroll` with a thin scrollbar in the scheme's greys and room kept for it, so the content does not jump when the bar appears. A phone browser that draws its scrollbars over the content shows them while scrolling only: that is the device's choice and is left alone **(unverified on a phone)**. A native build would use the platform's own setting
- **Found on the way: docked at the side, the panel was as tall as its content.** In a window lower than the content the end of the panel, Sign out included, could not be reached. The side panel now takes the window's height and its content scrolls
- **Display settings.** "As the device" reads **System**. `Choice` options can carry a sign at their end (`icon`, shown unless `signs` is false): screen, moon and sun for the colours, a screen with a bar at the docked edge for each side, arrows in and out for Condensed and Full. The signs show in the Full panel only, as asked. Condensed keeps the words alone. The sign is decoration, the label carries the meaning
- **What the balances are worth.** Engine: `packages/core/src/prices` (`createPrices`, `sumWorth`, `worthUnits`, `priceUnits`, 10 tests). A rate is kept exact as two whole numbers and a worth is cut off, never rounded up. Network settings name the feed (`priceFeed`) and, per token, the name the feed knows the real token by (`priceTicker`: XLM and USDC, none for JTEST)
- **Where prices come from.** Reflector's free feed of exchange prices on the test network (SEP-40), the contract listed in Reflector's own public configuration for testnet. Read by simulating `lastprice`, like a balance: nothing is signed, sent or paid, and no other site is contacted. It answered with real market prices in US dollars at 14 decimals, renewed every five minutes. The feed that follows the testnet's own exchange was not used: it priced XLM at about 2.10 test USDC, which says nothing. `docs/05` names the risk of thin-market prices, which is the reason for the exchange feed
- **Counted in USDC, as asked.** Worth of a token = its dollar price over USDC's dollar price. USDC itself therefore is worth exactly its amount and gets no line of its own. Without USDC's price there are no rates at all
- **Lazy.** One store for the app. A read is not repeated within five minutes (one minute after a failed read), also when Refresh is pressed. The screen looks again every five minutes while the page is in view and when the person comes back to it
- **Nothing breaks without a price.** A failed read is not reported anywhere. Prices read earlier stay until the feed's own time stamp is an hour old, then disappear. A price that is zero, negative, from more than ten minutes in the future or not a number is not used. With no rates the first screen and the panel look exactly as before
- **Shown:** under a priced balance "≈ N USDC @ P" (the owner's wording, read out in full to a screen reader as "About N USDC, at P USDC each"), under the balances "WORTH IN ALL", in the panel "Worth in all" and, in Full, the worth per token. Hidden balances hide every worth, the price of one token stays. The note says that test funds have no value, whose prices these are and of what time, and which held tokens are not counted. About lists the feed among the contracts the build relies on
- **Prices decide nothing.** No warning, limit, fee or review depends on them. They are display only, so a wrong price can mislead the eye but cannot move funds
- Seen at phone size in both schemes with a simulated passkey: 1,000 test XLM read as about 114.18 USDC at 0.1141 each, JTEST named as not counted, worth hidden with the balances, the panel's lines, and with the price reads made to fail no worth anywhere, no message and no error in the console
- Not type-checked. 378 tests
- Not done: worth in Send, Receive or Activity, a choice of what to count in, a chart or a change over time

### First-screen polish, third pass (2026-12-22)

- **A name for the wallet.** One to twelve letters and digits, nothing else. The rule is in the engine (`packages/core/src/names`: `checkWalletName`, `typeWalletName`, 6 tests): no spaces, no signs, no letters of other scripts, so a name cannot imitate another by look-alike characters. A field keeps only what a name can have, so it holds nothing or a valid name. Kept in this browser's storage per wallet address (`apps/mobile/src/walletName.ts`), read back through the same check. Set at creation (optional field under "New here", saved once the new wallet's address is known) or later in the wallet panel (Name / Rename this wallet, empty to remove). Shown above the address on the panel's bar, in the open side panel and on Receive
- **What the name is not.** It is not on the network, not sent to the fee sponsor, not answered to a site that asks the wallet, and not in the passkey's label on the device. It does not identify a wallet: the address does. Review screens and the site request screen do not show it
- **Send, Receive and Paste are on the first screen**, under the balances, as three equal tiles with a sign over a word. Send is the filled one when the wallet holds something, Receive when it is empty. This reverses part of slice 16, where the panel held every action: these three are what a wallet is for and should not be one press away
- **The panel after that:** whose wallet (name and address), the balances, then lines: Test funds, Security, About, View on the explorer. Below a line the wallet's name and the display settings. **Sign out is last**, below a line of its own. The panel has no buttons of its own left, so "Condensed" and "Full" now differ by the limit notes and the time line only
- **Icons move on press.** `useTurn` in `icons.tsx`: a short twist and back for most, one whole turn for Refresh, a turn about the upright axis for a coin. RN core `Animated`, no library. Nothing moves for a person who asked the device for less movement (`useReducedMotion`, now a file of its own, shared with the panel). A coin takes a press but is not a control: no keyboard focus, hidden from a screen reader
- Seen at phone size in both schemes with a simulated passkey: name at creation, rename, remove, reload, Receive, the panel's order, the three tiles, a coin mid-spin. The test browser draws few frames, so it showed that a movement starts and ends at rest, not how smooth it is **(unverified)**
- Not type-checked. 368 tests
- Not done: a name is not offered after a recovery or a sign-in on a new browser (it can be set in the panel), and the list of wallets on this browser is not shown anywhere

### First-screen polish, second pass (2026-12-22)

- **Coins in front of the balances.** Three drawings in `brand/tokens/`, the same text in `apps/mobile/src/tokenArt.ts`, shown by `TokenIcon`. Which coin a token gets is decided from the app's own token list (the native token, the listed USDC, else the plain coin), never from a name a contract reports about itself. On the first screen the coins share one column so that the amounts line up, 40 px for the first balance and 28 px for the rest. The wallet panel's list has them at 24 px. Seen at phone size in both schemes
- **The network marker is a button.** It looks as before. A press opens a card under the top line with the choice Testnet (in use) and Mainnet (coming later). Choosing Mainnet shows a note and changes nothing: there is one network in this build. The press area is 44 pt high, the top line keeps its height. It lives in `Screen`, so every screen has it
- **One waiting sign.** `Progress` takes `spinner={false}`. Used for the three lines that sit under a button which already turns: sign in, create wallet, and Check on the recovery screen
- Not type-checked. No engine change, 362 tests
- Not done: coins on the Send amount step, in Activity and on the Funds screen. The official artwork of the two assets is not used, see `10-brand.md`

### After slice 17: colours, fonts, number pad, activity (written 2026-12-22)

Asked for in one go after step 4 was built: the brand fonts, an own number pad, an activity list, a dark / light / system switch that is kept, and a scheme of five colours (the logo's red and blue, black, white, grey). This replaces choices 2A (dark Ink surface) and 3A (Cardinal only in the logo), and takes up 5C (own number pad) and the fonts of 4A.

- **Colours and schemes.** `theme.ts` holds a dark and a light set of values under the same names. In the browser each colour is a named style value and `pageHead.ts` writes both sets, so the scheme is one attribute on the page. `appearance.ts` turns the stored choice (`system`, `dark`, `light` in `prefs.ts`, default `system`) into dark or light and follows the device's setting while the choice is `system`. The browser's bar colour and its own controls follow. `brand.ts` gained the two light-ground logos. The choice sits in the wallet panel under "Display settings" (was "Panel settings"). Colour tables and contrast in `10-brand.md`
- **The accent, changed the same day.** The first version used the logo's blue for buttons and links. It read as a standard web blue, so four candidates were measured on every ground in both schemes and shown side by side, and Ultramarine was chosen: `#2B2FD9` on light and `#3F4CF5` on dark for the filled button. Links were then made a plainer blue, `#78A2FF` on dark and `#1A46CC` on light, because the Ultramarine tints read as violet in text. The logo keeps its blue. Checked in the test page in both schemes
- **First screen, same day.** Hiding the balances and refreshing are two icon buttons beside the title, an eye and a round arrow, each with a spoken label and a hover title. The activity card says its span as a small calendar sign, "7 days", that shows the reason when pressed, and has a link "Explore full activity" under the list. The "safer" list is three tiles, each with its own sign, a reason and an arrow, a filled tile with a tick when done, and a row of bars that counts them. The icons are the app's own line drawings in `icons.tsx`, shown as images in the colour of the scheme in use. No icon library
- **No outlines on cards and notices, same day.** A card is a ground without a line around it. A notice has a bar down its side in the colour of its meaning in place of the outline. Controls keep their outlines, and so does the wallet panel, whose closed bar is something to press
- **The panel's list, same day.** Under the four action buttons the panel had a row of text links that wrapped. It is now a list, one line each with a sign in front: Security, About, Sign out, View on the explorer, and below a line Display settings. The whole line is the button, 44 points high. The screen with the wallet's keys and spending limits is named **Security** in the app, because "Settings" said too little and stood right above "Display settings". Earlier sections of these documents and the code's file names still call it Settings
- **Fonts.** The two files named above were fetched once from the package registry's file mirror into an empty folder, compared with the recorded checksums (both equal, and equal from a second mirror), and copied with their licence texts to `apps/mobile/public/fonts/`. `FONT_FACES` names them. No package was installed
- **Number pad.** `NumberPad.tsx`: an amount field with a pad of twelve keys under it, 56 points high. The field asks the device for no keyboard of its own, so a phone shows none. A plugged-in keyboard and pasting still work. What a key does is one tested function of the engine (`pressAmountKey`): one separator, no more decimals than the token has, no needless zero in front, nothing too large to hold. Used for the amount in Send and for a spending limit
- **Activity.** Engine module `activity`: reads the token contracts' own event records (transfer, mint, burn) that name the wallet, newest first, in steps, and shows what it has while it reads. Only events of listed tokens count. Shown on the first screen with a link to each transaction. What was read is kept in the browser and checked again before it is shown, so a later visit reads only what is new
- **Why not Horizon.** Horizon lists payments per classic account and has no such list for a smart wallet's address. The network's data service (RPC `getEvents`) has the events, and keeps them for 120,960 ledgers, which is seven days. That is the "past 7 days"

Measured on the test network, 2026-12-22:

- One request covers at most 10,000 ledgers. A longer stretch is cut short without an error, and the place marker in the answer tells how far it came. The adapter checks that marker
- Asking by contract (the XLM contract and the test token) was slow, 5 to 10 seconds per 10,000 ledgers, and often ended in "request exceeded processing limit threshold". Asking by topic only (transfer from, transfer to, mint to, burn from this wallet) took 1 to 4 seconds for the same stretch and did not fail. The app asks by topic and the engine drops events of contracts that are not listed
- A full first read of seven days took about 45 seconds with two requests at a time. A later visit asked for 7 to 11 ledgers
- A page of events and its marker cannot be combined with a ledger range: the next page is asked for by marker alone

Checked in the test page, 375 points and wide, both schemes: dark, light and "as the device" (following a change of the device's setting), kept over a reload and a sign-out. Both fonts load from the app's own address. A payment typed on the pad (2.5 XLM) was confirmed and appeared in the list. A test token claim appeared as "Added". Hidden balances hide the list's amounts. A caution, a note and a stop are told apart in both schemes. No control under 44 points, no sideways scrolling, no error from the app in the console. 346 tests pass (330 before).

Not covered:

- Nothing is type-checked yet. The next run of the checks on GitHub is the first
- Whether the web export copies `public/` is **(unverified)**. If it does not, the device's typeface shows and nothing else changes
- No phone: whether a phone really keeps its keyboard away from the amount field, and how the pad feels, is **(unverified)**
- A wallet with more than 200 events in one stretch of ledgers has not been seen. The paging for it is written and unproven
- The first read of a week is slow on the public service. It is shown as progress, not hidden
- The list is money only. Approvals and rule changes are not in it
- Checks 114 to 129 in `apps/mobile/README.md`

### Seen on the way, not changed

- **The test network's fees rose steeply on 2026-12-22.** Creating a wallet was charged about 18.5 XLM, where it was about 0.08 the day before. A JTEST claim reserved about 3.3 XLM. Cause, read from the network's own settings: its stored contract data (about 7.1 GB) is above its target (7 GB), and above the target the rent fee grows by a large factor. With its limit of 0.5 XLM for one request the fee sponsor refuses these requests ("would cost more than the sponsor pays"). The limit is the `MAX_FEE_STROOPS` setting. Whether and when the fees fall again is not known
- The test token's contract stays alive for about seven days after its last use. After that the next call has to pay to bring it back, at the fees of that moment

- A pasted permission for 1 JTEST on a wallet that holds 0 JTEST gets the STOP titled "This is an unlimited permission". The stop is right (more than the wallet holds), the title is not
