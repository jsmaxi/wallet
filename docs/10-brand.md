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
- Still to define: success / warning / danger colours. Danger must not be Cardinal (brand red ≠ error red) — pick when the UI is designed

## Type

- **Space Grotesk** (500, 700) — display, headings, large amounts
- **Inter** (400, 500, 600) — text, labels, numbers; tabular figures for amounts
- Both are open-licensed (SIL OFL) *(general knowledge — confirm the licence file when the fonts are added to the app)*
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
| `preview.html` | Working sheet from drawing v1 at several sizes, on light and dark, plus lockups, wordmark, icons and mono. Self-contained; opens in any browser; not used by the app |

## Usage rules

- Clear space: ¼ of the symbol height on every side
- Minimum: symbol with eyes 32 px high; small symbol 16 px; horizontal logo 24 px high
- Order is fixed: cardinal left, jay right, both pointing right. No mirroring, rotating, outlines, shadows or gradients
- On photos or busy backgrounds use the one-colour version
- Third-party marks (Stellar, protocols in Discover): names and links only, no logos that could imply endorsement

## Next

- **Decided 2026-12-20: the owner keeps the v1 logo as it is.** Six alternative symbols were drawn the same day and set aside; their boards remain on the design canvas (row "Symbol options, round 2"), nothing from them is in the repo
- Trademark / name check before mainnet (`08-open-topics.md`)
- PNG and store assets, splash screen, motion (the two birds sliding in is a natural loading animation)
- Semantic colours, spacing scale and components → design system for `packages/ui`
- Symbol in the centre of the Receive QR code: decided 2026-12-20 to do it in the brand step, not before. Needs a higher error-correction level and a fresh scan test (`12-core-plan.md`, slice 6)
