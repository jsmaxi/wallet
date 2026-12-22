# 08 — Open topics not yet covered by the plan

Written 2026-12-20 as a gap review of docs 01–07. Each item says **when** it must be settled: `before code` · `before testnet build` · `before mainnet` · `later`. Items tagged *(general knowledge)* were not re-checked against a source that day.

## Status after the owner's answers (2026-12-20)

The project is **hackathon-first, testnet-only** (`09-hackathon-plan.md`). That turns most of this list into "later, if the project continues". Each item below now carries one of:

- **DECIDED** — answered by the owner
- **HACKATHON** — handled now, in the lightweight way described
- **DEFERRED** — not needed for a testnet prototype; returns before any mainnet or store release

| Topic | Status | How it is handled now |
|---|---|---|
| Target user and market | DECIDED | Stellar DeFi users, mostly USA, worldwide, English first |
| Disclaimers | DECIDED | "Not audited, use at your own risk" · "Not associated with SDF" — in app and README |
| First-funding path | HACKATHON | Faucet button on testnet; options listed in `03-accounts-passkeys-sponsorship.md` |
| Smart-account lifecycle | HACKATHON (light) | Pin WASM hash, no upgrades during the event, redeploy script for testnet resets; findings on how others do it in `03` |
| Passkey domain | HACKATHON (throwaway) | Demo host name, wallets disposable; permanent domain DEFERRED |
| Licences | HACKATHON | Apache-2.0; no AGPL / GPL code; check each dependency at install |
| Our own keys and accounts | HACKATHON (light) | Testnet secrets only, in the backend secret store; 2FA on GitHub and the host |
| Testing, CI | HACKATHON (light) | Unit tests for `packages/core` (decoder, addresses, risk rules); no release pipeline |
| Network confusion | HACKATHON | Testnet badge everywhere; no mainnet in the build |
| UX design step | HACKATHON | Logo v1 done (`10-brand.md`); flows for onboarding, send, sign-review, wallet sheet drawn before coding |
| Prior-art code study | HACKATHON | Read the kit's demo + `relayer-proxy` first; nido and Manatee for recovery ideas |
| Team, budget, timeline | HACKATHON | Timeline = submission deadline 2026-12-29, 20:00 UTC (`09`, "The hackathon"); budget ≈ zero (free tiers, testnet) |
| Legal entity, lawyer questions, sanctions, privacy / GDPR, ToS | DEFERRED | No real funds, no fees, no user data collected |
| App-store compliance | DEFERRED | No store release; demo is a web link |
| Trademark and name clearance | DEFERRED | Keep the name in one config constant so it can change |
| Audit, bug bounty, phishing monitoring | DEFERRED | "Unaudited" stated plainly |
| Untrusted RPC, vendor map, own relayer limits | DEFERRED | Single public RPC + hosted relayer on testnet |
| Root / jailbreak blocking | DEFERRED for the web demo | Owner requirement stands for every native build |
| Backup of non-secret data, support, close / leave flows | DEFERRED | Local storage only |
| Distribution, go-to-market | DEFERRED | Hackathon submission is the launch |

## A. Irreversible or plan-shaping (settle first)

- **Passkey domain is a security boundary, not just a name** — `before code`
  - The on-chain WebAuthn verifier does not check origin or rpId; the browser/OS does. Whoever controls a page on our rpId domain can request passkey signatures
  - → a domain (or subdomain) dedicated to the wallet, with **no** marketing site, blog, analytics or third-party scripts on it
  - → registrar lock, 2FA, DNSSEC, HSTS preload; strict CSP and no third-party JS on the web wallet (an XSS there is signing access)
  - nido scopes a passkey per account subdomain — study before choosing
