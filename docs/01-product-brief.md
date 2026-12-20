# 01 — Product brief

Distilled from `prompts/001-initial.txt` (2026-12-20). This is the owner's intent, not a decision log — decisions live in `06-architecture.md` and `07-roadmap.md`.

## Identity

- Working name: **JAYX Wallet** (not final; name/trademark/domain availability not yet checked)
- Category: modern neobank-style, mobile-first wallet on the Stellar network
- Slogan candidate: **Move Freely. Stay Sovereign.**
- Symbols: cardinal (red) and jay (blue) birds
- Type: Space Grotesk, Inter (suggested split: Space Grotesk for display, Inter for text)
- Tone: simple, clean, modern, professional, international — "more premium than rebellious"

## Principles

- Non-custodial, free to use
- Mobile-first, usable on other platforms too
- Adheres to official Stellar standards (SEPs/CAPs)
- Testnet first, then mainnet
- Prioritise features that give a clear edge in the ecosystem; not every idea must ship

## Feature wishlist (as given)

- **Core:** send, view, receive
- **Auth/keys:** passkeys / biometrics; possibly also classic seed phrase; import/export account
- **Recovery:** social recovery, MPC, SEP-30
- **Networks:** testnet and mainnet
- **Transaction safety:** decode and simulate transactions before signing
- **Explorer links:** addresses and transactions link to Stellar Expert
- **Assets:** trustlines, claimable balances, approvals and revocations
- **Fees:** handle stroops / fees / resource costs clearly
- **Multi-signer:** integrate (reuse project "Stratum" or own solution)
- **Prices:** live prices, possibly from Reflector's free feed
- **Discover:** showcase of common Stellar protocols (Blend, Aquarius, XOXNO, Soroswap, Zenex — not necessarily audited) + user-saved local favourites (name, URL)
- **Post-quantum:** PQ-ready; research ML-DSA
- **QR** now, **NFC** later
- **NFTs** displayed in wallet
- **Spend limits**
- **Smart contracts:** may use OpenZeppelin Stellar contracts
- **Multi-wallet:** one or more wallets, switch, rename
- **Buy / sell (on/off-ramp):** "coming soon"
- **Activity:** recent activity, events
- **Privacy:** hide / show balance
- **Contacts:** local address book
- **Settings:** convenient for the user
- **Legal:** privacy, ToS, disclaimers
- **About:** current protocol version and wallet version

## Design ideas (as given)

- Wallet widget behaves like a soft keyboard: slides in with a soft animation
- Setting for where it appears from (bottom / top / right / left) and density (condensed / full)
- Wallet shows tokens plus integrated **swap** (Soroswap), **bridge** (Rozo AI), **perps** (Zenex), **stocks** (coming soon)

## Standards called out

- CAP-33, SEP-1, SEP-7, SEP-29, SEP-42, SEP-43, SEP-53 (details in `02-stellar-standards.md`)

## Muxed address note (as given)

- Parse, validate and display M-addresses; accept them in the send field and QR scans
- Show the underlying G-address plus the ID
- Not every exchange/wallet supports M-addresses → keep memo-based fallbacks
- Do not combine a memo with a muxed destination

## Open question raised by the owner

- Contract (smart) accounts need fees sponsored via a backend/relayer and a recovery signer or policy rules. Can the design support sponsorship, and is it sustainable for a free wallet? → answered in `03-accounts-passkeys-sponsorship.md`

## Reference material listed

- Stellar org discussions (CAP and SEP categories)
- Existing wallets: Stellar Wallets Kit, Freighter, xBull v1/v2, Albedo, LOBSTR, Ledger/Trezor, WalletConnect, MetaMask, GhostSig, Hana, Scopuly, Rabet, Blux, nido, Manatee
- Smart accounts: OpenZeppelin `stellar-contracts/packages/accounts`, `stellar/smart-account-kit`, `stellar/passkey-kit`, `stellar/stellar-demo-wallet`, Meridian Pay article, Cheesecake Labs article
- Concepts to understand: passkeys, smart accounts, WebAuthn, PRF, passkeys on ML-DSA
- Tooling (not installed — see working rules): Raven MCP, Stellar Docs MCP, `stellar/stellar-dev-skill`, `developers.stellar.org/llms.txt`
