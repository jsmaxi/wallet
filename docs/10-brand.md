# 10 — Brand identity (v1)

Drawn 2026-12-20 from the owner's reference sketch (wordmark above a red and a blue angular bird). Working identity for the hackathon; name and marks are **not** trademark-checked (see `08-open-topics.md`).

## What exists

- `brand/` — 11 SVG files (list below). Pure paths, no fonts or raster images inside, so they render the same everywhere
- Brand sheet (private design canvas, not in the repo): primary logo, stacked logo on dark, symbol at sizes + app icon, colour and type, one phone screen showing the brand in use
- No PNG exports yet (stores need a 1024 px PNG; export from the SVG when a build tool is allowed)

## The idea

- **Two birds, one direction.** A cardinal (red) and a jay (blue), same shape, both heading right → "Move freely"
- Each bird is **one five-point shape plus a circle**: crest tapering back to a point, beak as the forward tip, a 45° throat, a round eye. Nothing else
- The wordmark is drawn, not typed: J, Λ-shaped A (no crossbar), Y and X use the same diagonals as the birds, so symbol and name look like one family

## What changed from the reference, and why

Checked against the principles in *Logo Design Love* (David Airey): simple, relevant, distinct, memorable, works small, focused on one thing, built to last.

| Reference sketch | v1 | Principle |
|---|---|---|
| Each bird has body, leg/tail, dark eye mask and a dot → 4–5 pieces per bird | One solid shape + one eye | Keep it simple; works small |
| Three colours inside the symbol (red, blue, navy masks) | Two colours; navy only for the wordmark | Focus on one thing |
| Birds sit under the name, read as two separate "R / K" letters | Birds overlap in step, read as one mark with motion | Memorable; relevant to "move" |
| Detail vanishes below ~40 px | Tested at 64 / 40 / 24 / 16 px; eye is dropped below 32 px by design | Think small |
| Sharp corners everywhere | 3-unit corner radius on a 128-unit shape: still crisp, less aggressive | "More premium than rebellious" |
| Works only in colour | One-colour version is the same drawing (`jayx-symbol-mono.svg`) | Design in black first |

Honest limits:

- At favicon size the pair reads as a **double chevron** (like "fast-forward"); the bird read needs the eye, i.e. ≥ 32 px. Accepted trade-off: the small form is still unique in colour and shape, and the full bird appears wherever there is room
- Six constructions were tried (bold chevron, zigzag "perched" bird, solid head wedge, tapered crest variants). The tapered crest won: most elegant, least like a generic arrow or a fish
- Bird marks in red and blue are common in sports branding *(general knowledge)* — a reason to do the trademark check before spending on the identity

## Construction (so anyone can redraw it)

- Bird, on a 120 × 128 grid: points `(-20,0) → (100,80) → (52,128) → (8,128) → (52,84)`, corner radius 3; eye = circle at `(47,59)`, radius 6.2, cut out
- Second bird: same shape shifted right by 68
- Wordmark: cap height 100; stroke ≈ 22; letter gaps J–A 24, A–Y 2 (parallel diagonals), Y–X 8
- Horizontal logo: wordmark cap height = 62 % of symbol height; gap = 44 units (≈ ⅓ of symbol height)
- App icon: 1024 square, corner radius 228, Ink background, on-dark tints, symbol ≈ 72 % of the width

## Colour

| Name | Hex | Use | Contrast |
|---|---|---|---|
| Cardinal | `#D7263D` | Brand, primary action | 4.96 : 1 on white |
| Jay | `#1F64E5` | Brand, links, focus | 5.23 : 1 on white |
| Ink | `#0B1426` | Text, dark surfaces | 18.4 : 1 on white |
| Mist | `#F3F5F9` | Light surfaces | — |
| Cardinal on dark | `#F2495C` | Cardinal on Ink | 5.15 : 1 on Ink |
| Jay on dark | `#4C8DFF` | Jay on Ink | 5.74 : 1 on Ink |
| Slate (text 2) | `#4A566B` | Secondary text | 7.41 : 1 on white |

- Cardinal and Jay are tuned to the **same lightness** so neither bird dominates. Consequence: they cannot be told apart without colour (1.06 : 1 against each other) → **never use red vs blue alone to carry meaning in the UI** (e.g. sent vs received); add an icon, sign or label
- Plain Cardinal / Jay on Ink is only 3.5–3.7 : 1 → on dark surfaces always use the on-dark tints
- ~~Still to define: success / warning / danger colours~~ → defined 2026-12-21, see "Colours in the app"

### Colours in the app

Reworked 2026-12-22: **five colours carry the app: the logo's red, Ultramarine, black, white and grey.** Ultramarine is the app's own blue, deeper than Jay, chosen the same day from four measured candidates because Jay read as a standard web blue. Jay stays in the logo. Grey comes in steps. The app has a dark and a light scheme, chosen in the wallet panel (dark, light, or as the device is set) and kept in the browser. Kept in `apps/mobile/src/theme.ts`. Ratios computed with the WCAG formula.