- **Smart-account lifecycle** — `before testnet build` → how others handle it: `03-accounts-passkeys-sponsorship.md`, "Lifecycle in practice"
  - Upgrades: the account contracts are 0.x and every minor release has broken clients → how existing on-chain accounts migrate, who may trigger an upgrade, how the user approves it
  - Dormant accounts: contract state archives when its TTL lapses (~120–180 days); the reference relayer proxy rejects transactions that need a restore → who pays to extend or restore, and how the app explains it
  - Shared pieces: who keeps the account WASM and verifier contracts alive (TTL)
  - Researched 2026-12-20: no project has this fully solved; Manatee and passkey-kit carry an operator cost and documented failure cases; the reference relayer rejects users who need a restore. New decision before mainnet: plain OZ account via the kit vs our own audited wrapper with an on-chain lock-out guard
- **Target user and first market** — **DECIDED (owner, 2026-12-20):** Stellar DeFi users; mostly USA, supported worldwide; English first
  - → defaults: XLM + USDC; DeFi surfaces first (sign-review, approvals, Discover); no localisation work yet (keep strings in one place so it can come later)
  - → US-heavy audience: fee-earning swap, ramps and anything fiat stay off until a lawyer has looked (DEFERRED)
- **First-funding path** — `before testnet build` → options listed in `03-accounts-passkeys-sponsorship.md`, "First funding"
  - Hackathon: faucet button (our backend sends test XLM and a test stablecoin to the `C…` address)
  - Mainnet later: companion classic address / wallets that can pay `C…` / Rozo / on-ramp
  - An empty wallet with no obvious way to fund it is where onboarding dies
- **Team, budget, timeline, funding** — `before code`
  - Nothing is estimated: who builds, how many hours, what the audit, legal, infrastructure and store costs are
  - Funding routes to check: Stellar Community Fund awards and its audit support *(general knowledge; check current programme terms)*
  - Define the MVP cut and success metrics (e.g. time-to-first-transaction, sponsored cost per user)

## B. Legal and compliance

- **Relayer / sponsorship status** — `before mainnet`: we submit and pay for users' transactions. Does that create licensing or sanctions exposure in our jurisdiction? Lawyer question
- **Sanctions policy** — `before mainnet`: do we screen sponsored transactions or geo-block? What the stores and partners expect
- **Privacy / GDPR** — `before mainnet`: wallet addresses + IP addresses seen by our proxy and by RPC providers are likely personal data → privacy policy, retention limits, vendor agreements. Push notifications need a server-side link between device and address, which contradicts "no user database" — design it deliberately
- **App-store compliance** — `before mainnet`: Apple organisation enrolment, crypto-app rules, encryption export declaration *(general knowledge)*, rules on in-app browsers and NFT/swap features; Google Play declarations
- **Trademark clearance** — `before code` for the name; `before mainnet` for the logo: "JAYX" unchecked; red-cardinal and blue-jay bird marks are heavily used by sports brands *(general knowledge)* → clearance check before investing in identity
- **Licences** — `before code`: repo is Apache-2.0. Do not copy code from AGPL/GPL projects (xBull, Rabet); OpenZeppelin Relayer is AGPL (hosting a modified copy obliges source release); run a dependency licence check
- **Open-source posture** — fully open? When does the repo go public? Add SECURITY.md, CONTRIBUTING, disclosure policy

## C. Security and operations

