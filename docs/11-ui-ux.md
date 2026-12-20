# 11 — Mobile UI/UX checklist

Written 2026-12-20 in answer to the owner's question. Platform facts here are *(general knowledge)* — not re-checked against a source that day.

Tags: **H** in the hackathon web demo · **N** with the first native build · **L** later.

## Edge-to-edge — yes

- Meaning: the app draws behind the status bar and the bottom gesture / navigation bar; text and controls stay inside the **safe-area insets**
- It is not really a choice any more: iOS has always worked this way; Android enforces it for apps targeting Android 15 and removed the opt-out with Android 16; current Expo / React Native versions switch it on by default
- Rules
  - Backgrounds, sheets, scrims and scrolling lists run to the edges; text, buttons and the last list row stay inside the insets
  - Insets are read in **one place** (a `Screen` wrapper and the `WalletSheet`) — never per-screen magic numbers
  - Status-bar icons follow the surface behind them (light icons on the Ink header, dark on Mist)
  - Bottom system bar stays transparent — no coloured strip
  - The keyboard is just another inset: the primary button rides above it. Amount entry uses our own keypad, so the system keyboard never covers the review
  - Phones locked to portrait; tablets, foldables and landscape come later
- **What it means for the dockable wallet sheet**
  - Bottom dock: pad by the bottom inset; keep the drag handle out of the home-indicator swipe zone
  - Left / right dock: Android's back gesture owns both screen edges → an edge-swipe to open the sheet will fight the system. Open it with a visible handle or button, and exclude only a small zone from system gestures (the system caps how much may be excluded) → **bottom stays the default on phones; side docks are mainly for tablets and desktop**
  - Top dock: clashes with the notification shade / Control Centre pull-down → open by button, not by edge swipe
  - Android predictive back closes one layer at a time: signing review → sheet → app
- **Web demo (H):** `viewport-fit=cover` + `env(safe-area-inset-*)`; size with `dvh`, not `vh` (mobile browser bars move); `theme-color` matches the header. In a browser tab the browser keeps its own bars — only an installed PWA is truly edge-to-edge

## What good mobile wallets and apps get right

### Money handling — H

- **Amount entry:** own numeric keypad, large figure, asset ⇄ fiat toggle, Max, locale decimal separator, never more decimals than the asset has (7 for Stellar assets)
- **Addresses:** middle truncation (`GABC…WXYZ`); full address on tap, in groups of four; copy with confirmation; an explicit Paste button instead of silently reading the clipboard
- **Recipient safety:** contact name above the raw address; "first time you pay this address" note; look-alike (address-poisoning) warning against contacts and recent recipients
- **Confirming:** review → one deliberate action (hold or slide to confirm above a threshold) → passkey prompt. Not three stacked confirmations
- **After sending:** status line (submitted → confirmed, seconds on Stellar), explorer link, "save as contact"
- **Errors:** what happened and what to do next, in plain words; codes one tap down
- Tabular figures, one rounding rule, fiat as the secondary line

### Trust and safety surfaces

- **H** Signing is full height and cannot be dismissed by a stray swipe or a tap outside; the origin of the request is always visible
- **H** Risk shown by icon + label + colour — never colour alone (our red and blue have the same lightness, and red is the brand colour)
- **H** Permanent testnet marker; hide-balance mode
- **N** Blur the app in the app switcher · block screenshots only on secret screens (recovery code / phrase) · auto-lock after time in the background with biometric re-entry · clear the clipboard after a secret was copied

### Feel

- **H** Skeletons instead of spinners; last-known balances shown at once with "updated … ago"; pending rows appear immediately
- **H** Empty states that offer the next step ("Get test funds", "Add a contact")
- **H** Motion: shared spring presets, ≤ 300 ms, honours Reduce Motion
- **H** One-handed reach: primary actions in the bottom third, nothing essential in the top corners; pull to refresh
- **N** Haptics on confirm and for success / warning / error — sparing, never decorative

### Onboarding — H

- One action to a working wallet; the passkey is explained in one sentence at the moment the prompt appears
- Security checklist **after** first value (second passkey, recovery code, limit), not before
- First level speaks bank language ("send", "fee: free"); chain terms one tap down

### Accessibility — H for the basics

- Text contrast ≥ 4.5 : 1; touch targets ≥ 44 pt / 48 dp; screen-reader labels on every icon button
- Font scaling up to about 200 % without clipping — amounts shrink to fit instead of truncating
- Never colour alone; Reduce Motion; layout ready for right-to-left; strings in one place (English first)

### Navigation

- Our model: one canvas + the wallet sheet instead of a five-tab bar. At most four quick actions; everything else behind one entry
- Sheets for short tasks, full screens for send and sign; system back always works
- Avoid: hamburger menus, gestures as the only way to reach something, modal on top of modal

### System integration

- **H** Dark Ink header over a light sheet is enough for the demo · **N** full light and dark themes following the system
- **N** Deep links: `web+stellar:` (SEP-7) and app links for our domain; share sheet on Receive
- **N** Offline and poor-network states; resume where the user left off; balances on screen within about two seconds from cache
- **L** Incoming-payment notifications · home-screen widget (balance hidden by default) · quick actions on the app icon · live status for a pending transaction · tablets, foldables, wearables

## Top picks for the hackathon demo

1. Inset-correct layout (`dvh` + safe areas) so the web build already behaves edge-to-edge
2. Keypad → review → hold to confirm → status line: the whole send in one smooth run
3. Signing sheet that cannot be dismissed by accident, with risk by icon + label
4. Skeletons, empty states, testnet marker, hide balance
5. Contrast, 44 px targets, Reduce Motion

## Deliberately not doing

- Onboarding carousels and forced tutorials · confetti and gamification · hidden gestures as the only path · fake native status bars in the web demo