| Name | Dark | Light | Use | Contrast, dark / light |
|---|---|---|---|---|
| ink | `#000000` | `#FFFFFF` | Page ground | — |
| card | `#141414` | `#F4F4F4` | Cards, the wallet panel | — |
| raised | `#1F1F1F` | `#EBEBEB` | Chosen option, pad keys, notice ground | against the card 1.12 / 1.08 |
| line | `#2E2E2E` | `#D4D4D4` | Dividers, outline of a pad key | decoration only |
| edge | `#757575` | `#767676` | Outline of fields, choices, quiet buttons, the wallet panel | on ink 4.6 / 4.5, on card 4.0 / 4.1 |
| text | `#FFFFFF` | `#000000` | Main text | on card 18.4 / 19.1 |
| soft | `#CFCFCF` | `#2B2B2B` | Body text | on card 11.8 / 12.9 |
| faint | `#A8A8A8` | `#555555` | Hints, labels | on card 7.7 / 6.8 |
| dim | `#8F8F8F` | `#6A6A6A` | Footer, field examples | on ink 6.5 / 5.4, on card 5.7 / 4.9 |
| action | `#3F4CF5` | `#2B2FD9` (Ultramarine) | The main button | white on it 5.9 / 8.4, against the card 3.1 / 7.6 |
| link | `#78A2FF` | `#1A46CC` | Text that can be pressed, chosen option, focus ring | on ink 8.4 / 7.5, on card 7.4 / 6.8, on raised 6.6 / 6.3 |
| button | `#2E2E2E` | `#E2E2E2` | A button that is not the main one | its text on it 13.6 / 16.2 |
| red | `#F2495C` (Cardinal on dark) | `#D7263D` (Cardinal) | Stop | on ink 5.9 / 5.0, on card 5.2 / 4.5 |

| Meaning | Ground | Bar down the side | Mark |
|---|---|---|---|
| done | raised | link colour | link colour |
| info (NOTE) | raised | a faint grey (`#5A5A5A` / `#A8A8A8`) | soft text |
| caution | raised | text colour: white on dark, black on light | text colour |
| stop | raised | red | red |

- The dark scheme's button is a step lighter than Ultramarine itself (`#3F4CF5`), because `#2B2FD9` stands only 2.2 : 1 off a dark card. Links on dark use a tint, as Ultramarine itself would be too dark to read there
- Before the change the accent was Jay: white on the button 5.2, links 5.1 on dark and 4.6 on light at worst. Every pair is now higher
- **Blue is what can be pressed or is done. Red is stop and nothing else.** Before 2026-12-22 the app had a green, an amber and a red of its own and Cardinal appeared in the logo only (decided 2026-12-21). The five-colour rule replaces that
- With no amber, a caution and a note differ by their word and sign (CAUTION ⚠, NOTE ℹ) and by the strength of the bar down their side. Every meaning is said by a word and a sign, never by colour alone
- **Cards and notices have no outline** (2026-12-22). A card is told from the page by its ground alone. A notice carries a bar 4 points wide down its side in the colour of its meaning: red vs its ground 4.6 / 4.2, caution 16.5 / 17.6, note 2.4 / 2.0 (the faint one on purpose). Fields, choices, quiet buttons, pad keys and the wallet panel keep their outline, because each is something to press or type into
- **Links are a plainer blue than the button** (2026-12-22): the first Ultramarine tints read as violet in running text. The filled button keeps Ultramarine
- No red words on a notice's ground in the light scheme: red there is 4.2 : 1. Red words stand on the page or on a card (5.0 and 4.5)
- The logo has a drawing for each ground. The app shows the on-dark one in the dark scheme and the plain one in the light scheme
- The page icon has no tile since 2026-12-22: it is the small symbol on no ground (`brand/jayx-favicon-clear.svg`), carrying both pairs of colours and choosing by the browser's own dark or light setting. `jayx-favicon.svg`, the cardinal on an Ink tile, stays in the folder. Ink `#0B1426` and Mist `#F3F5F9` remain brand colours for the logo, the icons and print. They are not grounds in the app any more
- How it switches: in the browser every colour is a named style value (`--jx-…`) and the scheme is an attribute on the page, so a change needs no screen to be drawn again. A native build would get the dark values
- **One green, for one dot** (2026-12-23, asked for by the owner): the network that is in use has a green dot in the network chooser, `#3DD68C` on dark and `#1A8F4C` on light (9.8 and 3.8 to 1 against the card). The network to come has a grey one. Neither has an outline, and the words beside each dot say the same ("In use", "Coming later"). Green appears nowhere else: blue stays the colour of what is done
- **Wallet pictures have colours of their own** (2026-12-23): a wallet's picture is a tile with a mirrored 5 by 5 pattern in two hues that follow from its address, the pattern's hue at least a third of the way round from the ground's. The colours are the same in both schemes, because the picture is what a person recognises. Two shapes of the one picture: a small flat disc in front of the address on the first screen (asked for by the owner the same day), and a rounded square tile on the wallet bar and where it is chosen. The disc has no edge under it, no rim and no sign, so it does not read as one of the token coins, which stand lower on the page in a list of their own

### Depth (added 2026-12-23, asked for by the owner as a try)

