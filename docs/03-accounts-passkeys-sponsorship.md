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

### PRF extension

- Gives a 32-byte secret per credential + salt
- Support: iOS/iPadOS 18.4+ (18.0–18.3 had a data-loss bug), macOS 15+, Android/Google Password Manager, Windows Hello (after Feb 2026 update), 1Password; Bitwarden partial; Dashlane/NordPass no ([Corbado](https://www.corbado.com/blog/passkeys-prf-webauthn))
- Reports of mismatched PRF output across synced/hybrid flows **(unverified)** → test matrix before relying on it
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
- **Multisig coordination tools:** Stellar Lab; **Refractor** (pending-transaction store + signature aggregator, supports Soroban auth entries); LOBSTR Vault; **Stratum** ([tupui/stellar-stratum](https://github.com/tupui/stellar-stratum)) — multisig dapp for signers/weights/thresholds with lock-out checks, collects signatures via Refractor links or SEP-7 QR
- → Multi-signer plan: speak **Refractor + SEP-7** so we interoperate with Stratum, Lab and Vault instead of inventing a protocol; native multisig screens later

## Post-quantum

- **Live:** CAP-87 (Protocol 30) `verify_sig_ml_dsa_44/65/87` host functions for contracts. ML-DSA-65: 1,952-byte key, 3,309-byte signature
- **Not PQ yet:** G-accounts, transaction envelopes, fee payers/relayers, consensus — all Ed25519
- **Planned:** SDF Stage 2 — PQ signers on G-accounts via `set_options`, 2027 ("Q1 2027" appears only in secondary coverage)
- **Passkeys:** ML-DSA has COSE identifiers (RFC 9964); 1Password and Dashlane can create ML-DSA passkeys; **no Apple/Google/Microsoft platform support**, no certified authenticators → an ML-DSA key on a phone today is app-managed, not hardware-backed
- **What a smart account can do now:** add an ML-DSA signer through a custom (unaudited) verifier, require passkey **and** ML-DSA in one rule, later drop P-256 — same address throughout
- **Caveats:** P-256 public keys are already on-chain; the upgrade path is guarded by P-256 until rotated; ML-DSA context-string convention unsettled (#2091)
- **Our stance:** crypto-agile signer abstraction now; ML-DSA signer as an opt-in "advanced" feature on testnet; mainnet only with an audited verifier; publish a plain-language PQ plan; follow Manatee and SDF's quantum-readiness docs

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

## Sources

- https://github.com/OpenZeppelin/stellar-contracts/tree/main/packages/accounts · https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account · https://www.openzeppelin.com/news/stellar-contracts-rc-v0.7.0-audit
- https://github.com/stellar/smart-account-kit · https://github.com/stellar/passkey-kit · https://developers.stellar.org/docs/build/guides/contract-accounts/smart-wallets
- https://developers.stellar.org/docs/tools/openzeppelin-relayer · https://docs.openzeppelin.com/relayer/guides/stellar-channels-guide · https://docs.openzeppelin.com/stellar-contracts/fee-abstraction
- https://stellar.org/blog/ecosystem/building-meridian-pay-smart-wallet-on-stellar · https://cheesecakelabs.com/blog/building-a-passkey-enabled-smart-wallet-on-the-stellar-network/
- https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md · https://developers.stellar.org/docs/build/quantum-readiness · https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan
- https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0030.md · https://github.com/tupui/stellar-stratum · https://www.rfc-editor.org/rfc/rfc9591
