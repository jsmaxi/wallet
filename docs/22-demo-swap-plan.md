# Demo site: a swap example with a real test pool (plan)

It adds a second example to the demo site in `demo/dapp`:
a swap between XLM and JTEST through a small pool contract of our own, on the test network.

Status: written on 2026-12-23 with every choice as recommended (see "Progress" at the end). The contract passed its 16 tests in the cloud and is deployed (2026-12-23), and a swap in both directions was seen on the test network; see "Deployed" at the end.

## Why this pair

- Both tokens are free and without limit on the test network: the test faucet funds a new account with 10,000 XLM, and JTEST's `claim(to)` mints 1,000 to any address, as often as asked (read in `contracts/test-token/src/contract.rs`).
- No trust line, no faucet with a robot check, no waiting. USDC and EURC had all three.
- The wallet and the sponsor already list both tokens, so the permission step works today.
- JTEST has no market price. The pool's own balances set the rate, and the page says the rate means nothing.

## Done when

- The demo site has a bar fixed to the bottom with two entries: Permissions (today's page) and Swap.
- On Swap, a connected wallet can trade XLM for JTEST and back. Each trade is one confirmed transaction that a reader can open on the explorer.
- The figure the page shows before the press is the contract's own answer, and the trade fails rather than pay out less than the minimum shown.
- The sponsor pays for the swap on this one pool and for nothing else new.
- The root README names the pool contract with its address and purpose.

## What exists today (read 2026-12-23)

- Demo site: static files, no libraries. `encode.js` builds one contract call by hand, `wallet-client.js` opens the wallet window, `page.js` sends `approve` and `add_signer` examples through `submitOperations`. It reads only `getLatestLedger` from the network.
- Wallet, for a call that a site asks for:
  - a plain payment out of the wallet is refused (`requests`: "made in the wallet itself, with Send"). So the swap cannot start with a `transfer` asked by the site.
  - `approve` on a listed token is reviewed, with a caution, and the sponsor pays.
  - a call to a contract the wallet does not know gets the caution `cannot-explain`, and the block `not-paid-for`, because the app's copy of the sponsor's list (`sponsorPaysFor`) covers payments and permissions only.
- Sponsor (`services/api/src/rules.ts`): pays `transfer`, `claim`, `create-wallet`, `wallet-rule`, `approve`. Every paid call must carry exactly one approval, for exactly that call, with no further calls under it (`subInvocations === 0`). Anything else is `other-call` and refused.

## Design

### A. The pool contract (`contracts/test-pool/`)

- Rust, `soroban-sdk =28.0.0`, same toolchain file as the token. No other dependency.
- Two tokens, fixed when the contract is deployed. No owner, no administrator, no upgrade function, no way to take liquidity out. Liquidity is whatever the contract holds: anyone adds some by sending either token to its address.
- Functions:
  - `__constructor(token_a, token_b)`
  - `swap(user, sell, amount, min_out) -> i128`: the trade. Answers what was paid out.
  - `quote(sell, amount) -> i128`: what `swap` would pay out right now. Read only.
  - `reserves() -> (i128, i128)` and `tokens() -> (Address, Address)`: read only.
- `swap` in order:
  1. `user.require_auth()`
  2. `amount > 0`, and `sell` is one of the two tokens
  3. read both balances of the pool
  4. `in = amount * 997 / 1000` (a fee of 0.3% stays in the pool), `out = reserve_out * in / (reserve_in + in)`, checked arithmetic
  5. `out > 0` and `out >= min_out`, else an error and nothing moves
  6. `sell.transfer_from(pool, user, pool, amount)`: the pool takes what the wallet allowed it to take
  7. `buy.transfer(pool, user, out)`
  8. extend the contract's own lifetime, publish a `swap` event
- Why `transfer_from` and not `transfer`: with `transfer_from` the pool is the spender and approves its own call, so the wallet's approval covers `swap` alone, with no further calls under it. That is the shape the sponsor already insists on. **(unverified until the contract's tests run: one test asserts the recorded approval tree has no sub-calls)**
- Errors, numbered: not a pool token, amount not positive, pool empty, below the minimum.
- The contract is a test piece: unaudited, test network only, and said so in its README and in the app.

### B. Two presses on the page

1. **Allow**: `approve(wallet, pool, amount, end)` on the token being sold, for exactly the amount, ending about an hour later. Asked through the wallet as today. The wallet shows its usual caution for a permission.
2. **Swap**: `swap(wallet, sell, amount, min_out)` on the pool.

- Each press opens the wallet window once. A browser only opens a window straight from a press, so one button changes its words from "1. Allow" to "2. Swap".
- The page reads the allowance first and skips step 1 when it is already enough.
- The page never asks for more than the wallet holds: the wallet stops a permission above the balance as unlimited.

### C. The sponsor

- New kind `swap`: contract is on a new list `swapPools`, function `swap`, four arguments, the first is a contract address, the approval is by that address for exactly this call (`authIsExact`), and that address runs approved wallet code.
- The pool's address goes into `settings.ts` beside the tokens. Until it is known the list is empty and nothing changes.
- The fee cap applies as for every request. Status at the sponsor's address lists `swap` under what it pays.
- What this adds to the sponsor's exposure: it pays for running the pool's code, which is ours and cannot change, plus two token transfers. The request limit is the same as for payments.

