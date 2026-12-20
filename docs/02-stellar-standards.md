# 02 — Stellar standards, protocol and fees

Researched 2026-12-20 from `stellar/stellar-protocol` (master), developers.stellar.org and stellar.org. Statuses are from file preambles. **(unverified)** marks what could not be confirmed from a primary source.

## Network state

- **Mainnet is Protocol 30 "Bell"**, activated 2026-11-23 ([software versions](https://developers.stellar.org/docs/networks/software-versions), [Bell upgrade guide](https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide))
- Protocol 31: no name, date or announcement. CAP-89 and CAP-90 are Draft and target it

| Protocol | Name | Mainnet | What matters to a wallet |
|---|---|---|---|
| 30 | Bell | 2026-11-23 | New `W…` muxed **contract** address (CAP-84); ML-DSA-44/65/87 verify host functions for contracts (CAP-87); millisecond close times. JS SDK ≥ v17.4.0 needed for `W` |
| 29 | — | 2026-10-01 | Security release |
| 28 | Adapter | 2026-09-16 | A contract's Wasm can change via an external reference (CAP-85) → **a Wasm hash is not a lasting trust signal** |
| 27 | Zipper | 2026-07-08 | New Soroban auth credentials `ADDRESS_V2` and `ADDRESS_WITH_DELEGATES`; new signature preimage binds the signer address (CAP-71). `@stellar/stellar-base` merged into `@stellar/stellar-sdk` |
| 26 | Yardstick | 2026-05-06 | SAC `trust()` creates trustlines from Soroban; XLM SAC transfer auto-creates a G account; frozen ledger keys |
| 25 | X-Ray | 2026-01-22 | BN254, Poseidon. `InvokeHostFunction` cannot have a muxed source or a memo |
| 23 | Whisk | 2025-09-03 | Automatic restore of archived entries; unified asset events (CAP-67); `MuxedAddress` in Soroban |

- SLP-0007 (2026-10-22) halved every resource fee rate except rent
- **SDF quantum plan** ([blog](https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan)): Stage 1 (2026) done via CAP-87 · Stage 2 (2027) adds PQ signers to classic accounts through `set_options`, G-address kept · Stage 3 retires Ed25519 at a threat-driven date; unmigrated accounts would be frozen

## Standards a wallet must / should implement

### Must

- **SEP-5** (Final) — BIP-39 + SLIP-0010, path `m/44'/148'/x'`, hardened only; 24 words recommended
- **SEP-23** (Active v1.4.0) — strkeys: prefixes G, M, S, T, X, P, C, L, B, **W**. Reject non-canonical encodings; run the spec's test vectors
- **SEP-29** (Active) — memo required: check destination's `config.memo_required` = "1" data entry and block the send without a memo; skipped for M destinations
- **SEP-41** (Draft v0.5.2, de facto) — Soroban token interface; `transfer(from, to: MuxedAddress, amount)`; tolerate map-form events and extra topics
- **SEP-53** (Final) — message signing: Ed25519 over SHA-256("Stellar Signed Message:\n" + message); G keys only
- **SEP-1** (Active) — stellar.toml: `WEB_AUTH_ENDPOINT`, `WEB_AUTH_FOR_CONTRACTS_ENDPOINT`, `SIGNING_KEY`, currencies, `ASSET_LISTS`
- **SEP-10** (Active) — web auth for G and M accounts
- **SEP-45** (Draft) — web auth for contract accounts: sign an auth entry for `web_auth_verify`; check contract ID, args, no sub-invocations; short expiration
- **CAP-27** muxed accounts · **CAP-33** sponsored reserves · **CAP-15** fee-bump · **CAP-46** Soroban auth · **CAP-51** secp256r1 (contract-side only) · **CAP-62/66** auto-restore · **CAP-71** sign V2 credentials · **CAP-84** `W` addresses

### Should

- **SEP-43** (Draft v1.2.1) — web wallet API: `getAddress`, `signTransaction`, `signAuthEntry`, `signMessage`, `getNetwork`. **G accounts only**; contract-account support is an open draft PR ([#2081](https://github.com/stellar/stellar-protocol/pull/2081))
- **SEP-60** (Draft) — wallet provider discovery events for in-app browsers
- **SEP-7** (Active, last updated 2020) — `web+stellar:tx` / `pay` URIs. Must verify `signature` against the domain's `URI_REQUEST_SIGNING_KEY` before showing `origin_domain`. No Soroban/contract/muxed text
- **SEP-42** (Draft v0.2.1) — **Stellar Asset List**: JSON format for curated token lists (like Ethereum token lists), advertised via `ASSET_LISTS` in stellar.toml. Let users choose lists; dedupe by `contract` or `code`+`issuer`; inclusion is not endorsement
- **SEP-46/47/48** — contract meta / interface discovery / interface spec: read `contractspecv0` to decode calls for display. The `sep` meta entry is a claim, not proof
- **SEP-50** (Draft, FCP proposed 2026-12-17) — Soroban NFTs, ERC-721-like with `token_uri`; **SEP-39** covers classic-asset NFTs
- **SEP-2** federation (`name*domain`) · **SEP-12** KYC (for ramps) · **SEP-24** (must for on/off-ramp) hosted deposit/withdrawal; covers classic, muxed and contract accounts
- **CAP-21** preconditions (always set time bounds) · **CAP-23** claimable balances · **CAP-67** unified events for history · **CAP-85** don't pin trust to a Wasm hash

### Nice / watch

- **SEP-30** (Draft, 2021) — recovery servers as signers; no contract-account text
- **SEP-52** key sharing (SLIP-39 Shamir) · **SEP-61** trustline onboarder (third party sponsors, user signs once) · **SEP-62** token metadata · **SEP-56** tokenised vault · **SEP-59** external account API (IBAN-style deposit instruments) · **SEP-38** anchor quotes
- **CAP-72** (Draft) — contract signers for G accounts: would let a passkey contract sign Soroban auth for a G account
- **CAP-89 / CAP-90** (Draft, P31) — external-only auth; custom signature payload (policy rules in modular accounts)
- **CAP-87** ML-DSA — context-string convention still unsettled ([#2091](https://github.com/orgs/stellar/discussions/2091))
- Avoid CAP-40 signed-payload signers (deprecation under discussion)

### No standard exists yet for

- Smart-account contract interface and passkey/WebAuthn signature format ([#1499](https://github.com/orgs/stellar/discussions/1499) went stale)
- Message signing for C accounts (draft discussion [#2045](https://github.com/orgs/stellar/discussions/2045))
- Clear-signing descriptors for Soroban calls — ERC-7730 analogue, active discussion [#2026](https://github.com/orgs/stellar/discussions/2026) → **worth following and contributing to; it is our core differentiator area**
- SEP-7 for Soroban or C/M/W addresses; SEP-30 recovery for contract accounts
- On-chain name resolution ([#2070](https://github.com/orgs/stellar/discussions/2070), pre-SEP)

## Security notices to honour

- [#1899](https://github.com/orgs/stellar/discussions/1899): legacy (V1) auth payload omits the signer address → replay possible when one key signs for several accounts. **Never reuse a key across accounts; sign V2**
- [#2092](https://github.com/orgs/stellar/discussions/2092) (2026-12-18): `Address::executable` Wasm hash can change → verify contract identity by address + curated list, not Wasm hash
- V1 credential cutoff is contradictory across sources → sign V2 and confirm on testnet **(unverified)**

## Post-quantum design threads (all open)

- [#2057](https://github.com/orgs/stellar/discussions/2057) new signature format (scheme, key id, scope bitmap, signature)
- [#2083](https://github.com/orgs/stellar/discussions/2083) strkey for PQ signers: an ML-DSA-65 key is ~3,100 chars → identified by key hash; account IDs stay `G…`
- [#2088](https://github.com/orgs/stellar/discussions/2088), [#2089](https://github.com/orgs/stellar/discussions/2089) recovering frozen unmigrated accounts by ZK proof of seed or commit-reveal — **both depend on the user still holding the original seed** → keep a seed-based recovery path for classic accounts

## Fees and resources

- **Base fee:** min 100 stroops per operation (1 XLM = 10,000,000 stroops). The bid is a maximum; under surge pricing everyone pays the lowest included bid
- **Reserves:** base reserve 0.5 XLM. Minimum balance = 2 reserves (1 XLM) + 0.5 XLM per subentry (trustline, offer, signer, data entry). Pool-share trustline = 2. Max 1,000 subentries
- Minimum balance formula: (2 + numSubEntries + numSponsoring − numSponsored) × baseReserve + selling liabilities → show "available" vs "reserved" balance
- **Soroban fee** = resource fee + inclusion fee; one operation per transaction. Non-refundable: instructions, reads/writes, bytes, tx size. Refundable: rent, events, return value. A tx failing at apply still pays inclusion + non-refundable part
- **Always simulate** (`simulateTransaction`): returns `minResourceFee`, `transactionData`, `results[].auth`, `stateChanges`, optional `restorePreamble`. Use `useUpgradedAuth` for V2 credentials. If `restorePreamble` appears, submit `RestoreFootprintOp` first
- **Archival:** mainnet min persistent TTL ≈ 120 days, max ≈ 180 days; restored entries start at minimum
- **Fee-bump:** a contract account cannot sign an inner transaction, so fee-bump alone does not sponsor a C account → use a relayer with a G source account (docs recommend OpenZeppelin Relayer)
- **Sponsored reserves do not cover contract storage**; CAP-73 says sponsorship is not compatible with Soroban (owner pays the reserve)

## Muxed address rules

- `M…` = 69 chars (G key + uint64 ID); `W…` = 69 chars (contract + ID). Validate via SDK / SEP-23 round-trip. Treat the ID as an **unsigned string** (can exceed signed 64-bit)
- M accepted as: tx/op/fee-bump source; destination of Payment, PathPayments, AccountMerge. Not as `trustor`, not for account loading (use base G), not as `InvokeHostFunction` source
- Display: base G-address and ID shown separately
- If the recipient gives an M address: send to it, add **no memo**. If both muxed ID and memo ID are present and differ → malformed, do not submit
- Soroban calls cannot carry a memo → encode the ID in an M or W `to` argument of `transfer`
- Receiving: M is not supported by all wallets/exchanges → keep **G + memo as the default receive format**, offer M as an option
- `W` is valid only as a `MuxedAddress` argument such as SAC `transfer(to)`

## Sources

- https://github.com/stellar/stellar-protocol (core/, ecosystem/)
- https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering
- https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/simulateTransaction
- https://developers.stellar.org/docs/build/guides/transactions/pooled-accounts-muxed-accounts-memos
- https://developers.stellar.org/docs/build/guides/transactions/fee-sponsorship
- Discussion categories: https://github.com/orgs/stellar/discussions (84 CAP + 72 SEP titles scanned)
