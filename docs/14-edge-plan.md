# 14 — Edge plan (work-order step 3)

Written 2026-12-21, after step 2 (Core) was completed (`12-core-plan.md`). Testnet only. **Status: the six decisions were taken on 2026-12-21, all as recommended (section "Decisions"). Slice 9, the spike, passed the same day (section "Slice 9 results"). Slice 10 (engine) is written and passed in the test page, the cloud run is open (section "Progress").**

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
| 10 | **Engine: rules, guard, one-call pipeline. Written 2026-12-21, cloud run open** | `rules`, wider `decode` and `risk`, the pipeline for any call, the creation search fixed. Payments keep working unchanged (all 34 checks) | 9 |
| 11 | **Spending limit (L1)** | Settings: set and remove a daily limit per token. Send shows what is left. Over the limit is refused by the contract and explained. Sponsor pays for the two rule functions | 10 |
| 12 | **Transactions from outside** | Paste screen, examples, risk table, STOP cases. Sponsor pays for `approve` on listed tokens | 10 |
| 13 | **Recovery code and guard** | Add a code, recover with it on a clean browser, put the new passkey on the limit rules, remove a lost passkey. Guard checks on every path | 10, 11 for the sponsor rules |
| 14 | **If time is left** | A second passkey (R2), then "Lock the limit" (L2) | 13 |

- Cut order if time runs short, last first: 14 → the recover-on-a-clean-browser polish in 13 → the examples in 12. Slices 11 and 12 are independent of each other after 10
- Where things run: as before. Test page on the PC with no installs, then the cloud environment with a real passkey, then the host

## Progress

- **Slice 9 — done 2026-12-21.** Results above
- **Slice 10 — written 2026-12-21 and checked in the test page on the real test network. Not yet run in the cloud environment: the type check and a real passkey (checks 35 to 38 in `apps/mobile/README.md`).**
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
  - Open for slice 11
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
- Still open: `signAdmin` behind the held prompt in the app itself, the wallet address in the user ID on real devices, everything with a real passkey **(unverified)**
- A payment under a limit costs the sponsor about 0.03 XLM instead of 0.0013. Fine on the test network, a budget line later
- The both-keys trap and the missing contract guard are properties of the account as shipped. The app avoids them, it cannot remove them
- ~~Rules read through the kit depend on a lookup service~~ → since slice 10 the app reads the rules from the network itself
- The kit and the deployed contracts are unaudited or later than the audited revision (`09`, step B). Testnet only, as before