### D. The wallet

- Engine: `NetworkConfig.swapPools` (address, the two tokens, a name). `sponsorPaysFor` answers yes for `swap` on a listed pool when the approval is exact and covers nothing further.
- First round: the review is the one for a call the wallet cannot explain, with its caution, plus what the preview shows leaving and arriving. It can be confirmed with the tick box.
- Later round (cut first): a review line for a listed pool: "Gives 10 XLM. Receives at least 98.6 JTEST." A swap with a minimum of zero gets a caution. A preview that moves anything other than the two expected amounts gets a stop.
- The spending limit does not count a swap: the pool takes the tokens, the wallet does not send them. The existing caution on the permission step says so when the token has a limit.

### E. The demo page

- Bottom bar: fixed to the lower edge, two entries with a small sign and a word, the chosen one marked. Room for more. Safe-area padding for phones. The views share the connection, the wallet address and the list of what happened.
- The address of the page carries the view (`#swap`), so a link opens the right one.
- Swap view:
  - "You give": amount field and token. A button flips the direction.
  - "You receive, about": the contract's `quote` answer.
  - Under it: the rate, the price impact, the minimum received (1% under the quote), the fee, both balances of the wallet, what the pool holds.
  - A line that says the pool is a test piece and the rate means nothing.
  - The one button, and the outcome beside it with a link to the transaction.
- Reads from the network (no wallet needed): balances, allowance, quote. Each is a previewed call, so the page needs a hand-made transaction envelope and a reader for one kind of answer, a 128-bit number. About 80 lines in `encode.js`, no library.
- New file `swap.js`. `serve.mjs` serves it by name. The page's content policy already allows the network address.

### F. Deploying and filling the pool (the owner, in the cloud)

- `cargo test`, commit `Cargo.lock`, `bash deploy.sh` (test network hard-coded, as for the token). The script works out the XLM contract address itself (`stellar contract id asset --asset native`).
- `bash seed.sh`: sends XLM from the deployer's account to the pool and calls `claim` for the pool as often as needed.
- The pool address comes back and goes into the engine's network settings, the sponsor's settings and the demo page. Then a push redeploys both hosts.

## Slices

| Slice | What | Who | Needs |
|---|---|---|---|
| 33 | Pool contract, tests, README, deploy and seed scripts | written here, run by the owner in the cloud | nothing |
| 34 | Bottom bar and swap view on the demo page, reads from the network | here, checked in the harness | nothing for the bar, the pool address for the rest |
| 35 | Sponsor rule, engine list, app's copy of the list | here, tests + harness | the pool address |
| 36 | Review line for a listed pool | here | slice 35 |
| 37 | README contract list, checks from 288, demo script | here | a confirmed swap |

- Slices 33 and 34 can be written at the same time. Slice 36 is cut first.

## To prove first

- In the harness, before any page code: a hand-made preview envelope is accepted by the network and a balance reads back, and the bytes equal the SDK's.
- In the harness: `approve` on XLM asked by a site is paid by the sponsor. Only JTEST was run so far, XLM was previewed.
- In the contract's tests: the approval tree of `swap`, both directions, the minimum, a missing or too small permission, a wrong token, an empty pool, the arithmetic at large balances.
- After deployment, in the harness: a swap from a smart wallet end to end with the in-page sponsor, the fee of a first swap against the cap, XLM taken by a contract with `transfer_from`.

## Choices for the owner

1. **Presses.** A: two, permission then swap (recommended). B: one, the wallet approves the swap and the transfer under it. B needs the sponsor to accept one exact further call, the wallet to check the expected tree, and it is unverified with the wallet's rules.
2. **Price.** A: constant product on the pool's real balances, 0.3% fee (recommended). B: a fixed rate.
3. **Filling.** A: 2,000 XLM and 20,000 JTEST, so 1 XLM is about 10 JTEST and a 10 XLM swap moves the price about half a percent (recommended). B: 9,000 and 9,000.
4. **Wallet review.** A: the general review with its caution first, the pool's own review line as the last slice (recommended). B: the review line before the page ships.
5. **The bar.** A: Permissions and Swap only (recommended). B: more entries marked as coming later.

## Risks

- Time: six days to the deadline, and the submission step is not started. Slices 33 to 35 are about two days with the cloud runs.
- A second contract of ours, unaudited. It holds test tokens only and cannot be changed, which also means a fault cannot be fixed, only replaced by a new deployment.
- Unused contracts are archived after about a week on the test network. The pool extends itself on each swap. It should be used shortly before judging.
- When test network fees spike, a first JTEST balance for a wallet can cost more than the sponsor's cap. The swap is then refused with the fee message, as a payment would be.
- A permission that is given and not used stays until it ends, about an hour.
- Two wallet windows per trade. On a phone each opens as a tab. Unseen so far.

## Not covered

