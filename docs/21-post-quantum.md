# 21 — Post-quantum signing (ML-DSA): what is possible, a proof and a recommendation

Research and proof of 2026-12-23. The research and the proof changed no app code and no contract. One number in the fee sponsor was raised afterwards (see "What the proof showed about our own code"). The same day the owner asked for it in the app: stage 3 of the recommendation is built, see "Built: the opt-in key". No contract was written, changed or deployed for it. The question: is post-quantum signing with ML-DSA (44, 65 or 87; CAP-0087) viable for this wallet, and how should it be added?

## Short answer

- **Yes, it is viable, with the wallet's contract exactly as deployed.** The account takes an ML-DSA signer through a separate verifier contract. One such verifier is already on the test network
- **Proven the same day on the test network:** a rule that needs the passkey **and** an ML-DSA signature. Payments went through with both and were refused with either one alone, for all three parameter sets. See "Proof on the test network"
- **The cost is small.** A later payment reserves about 0.003 XLM instead of 0.002. The transaction grows from 1.7 KB to between 5.7 and 9.2 KB
- **Adding a key is the easy part.** The wallet is only protected once *every* way in needs the ML-DSA signature, the recovery code included. The hard questions are where the ML-DSA key lives and how the wallet avoids locking itself out
- **Recommendation: after the hackathon deadline, in stages.** Passkey and ML-DSA together (hybrid), ML-DSA-65 by default, opt-in on the test network first. Mainnet only with an audited verifier
- **Built since, at the owner's word: the opt-in stage.** A post-quantum key beside the passkey, with its own line in the wallet panel. The passkey's own rule stays, so the wallet is post-quantum ready and not yet protected. See "Built: the opt-in key"

## What CAP-0087 is

Source: [CAP-0087](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md), status Implemented, Protocol 30.

- Three host functions for contracts: `verify_sig_ml_dsa_44`, `verify_sig_ml_dsa_65`, `verify_sig_ml_dsa_87`. Each takes a public key, a message, a signature and a context string
- ML-DSA is the signature scheme NIST standardized in FIPS 204. The functions implement its external interface in the pure form (the full message is signed, not a hash chosen by the caller)
- The context is a label of 0 to 255 bytes. Signer and verifier must use the same bytes or every signature fails
- A signature that does not verify stops the call. There is no "false" answer
- In the Rust SDK (30.0.0 or later): `env.crypto().ml_dsa_44_verify(...)`, `ml_dsa_65_verify`, `ml_dsa_87_verify`

| Parameter set | NIST category | Public key, bytes | Signature, bytes |
|---|---|---|---|
| ML-DSA-44 | 2 | 1,312 | 2,420 |
| ML-DSA-65 | 3 | 1,952 | 3,309 |
| ML-DSA-87 | 5 | 2,592 | 4,627 |

## What it does not cover

The CAP says it itself: "This CAP does not make Stellar post-quantum secure."