- Buttons and icons take the look of the token coins: a face lighter at the top, an edge showing under it, a thin highlight along the top, a soft shadow
- **Buttons** are drawn with the page's own style language (two gradients and a shadow), no image. Three looks in `theme.ts` (`raised`): the main action in Ultramarine, a plain grey, and a quiet outline that stands up a little. Held down, a button sinks by 3 of its 4 points. Colours `actionTop / actionLow / actionEdge` and `buttonTop / buttonLow / buttonEdge`, per scheme
- **Icons on main buttons** sit on a small coin (`CoinIcon` in `icons.tsx`, colours in `theme.ts` `coins`): grey, or white with a blue sign. Same parts as the token coins. Used on Send, Receive, Paste, the two round buttons beside "Balances" and the "safer" lines, and nowhere else
- **A coin in colour means an asset, always.** A first try put blue coins on every panel line and every small sign. It was heavy, and a blue Receive coin beside a blue USDC coin blurred what a coin says. Panel lines, small signs and the DeFi Hub tiles are plain line icons
- No new colour: every shade is a step of Ultramarine, black, white or grey
- The wallet's picture stands up the same way: an edge under its face, a shade under each cell of the pattern, a light from above
- White words on the main button: 4.7 to 1 at the lightest part of its face and 7 to 1 at the darkest in the dark scheme, 6.3 and 9.7 in the light one (the gloss fades out above the line of text)
- A native build has no such style language here and keeps flat faces. The coins are images and show everywhere

## Type

- **Space Grotesk** (500, 700) — display, headings, large amounts
- **Inter** (400, 500, 600) — text, labels, numbers; tabular figures for amounts
- Both are open-licensed (SIL OFL 1.1; licence texts read 2026-12-21 in the font packages named in `15-shell-plan.md`, "Fonts")
- In the app the two families are named first in the type stacks and the device's own face follows. **The font files are in the repository since 2026-12-22** (`apps/mobile/public/fonts/`, each next to its licence text) and are served by the app itself. Nothing is loaded from a font service
- The wordmark does not depend on either font

## Files in `brand/`

| File | Use |
|---|---|
| `jayx-logo-horizontal.svg` / `-on-dark.svg` | Default logo |
| `jayx-logo-stacked.svg` / `-on-dark.svg` | Splash, square spaces |
| `jayx-symbol.svg` / `-on-dark.svg` | Symbol alone, ≥ 32 px high |
| `jayx-symbol-small.svg` | Symbol without eyes, for 16–31 px |
| `jayx-symbol-mono.svg` | One colour; takes the text colour (`currentColor`) |
| `jayx-wordmark.svg` | Name alone; takes the text colour |
| `jayx-app-icon.svg` | App icon (two birds on Ink) |
| `jayx-favicon.svg` | Favicon / tiny icon (one cardinal on Ink) |
| `jayx-favicon-clear.svg` | The page icon the app uses: the small symbol on no ground, with colours for a dark and for a light tab |
| `tokens/xlm.svg`, `tokens/usdc.svg`, `tokens/eurc.svg`, `tokens/token.svg` | The coins in front of a balance (added 2026-12-22, the EURC coin 2026-12-23). Flat drawings shaded to look like coins: a soft shadow, an edge under the face, a rim line, the sign pressed in, a gloss on top. 64 by 64, shown at 24 to 40 px. `token.svg` is the plain coin for any token without a drawing of its own. The app carries the same text in `apps/mobile/src/tokenArt.ts`; change a drawing here and copy it there |
| `preview.html` | Working sheet from drawing v1 at several sizes, on light and dark, plus lockups, wordmark, icons and mono. Self-contained; opens in any browser; not used by the app |

## Usage rules

- Clear space: ¼ of the symbol height on every side
- Minimum: symbol with eyes 32 px high; small symbol 16 px; horizontal logo 24 px high
- Order is fixed: cardinal left, jay right, both pointing right. No mirroring, rotating, outlines, shadows or gradients
- On photos or busy backgrounds use the one-colour version
- Third-party marks (Stellar, protocols in Discover): names and links only, no logos that could imply endorsement
- One exception since 2026-12-22, asked for by the owner: a coin in front of a balance says which asset the amount is in. The coins for XLM, USDC and EURC are this project's own drawings, made after those assets' signs so that they are recognised. They are not the official artwork, they always stand beside the asset's symbol, and they are used nowhere else: not in the logo, not on a first page, not in anything that presents the project. Official artwork would come with its owner's rules of use, to be read first **(not read)**

## Next

- **Decided 2026-12-20: the owner keeps the v1 logo as it is.** Six alternative symbols were drawn the same day and set aside; their boards remain on the design canvas (row "Symbol options, round 2"), nothing from them is in the repo
- Trademark / name check before mainnet (`08-open-topics.md`)
- PNG and store assets, splash screen, motion (the two birds sliding in is a natural loading animation)
- Semantic colours, spacing scale and components → design system for `packages/ui`
- Symbol in the centre of the Receive QR code: decided 2026-12-20 to do it in the brand step, not before. Needs a higher error-correction level and a fresh scan test (`12-core-plan.md`, slice 6)
