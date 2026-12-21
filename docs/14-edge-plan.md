# 14 — Edge plan (work-order step 3)

Written 2026-12-21, after step 2 (Core) was completed (`12-core-plan.md`). Testnet only. **Status: the six decisions were taken on 2026-12-21, all as recommended (section "Decisions"). Slice 9, the spike, passed the same day (section "Slice 9 results"). Slices 10 (engine) and 11 (spending limit) are done: the user ran all 47 checks of the app README on 2026-12-21 and reported them as passed (section "Progress"). Slice 12 (transactions from outside) was written on 2026-12-21 after the user chose all four recommended options, and passed in the test page on the real test network. The user ran the checks of the app README up to 56 the same day and reported no failure (section "Progress"). Slice 13 (recovery code and guard) is planned (section "Slice 13 plan") and waits for five choices.**

- Scope source: "Should" in `09-hackathon-plan.md`: transactions from outside with risk flags, a spending limit, a second way in with a lock-out guard
- Not in this step: the wallet sheet, brand, About (step 4); approvals list, contacts, price (Stretch)
- Facts below were read from source on 2026-12-21: OpenZeppelin `stellar-accounts` at tag v0.8.0 and `smart-account-kit` 0.11.1. Nothing in this file was run yet, unless it says so

## Done when

- A transaction pasted from outside is previewed by the network, explained in plain words and risk-flagged before any passkey prompt. A harmless one can be confirmed, a dangerous one cannot
- A daily limit can be set per token. A payment over it is refused by the wallet's own contract, and the app says so
- A recovery code can be added. With the code and the wallet address alone, a browser that has never seen the wallet gets back in with a new passkey
- The app never builds or signs a change that leaves the wallet without a way in, and pasted transactions can never change who controls the wallet
- Every change to the wallet's rules goes through the same review as a payment: built from the network's preview, one prompt, at once after Confirm
- Unit tests cover the rule logic. The app README has numbered checks for all of it

## How the account works (read from source)

Sources: [`smart_account/storage.rs`](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/accounts/src/smart_account/storage.rs), [`smart_account/mod.rs`](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/accounts/src/smart_account/mod.rs), [`policies/spending_limit.rs`](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/accounts/src/policies/spending_limit.rs), [the account the kit deploys](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/examples/multisig-smart-account/account/src/contract.rs).

### Rules and signers

- A wallet holds numbered **rules**. A rule has a type (`Default` = any call, `CallContract(address)` = calls to that one contract, or contract creation), signers, policies, an optional expiry. A new wallet has one: rule 0, `Default`, the first passkey, no policy
- **The signer chooses the rule.** Each signature names one rule per call, and the contract checks that rule only (`do_check_auth`). A stricter rule that also matches is not looked at
  - → A limit on one rule binds a key only if that key has no freer rule for the same call
- **A rule without a policy needs every one of its signers** (`get_validated_context_by_id`: "Without policies, all rule signers must be matched")
  - → Adding a second key to rule 0 does not give a second way in. It makes every signature need both keys. **Never add a signer to a policy-free rule.** A second way in is a second `Default` rule with its own single signer