- Adding or removing liquidity from the page, shares of the pool, other pairs, routing, a price chart.
- Anything with real value.

## Progress

2026-12-23, owner: "Build as recommended" → choices 1A, 2A, 3A, 4A, 5A.

- **Slice 33, contract: written, not compiled.** `contracts/test-pool/`: `TestPool` with `__constructor(token_a, token_b)`, `tokens`, `reserves`, `quote`, `swap(user, sell, amount, min_out)`, errors 1 to 7, event `Swapped`, 16 tests (the rule's numbers, both directions, the pool never poorer, the approval tree, every refusal), `deploy.sh`, `seed.sh`, README. Figures in the tests were worked out with whole-number arithmetic outside Rust. The first `cargo test` in the cloud is the first compile.
- **Slice 34, page: written and seen in a test browser.** Bottom bar with Permissions and Swap, views by `#permissions` / `#swap`, `swap.js`, `previewEnvelope` and `readNumber` in `encode.js`. The pool's address is one line, `const POOL`, null until deployment.
- **Slice 35, sponsor and engine: written, 478 tests.** Sponsor kind `swap` on `swapPools` (empty until deployment, then `TESTNET.swapPool` in `services/api/src/settings.ts`). Engine `NetworkConfig.swapPools` and `sponsorPaysFor(summary, pools)`. Not type-checked.
- **Slice 36, review line: not started.** The wallet shows the general caution for the swap.
- **Slice 37, README and checks: checks 288 to 297 written** in `apps/mobile/README.md`. The pool is not in the root README's list of deployed contracts, because it is not deployed.

Seen, 2026-12-23:

- The hand-made preview envelope decodes as intended and the test network answers it: balances and allowance as numbers, a missing function as an error.
- Page at 375 px, dark and light: the bar stays at the lower edge, views switch, no sideways scroll, no control under 44 px, no console errors.
- With a stand-in for the pool's answers (a contract address that is no pool, `quote` and the pool's balances answered by the same arithmetic in the test rig): 10 XLM → 99.2054607 JTEST, rate, impact 0.49%, fee 0.03 XLM, least 98.213406. Not enough, too small, not a number, a comma as the decimal sign, the other direction.
- First answer end to end with a simulated passkey and the sponsor running in the page: `approve` of 10 XLM to a contract address for about an hour, reviewed with a caution, paid by the sponsor, confirmed. The page then offered step 2.
- Second answer against the stand-in: the preview fails, as it must for a contract without `swap`. The wallet said so and asked for nothing, and the site was told no.

Not seen:

- The contract compiled, its tests, a deployment.
- A swap. With it: that the wallet's approval has no calls under it on the real network, that the XLM contract lets a contract spend with `transfer_from`, and what a first swap costs against the sponsor's cap.
- A real passkey, a real second window, a phone.

The pool's address is in: `TESTNET.swapPools` in `packages/core/src/network/index.ts`, `TESTNET.swapPool` in `services/api/src/settings.ts`, `POOL` in `demo/dapp/swap.js`, and "Where it is" in the contract's README.

## Deployed

2026-12-23, owner's cloud run: `cargo test` → 16 passed, 0 failed (first compile, no corrections). `bash deploy.sh` → `CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP`.

- Read back from the network: `tokens` = XLM contract and JTEST, as intended.
- The pool was empty when first read (`reserves` = 0, 0; `quote` → error 3). **Filled from a throwaway test account with 200 XLM and 2,000 JTEST** (two claims of the test token for the pool, one XLM transfer), a tenth of the planned filling at the same ratio. `seed.sh` adds the planned 2,000 XLM and 20,000 JTEST on top.
- Address written into the wallet's network settings, the sponsor's settings and the demo page. 478 tests. Not type-checked.

Seen on the test network, simulated passkey, sponsor running in the page, the demo page and the wallet as two frames:

- 10 XLM: page quoted 94.9659475 JTEST (rate 9.4965, impact 4.74%, least 94.016288). `approve` confirmed, then `swap` confirmed. The wallet received exactly 94.9659475 JTEST. Event `swapped` {sell XLM, amount 100000000, out 949659475}.
- 50 JTEST back: quoted 5.355049 XLM, received exactly that. So both tokens let the pool spend with `transfer_from`, the XLM contract included.
- **Each swap transaction carries one approval, for `swap`, with no calls under it.** The contract test says the same. This was the unverified point of the design.
- The wallet's review of the swap: "A call the wallet cannot explain", cautions `cannot-explain` and funds leaving in the preview, the site note, no stop, fee "Free for you".
- **Fees charged to the sponsor: first swap 38,217,942 stroops (3.82 XLM; 4.40 reserved), second 120,931 (0.012 XLM).** The first gave the wallet its first JTEST balance entry; whether that is the whole cause was not isolated (it was also the pool's first swap). Above the sponsor's default cap of 0.5 XLM, so a sponsor without a raised cap refuses a first swap into a token the wallet never held.

Still not seen: a real passkey, a real second window, a phone, the hosted sponsor with the pool. Slice 36 (own review line for a listed pool) not started.
