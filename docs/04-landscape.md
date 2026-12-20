# 04 — Landscape: Stellar wallets and other-ecosystem trends

Researched 2026-12-20. Items marked **(unverified)** rest on a single or secondary source.

## Part A — Existing Stellar wallets

### Headline facts

- **Freighter is now Varial** — a rename by SDF (announced 2026-10-29 at Meridian 2026), not a spin-out. Code still in `stellar/freighter` and `stellar/freighter-mobile` (Apache-2.0); SDK `@stellar/freighter-api` → `@stellar/varial-sdk` ([announcement](https://stellar.org/blog/foundation-news/freighter-is-now-varial))
- Varial is repositioned as a consumer "everyday wallet": Discover directory, swap, price charts, collectibles, Blockaid screening, no wallet fee. Announced as coming: Earn (Blend), EVM→Stellar USDC deposit addresses, previews of signer/trustline/allowance changes
- **MetaMask added Stellar as a native network** the same day (not a Snap); needs 1 XLM to activate + 0.5 XLM per trustline, trustlines are manual
- **WalletConnect** expanded Stellar support and launched WalletConnect Pay on Stellar (LOBSTR first)
- **Hardware caught up on Soroban in 2026**: Trezor signs Soroban transactions and auth entries; Ledger Stellar app v6.1.0 shows every Soroban authorization
- **Passkey / smart-account wallets are numerous but immature**: Manatee, nido, GhostSig, xBull V2, Meridian Pay are all web or popup products. **No native-mobile, mainnet, audited, consumer smart-account wallet was found**

### Wallet by wallet

| Wallet | Platforms | Key model | Soroban / smart account | Standout | Gaps |
|---|---|---|---|---|---|
| Varial (ex-Freighter, SDF) | Extension, iOS, Android (React Native) | Seed | Full signing, G-accounts only | SDF-backed, Discover, Blockaid, free, ships every ~2 weeks | No passkey or smart account; allowance previews not shipped; no SEP-7 on mobile |
| LOBSTR + Vault | iOS, Android, web, extension | Seed; Vault n-of-m multisig; NFC Signer Card | Token display; no `signAuthEntry` | Largest user base; WalletConnect Pay; BTC and XRP | Partial Soroban parsing; lockout/support complaints (anecdotal) |
| xBull v1 / V2 (Creit Tech) | Extension, web, mobile / web popup | Seed / passkey-encrypted classic keys | v1 no auth entries; V2 via SEP-43 popup | Pro features | v1 stale; V2 poorly documented **(unverified details)** |
| Albedo | Web popup | Web keystore | No auth entries | Zero install | Minimal |
| Hana | Extension, iOS, Android | Seed, multi-chain | Auth entries + messages | In-app dapp browser | Small user base |
| Scopuly | Mobile, desktop, web, extension | Seed; mobile signer | Via WalletConnect | Multisig management, mass payouts | Low visibility |
| Rabet | Extension | Seed | Transactions only | Open source (GPL-3.0) | Low activity |
| MetaMask | Extension, mobile | Existing seed | SEP-41 tokens | Distribution | Reserve and trustline friction |
| THORWallet | Mobile, web, desktop | Seed or multi-device vault | Blend lending | Card + Swiss IBAN | Not Stellar-native |
| Beans / Decaf / Vesseo | Mobile | Device keys | None surfaced | Cash and bank ramps, earn | Regional; no dapp connectivity |
| Manatee (Lightsail) | Web | Passkeys + 24-word recovery code | Smart account, mainnet beta | Optional ML-DSA signing; relay pays fees; exchange sends with memo | Unaudited; weeks old; popup only |
| nido | Web | Passkey per subdomain | Smart account (OZ), policies, guardian + ZK recovery | Session keys, spend limits | Testnet only, unaudited |
| GhostSig | Web popup | Key derived from passkey PRF each signature | Classic account | No backend; SLIP-39 backups; default kit module | No on-chain policy; unaudited |
| Ledger / Trezor | Hardware | Device | Auth-entry signing on both | On-device review | Arbitrary contract calls not fully readable |

- Blux is a connect kit (email/social/passkey login), not a wallet
- Meridian Pay is an SDF + Cheesecake Labs event showcase (passkey smart wallet, sponsored fees, two-server recovery), not a general product

### Stellar Wallets Kit (Creit Tech, MIT) — the de facto dapp connector

- Module interface a wallet implements: metadata (`productId`, `productName`, `productUrl`, `productIcon`) + `isAvailable()`, `getAddress()`, `signTransaction()`, `signAuthEntry()`, `signMessage()`, `getNetwork()`; optional `isPlatformWrapper()`, `signAndSubmitTransaction`, `disconnect`
- 22 modules today; a wallet gets in by opening a PR or publishing its own module package
- Mirrors SEP-43 (Draft). **SEP-43 has no contract-account support yet** (PRs open) → smart-account dapp connectivity is unsolved ecosystem-wide
- Being in the kit does not mean appearing in a dapp: Blend, Soroswap and Aquarius each choose their own module list; none lists a passkey or smart-account wallet
- `isPlatformWrapper()` lets a wallet's in-app browser auto-select itself

### How dapps connect on mobile today

- WalletConnect v2 is the main cross-app route (`stellar_signXDR`, `stellar_signAndSubmitXDR`, `stellar_signMessage`, `stellar_signAuthEntry`; spec forbids returning muxed accounts)
- In-app browser with an injected provider (Varial Discover, Hana, HOT, Scopuly, …)
- Popup web wallets (Albedo, xBull V2, GhostSig, Manatee, nido)
- SEP-7 deep links are effectively legacy — no major dapp relies on them

### Table stakes (every serious Stellar wallet has these)

- Self-custody with 12/24-word phrase (SEP-5 path), secret-key import, multiple accounts
- Send/receive XLM and classic assets with memo; trustline add/remove; reserve handling
- Swap via DEX or aggregator; token list with prices; activity history
- Soroban: SEP-41 token display, `signTransaction`, increasingly `signAuthEntry` and `signMessage`
- Wallets Kit module + WalletConnect on mobile
- Biometric/PIN unlock; on-ramp partner; scam-asset flags

### Gaps a new wallet could own

1. **Readable simulation and decoding of Soroban calls before signing** — Varial's richer previews are roadmap, LOBSTR is partial, hardware decodes token ops only
2. **Allowance and trustline management with revocation** — no wallet has it. A hackathon tool (Lapse) reports ~8.4k open allowances and ~2M USDC within spender reach **(self-reported)**
3. **Native-mobile passkey smart account with real recovery, mainnet, audited** — nobody has shipped it
4. **Spend limits, session keys, policies with consumer UX** — primitives exist (OZ accounts, Smart Account Kit); no shipping consumer UI
5. **Smart-account dapp connectivity** — wallet + kit module + spec contribution
6. **Fee and reserve abstraction** — activation and trustline reserves trip users up
7. **Multisig UX beyond LOBSTR Vault**, including Soroban
8. **Muxed address and memo-required handling**, exchange-safe sends from smart accounts
9. **Claimable-balance spam and scam handling** — quarantine, bulk-ignore, dapp origin checks
10. **Neobank bundle on Stellar** (card, IBAN, earn, ramps) — nobody Stellar-native has it; partner-heavy
11. **Post-quantum signers** — only Manatee so far

### Where it is crowded

- General seed-phrase wallet with swap + discover + earn: Varial (free, SDF-funded), LOBSTR's installed base, MetaMask's distribution → **parity is a poor wedge**
- Dapp connector kits → integrate, don't compete
- Emerging-market cash in/out (Decaf, Beans, Vesseo)
- Passkey popup wallets — four or more appeared in 2026; what is left is native mobile, audit, recovery and policy UX
- Varial's roadmap targets gaps 1 and 2; expect SDF to close part of that in 2027 → speed and depth matter

## Part B — What other ecosystems are doing (2025–2026)

### Cautionary facts from 2026

- Coinbase renamed "Base app" back to Coinbase Wallet (Sept 2026) and dropped the social feed — the social experiment "didn't quite work" ([The Block](https://www.theblock.co/post/414115/coinbase-rebrands-base-app-back-to-coinbase-wallet-after-just-over-a-year-as-social-experiment-falls-short))
- Gnosis Pay's consumer card ended 2026-12-20; Ready (ex-Argent) lost its card when its issuer wound down → card programmes are partner-fragile
- Family (widely praised design) is being wound down by Aave; Daimo app sunset Jan 2026 → design alone is not a moat, and users need an exit path that does not depend on our servers
- Consolidation: Stripe bought Privy, Fireblocks bought Dynamic, eToro agreed to buy Zengo

### Accounts and auth

- Passkey smart accounts are mainstream: Coinbase Smart Wallet (passkey as on-chain owner, sub-accounts, spend permissions), Safe passkey module, Tempo (protocol-native P256/WebAuthn), Sui
- EIP-7702 is the upgrade path for existing EVM accounts; also a phishing vector (malicious delegations)
- Email/social sign-in is table stakes (Phantom, MetaMask) — usually with a server-held key share
- MPC consumer wallets are no longer a differentiator (OKX suspended its keyless extension; Zengo acquired)
- WebAuthn PRF works on Apple Passwords and Google Password Manager, inconsistent on third-party managers; recommended pattern: PRF → HKDF → wrap a random master key ([Corbado](https://www.corbado.com/blog/passkeys-prf-webauthn))
- Passkey critiques to design around: synced passkeys are effectively a hot wallet, no trusted display ([Dankrad Feist](https://dankradfeist.de/blockchain/2026/05/31/passkeys-hardware-wallets.html)); RP-ID domain binding is permanent; weak cross-ecosystem portability
- Scoped permissions are spreading: ERC-7715 in MetaMask, Coinbase spend permissions, Tempo access keys, per-session caps for agents

### Recovery

- Consumer default: platform passkey sync, or social login + PIN split
- Guardian / ZK-email recovery exists as modules with threshold + timelock; no mass-market adoption found
- Inheritance is niche (Zengo, Bitkey, Ledger Recover)

### Transaction safety

- Pre-sign simulation with human-readable preview is baseline (Phantom bought Blowfish; Rabby)
- Clear signing has a neutral registry: ERC-7730 now stewarded by the Ethereum Foundation ([announcement](https://blog.ethereum.org/2026/05/12/clear-signing-announcement))
- Address poisoning is the growing loss vector for plain sends — 270M attempts counted in a CMU study ([CyLab](https://cylab.cmu.edu/news/2026/01/07-blockchain-address-poisoning.html)); Trust Wallet now checks at paste time
- Approval management in-wallet (Rabby, MetaMask Portfolio); fake "revoke" sites are themselves a scam vector
- Spam tokens auto-hidden (Coinbase Wallet)

### Neobank direction

- Fees sponsored or paid in the stablecoin the user holds (OKX Gas Station, Tempo)
- Stablecoin "cash" balance with opt-in yield: Phantom Cash, MetaMask Money Account
- Fiat rails via licensed partner, KYC deferred until fiat features are used (Phantom Cash, Morse/Bridge, Deblock)
- Wallets as trading super-apps: perps, prediction markets, tokenised stocks (Phantom, Coinbase) — licence/geo-heavy
- Handles/usernames, P&L, activity feed that reads like a statement, hide-balance/private modes

### Connectivity

- WalletConnect/Reown "Certified" programme: Link Mode (deep link, no QR), One-Click Auth, `wallet_pay`
- Mini-app platforms proved volatile (Base, Farcaster)
- PWA vs native: iOS PWAs remain constrained (storage eviction, weaker push); passkey UX is best through native APIs, not WebViews

### Post-quantum reality check

- Ethereum Foundation targets a quantum-resistant L1 by Dec 2029; Algorand has native Falcon accounts; Sui announced ML-DSA accounts; Solana has an opt-in Winternitz vault and Phantom published a migration plan; Bitcoin BIP-360 is Draft
- Passkeys are **not** post-quantum (P-256). ML-DSA has a COSE encoding (RFC 9964) and 1Password can create ML-DSA passkeys, but no Apple/Google platform support found
- Honest meaning of "PQ-ready": the account can add/rotate signer types without changing address, transport/backups use PQ or hybrid key exchange, and there is a published migration plan. It does **not** mean funds are quantum-safe today
- "Quantum-safe migration" scams already circulate — never ask users to move funds for PQ reasons

### Regulation headlines (not legal advice)

- EU MiCA transitional period ended 2026-07-01; pure non-custodial software is generally out of scope, but fee-earning in-app swaps are widely described as a likely CASP trigger **(unverified against regulator text)** → route through licensed partners, take legal advice before charging swap fees
- EU AMLR applies 2027-07-01 (CASPs verify transfers > €1,000 to/from self-hosted wallets)
- US: SEC staff statement (2026-04-13) on self-custodial wallet interfaces not needing broker-dealer registration under conditions; CLARITY Act stalled in the Senate
- App stores: Google Play puts non-custodial wallets out of scope of its licensing policy; Apple requires organisation-enrolled developers for wallets (guideline 3.1.5)

### Twelve trends worth adopting (ranked)

1. Seedless passkey onboarding with synced recovery
2. Sponsored fees, or fees paid in the asset the user holds
3. Pre-sign simulation with a plain-language confirmation
4. Recipient safety: poisoning detection at paste, first-time-recipient warning, contacts/handles
5. Stablecoin-first "cash" balance, opt-in labelled yield
6. Fiat rails through a licensed partner, KYC deferred
7. Layered recovery: second passkey/device, guardian or email path, timelock
8. Scoped permissions: spend limits, session keys, per-app sub-accounts
9. Card via a swappable B2B issuer (later, if ever)
10. Deposit from anywhere / one balance (bridges and intents hidden)
11. Crypto-agility plus a published PQ migration plan
12. Statement-style activity feed, P&L, notifications, hide-balance

### High cost / low value for a small team

- Social feeds, own mini-app platform, own stablecoin
- Perps or prediction markets in v1 (licences, geo-blocking)
- Direct card programme on a single issuer
- Protocol-level private transfers
- Direct stablecoin NFC tap-to-pay (acceptance is thin)
- Shipping PQ signatures or "quantum-proof" claims now
- In-house MPC; ten-plus chains at launch; paid loss-guarantee product

### Onboarding in under 30 seconds (synthesis)

- One primary action → native passkey sheet → account exists
- Ask for nothing else up front; defer username, backup, notifications, KYC
- Create the account lazily and sponsor it; no funding step before first receive
- Land on a fiat-denominated balance with "Add money" and "Receive"
- Add security progressively: after first deposit prompt for a second passkey/device and a recovery contact; show a security checklist
- Guard-rails: native passkey APIs, user verification required, permanent RP-ID domain, PRF only to wrap a random key (with fallback), tell the user where the passkey lives, always offer a server-independent exit

### What reads as "premium neobank"

- Money first, chain last: one fiat total; tokens/networks/addresses one level down
- People, not hashes: contacts, handles, avatars
- Banking verbs: Add money, Send, Request, Cash out — avoid "sign", "gas", "approve"
- All-in fee shown in fiat before confirm; say "free" when sponsored
- Calm, tiered safety language: info / caution / block, one clear reason each
- Curation by default: spam hidden, verified assets first
- Visible trust scaffolding: security centre, status page
- Craft and restraint: fast, motion, haptics, recognisable identity