- Transaction signatures, source accounts and fee payers stay Ed25519. For this wallet that means the fee sponsor's own account. It cannot authorize anything on a wallet, so only its own balance depends on Ed25519
- Classic accounts (`G…`), this wallet's fallback rail, get post-quantum signers in the Foundation's stage 2, planned for the first quarter of 2027 ([Quantum Readiness](https://developers.stellar.org/docs/build/quantum-readiness))
- A passkey does not become an ML-DSA key. Today's passkeys sign with P-256, which a large quantum computer could forge. The ML-DSA key is a second signer beside it

## How it fits this wallet's contract

Read from the account library's source (OpenZeppelin `stellar-accounts` v0.8.0, the version deployed) and from the Foundation's page [Adding ML-DSA to an existing account](https://developers.stellar.org/docs/build/quantum-readiness/upgrade-existing-accounts).

- A signer is a pair: a verifier contract and key data. The account calls `verify(hash, key_data, sig_data)` on the verifier. So a new signature scheme needs a new verifier, not a new account
- **Key data may be at most 256 bytes** (`MAX_EXTERNAL_KEY_SIZE`, the same in v0.9.0-rc.1). An ML-DSA public key is 1,312 bytes or more. The way around it, used by every verifier found: the account stores the SHA-256 hash of the public key, and each signature carries the full public key next to it. The verifier hashes the key, compares, then verifies
- **A rule without policies needs all of its signers.** A rule holding the passkey and the ML-DSA key therefore needs both signatures. That is the hybrid form
- **A rule with a policy leaves the decision to the policy.** A spending-limit rule holding both signers would *not* need both by itself. It would need the threshold policy as well (see `docs/20-multisig-options.md`). The two policies together on one rule are **(unverified)**
- The message both signers sign is the same 32-byte digest the passkey signs today
- The library ships no ML-DSA verifier. A feature request is open: [OpenZeppelin/stellar-contracts#1014](https://github.com/OpenZeppelin/stellar-contracts/issues/1014) (opened 2026-12-04, still open)

## Who has done it

From the Foundation's page [Post-quantum projects on Stellar](https://developers.stellar.org/docs/build/quantum-readiness/ecosystem), read 2026-12-23. All are unaudited unless said otherwise.

| Project | Account | Parameter sets | Context string | Where the ML-DSA key comes from |
|---|---|---|---|---|
| Foundation's example account | own minimal contract | 65 | empty | generated, example only |
| Manatee Wallet | OpenZeppelin account, own verifier | 44, 65, 87 | `manatee-wallet/v1` | derived from the passkey (PRF), from the recovery code, or a native ML-DSA passkey |
| Nido | Perch account, own verifier | 65 | `nido-mldsa-v1` | derived from the passkey (PRF) at each signature |
| Crossmint smart account v3 | own contract, upgraded in place | 65, 87 | empty | not read. Reviewed by an outside firm in December 2026 |

- **The closest to us is Manatee's verifier.** It is written for the stock OpenZeppelin account, MIT licensed, has no storage, no administrator and no upgrade function (165 lines, read in full), and is deployed on both networks. Test network address: `CANJ3PIMAOBUEIJRQN7FZ2MHUISKQH7PDXHU4L5HLRMK6HSUSFTB6J43`. Its interface was read from the network: `verify`, `canonicalize_key`, `batch_canonicalize_key` and nothing else
- Its formats ([spec](https://github.com/lightsail-network/manatee-wallet/blob/main/spec/formats.md)): key data = `sha256(public_key)` followed by bytes it ignores. Signature data = `public_key || signature`, and the total length selects the parameter set (3,732, 5,261 or 7,219 bytes)
- There is no network-wide context string yet. Signatures made for one project do not verify with another's verifier

## Proof on the test network

Run in a test browser against the real test network, on a throwaway wallet made for it with a simulated passkey. The wallet was created by the app's own code. The ML-DSA keys were made and used with the browser's built-in crypto interface (WebCrypto has `ML-DSA-44`, `ML-DSA-65` and `ML-DSA-87` in that browser), so no library was loaded. The verifier was the deployed one named above. The calls were paid by a throwaway account directly, except where the sponsor is named.

Set-up: three rules were added beside the wallet's first rule, one per parameter set, each holding the passkey and one ML-DSA key and no policy.

| Tried (for each of 44, 65, 87) | Result |
|---|---|
| Pay with the passkey alone under the hybrid rule | Refused before sending (account error 3002) |
| Pay with the ML-DSA key alone | Refused (3002) |
| Pay with both in one approval | Confirmed |
| One bit of the ML-DSA signature changed | Refused inside the network's ML-DSA function |
| Signed with an empty context string | Refused, same place |
| Another ML-DSA key's public key and signature | Refused by the verifier (4102, key does not match) |

Then the way around it was closed on the same wallet:

| Tried | Result |
|---|---|
| Remove the passkey-only rule, signed by the passkey alone under a hybrid rule | Refused (3002) |
| The same, signed by passkey and ML-DSA-65 | Confirmed. The wallet now has hybrid rules only |
| Pay with the passkey alone, naming the removed rule | Not possible: the rule is gone (3000) |
| Pay with passkey and ML-DSA-87 | Confirmed |

Numbers, as reserved by the preview that runs the signature check:

| | Passkey alone | with ML-DSA-44 | with ML-DSA-65 | with ML-DSA-87 |
|---|---|---|---|---|
| Stored on the account for the signer, bytes | 97 | 35 | 35 | 35 |
| One approval, bytes | 828 | 4,680 | 6,212 | 8,168 |
| Whole transaction, bytes | 1,716 | 5,736 | 7,268 | 9,224 |
| Work, million instructions | 5.41 | 7.86 | 8.95 | 10.71 |
| Fee reserved for a payment, stroops | 17,706 | 27,752 | 31,752 | 36,970 |
| The same in XLM | 0.0018 | 0.0028 | 0.0032 | 0.0037 |
| The payment as text, characters | not measured | 6,479 | 8,523 | 11,131 |

- Adding a hybrid rule reserved 0.028 to 0.035 XLM, the same for every parameter set, because only the hash is stored
- The **first** payment under a new rule reserved about 0.031 XLM, later ones the figures above. The same was seen with spending-limit rules. Probably rent for the new entries. The cause was not isolated
- Making a key and signing each took under a millisecond in the test browser
- Fees on the test network were at their normal level that day

## What the proof showed about our own code

Only the sponsor's size limit was changed. Every other point is work for the stages below.

- **The fee sponsor paid a hybrid payment with ML-DSA-44 as it was** (accepted and confirmed). **It refused ML-DSA-65 and ML-DSA-87**, because one approval could be at most 8,192 characters of base64. ML-DSA-65 needs 8,284 and ML-DSA-87 needs 10,892
- **Fixed the same day, the one change made:** an approval may now be 12,288 characters (`MAX_APPROVAL_CHARS` in `services/api/src/rules.ts`, with tests). The call itself stays at 8,192 and the whole request at 48,000. Run again on a second throwaway wallet through the sponsor: hybrid payments with ML-DSA-65 and ML-DSA-87 accepted and confirmed, the passkey alone under a hybrid rule refused (422, would fail), an approval over the limit refused (400)
- **The sponsor pays the rule change.** Its check for `add_context_rule` looks at policies, not at which verifier a signer uses. Adding both hybrid rules through it was accepted and confirmed
- **The app cannot open a wallet that has hybrid rules only.** After the passkey-only rule was removed, a reload showed the signed-out screen, and Sign in answered "This passkey is no longer a key of its wallet". The passkey library checks the stored record against rule 0. The fix is known from the recovery work: the stored record must name a rule the passkey is on. The library opens such a wallet (shown in `docs/20-multisig-options.md`)
- **The list of ways in and the lock-out guard do not know this signer.** The engine reads the ML-DSA signer as kind "other" and lists no way in for a hybrid rule. The guard must learn that a rule can need two keys before any screen offers such a rule
- **The passkey library signs only its own part.** The ML-DSA signature was merged into the approval by hand (signers sorted by their encoded key), the same way the recovery code's signature is merged today

## Design choices

**Which parameter set**

- The verifier takes all three, chosen per key by length. Changing later means adding a new key, not converting one
- ML-DSA-65 is what the Foundation's page calls a common default and what most projects above use. Against ML-DSA-44 it costs about 0.0004 XLM and 1.5 KB more per payment. ML-DSA-87 costs about 0.0009 XLM and 3.5 KB more
- In the hybrid form an attacker must break P-256 and ML-DSA both

**Which verifier**

- For a prototype on the test network: the deployed verifier, as in the proof. It needs no contract work. It is another project's deployment, kept alive by them, and signatures use their context string. A signature cannot be replayed elsewhere, since the digest holds the wallet's address
- Before real funds: an audited verifier. Either OpenZeppelin's, once #1014 lands, or an own copy with an own context string, built and deployed from the cloud environment (soroban-sdk 30 or later)

**Where the ML-DSA key lives.** This decides most of the user experience.

| | A. Derived from the passkey | B. Made in the browser and kept there | C. Derived from a recovery code |
|---|---|---|---|
| How | The passkey's PRF extension gives 32 secret bytes at sign-in or signing. They are stretched into the ML-DSA seed, bound to the wallet's address | The browser makes the key and stores it so that it cannot be exported | A new kind of recovery code is the seed |
| Stored | Nothing | The key, in this browser's storage | Nothing, the person keeps the code |
| Other devices | Follows a synced passkey | Each browser needs its own key and rule | Typed in when needed |
| Lost when | The passkey is lost | Site data is cleared | The code is lost |
| Needs | PRF support in the device's passkey store **(unverified per device)** | Nothing new | A new code format |
| Used by | Nido, Manatee | | Manatee (recovery) |

- With A the secret never reaches the chain and is not derived from the P-256 key, so forging the passkey's signature does not reveal it. Whoever can unlock the passkey gets both keys. Hybrid protects against a forged signature, not against a stolen unlocked device. That is the same as today
- Asking for the PRF value in the same device prompt that signs the payment is **(unverified)** with this app's held-prompt design. An earlier finding stands: never send an empty PRF request

**When it is required**

- Add first, test with a small payment, then tighten. Never remove the old rule in the transaction that adds the new one (the Foundation's advice, and what the proof did)
- "Close every bypass" for this wallet means: the main rule, every spending-limit rule, every other passkey's rule, and **the recovery code**. Today's recovery code is an Ed25519 key whose public key sits on the account. A quantum attacker could use it. A protected wallet needs a post-quantum recovery code

**Context string**

- With the deployed verifier it is fixed by that verifier. With an own verifier: one fixed label, written next to the formats in the docs. Follow the Foundation's discussion for a common one

## Recommendation

1. **Not before the hackathon deadline.** The submission (`docs/16-submission-plan.md`) comes first. The proof is done and can be named honestly in the README if the owner wants (see "Wording")
2. **Shared groundwork first.** It is the same work the multisig plan needs (`docs/20-multisig-options.md`, stage 1): the wallet opens by any rule its passkey is on, the ways-in list and the guard understand rules with several signers, the review says "needs your passkey and your post-quantum key", and the sponsor's size limit is raised
3. **Then an opt-in "post-quantum key" on the test network.** ML-DSA-65. A hybrid rule added beside the existing one, proven with a small payment. Shown in Security as "added, not yet required", because the passkey-only rule still works
4. **Then "require it".** Remove the passkey-only rule, move the spending-limit rules to both keys, replace the recovery code with a post-quantum one. Only now may the app say the wallet needs a post-quantum signature
5. **Later.** An audited verifier before mainnet. Native ML-DSA passkeys when the big platforms have them. The classic rail follows the Foundation's stage 2

## Built: the opt-in key

Owner, 2026-12-23: implement it now, with a place in the wallet panel. Built the same day as stage 3 above, with the recommended choices where the owner named none. Not type-checked yet. Checks 256 to 268 in `apps/mobile/README.md`.

**What it is**

- A line **Post-quantum** in the wallet panel opens a screen of its own. One button makes an ML-DSA-65 key in the browser and adds one rule to the wallet: this passkey and that key together, no policy, no end, named `post-quantum`
- The rule is added by the passkey alone, under its own rule, through the same review as every other change to the wallet's rules. The review carries a note, not a caution: the ways into the wallet do not change
- Payments from that browser are then signed under the new rule and carry both signatures. A choice on the screen switches back to the passkey alone, per wallet and browser
- Removing is one press and one review. The key can also be dropped from the browser
- Security lists the key under "Ways into this wallet" as a key that never signs by itself. The lock-out guard does not count it as a way in, and it refuses to remove the passkey's own rule while only such a rule would be left

**Choices taken**

| | Choice | Taken |
|---|---|---|
| Parameter set | 44, 65, 87 | 65 |
| Verifier | the deployed one, or our own | The deployed one. Third party, MIT, stateless, no upgrade, not audited. About lists it |
| Key place | A derived from the passkey, B kept by the browser | B. A cannot be proven without a real passkey and a device |
| Passkey's own rule | kept, or removed ("require it") | Kept. Nothing can lock |
| What is signed with both | payments, or every call | Payments only |

**How it works**

- Key: the browser's own cryptography makes it, not extractable, and it is kept in the browser's database, one per wallet and passkey. No library is loaded. A browser without ML-DSA gets a plain message and nothing else changes
- On the wallet: the signer is the verifier contract plus 32 bytes, the SHA-256 of the public key. The public key itself travels with every signature (1,952 + 3,309 bytes)
- Signing: the passkey signs first, as always, naming the pair rule. The browser then signs the same digest with the ML-DSA key and the second signature is merged into the approval before it goes to the fee payer. One device prompt, no second question
- Engine (`packages/core`): `network` `postQuantum`, `rules` (`isPairRule`, `newPairRule`, `pairRulesOf`, `chooseRule` with a partner), `changes` request `add-post-quantum`, the payment pipeline's `partner`
- App: `adapters/postQuantum.ts` (the key), `adapters/stellar.ts` `signedCallWithSecondKey` (the merge), `screens/PostQuantum.tsx`
- The sponsor needed no change. It already pays for adding a rule without a policy, and takes the larger approval since the size limit was raised

**A spending limit comes first**

- A token with a spending limit is paid under its limit rule, by the passkey alone
- Reason: the pair rule covers every call and counts nothing. A payment under it would pass the limit by. Until a limit rule can need both keys (stage 4), the limit wins

**Tried on the test network (test page, simulated passkey, the sponsor's code in the page)**

| Step | Result |
|---|---|
| Add the key from the screen | Confirmed. Rules read back equal to the review, with the 32-byte key |
| Payment, both keys | Confirmed under the pair rule. Two signers in the approval: 5,261 and 344 bytes. Approval 8,280 characters. Fee charged 287,829 stroops for the first payment under the new rule, the preview had reserved 167,028 |
| Choice set to passkey alone | Confirmed under the passkey's rule, one signer, 12,738 stroops charged |
| Page reloaded, then a payment | Both keys again. The key survives a reload |
| Limit set on XLM, then a payment | Under the limit rule, one signer |
| Remove the rule, then drop the key | Confirmed, then "Not set up". Payments by the passkey alone |
| Older pair rules whose key is gone | Listed as "not in this browser", each with Remove. One was removed that way |
| ML-DSA switched off in the page | The screen says the browser cannot make the key. Payments unchanged |

**Open**

- The review's fee is the preview's, made before the second signature exists. The real fee is higher. A second preview with both signatures would fix the number
- A real passkey, a phone, other browsers
- The key is one browser's. Another device makes its own key and rule
- Wallet changes, pasted calls and site requests are passkey-only
- Stage 4 is not built: requiring the key, limit rules with both keys, a post-quantum recovery code, a key derived from the passkey
- Not type-checked

## Decisions for the owner

| | Choice | Recommended |
|---|---|---|
| 1 | When: after the deadline, or a visible slice before it | After. Owner: now, for the opt-in stage |
| 2 | Verifier for the prototype: the deployed one, or an own copy now (a cloud Rust step) | The deployed one. Taken |
| 3 | Parameter set by default: 65, 44 or 87 | 65. Taken |
| 4 | Key place: A derived from the passkey with B as the fallback, B only, or C only | A with B as fallback. Built: B only, A still open |
| 5 | A line in the README now about the proof: yes or no | Yes, one line |
| 6 | Raise the sponsor's size limit now (one number and a test) | Done 2026-12-23 at the owner's word |

## Wording

- Say "post-quantum ready". Never "quantum-safe" or "quantum-proof"
- The app can add a post-quantum key beside the passkey. The passkey still works by itself, so a wallet made with the app is protected by a P-256 passkey, with or without that key. The app says so on the screen and on the review
- Never ask anyone to move funds for post-quantum reasons. Such requests are a known scam pattern

## Not shown

- A real passkey and a real device. Both were simulated
- The PRF path (key place A) on any device
- Browsers other than the test browser. ML-DSA in the built-in crypto interface is new. Where it is missing a signing library would be needed, which is an install
- A spending-limit rule that needs both keys
- A post-quantum recovery code
- The hosted sponsor. The one tried ran in the test page with the same code
- The verifier's own tests and build. Only its source and its deployed interface were read

## Sources

- [CAP-0087](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)
- Foundation's developer pages: [Quantum Readiness](https://developers.stellar.org/docs/build/quantum-readiness), [Choosing an ML-DSA setup](https://developers.stellar.org/docs/build/quantum-readiness/choosing-a-setup), [Adding ML-DSA to an existing account](https://developers.stellar.org/docs/build/quantum-readiness/upgrade-existing-accounts), [Post-quantum projects](https://developers.stellar.org/docs/build/quantum-readiness/ecosystem) (last changed 2026-12-14)
- [OpenZeppelin stellar-accounts v0.8.0](https://github.com/OpenZeppelin/stellar-contracts/tree/v0.8.0/packages/accounts) and feature request [#1014](https://github.com/OpenZeppelin/stellar-contracts/issues/1014)
- [Manatee Wallet's verifier](https://github.com/lightsail-network/manatee-wallet/tree/main/contracts/mldsa-verifier) and [format specification](https://github.com/lightsail-network/manatee-wallet/blob/main/spec/formats.md)
- [FIPS 204](https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf)