- **Our own keys and accounts** — `before testnet build`: relayer/sponsor keys, config-signing key, Android/iOS signing keys, and the accounts that can ruin us if hijacked (registrar, GitHub, npm, Apple, Google, Cloudflare) → hardware 2FA, least privilege, recovery plan
- **Untrusted RPC** — `before mainnet`: a lying or compromised RPC provider can fake balances and simulations → multiple providers, cross-check before high-value signatures, failover
- **Vendor dependency map** — `before mainnet`: RPC, indexer (Mercury for smart-account discovery), OZ Channels, Reflector, Soroswap API — what breaks if each is down, and the fallback
- **Protocol-upgrade process** — `before testnet build`: six protocol upgrades in 2026, some requiring SDK updates → watch the upgrade calendar, test on testnet before each vote, **minimum-version / force-update switch** in `/config`
- **Testnet resets** — `before testnet build`: testnet is wiped periodically *(general knowledge)* → accounts, deployed contracts and test data disappear; the app and our scripts must redeploy and recover gracefully
- **Audit plan and bug bounty** — `before mainnet`: scope (signing path, native key vault, relayer, any contract of ours), budget, who; security.txt and disclosure address from the first public build
- **Phishing and impersonation** — `before mainnet`: fake apps and sites, fake support. Official-links page, in-app warnings, store monitoring
- **Compromised device, stolen unlocked phone** — covered for root/jailbreak; add app lock timeout and per-signature user verification settings
- **Public-repo hygiene** — ongoing (owner, 2026-12-20: the repo will be public, so every tracked file is treated as published):
  - Never in tracked files: secrets, seeds, API keys, personal details, local machine paths, private links, third-party account or project identifiers, values copied from real test runs (passkey identifiers, keys), unfixed security findings
  - Commit with a no-reply address, not a personal one; check the history before the repo is made public
  - Testnet contract addresses and published library settings are public by nature and fine to record
  - Security problems found later: report privately first (a `SECURITY.md` with a contact route is needed before mainnet), publish after the fix
  - Before each commit: read the diff for the items above; later add an automated secret scan in CI
- **AI-assisted development hygiene** — ongoing: no real keys or mainnet secrets in prompts or tool calls; human review of all signing-path code; treat MCP servers and plugins as dependencies

## D. Product gaps

- **Backup of non-secret data** — `before testnet build`: contacts, favourites, wallet names, hidden assets and settings are local-only → lost with the phone. Encrypted export/import or sync
- **Support and education** — `before mainnet`: who answers users, through which channel, with what scam-resistant rules ("we never ask for your phrase"); help centre; in-app explanations of passkeys, reserves, what cannot be recovered
- **Passkey deletion** — `before testnet build`: deleting the passkey in iCloud/Google removes the signer → warn, and push the second signer / recovery code early
- **Asset safety details** — `before testnet build`: look-alike assets (same code, different issuer), issuer flags (freeze / clawback / authorisation required), liquidity-pool shares, verified lists
- **Network confusion** — `before testnet build`: unmistakable testnet styling; separate wallet lists per network
- **Close / leave flows** — `later`: merge a classic account to reclaim reserves; empty and retire a smart account; revoke everything before leaving
- **Features not on the wishlist worth a decision** — `later`: watch-only accounts · hardware wallet as a signer (a Ledger/Trezor key as second or recovery signer on a smart account) · handles (`name*domain` federation needs a user directory) · incoming-payment notifications

## E. Engineering process

- **Prior-art code study** — `before code`: read nido (same contract stack, guardian + ZK recovery, session keys), Manatee (recovery code, relay account, ML-DSA), Varial mobile (React Native wallet structure) and the smart-account-kit `relayer-proxy` before the spikes
- **Testing strategy** — `before testnet build`: unit tests for core; decoder test corpus; fuzzing of parsers (XDR, strkey, SEP-7 URIs); local network for integration; device matrix for passkeys and PRF; end-to-end on testnet
- **CI and releases** — `before testnet build`: pipeline, secret handling, versioning, changelog, signed releases, reproducible-build goal
- **Environments and flags** — dev / testnet / staging / mainnet configuration; feature flags via signed remote config
- **Observability with privacy** — crash reports and metrics without addresses; sponsorship cost telemetry; status page
- **UX design step** — `before code`: user flows and wireframes for onboarding, send, sign-review and the wallet sheet; logo and bird marks; store assets. No design work has been planned yet

## F. Go-to-market

- **Distribution** — `before mainnet`: SDF's wallet listing, Stellar Wallets Kit module, getting listed in Blend / Soroswap / Aquarius connect dialogs, community channels, Meridian
- **Positioning sentence and launch story** — what we say in one line that Varial cannot

## Known limits of the research so far

- Discussions: all titles scanned; relevant threads read at first post + latest comments, not every reply
- Costs: one-week mainnet sample; XLM price not fixed
- Not yet researched: jurisdiction-specific law, store review precedents for Stellar wallets, exchange-by-exchange support for `C…` / `M…` / `W…`, name availability