- A rule with a policy needs at least one of its signers, the policy decides the rest
- Several `Default` rules may exist side by side (no uniqueness check in `add_context_rule`). Limits: 15 signers and 5 policies per rule, names up to 20 bytes
- A rule must keep at least one signer or one policy (`NoSignersAndPolicies`, #3004)
- Every function that changes rules (`add_context_rule`, `remove_context_rule`, `add_signer`, `remove_signer`, `add_policy`, `remove_policy`, the two `update_…`, `upgrade`, `execute`) asks for the wallet's own approval. That is a call to the wallet itself, so a `Default` rule covers it
- **There is no lock-out guard in the contract.** Removing the last usable rule is accepted, and the wallet is then locked for good (`03`, "Lock-out guards")

### Spending-limit policy

- Installs only on a `CallContract` rule (`OnlyCallContractAllowed`, #3227) → one limit per token, never one for the whole wallet
- Settings: `spending_limit` (token units, i128) and `period_ledgers` (u32). One day is 17,280 ledgers. The window rolls: each payment counts for `period_ledgers` after its own ledger
- Counts `transfer` only, by its third argument. **Any other function signed under that rule is refused** (`NotAllowed`, #3223), so `approve` cannot slip through a limit rule
- Over the limit → `SpendingLimitExceeded` (#3221), already in the network's preview
- At most 815 counted payments per window (`HistoryCapacityExceeded`, #3224)
- `get_spending_limit_data(rule id, wallet)` returns the limit, the period and the counted payments → the app can show what is left
- `set_spending_limit` changes the amount, with the wallet's approval. The period cannot be changed, only set again with a new rule
- State lives in the shared policy contract, keyed by wallet and rule

### Contracts on testnet

| Piece | Address | Code hash, read back 2026-12-21 |
|---|---|---|
| Spending-limit policy | `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5` | `9bc17db0…dc8189`, the v0.8.0 build |
| Ed25519 verifier | `CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4` | `60e8798d…06b477` |
| WebAuthn verifier (in use since slice 2) | `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F` | `e63a030d…d72b76` |

- All three match the kit's [deployment record](https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-stellar-accounts-0.8-2026-10-25.md). Fetched with the Stellar CLI and hashed locally
- → **No contract of our own is needed for this step.** No Rust, no deployment
- The kit's record also reports a rehearsal on testnet: a 5 XLM daily limit rule, a transfer under it passing, one over it failing in the preview with #3221, and an Ed25519 signer sending a payment

### What the kit gives and refuses (0.11.1)

- `kit.sign` refuses any transaction that changes the wallet's own rules. `kit.signAdmin` is the same call with that allowed, for a change that is the top-level call of the transaction and nothing else → the prepared-then-confirmed signing from slice 4 can be reused with one switch
- The kit builds rule changes: `kit.rules.add / remove`, `kit.signers.*`, `kit.policies.*`, and encodes the spending-limit settings
- When several rules match, the kit prefers the specific one over `Default`, and gives up when it cannot decide. It accepts a function that names the rule → **the engine will always name the rule itself**, so the choice is ours, tested, and shown in the review
- `kit.signers.addPasskey(rule, …)` adds to an existing rule → not usable for a second way in (see the both-keys trap above)
- A passkey that was added later can sign in from the kit's stored record when it is marked as a secondary key with its rule number and the wallet's creation facts. On a browser without that record the kit cannot find the wallet from the passkey alone, because the address is derived from the *first* passkey
- The exported helper for signing with a plain key (`signAuthEntryWithSigners`) refuses rule changes. The kit's own route for that (`multiSigners.adminOperation`) submits by itself and needs a connected passkey → recovery with a code needs a small signing routine of ours (the digest and payload formats are in the kit's source)

## Design

### A. Transactions from outside

- **Intake: paste only.** Accepted: a transaction envelope in base64, a bare contract call in base64, or a `web+stellar:tx?xdr=…` link. Reading a QR code with the camera is left out (decision 6)
- **The wallet never signs the pasted envelope.** A smart wallet cannot be a transaction's source. The wallet takes the one contract call out of it, lets the network preview that call with the fee payer as source, and signs only its own approval. The screen says so
- Refused at intake, with a reason: more than one operation, an operation that is not a contract call, a contract upload or creation, an approval "by the sending account"
- Review, built from the preview as for payments: what is called, on which contract, with which arguments, what the preview says leaves the wallet, which further calls the approval covers
- **Risk rules** (engine, unit-tested), worst level wins:

| Finding | Level |
|---|---|
| The call changes this wallet's rules, signers, policies or code, or uses `execute` | STOP, no Confirm (decision 4) |
| The preview needs an approval from an address that is not this wallet | STOP: "needs a signature this wallet cannot give" |
| `approve` of more than the balance, or of a very large amount | STOP: unlimited approval |
| `approve` that stays valid longer than about 30 days | caution |
| `approve` to any spender | caution, with the amount and the end date in plain words |
| Contract is not a listed token and not this wallet | caution: "the wallet cannot explain this call", raw function and arguments shown |
| The approval covers further calls below the top one | caution, each one listed |
| Tokens leave the wallet in the preview although the call is not a transfer | caution, with the amounts |
| `transfer`: the existing payment rules (most of the balance, memo needed, account missing, token address) | as today |
| The preview fails | "would fail", nothing to confirm |

- **Examples for testing and the demo:** the intake screen offers "Try an example" (a small approval, an unlimited approval, a call that adds a signer), built for the open wallet and labelled as examples. Nothing is sent by choosing one
- What can be confirmed depends on who pays (decision 3): the sponsor pays only for what its rules name

### B. Spending limit

Two models. The difference is whether the passkey keeps a rule that is free of the limit.

- **L1, limit beside the main rule (recommended for the hackathon)**
  - Per token, one more rule: `CallContract(token)`, the passkey, the spending-limit policy, 17,280 ledgers
  - The engine names that rule for every `transfer` of that token, and rule 0 for everything else
  - The app reads what is left of the limit and says so before the prompt. A payment over the limit that is signed anyway is refused by the contract, in the preview that carries the signature, and the app names that refusal (slice 9 results)
  - Setting and removing the limit is a rule change, signed with the same passkey under rule 0, through the normal review
  - **Honest limit of L1:** the passkey still has rule 0. Software other than this wallet could sign a transfer under rule 0 and skip the limit. L1 guards against mistakes and against anything signed through this wallet. It does not stop someone who holds the passkey and brings their own software. The app and the demo must say "the wallet's contract refuses it", not "nobody can exceed it"
- **L2, locked limit (stronger, later)**
  - The passkey is taken off the `Default` rule. It keeps only the limited token rules. A different key holds `Default`: the recovery code from section C
  - Then the passkey cannot exceed the limit with any software, and it cannot approve, change rules or sign unknown calls. Raising the limit needs the recovery code
  - Costs: depends on C being built first, every other feature needs the code at hand, and a mistake here locks the wallet. Proposed as an opt-in "Lock the limit" after C works, if time is left
- Either way: receiving, test funds and `claim` are untouched (none needs the wallet's approval). "Use the whole balance" shows the limit when it is lower

### C. A second way in

- **R1, recovery code (recommended):** a plain Ed25519 key made in the page, on its own `Default` rule, checked by the Ed25519 verifier above
  - Add: Settings → "Add a recovery code" → the page makes the key, shows it once together with the wallet address, asks to have part of it typed back → rule change signed by the passkey. The code is never stored and never sent
  - Use: first screen → "Recover with a code" → wallet address and code → the page checks on the network that this code is a way into that wallet → "Create a new passkey" (the one device prompt) → a new `Default` rule for the new passkey, signed in the page by the code → the wallet opens. Then offered: remove the lost passkey's rule
  - Format (decision 5): the standard Stellar secret-key form, shown in groups of four. Any Stellar tool can then use it, so getting back in does not depend on this app
  - The code is as powerful as the passkey and is not protected by a device. The screen says so: keep it offline
- **R2, a second passkey:** same mechanics, a new `Default` rule with a passkey made on this device or on a security key or phone the browser offers. Cheap once R1's pieces exist. A passkey made on a different computer needs its public key carried over, which is not planned
- **Finding the wallet again with an added passkey:** works on the browser that added it. On another browser the address must be typed once (or the recovery flow used). Possible improvement, to try in the spike: store the wallet address in the passkey's own user ID, which the browser hands back at sign-in **(unverified)**

### D. Lock-out guard

The contract has none, so the app must hold it. Pure functions in the engine, fed with the wallet's rules as read from the network:

- A **way in** = a `Default` rule, no policy, no expiry, exactly one signer
- Refuse to build: removing the last way in · removing the last way in whose key is present now, unless the change is signed in the recovery flow after a new passkey rule was added · adding a signer to a policy-free rule · a policy or an expiry on a `Default` rule · taking the passkey off `Default` (L2) while no recovery code rule exists
- Every rule change is previewed, and the review lists the result: "After this change the wallet can be opened by: …"
- After confirmation the rules are read again and compared with what was promised
- Pasted transactions never get this far: any rule change from outside is STOP (section A)
- The guard lives in the app. Another app or a raw transaction can still lock the wallet. A guard inside the contract needs a contract of our own, which stays a later decision (`03`, "What we take from it")

### E. Fee sponsor

Today the sponsor pays for a transfer, a wallet creation and a claim. This step needs more, each as narrow as the existing rules (one approval, by the wallet, for exactly the call):

- `add_context_rule` and `remove_context_rule` on a wallet that runs the approved code, called on itself
- `approve` on a listed token (decision 3)
- Nothing else. Other pasted calls can be reviewed everywhere, and confirmed only where the test fee account pays (the development build)
- The request limit and the fee limit stay as they are. Costs are measured in slice 9

## Slice 9 results (the spike, 2026-12-21)

Run in the test page against the real test network, with a simulated passkey and the test fee account. No app code was changed. One funded test wallet was used and left as it was found: one rule, the first passkey.

**Everything the plan depends on works.** Three findings change the design, marked →.

### Spending limit

- A rule `CallContract(XLM)` with the passkey and a 5 XLM daily limit was added through `kit.signAdmin` and the fee payer: one approval, no further calls under it, one prompt. `kit.sign` refused the same transaction before any prompt
- A 2 XLM payment passed. With no rule named, the library chose the limit rule by itself. Naming the rule from our side works too
- A further 4 XLM payment under the limit rule was **refused, at no cost**. A 2 XLM payment after it passed. The policy's count matched: two payments, 4 XLM
- → **The first preview does not show the refusal.** Policies run only when a signature is checked, and the review's preview has none yet. The refusal comes in the preview that carries the signature, which is after the passkey prompt. So the app must check the limit itself before the prompt, from `get_spending_limit_data`, and keep the contract's refusal as the backstop
- → **The refusal is reported as a general "authorization failed".** The policy's own code, #3221, is only in the preview's diagnostic events. The network adapter and the sponsor have to read it from there to name the reason
- The same 4 XLM payment signed with rule 0 named **went through**: the limit of L1 is exactly as section B says
- `approve` on XLM signed under the limit rule was refused with #3223
- Removing the rule also removed the policy's record. A 6 XLM payment passed afterwards

### Recovery code

- A plain key on its own `Default` rule was added with the passkey
- **Our own signing routine works**: about twenty lines, the two hashes and the payload as in the kit's source, plus `buildAuthorizationEntryPreimage` from the Stellar SDK. A new `Default` rule for a new passkey was added with the code as the only signer, with no device prompt
- Refused, at no cost: the same change signed by a key that is not on the rule, and signed by the right key with the wrong rule named
- The rule change was built without a connected wallet, through the kit's contract client package
  - That package comes with the kit and is already in the lockfile, but the app does not name it as a dependency of its own. It will have to, or the arguments are encoded by hand. Settled in slice 13

### A passkey added later

- A passkey can be made outside wallet creation with the passkey library the app already uses. Public key and signer came out in the form the wallet expects
- **The wallet address travels in the passkey.** The new passkey's user ID was set to the wallet's address plus random bytes, 40 bytes. At sign-in it came back, and the address was read from it. Checked with the simulated passkey only. Real devices: **(unverified)**
- **Sign-in with the added passkey works from the network's facts alone**: address from the passkey, creation ledger from rule 0's own record, the creating transaction found by address in that ledger, a record written for the kit (secondary key, its rule number, the creation facts). The kit's checks passed and the wallet opened with one prompt
- → **A passkey added later is not on the limit rules.** Its payment went out under its own `Default` rule, past the limit. Recovery must also put the new passkey on every limit rule (adding a signer to a rule that has a policy is safe), or set the limits again

### Found on the way, in code from step 2

- The app finds a wallet's creation by the ledger in which the wallet's main record last changed. **Any rule change moves that ledger.** After the changes above the first guess was wrong, and the search succeeded only through its second guess, the public lookup service
- Rule 0's own record still carried the creation ledger. → Use it as the first guess, from slice 10 on, before the app can change rules at all

### Fees paid by the fee account

| Transaction | XLM |
|---|---|
| Add a limit rule | 0.131 |
| First payment under a limit rule | 0.273 |
| Later payments under a limit rule | 0.032 (0.0013 without a limit) |
| Add the recovery-code rule | 0.061 |
| Add a passkey rule, signed by the code | 0.223 |
| Remove a rule | under 0.002 |

- All within the sponsor's limit of 0.5 XLM per request. A payment under a limit costs the sponsor about 24 times a plain one, because the policy stores each counted payment

### Other

- Listing a wallet's rules through the kit took about 2 seconds and was complete each time
- Not covered by the spike: a real passkey, the sponsor (its new rules are not written), the prepared-then-confirmed signing with `signAdmin` (same hook as `sign`, shown only by a direct call)

## Changes per package

- **`packages/core`**
  - `rules` (new): the wallet's rules as plain data, ways in, the guard checks, which rule to name for a call, what is left of a limit
  - `decode`: call kinds beyond transfer (approve, rule change, unknown), nested calls, the result of a rule change in plain words
  - `risk`: the table in section A
  - `pipeline`: one pipeline for any single call, with payments as the first case. Today it is written for transfers
  - `intake` (new): pasted text → one contract call, or a refusal with a reason
  - `errors`: over the limit, cannot explain, needs another signature, would lock the wallet
- **`apps/mobile`**
  - Adapters: read rules and limit data, build rule changes, `signAdmin` behind the existing prepared signature, the signing routine for the recovery code, passkey creation outside wallet creation
  - Screens: Settings (limits, ways in), Paste a transaction, Recover with a code. Send shows the limit
- **`services/api`**: the rules in section E, with unit tests
- **Dependencies: nothing new to download.** Ed25519 signing is in the Stellar SDK the app already ships. The kit's contract client package may have to be named in the app's own dependency list (slice 9 results)

## Slices

Numbering continues from `12-core-plan.md`. Each slice ends with checks in the app README, run in the test page first, then with a real passkey.

| # | Slice | Proves or delivers | Depends on |
|---|---|---|---|
| 9 | **Spike, no screens. Done 2026-12-21** | On testnet from the test page: a limit rule set through `signAdmin` and the fee payer, a payment over it refused with #3221, the engine naming the rule, a recovery-code rule added, a rule change signed by the code with our own routine, a passkey made outside wallet creation signing in, the address-in-user-ID idea. Fees measured. Every "unverified" below is settled here | nothing |
| 10 | **Engine: rules, guard, one-call pipeline. Done 2026-12-21** | `rules`, wider `decode` and `risk`, the pipeline for any call, the creation search fixed. Payments keep working unchanged (all 34 checks) | 9 |
| 11 | **Spending limit (L1). Done 2026-12-21** | Settings: set and remove a daily limit per token. Send shows what is left. Over the limit is refused by the contract and explained. Sponsor pays for the two rule functions | 10 |
| 12 | **Transactions from outside. Done 2026-12-21** | Paste screen, examples, risk table, STOP cases. Sponsor pays for `approve` on listed tokens | 10 |
| 13 | **Recovery code and guard. Written 2026-12-21, the user's run pending** | Add a code, recover with it on a clean browser, remove a lost passkey rule by rule (its limits go with it, choice 2A). Guard checks on every path | 10, 11 for the sponsor rules |
| 14 | **If time is left. 14a written 2026-12-21, the user's run pending. 14b planned** | 14a: a second passkey (R2). 14b: "Lock the limit" (L2), behind a spike of its own | 13 |

- Cut order if time runs short, last first: 14 → the recover-on-a-clean-browser polish in 13 → the examples in 12. Slices 11 and 12 are independent of each other after 10
- Where things run: as before. Test page on the PC with no installs, then the cloud environment with a real passkey, then the host

## Slice 11 plan: spending limit (L1)

Written 2026-12-21 after slice 10. **The owner chose all four recommended options the same day ("Build as recommended"): 1A, 2A, a Settings screen, a day only.** Built the same day, results in "Progress".

### Done when

- Settings lists every token with its limit: none, or "5 XLM a day, 3 left"
- A limit can be set: amount → review → one device prompt → confirmed → the rules are read again and compared with what the review promised
- A limit can be removed the same way
- Send shows what is left on the amount step. "Use the whole balance" stops at the limit when that is lower
- A payment over the limit is stopped at the review. The contract's own refusal can be shown on purpose (choice 1) and is then named "over the spending limit", with either fee payer
- The sponsor pays for the two rule functions and for payments under a limit
- Checks in the app README, run in the test page first, then with a real passkey

### Screens

- **Home**: the Wallet card gets a "Settings" button
- **Settings** (new): one card "Spending limits", one row per token, "Set a limit" or "Remove"
  - The card says what a limit is and what it is not, in two sentences: the wallet's contract refuses a payment through this wallet that goes over it. Someone who holds your passkey and uses other software is not held by it (the honest limit of L1, section B)
- **Set a limit**: amount field for one token → Review
- **Review of a rule change**, same layout as a payment review
  - What changes, in plain words: "Payments of XLM from this wallet: at most 5 XLM within about a day"
  - "After this change the wallet can be opened by: …", from the guard
  - Who pays the fee. Details: the call as the network previewed it, the rule the signature names, the signature's end
  - Confirm with passkey. Afterwards: "Confirmed", then "The wallet's rules are as promised" or a warning that lists what differs
- **Send**: a line under the amount field ("Daily limit: 3 XLM of 5 XLM left"), the capped whole-balance button, one more row in the review's details

### Engine

- `pipeline/flow`: one more optional step, **verify**, that runs after the network confirmed and puts its finding into the state. It can never turn a confirmed transaction into a failed one
- **Rule-change flow** (new, on the shared flow). Prepare does, in this order:
  - reads the rules
  - asks the guard. A refusal ends here with "would lock the wallet" and the guard's sentence
  - refuses a second limit rule for a token that already has one
  - has the adapter build and preview the call, signed under the key's own way in
  - checks the preview: it must be exactly the expected function on this wallet, approved once by this wallet, nothing beneath it, nobody else to sign. Anything else is STOP
  - Verify reads the rules again, a few times if the network is a moment behind, and compares
- **Limits store** (new), like the balances store: per token the limit rule and what is left, with refresh. Used by Settings and Send
- `rules`: build the limit rule for a token (name "limit XLM", the signed-in key, the policy, no end), find a token's limit rule
- Payments: an intent can say "past the limit on purpose" (choice 1). The over-limit finding is then a caution with a tick box instead of a STOP
- Not checked before signing: that the previewed call's arguments describe the same rule as the review. They are opaque to the decoder (maps). The adapter builds them from the same request, and verify compares the outcome on the network

### App adapters

- Passkey adapter: build "add rule" and "remove rule" with the kit, and a prepared signature for them (`signAdmin` behind the held prompt, **(unverified)**, first thing to prove)
- Network adapter: one function that turns any previewed call into the engine's plain record (today it is inside the payment builder). Submitting reads the preview's diagnostic events and names the limit policy's refusal (#3221)
- Sponsor fee payer: maps the sponsor's new answer "over the limit"

### Fee sponsor

- New rule: `add_context_rule` or `remove_context_rule`, called on a wallet by that same wallet, one approval by that wallet for exactly this call, nothing beneath it, and the wallet runs the approved code. As narrow as the transfer rule
- A failed preview is checked for the limit policy's refusal and answered with its own code
- Unit tests for both. The status answer lists the new calls
- **The host must be redeployed** before the hosted app can set a limit. Until then the sponsor answers "not covered"

### Order of work

1. Prove in the test page: `signAdmin` behind the held prompt · the fee the network reserves for the first payment under a limit, against the sponsor's limit of 0.5 XLM · the shape of the refusal in the preview's events
2. Engine with unit tests
3. Adapters and sponsor with unit tests
4. Screens
5. Test page run with both fee payers, README checks, docs

### Risks

- `signAdmin` behind the held prompt **(unverified)**. If the kit reaches the device prompt by another road there, the prepared signature needs its own code
- The first payment under a limit was charged 0.273 XLM. What the network reserves for it is higher and was not measured. If it is above 0.5 XLM the sponsor refuses it, and the sponsor's limit has to be raised
- Slice 10 is not type-checked yet. Its checks (35 to 38) should run before or while this slice is built, so that this slice does not stand on an error
- The day is counted in ledgers (17,280). It is about a day, not exactly one. The screens say "about a day"

### Choices

1. **Showing the contract's own refusal** (the demo line in `09`)
   - A, recommended: the STOP stays. Next to it, only on this STOP, a link "Let the contract refuse it". It prepares the same payment as a caution with a tick box. Confirm opens the prompt, the contract refuses, nothing is sent, and the app names the refusal
   - B: STOP only. The demo says "the wallet stops it, and the contract would too"
   - C: no STOP, always the caution with a tick box
2. **Changing a limit**
   - A, recommended: remove it, then set a new one. Two confirmations. The count starts again, which is in line with L1: whoever can change the limit can also remove it
   - B: one confirmation through the policy's `set_spending_limit`. Keeps the count. Needs a third sponsor rule and more code
3. **Where**: a Settings screen behind a button on Home (recommended), or a card on Home itself
4. **Period**: a day only (recommended), or a choice of day and week

## Slice 12 plan: transactions from outside

Written 2026-12-21 after slice 11. **Built the same day: the user chose 1A, 2A, 3A and 4A ("Build as recommended"). Results in section "Progress".** Design: section A.

### Done when

- A pasted transaction is taken apart, previewed by the network and explained before any device prompt
- The three forms of section A are accepted: an envelope, a bare contract call, a `web+stellar:tx` link. Everything else is refused with a reason
- Every row of the risk table in section A can be seen in the app. A STOP has no Confirm button and no prepared signature
- A small `approve` on a listed token can be confirmed with either fee payer and shows on the network
- A call that changes the wallet itself is STOP, also when it sits beneath another call
- "Try an example" offers three examples built for the open wallet
- Checks in the app README, run in the test page first, then with a real passkey

### What is already there (slice 10)

- The decoder for any single call (`decodeCall`) and the risk table (`assessCall`), both unit-tested
- The shared flow (prepare, review, confirm, submit) that payments and rule changes use
- The rule choice: everything but a transfer of a limited token is signed under the key's own way in

### Intake

- Split in two, because the engine has no transaction-format reader of its own and gets none:
  - **Engine, `intake` (new):** what kind of text is this (link, base64, something else), size limits, the link's parts, and the decision "accept or refuse, and why" from plain facts
  - **Network adapter:** reads the base64 with the Stellar SDK and hands those plain facts to the engine: how many operations, what kind, the call, what else the envelope carried
- Telling an envelope from a bare call: the text must read completely as one of the two and write back to the same bytes. If it reads as both or neither, it is refused **(unverified with the SDK in use, first thing to prove)**
- Refused, each with its own sentence:
  - a secret key (the field is emptied at once, as on Send)
  - not base64, too long, or not transaction data
  - more than one operation, or an operation that is not a contract call
  - a contract upload or a contract creation
  - a fee-bump envelope
  - a link that is not `tx` (a `pay` link: "use Send"), a link for another network, a link that asks for fields to be replaced
- Never used from the paste: the envelope's source account, sequence number, fee, time limits, memo, signatures and its own approvals. The review says so in one line, and names a memo if there was one, because it is not carried over
- A link's callback address is never called. A link's message text is not shown: it comes from whoever made the link

### Flow

- A new flow on the shared one, for a call from outside. Prepare does, in this order:
  - the adapter builds the one call with the fee payer as the sender and lets the network preview it
  - decode, then the risk table with origin "outside"
  - **only when nothing blocks:** read the rules, pick the rule, get the signature ready. A blocked call never gets a prepared signature
- The balance for the "more than you hold" check is read for the token an `approve` names
- **A pasted plain payment** (a transfer of a listed token out of this wallet): choice 1
- **Who pays:** the review knows before the prompt whether the fee payer covers the call (choice 3)
- After confirmation: the result and the explorer link. No second look: there is nothing to compare an unknown call with

### Screens

- **Home:** one more button in the "Send and receive" card, "Paste a transaction" (choice 2)
- **Paste:** a tall field, "Paste from the clipboard", what was recognised ("An envelope with one contract call"), the refusal sentence if any, and "Try an example"
- **Review**, same layout as a payment review:
  - what is called, on which contract, in plain words where the wallet can read it (payment, permission to spend, a change to the wallet), raw function and arguments where it cannot
  - what leaves the wallet in the preview, and which further calls the approval covers
  - the risk notes, the tick box on cautions, Confirm with passkey
  - details: the approvals asked of the wallet, the rule the signature names, who pays, the signature's end
- **Examples** (labelled as examples, nothing is sent by choosing one):
  - a small permission: `approve` of 1 JTEST for a day → caution, can be confirmed
  - an unlimited permission: `approve` of the largest possible amount → STOP
  - a call that adds a key to the wallet: `add_signer` on the wallet itself → STOP
  - The spender in the examples is a fixed address that nobody holds the key to

### Fee sponsor

- New rule: `approve` on a listed token, four arguments, the owner is a wallet that runs the approved code, one approval by that wallet for exactly this call, nothing beneath it. The amount is not the sponsor's concern: the wallet's review is where that is judged
- Unit tests. The status answer lists it
- The host must be deployed again before the hosted app can confirm a pasted `approve`

### Engine additions

- `intake` with unit tests for every accepted form and every refusal
- The outside-call flow with unit tests: blocked calls never reach the signer, the rule is named, a closed prompt prepares again
- `risk`: two findings more
  - "the fee payer does not cover this call" (choice 3)
  - an `approve` on a token that has a spending limit (choice 4)
- `errors`: "this is not a transaction the wallet can take" with the intake's sentence

### Order of work

1. Prove in the test page: telling the forms apart · an `approve` built from pasted data, signed behind the held prompt and confirmed · the longest end date a token accepts for an allowance, so that the examples pass the preview · what the network reserves for an `approve`
2. Engine with unit tests
3. Adapter, sponsor rule with unit tests
4. Screens and examples
5. Test page run with both fee payers, README checks, docs

### Risks

- ~~Telling an envelope from a bare call depends on how strict the SDK's reader is~~ → it is strict (section "Progress", slice 12). No question to the person is needed
- ~~A token refuses an allowance that ends too far ahead~~ → the bound is about 180 days on both tokens, so the "long-lasting permission" caution (more than 30 days) can be reached
- The preview shows token movements only for standard transfer events. A contract that moves value another way is "cannot be explained", never "safe"
- An allowance is outside the spending limit by design of the limit (it counts the wallet's own transfers). The app can say so (choice 4), it cannot change it
- ~~Slices 10 and 11 are not type-checked yet~~ → their checks passed on 2026-12-21

### Choices

1. **A pasted plain payment**
   - A, recommended: hand it to the normal payment review. Recipient checks, the spending limit and the limit rule apply exactly as on Send, and a note says it was pasted
   - B: treat it as any other call. Simpler, but the recipient checks and the limit check before the prompt are missing
2. **Where the entry is**
   - A, recommended: a button "Paste a transaction" on Home, next to Send and Receive
   - B: a link on the first step of Send
3. **A call the fee sponsor does not pay for** (anything but a payment or an `approve` on a listed token)
   - A, recommended: STOP at the review, "the fee sponsor does not pay for this kind of call". It can be read, not sent. The app keeps a short copy of the sponsor's list for this, and the sponsor stays the one that decides
   - B: let the passkey sign, then show the sponsor's refusal. No copy of the list, but a device prompt for nothing
4. **An `approve` on a token that has a spending limit**
   - A, recommended: a caution that says the permission is not counted by the limit: the spender can take the amount on top of it
   - B: STOP while the token has a limit

## Slice 13 plan: recovery code and guard

Written 2026-12-21 after slice 12. **Built the same day after the user's "Build as recommended": choices 1A, 2A, 3A, 4A, 5A. Results under "Progress".** Design: sections C and D. Spike facts: "Slice 9 results", "Recovery code" and "A passkey added later".

### Done when

- Settings lists every key that can use the wallet and what each can do
- A recovery code can be added: made in the page, shown once, part of it typed back, then put on the wallet with the passkey
- On a browser that has never seen the wallet, the wallet address and the code are enough to make a new passkey and open the wallet with it. One device prompt, the one that makes the passkey
- A lost passkey can be taken off the wallet completely, including the spending limits that were set for it
- No path builds a change that would lock the wallet, and every change is reviewed, previewed and compared afterwards as in slice 11
- The demo gains a step: lose the passkey (clear the browser's data) → recover with the code → remove the lost passkey

### What is already there

- Engine: the guard (`checkRuleChange` with the keys "at hand"), ways in, `describeWaysIn`, key kinds (passkey, code, other), `compareRules`, the rule-change flow with its exact-preview check and its second look
- App: rules read from the network, the rule builder (it already builds a rule for every call with one key and no policy), the wallet-change signature behind the held prompt, Settings with its change review
- Fee sponsor: pays `add_context_rule` without a policy and `remove_context_rule`, approved once by the wallet for exactly the call. Which key made the approval is the wallet's business
  - → **No change to the sponsor is expected**, unless choice 2 goes to B
- Spike: the signing routine for the code, a passkey made outside wallet creation, the record the library needs for such a passkey

### Facts that shape the design

- A second way in is a second rule for every call with its own single key. Never a second key on rule 0 (the both-keys trap)
- **A key keeps every rule it is on.** A spending limit is a rule of its own, for one key. Removing a lost passkey's way in leaves its limit rules in place, and the lost passkey could still pay under them, up to the limit, every day
  - → "Remove this key" means: remove every rule the key is on. One transaction per rule
- **A passkey made in recovery has no limits.** The old limits belong to the old key
- The wallet's address is derived from the first passkey. A later passkey cannot lead to the address by itself, so the address must be typed at recovery, and it travels inside the new passkey after that
- **Removing rule 0 removes the app's best clue to when the wallet was created** (the creation search of slice 10 reads that rule's own record). The library checks the creation facts whenever a passkey signs in on a browser that has no record of it
  - → The new passkey carries the creation ledger next to the address (choice 5). Without that, such a sign-in depends on the public lookup service
- The code is a full key with no device protecting it. Whoever reads it owns the wallet

### Adding a code (Settings)

- New card **Ways into this wallet**: one line per key. "This passkey: can open the wallet (rule 0), spending limit on XLM (rule 4)" · "A recovery code: can open the wallet (rule 3)" · "Another passkey: …"
- **Add a recovery code** → three steps before anything is signed
  1. What it is: a second key for when the passkey is lost. As powerful as the passkey. Keep it offline
  2. The code, shown once: the standard secret-key form in groups of four, with the wallet's address, which is needed together with it. A line that it is not stored anywhere and cannot be shown again
  3. Two of the groups are typed back
- Then the usual change review: "Adds a recovery code. After this the wallet can be opened by: the passkey you are using now · a recovery code". Confirm with passkey, second look
- The code becomes a way in only after it was shown and checked. If the change fails, that code is void and the page says so
- One code at a time. To replace it: remove it, then add a new one
- **Remove the recovery code**: allowed while the passkey is at hand, with a caution that only one way in is left

### Recovering (first screen)

- **Recover with a code** → wallet address and code. The code field hides what is typed and is emptied when the screen closes
- **Check**: the page reads the wallet's rules and looks for a way in that this code holds. Nothing is signed, nothing is created. If there is none: "This code does not open this wallet", with the three likely reasons (address, code, the code was removed)
- A review: the wallet's address, who can open it now, and what will be added: a new passkey on a rule of its own
- **Create a new passkey**: the one device prompt, first thing after the press. Then, with no further prompt:
  - the guard is asked, with the code and the new passkey as the keys at hand
  - the rule is built and previewed. The preview must be exactly that call on that wallet, approved once, nothing beneath it
  - the code signs in the page, the fee payer submits
  - the rules are read again and compared
  - the passkey's record is written for the library and the wallet opens
- If something fails after the passkey was made: the passkey is kept for as long as the screen is open and **Try again** reuses it. An unused passkey left on the device is harmless
- After it: Home with a notice. "The old passkey can still use this wallet. If it is lost, remove it in Settings"

### Removing a key

- In **Ways into this wallet**, a key that is not the one in use has **Remove this key**. It walks through the rules the key is on, the limit rules first, each with its review and one device prompt
- The review of a limit rule says what goes: "This removes the limit of 5 XLM a day that was set for the other passkey. Your passkey has no limit on XLM. Set one under Spending limits"
- The guard refuses to remove the key in use, also when a code exists: a code cannot prove here that it still works

### Guard, on every path

| Path | Keys at hand | What the guard adds |
|---|---|---|
| Settings: limits (slice 11) | the passkey | unchanged |
| Settings: add a code | the passkey | one code at a time |
| Settings: remove a rule or a key | the passkey | never the last way in, never the way in of the key in use |
| Recovery | the code, the new passkey | the new rule must be a way in for the new passkey alone |
| Pasted from outside (slice 12) | none | every wallet change is STOP |

- A caution, not a refusal: removing the code or the other passkey leaves one way in
- The guard lives in the app. The contract has none (section D)

### Handling the code

- Made in the page with the SDK the app ships. Kept in the screen's memory only: no storage, no network, no log
- Error texts are scrubbed of anything shaped like a secret key before they are shown or copied
- Tracked files and tests never hold a code. Tests make a throwaway key when they run

### Engine additions

- `rules`: the rules of one key, all keys of a wallet with what each can do, the two new rule shapes (a code, a later passkey)
- `changes`: requests "add a way in" and "remove a rule", their sentences and cautions
- `recovery` (new): the input checks, the port (key of a code, make a passkey, build and preview, sign with the code), the flow from "check" to "opened"
- `errors`: "this code does not open this wallet". The scrub above
- `session`: one more way to become signed in

### App and sponsor

- Adapters: the code (make, read, sign an approval with it), a passkey made outside wallet creation with the address inside it, the record for the library, a rule change built without an open wallet (choice 4)
- Screens: the card in Settings, Add a recovery code, Recover with a code, the notice on Home
- Sponsor: nothing new expected. To prove: it pays a rule change that the code approved (0.22 XLM in the spike, under its 0.5)

### Order of work

1. Prove in the test page, on a throwaway wallet made for this: a code rule added through the app's own change flow · the passkey rule built by hand, approved by the code and paid by the sponsor · the wallet opened on an emptied browser · rule 0 removed, then a sign-in on an emptied browser again (choice 5)
2. Engine with unit tests
3. Adapters, screens
4. The whole path in the test page with both fee payers, then checks 57 onwards in the app README, a demo line in `09`

### Risks

- A real passkey is not covered until the user's run: whether the device hands back the address stored in the passkey, and whether it accepts a passkey made outside the library's own routine **(unverified)**
- ~~Whether the library opens a wallet whose rule 0 is gone~~ → it does, proven in the test page (see "Progress")
- The code is typed into a web page. A look-alike site could ask for it. The app can only say: this address, nowhere else
- Until the lost passkey's rules are removed, it works. The notice after recovery is the only thing that says so
- Recovery makes several requests in a row. The sponsor's request limit must allow them
- Decision 5 makes the code readable by any Stellar tool. Signing a wallet approval with it still needs a tool that knows this wallet's signature format

### Choices

1. **The old passkey after a recovery**
   - A, recommended: the wallet opens, a notice points to Settings, and the old key is removed there, rule by rule, each with a review and a device prompt
   - B: a tick box on the recovery screen, "the old passkey is lost", and the code removes it in the same go with no further prompt. Faster. More is signed by the code without a review of its own
2. **Spending limits of the old key**
   - A, recommended: they go with the old key, and limits are set again for the new passkey. Counting starts again. Built from what exists, and the sponsor stays as it is
   - B: move them: put the new passkey on the limit rules and take the old one off. Keeps the count. Needs two more wallet functions built, guarded and paid by the sponsor
3. **Copying the code**
   - A, recommended: a Copy button, with a line that other apps can read the clipboard, plus the typed-back check
   - B: no button. The code is shown and can be written down
4. **Building the rule change in recovery, where no wallet is open**
   - A, recommended: the call's arguments are put together in the app with the SDK it already has. No change to the dependency lists
   - B: use the library's contract client. It is in the lockfile already through the library, but the app would have to name it as its own dependency
5. **Signing in with a recovered passkey on a browser that has no record of it**
   - A, recommended: included as the last part, and the first to be cut. The new passkey carries the wallet's address and creation ledger
   - B: left out. Such a browser needs the recovery code again, which makes another passkey

## Slice 14 plan: a second passkey, then "Lock the limit"

Written 2026-12-21 after slice 13. **14a built the same day (choices 1A, 2A, see "Progress"). 14b not started: it needs a go-ahead and choices 3 to 5.** Design: sections B (L2) and C (R2). Two parts that can be built and cut separately: 14a is small and reuses slice 13, 14b is the riskiest change of this step.

- **Order matters:** 14a stands on the parts of slice 13 that no real passkey has run yet (a passkey made by the app's own request, sign-in through the address the passkey carries). The user's run of checks 57, 66 and 70 should come before 14a is built, so that a fault there is fixed once and not twice

### Done when

- 14a: Settings can add another passkey, on this device, a phone or a security key, as one more key that opens the wallet. That passkey signs in on its own device with no address typed
- 14b: a passkey can be locked to its spending limits. The wallet's contract then refuses everything else that passkey signs, with any software. Unlocking needs the recovery code
- A locked passkey still opens the wallet, on this browser and on a browser that has never seen it
- No path builds a change that would lock the wallet out, and every change is reviewed, previewed and compared afterwards as before

### What is already there

- Engine: `add-code` and `remove-rule` requests with guard, exact preview and second look. `keysOf` lists each key with its rules and already labels "Another passkey". `recovery` holds a whole change signed by the code: guard, preview, code signature, fee payer, comparison
- App: `laterPasskeys.make` (a passkey that carries the wallet's address) and `laterPasskeys.open`, the hand-built `add_context_rule`, `signWithCode`, the typed code field, the removal of a key rule by rule
- Sponsor: pays `add_context_rule` without a policy and `remove_context_rule`. **Neither part needs a sponsor change**

### Facts that shape the design

- The library pins a signature to the passkey that is signed in: its request lists that one credential ([`webauthn-ops.ts`](https://github.com/stellar/smart-account-kit/blob/main/src/kit/webauthn-ops.ts), `allowCredentials`). So with two passkeys on one device, the confirm prompt cannot pick the wrong one
- A device prompt needs its own press. Making the passkey and confirming the change are therefore two presses and two prompts, the first for the new passkey, the second for the one in use
- How the library decides that a passkey may open a wallet ([`wallet-ops.ts`](https://github.com/stellar/smart-account-kit/blob/main/src/kit/wallet-ops.ts), read from the 0.11.1 source, **not run**):
  - A first passkey must be on rule 0. With rule 0 gone it is refused (seen in slice 13)
  - A passkey with a local record marked as added later is checked against the rule that record names: the rule must exist, must not be expired, and must list this passkey exactly once. **The rule's type and its policies are not looked at.** So a record that names a spending-limit rule should open the wallet
  - The same record form skips the "first passkey" check. So the wallet's first passkey should be able to use it too, once rule 0 is gone
  - → A locked passkey can open the wallet if its record names one of its limit rules. Both points are **(unverified)** until the spike
- The contract lets a key remove its own rule: the rule is checked when the call is approved, before it is removed
- Under a limit rule the policy refuses every function but `transfer` (#3223). A locked passkey cannot `approve`, cannot change rules and cannot sign a pasted call
- Permissions to spend that were given before the lock keep working. The network has no list of them, so the app cannot show them

### 14a. Add another passkey (Settings)

- "Ways into this wallet" gains **Add another passkey**. Three steps:
  1. What it is: a second key with full power over the wallet, meant for a second device. On the same device it does not help when the device is lost. It starts with no spending limits (choice 2A of slice 13)
  2. **Create the passkey**: the device prompt. The browser's own window offers this device, a phone or a security key. The new passkey carries the wallet's address and creation ledger, as in a recovery
  3. The review: "Adds a passkey: one more key that can open this wallet by itself", the keys afterwards, a caution and a tick box. **Confirm with the passkey you are signed in with**: the second prompt, pinned to that passkey
- Afterwards: second look, then how to use it: open the wallet's site on the other device and press Sign in
- A passkey that was made and then not added stays on its device, unused. The page says so and keeps the made passkey while it is open, so that going back does not make another one
- Engine: one more request, `add-passkey {key}`. Refuses a key that is not a passkey and a key that is already on the wallet. Adding a way in never needs the guard's refusal, the usual check still runs
- Removing it later: exists (slice 13)

### 14b. Lock the limit (Settings)

- **What the lock is:** the passkey in use gives up its rule that allows everything and keeps its spending-limit rules. From then on the contract accepts from this passkey only payments of limited tokens within their limits. The recovery code keeps full power. Other passkeys are not touched: the lock is per passkey
- **Offered only when** the wallet has a recovery code and this passkey has at least one limit
- **Lock:** Settings → "Lock this passkey to its limits" → a page that lists exactly what this passkey can do afterwards (per token: the limit, or "cannot be paid by this passkey") and what needs the code from then on (changing limits, keys, permissions, pasted transactions, unlocking) → **the recovery code is typed** → review → the change is sent → second look
  - The change is one `remove_context_rule` of the passkey's own way in
  - Signed by the code (choice 3). That proves on the network, at the moment the passkey gives up its power, that the code opens the wallet
- **Locked state in the app**
  - Home: a notice, "This passkey is locked to its spending limits"
  - Send: as today for a token with a limit. A token without one shows STOP: this passkey cannot pay it while locked
  - Paste a transaction: STOP, with the same reason. Nothing is prepared for signing
  - Settings: the keys list shows the lock. Setting and removing limits, adding and removing keys are off, each with the line "Unlock first". The one action is **Unlock with the recovery code**
- **Unlock:** the code is typed → review → one `add_context_rule` that gives this passkey a way in again, signed by the code → second look. No device prompt. The limit rules were never touched, so counting goes on
- **Opening a locked wallet:** before every open, the app picks the rule its record names: the passkey's way in when it has one, else one of its limit rules. On a browser with no record, the two sign-in searches accept a limit rule in place of a way in. This is built and proven before the lock button exists, because a lock without it would leave a wallet that cannot be opened by its passkey
- **Guard, added:** refuse a lock when no code rule exists, when the typed code is not that rule's key, when the passkey would keep no rule at all, and when the passkey shares a rule with another key. The existing rule stays: the way in of the key in use is never removed by a change that key signs
- **What the lock does not do, said on the page**
  - Whoever has the recovery code has full power. The code is typed into the page at every lock and unlock, which is the moment to be careful
  - If the code is lost while locked, nothing can ever be changed again. Payments within the limits go on
  - Earlier permissions to spend keep working
  - The limit is per day and per token. Someone with the passkey can still spend that much every day

### Engine additions

- `changes`: `add-passkey`
- `rules`: `lockOf(rules, key)` → open, locked (with the limit rules) or no key. `keysOf` entries gain it. `chooseRule` already answers "no rule" for a locked key
- `lock` (new, small): lock and unlock as changes signed by the code. The shared steps (guard, exact preview, code signature, fee payer, comparison, retry that sends nothing twice) move out of `recovery` into one routine that both use, with recovery's tests kept as they are
- `risk`: "this passkey is locked to its limits" as a STOP for payments of a token without a limit and for any other call
- `pipeline` and `outside`: a key with no rule for the call stops at the review. Today that case is left to the library
- `errors`: "locked to its limits". Unit tests for every refusal, written before the screens

### App and sponsor

- `kitAccount`: one routine that names the record's rule from the rules as read, used by restore, sign-in, recovery and after lock or unlock
- `stellar`: hand-built `remove_context_rule`. Everything else exists
- Screens: one more step in Settings for 14a, a lock page, an unlock page, the notices
- Sponsor: nothing. Dependencies: none

### Order of work

1. 14a engine and tests, then its screen, then the test page with both fee payers
2. **Spike for 14b, no screens, on a new throwaway wallet:** a record that names a limit rule opens the wallet. The first passkey opens it that way with rule 0 gone. Sign-in on an emptied browser finds the wallet through a limit rule. A payment under the limit signs and confirms with no way in left. A `remove_context_rule` built by hand and signed by the code is accepted. If one of these fails, 14b stops here and the plan says so
3. Opening made lock-aware, no lock button yet. All earlier checks still pass
4. 14b engine and tests, then the screens, then the test page: lock, pay under the limit, each STOP, reload, sign-in on an emptied browser, unlock, a wrong code, a closed page between send and second look
5. Checks 73 onwards in the app README, the user's run with a real passkey

### Risks

- 14b changes how every passkey opens the wallet. A fault there shows as "cannot sign in", on wallets that were never locked too. Step 3 exists to catch that before anything can be locked
- The two library facts above are read from source and not run
- A locked wallet whose code is lost stays limited for good. The app can say it, it cannot prevent it
- A second passkey on a phone needs the browser's cross-device prompt. Not run on any device so far **(unverified)**
- The lock is per passkey. A wallet with a second passkey that is not locked is only as limited as that passkey. The keys list shows it, the lock page must say it
- Time: 14b is about three times the work of 14a, and steps 4 (Shell) and 5 (Submission) of the work order are still ahead

### Choices

1. **What to build now**
   - A, recommended: 14a only. Decide on 14b after the Shell step, when the demo is whole
   - B: 14a, then the spike for 14b (step 2 above), then decide
   - C: both parts, in the order above
   - D: neither. Go to the Shell step
2. **Where a second passkey may be made**
   - A, recommended: anywhere the browser offers, this device included. The page says that a passkey on the same device does not help when the device is lost
   - B: not on the device that holds the passkey in use. Enforces the point. It cannot be tried with one computer alone
3. **Who signs the lock** (14b)
   - A, recommended: the recovery code. The network itself then shows that the code works, at the moment it becomes the only key with full power. No device prompt
   - B: the passkey, after the typed code was compared with the wallet's rules in the page. One device prompt. The code is checked, but not used
4. **Changing a limit while locked** (14b)
   - A, recommended: unlock, change, lock again. No new kind of change
   - B: limit changes signed by the code. Fewer steps for the person, one more hand-built change with a policy in it
5. **A token without a limit when locking** (14b)
   - A, recommended: the lock is allowed, and the page lists that token as "cannot be paid by this passkey"
   - B: the lock is offered only when every listed token has a limit

## Progress

- **Slice 9 — done 2026-12-21.** Results above
- **Slice 14a (another passkey) — written 2026-12-21, passed in the test page on the real test network. The user's run is pending** (checks 73 to 82 in `apps/mobile/README.md`). **14b ("Lock the limit") is not started.** Not type-checked yet
  - Started on the user's "start slice 14" with no choices named. Taken as the recommended ones: 1A (14a only, 14b decided later) and 2A (the passkey may be made anywhere the browser offers). Choices 3 to 5 belong to 14b and stay open
  - The continuous-integration run before this was clean: tests, type check of slices 10 to 13, audit
  - Engine: one more request in `changes`, `add-passkey`. It refuses a key that is not a passkey and a key that is already on the wallet in any rule. The new passkey gets a rule of its own, never a place on an existing rule. One caution to tick. 330 unit tests pass (327 before)
  - App: the screen "Add another passkey" (what it is for, then the device prompt), a routine that reads what the new passkey must carry before the press, so that the press opens the device prompt at once. A passkey that was made and not yet added is kept while Settings is open and offered again, so that going back makes no second one
  - No dependency added. The fee sponsor is unchanged
  - Run in the test page, simulated passkey, real test network, with the in-page sponsor and with the test fee account
    - A closed first prompt: nothing made, the button is back
    - Make, review, cancel, come again: "A passkey is waiting", no prompt, the same review
    - A closed confirm prompt gets the same change ready again. Confirm: one prompt, **pinned to the passkey that is signed in** (the request lists that one credential, read from the request itself). Second look agrees
    - Sign-in with the new passkey on an emptied browser: opens in about 3 seconds, one prompt. A payment with it names its own rule and confirms
    - Adding one more while signed in with an added passkey works: its record knows the creation ledger
    - Removing the added passkey again: one review, one prompt, gone from the list
    - 375 px wide: no screen scrolls sideways. No error in the browser console
  - Not covered, known
    - A passkey on a second device (phone through the browser's cross-device prompt, security key) **(unverified)**: the test page has one simulated device
    - Everything with a real passkey **(unverified)**, as for slice 13
    - Several other passkeys read alike in Settings and in a review ("Another passkey"). They are told apart by rule number only
- **Slice 13 — written 2026-12-21, passed in the test page on the real test network. The user's run is pending** (checks 57 to 72 in `apps/mobile/README.md`). Not type-checked yet: check 57 is the first type check of this code
  - Choices taken by the user: 1A, 2A, 3A, 4A, 5A
  - The open points of the plan, proven first, on a throwaway wallet with a simulated passkey
    - **The library opens a wallet whose rule 0 is gone.** A passkey that was added later is accepted from a local record that names its rule. The library reads that rule and wants exactly one key on it: this passkey
    - **A passkey made outside the library's own routine is accepted**, as long as its record carries the wallet's creation facts. The creation is found from the wallet's address, without the first passkey
    - **The address travels in the passkey.** Its user ID is 45 bytes: a format byte, the wallet's contract ID, the creation ledger and 8 random bytes. The device hands it back at sign-in, and the wallet opened from an emptied browser in 2 to 3 seconds. With a real passkey this is still **(unverified)**
    - A rule change built by hand with the SDK and signed by the code was accepted by the wallet's contract. A random key was refused at the preview. The signature on the network names the code's rule
  - Engine
    - `recovery`: reading a typed code (spaces, dashes and lower case are fine; a wrong length, a wrong character and "not a code" each get their own sentence, and none repeats what was typed), the code in numbered groups, which groups to ask back, and the recovery itself. Check: the address must be a wallet made from the approved code, and the rules read from the network must list the code as a key that opens the wallet alone. Confirm: the passkey is made first, inside the press. Then rules are read again, the guard is asked with the code and the new passkey as the keys at hand, the preview must be exactly one `add_context_rule` on the wallet with nothing beneath it, the code signs, the fee payer sends, the rules are read again and compared, and the wallet is opened
    - A failed try keeps the passkey while the page stays open, so the device is not asked twice. A try after a confirmed change sends nothing again: a passkey that is already in the rules is used as it is
    - `keys`: one entry per key with what it can do and the order in which its rules go: limit rules first, its way in last. A key that shares a rule with another key gets no removal order
    - `changes`: two more requests. "Add a code" refuses a key that is already there and a second code. "Remove a rule" says in a sentence what the key loses, and cautions when a way in goes or when one is left
    - `errors`: "this code does not open this wallet", "not a wallet", "not visible yet", "this passkey is no longer a key of its wallet". **Every error's details are now cleared of anything shaped like a secret key**, in one piece or in groups
    - `session`: a wallet opened by a recovery is taken over as signed in
    - 327 unit tests pass (282 before). Codes in tests are made at run time
  - App
    - Screens: "Ways into this wallet" in Settings, the three steps of adding a code (explain, show, type two groups back), "Recover with a code" from the first screen, a notice on Home after a recovery
    - The code lives in the screen's memory while it is shown, and in the engine's memory between check and confirm. It is not stored, not sent and not logged. The typed-back check happens in the page
    - The creation search takes a wallet address and tries, in order: the ledger the passkey carries, the first rule's record, the instance record, the lookup service by passkey, the lookup service by address. A match is the transaction that created exactly this address
    - A later passkey's public key is read from the browser's direct answer, or from the device's own record when the browser gives none. Both ways were run
    - No dependency added. The fee sponsor is unchanged: it pays `add_context_rule` without a policy and `remove_context_rule` since slice 11
  - Run in the test page, simulated passkey, real test network, with the test fee account and with the in-page sponsor
    - Adding a code: wrong groups refused, "Show the code again" shows the same code, review with a caution and a tick box, one prompt, second look agrees. A second code is refused
    - Recovery screen: empty fields, an account address, a code with groups missing, a code of another wallet and a token contract's address are each refused with their own sentence and no prompt. The right code, typed in groups and lower case, gives the review in about a second
    - A closed device prompt: nothing sent, the button is back. A sponsor that could not be reached after the passkey existed: "Try again" finished the recovery with no further prompt
    - Recovery: one prompt, the one that makes the passkey. 5 to 11 seconds to the open wallet. A payment with the new passkey names its rule and confirms
    - Removing the earlier passkey: its limit rule first, then its way in, two reviews, two prompts. Removing the way in of the passkey in use is refused by the guard before anything is built, and Settings offers no button for it
    - The removed passkey at sign-in: "This passkey is no longer a key of its wallet", wallet stays closed, no record left behind
    - Sign-in on an emptied browser with the first passkey, with a recovered passkey, and with a recovered passkey after rule 0 was removed: all open the wallet with one prompt
    - 375 px wide: no screen scrolls sideways. The code shows as four rows of four groups, the last row with two. No error in the browser console
  - Found and fixed on the way
    - A cut-off code was reported as "not a code" or as "mistyped" depending on its last character. It now has its own answer, which names the count
    - The library's refusal of a removed passkey showed as "the wallet failed a safety check". It has its own explanation now
  - Not covered, known
    - Everything with a real passkey **(unverified)**: the address handed back at sign-in, a passkey made by the app's own request, the public key of that passkey
    - The typed-back check proves two groups of fourteen. A mistake in another group shows at the first recovery, as "a character is wrong", because the code checks itself
    - A recovery that is started over after the device prompt leaves an unused passkey on the device
    - A key that shares a rule with other keys is listed and cannot be removed here
    - The copy button could not be tried in the test page, which has no clipboard permission. The refusal path was seen, the success path was not **(unverified)**
- **Slice 12 — done 2026-12-21.** Written and passed in the test page on the real test network. The user then ran the checks of `apps/mobile/README.md` up to 56 and reported no failure. Not stated: the result of the type check, where the checks ran, and whether the hosted sponsor was deployed again
  - Choices taken by the user: 1A, 2A, 3A, 4A
  - The open points of the plan, proven first
    - **The SDK's reader is strict.** A whole transaction reads only as a transaction, a bare call only as a call, and data with bytes left over is refused. So the three forms cannot be mistaken for one another. A bare call may come as a whole host function or as just contract, function and arguments: both are taken
    - **How far ahead a permission may end:** up to 3,110,400 ledgers after the latest one (about 180 days), on XLM and on JTEST alike. Beyond that, and for an end in the past, the preview fails (JTEST error 102, XLM error 9). The largest possible amount previews without error, so the unlimited case must be stopped by the wallet, not by the token
    - What the network reserves for an `approve`: about 0.10 XLM for a day, 0.16 for 30 days, 0.49 for the longest. All under the sponsor's 0.5 XLM
    - An `approve` built from raw call data, signed under rule 0 and sent: confirmed, and the token's `allowance` reads the amount back
  - Engine
    - `intake`: what was pasted (secret key, link, data, none of these) and, from plain facts, whether the wallet takes it. Refused with a sentence each: not base64, too long, unreadable data, a fee-bump wrapper, no operation, more than one, a contract upload or creation, an operation that is not a contract call, a `pay` link, another kind of link, a link without data, a link for another network or naming none, a link that wants fields replaced. Text shaped like a secret key is refused even with a letter wrong, because it is also valid base64
    - `outside`: the flow for a call from outside. The preview must be of the very call that was pasted. Decode and risk rules run first, and **a signature is prepared only when nothing blocks**. A plain payment of a listed token out of this wallet is not taken here: the screen hands it to the payment review (choice 1A)
    - `risk`: three more findings. "The fee sponsor does not pay for this kind of call" (STOP, choice 3A), "Your spending limit does not count this permission" (caution, choice 4A), and a caution for a transfer of a token that is not on the list
    - `errors`: "not a transaction the wallet can take"
    - `limits` (found on the way, see below): a read that fails is made once more from the list, and a refresh asked for during a read is followed by one more read
    - 282 unit tests pass (251 before): intake 12, outside 15, limits 2, sponsor rules 2
  - App
    - Adapter: pasted data is read with the SDK in one place, into plain facts. Of the paste only contract, function and arguments are used. The call is rebuilt and previewed like a payment
    - Paste screen behind a **Paste a transaction** button on Home (choice 2A): field, paste from the clipboard, what was recognised, the refusal sentence, three examples built for the open wallet (a small permission, an unlimited one, a new key for the wallet). The review shows what the call does, what of the paste was left behind, the findings, and under Details the call, the approvals, funds that leave, the rule and the fee
    - Send takes a pasted payment and starts at its review, with a note that it was pasted. A payment that fails the first checks (the wallet's own address, more than the balance) lands on the step that explains it
    - No dependency added
  - Fee sponsor: pays for `approve` on a listed token, four arguments, given by a wallet with the approved code and approved once by that wallet for exactly the call. The status lists it. **The host needs a new deploy**
  - Run in the test page, simulated passkey, real test network, with the test fee account and with the sponsor
    - Small permission: review as planned, Confirm off until the box is ticked, one prompt, confirmed. A closed prompt gets the call ready again and keeps the tick. Through the sponsor: paid and confirmed
    - Unlimited permission: STOP, no Confirm, no prompt, no signature prepared. A new key for the wallet: STOP, no prompt, with both fee payers
    - With a JTEST limit of 5: the extra caution appears, the permission is signed under rule 0 and confirmed. A pasted JTEST payment of 6: the Send review shows the over-limit STOP. A pasted payment of 1.5 XLM to a new account: the "opens the account" caution, one prompt, confirmed
    - A link with a callback address: taken, and the review says the address is never used. A link without a network: refused. A bare call: taken. An ordinary payment between accounts and a two-operation transaction: refused with their sentences
    - A `burn` on the test token: caution "cannot explain" with the test fee account, STOP "the sponsor does not pay" with the sponsor
    - Asked directly, the sponsor refuses: `burn` (not covered), no approval, an approval for another amount, an approval that covers a further call (authorization not accepted), another contract (token not covered), three arguments, a permission given by an account (not covered), one given by a contract that is not a wallet (wallet code not covered). An exact but unsigned approval fails in the preview and costs nothing
    - 375 px wide: no sideways scrolling on the Paste screen or the review
  - Found on the way, in code from slice 11, fixed
    - After a limit was removed, Settings could show "Something went wrong" above the old limit until "Read again". The list of rules still named the rule while the policy had already dropped its figures, and the refresh that came after the check shared the failed read. Both are fixed in `limits`, and removing a limit now shows "No limit" at once
  - Not covered
    - Not type-checked, as before
    - The examples leave a permission of 1 JTEST for an address nobody holds, for about a day each time one is confirmed
    - The review of an unlimited permission prints the full number. Correct, but long
    - A pasted `claim` is stopped with the sponsor although the sponsor itself would pay it: the app's copy of the list is shorter on purpose
    - A memo, time limits or a sender in the pasted transaction are left behind and said so, never applied. A site that depends on them gets a transaction it did not expect
- **Slice 11 — done 2026-12-21.** Written and checked in the test page on the real test network, with the test fee account and with the sponsor. The user then ran checks 39 to 47 of `apps/mobile/README.md` and reported them as passed, with no failing step named
  - The three open points of the plan, proven first
    - The library's signature for wallet changes (`signAdmin`) goes through the same held prompt: one prompt, three network reads before it, none after it. No extra code was needed
    - What the network reserves: first payment under a limit 0.318 XLM (charged 0.276), later ones 0.037, adding a limit rule 0.16 to 0.20, removing one 0.096. All under the sponsor's 0.5 XLM. The sponsor's limit stays as it is
    - The refusal in a failed preview: the error text is `Error(Auth, InvalidAction)`. The diagnostic events name the limit policy contract and its error 3221. Both fee payers now read that
  - Engine
    - `flow`: an optional second look after the network confirmed (`verify`). Its finding or its failure is kept beside the result. The outcome never changes
    - `changes` (new): the flow for "set a limit" and "remove a limit". Order: read the rules, refuse a second limit for the same token, ask the guard, pick the rule to sign under, build and preview, require the preview to be exactly the expected call on this wallet (one approval by the wallet, nothing beneath it, nobody else, nothing moving, and for a removal the right rule number), else STOP. Afterwards the rules are read up to five times and compared
    - `limits` (new): per token, the limit that binds the signed-in key and what is left
    - `rules`: the limit rule of a token, a new limit rule (name "limit XLM"), a period in words
    - Payments: "past the limit on purpose" turns the STOP into a caution with a tick box
    - `errors`: "this change cannot be made as things are" (a second limit, nothing to remove)
    - 251 unit tests pass (220 before): changes 14, limits 6, flow 3, rules 3, risk 1, pipeline 1, sponsor 3
  - App
    - Passkey adapter: builds `add_context_rule` and `remove_context_rule` with the library from the engine's plain rule, and prepares the wallet-change signature
    - Network adapter: one function turns any previewed call into the engine's record. Submitting no longer hides why a preview failed: the limit policy's refusal is named
    - Screens: **Settings** (new, behind a button on the wallet card) with the limits, "Set a limit", the review of a change and its outcome. **Send**: what is left under the amount field, "Use all that the limit allows", the rule and its limit in the review's details, and the link "Let the contract refuse it" on the over-limit STOP
    - No dependency added
  - Fee sponsor
    - Pays for a wallet adding or removing one of its own rules: called on a wallet by that wallet, one approval for exactly that call, approved wallet code. A new rule may attach the spending-limit policy and no other, because attaching a policy runs its code in the paid transaction
    - Answers `over-limit` (422) when the limit policy refused a payment
    - **The host has to be deployed again** before the hosted app can set a limit or name the refusal
  - Run in the test page, simulated passkey, real test network
    - Settings read an existing 5 XLM limit with 3 left. Removed it through the screens: review names `remove_context_rule(5)`, rule 0, one prompt, "the rules are as the review said"
    - Set 5 XLM again: review names `add_context_rule` with the name "limit XLM", one prompt, rule 6 on the network, verified
    - Send: "5 XLM of 5 XLM is left", the capped button fills 5. 2 XLM passed under rule 6. Then 4 XLM: STOP, no Confirm. "Let the contract refuse it": caution, tick box, one prompt, **Not sent** with the over-limit explanation and contract error 3221 in the details. Balance unchanged
    - A second XLM limit and removing a limit that is not there: refused before anything is built. A closed prompt on a change: ready again, then confirmed
    - Through the sponsor: a first JTEST payment under a new limit, an over-limit payment answered `over-limit`, a limit removed and one set from the screens. Refused by the sponsor: the same request twice (would fail), another contract as the policy, an approval for a different call, `add_signer`, a rule change on a contract that is not a wallet, no approval
    - Settings at phone width: nothing runs off the side
    - Both limits were removed again. The test wallet is back to one rule
  - Not covered
    - The type check, a real passkey, the deployed sponsor
    - A rule change is not offered for anything but a limit yet (recovery is slice 13)
    - The previewed call's arguments (signers, policy values) are shown as "vec" and "map". They are compared with the review only after confirmation, by reading the rules. The limit's amount itself is not compared: the rules hold the policy, not its values. Settings shows the amount the policy holds right after
- **Slice 10 — done 2026-12-21.** Written and checked in the test page on the real test network. The user then ran checks 35 to 38 of `apps/mobile/README.md`, which include the first type check of this code, and reported them as passed
  - Engine
    - `rules` (new): rules, keys and limits as plain data. Which rule a signature names (a transfer of a token with a limit rule goes under that rule, everything else under the key's own way in). What is left of a limit, counted the way the policy counts and never more than it will allow. The lock-out guard as one function that takes the rules, a change and the keys at hand, and answers with the rules as they will be or with a refusal in a sentence. A comparison of the rules after a change with what was promised
    - `decode`: any single call, beside the payment decoder that is unchanged. Kinds: transfer, approve, a call to the wallet's own contract, other, not a call. It lists what the wallet approves, approvals that are not the call itself, further calls at any depth, other parties that must sign, and what leaves or arrives
    - `risk`: the table of section A as `assessCall`. Any call to the wallet's own contract from outside is STOP, also when it sits beneath another call, with no list of function names to keep up to date. New for payments: over the limit and "the limit's list is full", both STOP
    - `pipeline`: the prepare, confirm and submit steps moved into one shared flow that knows nothing about payments. Payments are its first user and behave as before: their 20 tests pass unchanged. Rule changes and pasted calls will be the next users
    - Payments read the wallet's rules while the balance is read, name the rule for the signature and check the limit before the device prompt
    - `errors`: "over the spending limit" and "would lock the wallet"
    - 220 unit tests pass (158 before): rules 22, decode 11, risk 15, pipeline 8, flow 4, errors 2
  - App
    - Rules and limits are read from the network itself: the wallet's own count of its rules, then the rules by number until that many were found. Fewer is an error, never a shorter list. The lookup service is not involved
    - The passkey adapter names the rule it is given and tells the engine which key is signed in
    - **The creation search is fixed** (found in slice 9): the first guess is now the ledger of the first rule's own record
    - No screen changed. No dependency added
  - Run in the test page, simulated passkey, real test network
    - A new wallet: rules read in about half a second. A payment took about 1.5 seconds to prepare, named rule 0, one prompt, and the signature on the network names rule 0
    - A 5 XLM daily limit rule was added from the page's console (there is no screen for it yet). It got number 4 on a wallet that had used and removed 1 to 3, and the reader found it. The guard's promise and the network's rules matched
    - 2 XLM: named rule 4, review shows 5 left, passed. 4 XLM more: STOP at the review, no prompt. 3 XLM, exactly what was left: passed, so the engine's count agrees with the policy. 1 unit after that: STOP. JTEST: rule 0, passed
    - The Send screen shows the new STOP with its existing review, with no change to the screen
    - With the limit rule in place, the lookup service cut off and the browser's wallet storage emptied: Sign in opened the wallet in under 3 seconds, and the creation search looked in one ledger, the right one
    - A closed prompt gets the payment ready again, as before. A payment through the sponsor works as before
    - The limit rule was removed again. The test wallet is back to one rule
  - Open for slice 11 (the first two were settled there: the link "Let the contract refuse it", and both fee payers name the refusal)
    - **The demo line "try to exceed it → refused by the wallet's own contract" no longer happens by itself**: the app now stops an over-limit payment before the prompt, as planned. The STOP text says that the contract would refuse it. If the demo should show the contract's own refusal, slice 11 needs a deliberate way to send such a payment anyway. Owner's call
    - The contract's refusal code is not yet read from the preview's events. The explanation for it exists in the engine, the adapter and the sponsor still have to name it
    - A payment now makes two more reads before the review (the rule count and rule 0, in parallel). Measured prepare time stayed at about 1.5 seconds

## Decisions

Taken by the owner on 2026-12-21, all as recommended:

1. **Spending limit model: L1.** A limit that the wallet's contract enforces for everything signed through this wallet, with the honest note in section B. L2 stays an option for slice 14
2. **Second way in: recovery code first**, a second passkey if time is left
3. **The sponsor pays for** the two rule functions plus `approve` on listed tokens
4. **Rule changes pasted from outside: always STOP.** Changes to the wallet happen only in its own Settings
5. **Recovery code format: the standard secret-key form**, usable with any Stellar tool
6. **QR intake: paste only**

Follows from decision 1: the demo script in `09` now says of the limit "refused by the wallet's own contract".

## Open risks

- Settled by slice 9: `signAdmin`, one approval per rule change, our signing routine for the code, sign-in with an added passkey, the fees
- Still open: the wallet address in the user ID on real devices, a passkey made by the app's own request on real devices, everything in slice 13 with a real passkey **(unverified)**
- A payment under a limit costs the sponsor about 0.03 XLM instead of 0.0013. Fine on the test network, a budget line later
- The both-keys trap and the missing contract guard are properties of the account as shipped. The app avoids them, it cannot remove them
- ~~Rules read through the kit depend on a lookup service~~ → since slice 10 the app reads the rules from the network itself
- The kit and the deployed contracts are unaudited or later than the audited revision (`09`, step B). Testnet only, as before
