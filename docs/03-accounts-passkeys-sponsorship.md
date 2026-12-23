# 03 — Accounts, passkeys, fee sponsorship, recovery, post-quantum

Researched 2026-12-20. Tags: **[M]** measured that day on mainnet via public RPC (one week, heuristic sample — re-measure with our own build) · **[D]** derived from on-chain config · **(unverified)** not confirmed from a primary source.

## Short answers to the owner's questions

- **Can the design support fee sponsorship?** Yes. Classic accounts via fee-bump (CAP-15) and sponsored reserves (CAP-33); smart accounts via a relayer (they can never pay their own fees)
- **Is it sustainable for a free wallet?** Yes at current rates, **if abuse is controlled**. Smart account: ~0.15–0.27 XLM one-time to create + ~0.1 XLM per active user per month [M][D]. 100k monthly active smart-account users ≈ 10k XLM/month. Classic fees are negligible (100 stroops/op); the real classic cost is **locked reserve capital** if we sponsor account creation
- **Passkeys vs seed phrase?** Both: passkeys by default, seed phrase available on request for classic accounts (also needed for the proposed PQ frozen-account recovery)
- **Social recovery / MPC / SEP-30?** Social recovery via smart-account guardian rules with a timelock (when OpenZeppelin's policy is audited). MPC: skip for now. SEP-30: dormant standard, not a foundation to build on
- **PQ-ready?** Real for smart accounts (ML-DSA verification is live in Protocol 30), planned for classic accounts in 2027. Phones have no hardware-backed ML-DSA passkeys yet, so claim "ready", not "safe"

## The building blocks today

- **OpenZeppelin `stellar-accounts` v0.8.0** — audited, still 0.x; every minor release so far broke clients
- **`stellar/smart-account-kit` 0.11.1** — TypeScript SDK over OZ accounts; Apache-2.0; **unaudited**; browser-assumed (no React Native guidance), no recovery, no PRF
- **`stellar/passkey-kit` 0.20.1** — older sibling with its own wallet contract; maintained, unaudited, not drop-in compatible → not our base
- **OpenZeppelin Relayer + "Channels"** — AGPL-3.0 self-host, or hosted (free under fair use, undisclosed cap). **Launchtube is retired**

## OpenZeppelin smart account model

- Three parts: **context rules** (what a rule applies to: default / a specific contract / contract creation; optional expiry), **signers** (`Delegated(address)` or `External(verifier, key)`), **policies** (external contracts: `install` / `enforce` / `uninstall`)
- Limits: 15 signers and 5 policies per rule; unlimited rules
- Verifiers shipped: `ed25519`, `webauthn`. **No ML-DSA verifier in the package** (SDF has a non-production ML-DSA example account)
- WebAuthn verifier: requires user-present **and** user-verified; does **not** check origin, rpIdHash or counter
- Policies in v0.8.0: `simple_threshold`, `weighted_threshold`, `spending_limit` (rolling window, `transfer` only)
- In unaudited 0.9.0-rc.1: `social_recovery` (guardians + threshold + delay, owner can cancel), `recipient_guard` (allow-listed recipients)
- Session keys = a scoped rule with `valid_until` + restricted signer + spending limit
- Known sharp edges: threshold policies not updated when signers change; **library does not prevent permanent lockout** (removing the last admin rule); upgradeability is the integrator's job; one invocation per transaction (batching needs a multicall contract)
- Audit history: v0.7.0 audit found 1 High (fixed); security fix GHSA-jpg9-m7w4-c7wc in v0.7.3; v0.8.0 audit PDF exists **(not read)**
- → We must build lockout guards in the client: never allow removing the last admin path; simulate every rule change; "are you sure" with a recovery check

## Smart-account-kit notes

- Address derives from the credential ID + a shared deterministic deployer key → **changing deployer changes every address**; decide once
- Uses hosted Mercury indexer to map credential → wallet (results re-verified on-chain)
- Ships a reference `relayer-proxy` (Cloudflare Worker) in front of OZ Channels: per-IP keys and rate limits, WASM-hash / token / origin allow-lists, fee caps, rejects simulations needing a restore → good template for our `/sponsor`
- Refuses to sign for unmapped WASM hashes
- **Spike needed:** run it under React Native with native passkeys and a custom storage adapter, or write a thin client of our own over the OZ contracts

## Passkeys / WebAuthn — what the design must respect

- **rpId is permanent per credential.** One registrable domain across web, iOS (Associated Domains) and Android (Digital Asset Links). Changing domain = adding a new on-chain signer for every user → **the domain must be chosen before the first passkey is created**
- Related Origin Requests allow a few extra origins (Chrome, Safari; Firefox **(unverified)**)
- Synced passkeys (iCloud Keychain, Google Password Manager) survive device loss but are ecosystem-bound and give no attestation; treat as a hot key
- Signature handling: DER → 64-byte r‖s, normalise to **low-S** (Soroban host rejects high-S); 65-byte uncompressed public key from COSE
- The WebAuthn challenge must be derived from the transaction/auth digest, not random
- Lock-in mitigation: enrol a second passkey from another ecosystem and/or a recovery rule early (security checklist)

### Where this wallet's passkey and recovery code are kept (2026-12-23)

- The app asks for a discoverable passkey with user verification and names **no** authenticator attachment (`residentKey: required`, `userVerification: required`, no `authenticatorAttachment`), so the platform decides where the passkey lives
- On a phone that normally means the platform's password manager (Google Password Manager on Android, iCloud Keychain on Apple devices): the passkey is synced and survives a lost device. On Windows Hello it stays on the one device (own test, 2026-12-20). A phone run of this wallet has not been made **(unverified)**
- A synced passkey is as safe as the account behind it and its screen lock: treat it as a hot key, as above
- The recovery code may be kept in a password manager: the screen that shows it has a Copy button and says so. There is no programmatic save. The browser API that stores a password from a page works in some browsers only and would put a wallet key into a field made for site passwords, so it was not used
- **Rule the app states:** do not keep the recovery code in the same password manager that keeps the passkey. The code exists for the day the passkey is gone, and one lost account would take both
- Other way out of one ecosystem: a second passkey on a device of another maker (built, slice 14a)
- Not built: asking for a platform or a roaming authenticator on purpose, a hint for which one to use, a warning when the passkey is device-bound (the app cannot tell reliably without attestation or the backup flags, which are not read today). The backup-eligible and backup-state flags in the authenticator data would say whether a passkey is synced: a possible later addition

- Gives a 32-byte secret per credential + salt
- Support: iOS/iPadOS 18.4+ (18.0–18.3 had a data-loss bug), macOS 15+, Android/Google Password Manager, Windows Hello (after Feb 2026 update), 1Password; Bitwarden partial; Dashlane/NordPass no ([Corbado](https://www.corbado.com/blog/passkeys-prf-webauthn))
- Reports of mismatched PRF output across synced/hybrid flows **(unverified)** → test matrix before relying on it
- Own test, 2026-12-20 (Windows Hello): PRF returned a stable 32-byte value on two runs without being requested at creation; an **empty** PRF request at creation made Windows Hello refuse the passkey (`UnknownError`) → details in `09-hackathon-plan.md`
- **Do not use PRF as the sole key path** (advice from a WebAuthn spec co-editor). Use **envelope encryption**: random data key encrypts the seed; one wrapping key per passkey (PRF → HKDF); passphrase wrap as fallback
- Deriving the Ed25519 seed directly from PRF (GhostSig-style) is feasible but: key in app memory each time, coverage gaps, deleting the passkey loses the key → not our default

## Key design per account type

Owner's direction (2026-12-20): **smart account is the default; classic is the fallback and the compatibility rail** (see `06-architecture.md`).

### Classic account (`G…`) — fallback

- Seed generated on device (SEP-5 mnemonic under the hood), sealed in Keychain / Keystore behind biometrics, used inside a native key vault module
- Backup = encrypted envelope (above); stored where the user chooses (iCloud / Google Drive / file / optionally our server as ciphertext — **DECIDE**)
- "Show recovery phrase" available behind biometrics + warnings; import by phrase or secret key
- Optional later: SLIP-39 shares (SEP-52), extra recovery signer via classic multisig (0.5 XLM reserve per signer)

### Smart account (`C…`) — default

- Passkey signer on the OZ WebAuthn verifier; default rule = passkey
- Recovery available with audited pieces today: a second passkey and an ed25519 **recovery-code signer** (Manatee uses a 24-word code this way); guardian rule + delay when the OZ policy is audited
- Extras, progressively: second passkey → recovery code → spending limit → guardian recovery → session keys for trusted dapps → optional ML-DSA signer
- Exchange-safe sends: no memo on Soroban → use muxed `M`/`W` destination, or a relay G-account that sends the classic payment with memo (Manatee does this)
- Deposits from exchanges to `C…` are a compatibility gap **(unverified per exchange)** → Rozo's "fixed G address" or our own relay as bridge
- Mainnet gate: audited account + policies, our own relayer limits, standalone recovery tool published

## Fee sponsorship in detail

### Mechanics

- **Classic:** user signs the inner transaction; sponsor wraps it in a fee-bump. Reserves: `BeginSponsoringFutureReserves … EndSponsoringFutureReserves`, both sign. Sponsored reserves do **not** cover contract storage
- **Smart:** the user signs only Soroban auth entries; a relayer G-account (channel account) is the transaction source; a fund account fee-bumps
- A transaction that fails at apply still pays inclusion + non-refundable resource fees → **simulate before sponsoring**

### Measured mainnet costs [M]

| Transaction | Fee |
|---|---|
| Smart wallet creation | 0.146–0.288 XLM typical (max 0.40) |
| Passkey-signed SAC `transfer` | ≈ 0.0013 XLM (median 13,258 stroops) |
| Passkey multi-call with deposit | ≈ 0.106 XLM |
| `add_signer` | ≈ 0.075 XLM |
| Classic payment | 0.00001 XLM (100 stroops) |

- Rent [D]: ≈ 0.17 XLM per KB per 120 days (≈ 0.52 XLM/KB/year) at the floor; **can rise up to 10×** as network Soroban state grows toward its target
- secp256r1 verification is not the cost driver; rent and transaction size are
- ML-DSA-65 signer [D]: ≈ 0.33 XLM per 120 days rent for the key + 7–8k stroops per transaction

### Cost model [D]

- Smart account, 30 transfers/month: ≈ 0.04 XLM fees + ≈ 0.04–0.07 XLM rent ≈ **0.1 XLM/user/month**, plus 0.15–0.27 XLM one-time
- 100k monthly active ≈ 10k XLM/month (XLM price not verified; convert at planning time)
- Classic account: fees negligible; sponsoring creation locks **1 XLM + 0.5 XLM per trustline** of our capital per user, recoverable only if the user later funds the account or merges it → sybil target

### Policy recommendation

- **Smart accounts:** sponsor creation (lazily, at first real use) + a daily quota of ordinary transactions; beyond quota the user pays via a token-fee path or waits
- **Classic accounts:** fee-bump freely (cost is noise); **do not sponsor account creation by default** — let the first deposit create the account (sender's `createAccount`, an XLM SAC transfer since Protocol 26, or Rozo's Funding API). Consider sponsoring the first USDC trustline behind attestation
- Longer-term revenue to cover it: swap partner fee (Soroswap 25–300 bps, split), ramp referral fees — **take legal advice first** (see `04-landscape.md`, regulation)

### Abuse controls (all required before mainnet sponsorship)

- Simulate first; cap fee per request; reject simulations needing a restore
- Allow-list WASM hashes, contracts, functions, tokens
- Quotas per device, IP and account; daily global budget; kill switch
- App Attest (iOS) / Play Integrity (Android) — WebAuthn attestation is useless for synced passkeys
- Exact CORS origins for the web build
- Own relayer limits: do **not** depend on the hosted free Channels tier in production (undisclosed cap); use it for testnet and early beta

### Alternatives if costs or abuse rise

- Token-paid fees via OZ `stellar-fee-abstraction` FeeForwarder (user signs a max fee in e.g. USDC; relayer swaps) — C-account as payer **(unverified)**
- Sponsor onboarding only, then charge
- Classic account pays its own XLM fees

## Recovery

- **SEP-30:** Draft since 2021, classic multisig only, no SDF-run service, one reference server (Go `recoverysigner`) → supportable later as an optional integration, not a pillar
- **Smart-account social recovery:** recovery rule with guardian signers + threshold + delay; owner can cancel during the delay. OZ policy is in the unaudited RC. Covers lost keys, not stolen ones
- **MPC/TSS:** FROST yields ordinary Ed25519 signatures so it would work on G-accounts, but no production Stellar wallet uses it and it is no longer a differentiator elsewhere → **not planned**
- **Classic multisig:** weights + low/medium/high thresholds, 0.5 XLM reserve per signer
- **Multisig coordination tools:** Stellar Lab; **Refractor** (pending-transaction store + signature aggregator; authorization entries for contract accounts are planned there, not accepted yet, according to Stratum's notes read 2026-12-23); LOBSTR Vault; **Stratum** ([tupui/stellar-stratum](https://github.com/tupui/stellar-stratum)) — multisig dapp for signers/weights/thresholds with lock-out checks, collects signatures via Refractor links or SEP-7 QR
- → Multi-signer plan: speak **Refractor + SEP-7** so we interoperate with Stratum, Lab and Vault instead of inventing a protocol; native multisig screens later. **This holds for classic accounts only. For the contract account this wallet uses, see `docs/20-multisig-options.md` (2026-12-23): those tools do not read its approvals, the wallet's own contract can require several signers, recommended after the hackathon**

## Post-quantum

- **Live:** CAP-87 (Protocol 30) `verify_sig_ml_dsa_44/65/87` host functions for contracts. ML-DSA-65: 1,952-byte key, 3,309-byte signature
- **Not PQ yet:** G-accounts, transaction envelopes, fee payers/relayers, consensus — all Ed25519
- **Planned:** SDF Stage 2 — PQ signers on G-accounts via `set_options`, planned for Q1 2027 (the Foundation's Quantum Readiness page, read 2026-12-23)
- **Passkeys:** ML-DSA has COSE identifiers (RFC 9964); 1Password and Dashlane can create ML-DSA passkeys; **no Apple/Google/Microsoft platform support**, no certified authenticators → an ML-DSA key on a phone today is app-managed, not hardware-backed
- **What a smart account can do now:** add an ML-DSA signer through a custom (unaudited) verifier, require passkey **and** ML-DSA in one rule, later drop P-256 — same address throughout
- **Caveats:** P-256 public keys are already on-chain; the upgrade path is guarded by P-256 until rotated; ML-DSA context-string convention unsettled (#2091)
- **Our stance:** crypto-agile signer abstraction now; ML-DSA signer as an opt-in "advanced" feature on testnet; mainnet only with an audited verifier; publish a plain-language PQ plan; follow Manatee and SDF's quantum-readiness docs
- **Proof and plan (2026-12-23): `docs/21-post-quantum.md`.** A rule needing passkey and ML-DSA together works on the deployed account with a verifier already on the test network, for 44, 65 and 87. Costs, what our own code lacks, and the recommended stages are there
- **In the app since 2026-12-23: an opt-in ML-DSA-65 key beside the passkey** (panel line "Post-quantum"). The browser makes and keeps the key, payments carry both signatures, the passkey's own rule stays. Post-quantum ready, not yet protection. Details in `docs/21`, "Built: the opt-in key"

## Classic vs smart account (reference table)

| | G-account | C smart account |
|---|---|---|
| Auth | Ed25519; native weighted multisig | Programmable: passkeys, Ed25519, ML-DSA, policies, scoped rules |
| Key on phone | Seed in Keychain/Keystore | Passkey in authenticator; no seed |
| Fees | Pays own (100 stroops/op); fee-bump optional | Cannot pay or be source; relayer mandatory |
| Standing cost | 1 XLM minimum + 0.5 per trustline/signer; no expiry | 0.15–0.27 XLM creation; rent; archives when TTL lapses |
| Recovery | Backup, seed, multisig | Rotate signers at same address; guardian rules |
| Dapps | Universal | Dapp must accept C-address + auth-entry signing |
| Exchanges | Universal, memo | No memo → muxed ID; exchange support for C **(unverified)** |
| Web auth | SEP-10 | SEP-45 (Draft) |
| Assets | Trustlines, DEX, path payments, claimable balances | SAC balances, no trustline |
| Batching | Many ops per tx | One invocation per tx; needs multicall |
| Post-quantum | Planned 2027 | ML-DSA verification live |
| Maturity | Since 2015 | Contracts 0.x (audited); SDKs unaudited |

## Lessons from Meridian Pay and Cheesecake Labs

- Pre-compute addresses and deploy lazily; pre-fund where an event needs it
- A multicall contract is needed because Soroban allows one invocation per transaction
- Wallet-backend pattern: fee-bump, channel accounts, indexer, WebSocket confirmations
- A backend-held recovery key that can rotate signers is a catastrophic single point of failure → never give our backend unilateral recovery power; use timelocks and user-cancellable recovery

## Lifecycle in practice — how others handle upgrades, expiry and lock-out

Second research pass, 2026-12-20. Repository files were read directly; web pages through a summarising fetch. Not re-checked by a human; nothing was tested on-chain.

### Upgrades

| Project | Approach |
|---|---|
| **smart-account-kit** | Client knows several account versions (accepted WASM hashes, each mapped to its signing-digest scheme). `kit.upgrade()` upgrades in place and refuses unknown targets. Reference relayer allow-lists older hashes so upgraded wallets keep sponsorship. Rule: **keep the same verifier contract** — a new verifier address is a different signer, existing passkeys stop matching |
| **Manatee** (OZ 0.8.0 wrapper, mainnet beta) | Owner-signed upgrade operation; no admin on any contract. No second version yet. New shared code = new "generation" = **new addresses**. Client keeps a list of known code hashes and warns on unknown code |
| **nido** | Account-owned and **time-locked**: schedule → about 7 days → execute, cancellable; protected accounts also need the recovery condition. Users paste a code hash in an "Account upgrades" panel. Accounts from an older factory are **not migrated** — users create a new account and move funds themselves |
| **passkey-kit** | Self-authorised `upgrade`. Legacy wallets need a purpose-built intermediate version, then a separate `migrate_signers` step. Its docs warn that the wrong path leaves a wallet "bricked and its funds are locked" |
| **OpenZeppelin** | Left to the implementer. Migration is deliberately not standardised and must run in a separate transaction after the upgrade. Clients written for 0.7 cannot authorise a 0.8 account |
| **Meridian Pay** | No upgrade function at all |
| **Crossmint** | Two phases: swap the code (wallet temporarily locked), then migrate signer storage and unlock |

### Expiry (TTL), archival and restore

- Network facts: persistent entries live at least ≈ 120 days and can be extended to ≈ 180; **anyone may extend any entry, no authorisation needed**; extending a contract instance also extends its code; an automatic restore does not extend the TTL
- **Manatee:** every signature extends the account's own instance only. Shared code and verifiers are kept alive by the operator with a daily script (≈ 269 XLM / year); its docs say every wallet stops working once the shared code is archived. The client restores a user's archived entries inside the user's transaction, paid from the wallet's relay account, and has an end-to-end test on a fast-archiving network
- **passkey-kit:** contract pre-pays rent to the maximum on every signature; a separate funded key restores entries. Reality on mainnet: old code entries and many wallets are archived, and a wallet whose only signers were evicted cannot authorise its own upgrade
- **nido:** a permissionless `renew` exists but nothing calls it on a schedule; idle accounts can still archive; restoring all recovery state in one transaction exceeds the network write limit; no live archival drill has been run — listed as open gates before mainnet
- **smart-account-kit:** no TTL or restore handling in the client; the reference relayer **rejects** transactions that need a restore; no keeper
- **Meridian Pay:** extends the instance to 30 days on each signature
- **OpenZeppelin:** entries are extended when read; no guidance

### Lock-out guards

- nido: refuses a rule set without a policy-free admin rule · Manatee: protected "keeper" rule, and the constructor requires a permanent default rule · passkey-kit: errors for removing the last signer / last admin signer
- OpenZeppelin: none — its docs say the account is then locked permanently

### What we take from it

- **Nobody has this fully solved**; the two projects closest to production (Manatee, passkey-kit) both carry an operator cost and documented failure cases. It is a real mainnet gate, not a detail
- Use the kit's model: in-place, user-signed upgrade + a client allow-list of code hashes; never change the verifier address; refuse and explain unknown code
- Lock-out guard in the client from the first build. A contract-level guard needs a wrapper contract of our own (Manatee's route) → **new decision before mainnet:** plain OZ account via the kit (no contract of ours, no on-chain guard) vs our own audited wrapper
- Expiry: extend the account on each use; accept simulation-marked restores and show the cost; make sure **our** relayer does not reject returning users who need a restore; run and budget a keeper for shared code and verifiers; rehearse on a fast-archiving local network
- Open: who keeps the kit's shared deployments alive on mainnet **(unverified)**
- **Hackathon:** none of this bites within a few weeks (entries live ≥ 120 days). Pin the code hash, do no upgrades, keep a redeploy script for a testnet reset

## First funding — how a new wallet gets its first money

Same research pass and caveats.

### Testnet

- **What every project does:** Friendbot funds a throwaway `G…` account, which sends its XLM into the smart account with a token-contract `transfer`. The kit ships this as `fundWallet()`; passkey-kit's demo, nido and Manatee ("Get test XLM") do the same
- **Friendbot straight to `C…`:** SDF docs say it can; the code path exists but is switched off by default; whether the hosted Friendbot has it on is **(unverified)**, and the kit's source still says it cannot → do not rely on it
- → **Hackathon:** "Get test funds" button = the kit's `fundWallet()` route. No faucet backend needed for XLM; a test stablecoin still needs our own mint

### Mainnet (for later — options, not a decision)

A classic payment cannot target a `C…` address; the sender must call the token contract's `transfer`.

1. **From a wallet that can pay `C…`:** Freighter (also `W…` since 2026-10-30), xBull (since v1.31.0). LOBSTR **(unverified)**. MetaMask, Ledger, Trezor: nothing found
2. **A per-wallet relay `G…` address the user controls** (Manatee): the user sends XLM there from an exchange or any wallet; the app sweeps it into the smart account, keeping the reserve and a small fee float. Non-custodial, no backend. Also carries **outgoing** exchange payments with a memo → best fit for our "companion classic address"
3. **Third-party forwarder:** Rozo binds a fixed `G…` to a `C…` (beta; operated by Rozo; forwards USDC only — XLM and other assets go to manual review; 0.1 % fee, min 0.05 USDC). Latch (community-fund project) **(unverified)**
4. **Cross-chain:** Rozo Funding API pays out to `C…` from other chains (`05-integrations.md`)
5. **Treasury top-up or invite voucher** (nido: fixed one-time top-up, default 5 XLM; invite codes) → sybil target; nido itself calls mainnet first funding "the hardest part" and has not chosen
6. **Pre-funded addresses / airdrop** (Meridian Pay) — suits events, not an open wallet
7. **Exchange withdrawal straight to `C…`:** assume **no** today. A discussion participant reports exchanges pay only `G…` **(unverified per exchange)**; the Protocol 30 guide asks exchanges to add `W…` withdrawals and names none that have
8. **Card on-ramp to `C…`:** no source either way for MoonPay or Transak → via the relay address until confirmed

- **Hazard to design against:** a smart account cannot attach a memo. A reported case: a deposit an exchange could not match was not credited and the funds were lost → sign-review rule: destination requires a memo (SEP-29) and the sender is a `C…` account → **block**, or route through the relay address with the memo

## Sources

- https://github.com/OpenZeppelin/stellar-contracts/tree/main/packages/accounts · https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account · https://www.openzeppelin.com/news/stellar-contracts-rc-v0.7.0-audit
- https://github.com/stellar/smart-account-kit · https://github.com/stellar/passkey-kit · https://developers.stellar.org/docs/build/guides/contract-accounts/smart-wallets
- https://developers.stellar.org/docs/tools/openzeppelin-relayer · https://docs.openzeppelin.com/relayer/guides/stellar-channels-guide · https://docs.openzeppelin.com/stellar-contracts/fee-abstraction
- https://stellar.org/blog/ecosystem/building-meridian-pay-smart-wallet-on-stellar · https://cheesecakelabs.com/blog/building-a-passkey-enabled-smart-wallet-on-the-stellar-network/
- https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md · https://developers.stellar.org/docs/build/quantum-readiness · https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan
- https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0030.md · https://github.com/tupui/stellar-stratum · https://www.rfc-editor.org/rfc/rfc9591
- Lifecycle and funding pass: https://github.com/nidohq/nido · https://github.com/lightsail-network/manatee-wallet · https://github.com/stellar/friendbot/pull/21 · https://github.com/stellar/freighter/pull/3047 · https://github.com/Creit-Tech/xBull-Wallet/issues/17 · https://github.com/orgs/stellar/discussions/1763
- https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival · https://developers.stellar.org/docs/build/guides/transactions/send-and-receive-c-accounts · https://developers.stellar.org/docs/networks · https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide
- https://docs.openzeppelin.com/stellar-contracts/utils/upgradeable · https://docs.crossmint.com/sdk-reference/wallets/typescript/classes/StellarWallet · https://docs.rozo.ai/integration/api-doc/bridge-api/stellar-exchange-deposits-withdrawals.md
