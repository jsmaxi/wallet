# Test pool

A small pool that trades XLM for the wallet's test token and back. It is what the demo site's swap example calls. It runs on the Stellar **test network only**.

- **The price means nothing.** The test token has no value, so the pool's price has none either
- Not audited. Use at your own risk
- Not associated with the Stellar Development Foundation

## Where it is

On the Stellar test network, at this address:

`CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP`

It trades XLM, `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`, and the test token, `CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG`. Its first filling was 200 XLM and 2,000 test tokens. `seed.sh` adds more, see "Fill" below.

A reset of the test network removes it. See "After a reset of the test network" below.

## What it is

One contract of our own, built on the Soroban SDK and nothing else.

- It holds two tokens, given when it is deployed: XLM and the test token
- What it holds is its liquidity. Anyone adds to it by sending either token to the pool's address
- Nobody can take liquidity out again, other than by trading
- It has no owner, no administrator and no upgrade function. Once it is deployed, nobody can change it, its authors included

Its functions:

| Function | What it does |
|---|---|
| `swap(user, sell, amount, min_out)` | Trades `amount` of the token `sell` for the other token. Answers what it paid out. Fails, and moves nothing, when that is less than `min_out` |
| `quote(sell, amount)` | What `swap` would pay out right now. Moves nothing |
| `reserves()` | What the pool holds of each token |
| `tokens()` | The pool's two tokens |

## The price

The pool uses the constant product rule. With `x` held of the token paid in and `y` held of the other, paying in `a` pays out `y * a / (x + a)`.

- A fee of 0.3% is taken off `a` first and stays in the pool
- Both divisions round down, in the pool's favour
- A larger trade gets a worse price, because it moves what the pool holds. With 2,000 XLM and 20,000 test tokens in the pool, 10 XLM pays 99.2054607 test tokens, about 0.8% under the 100 that the balances alone suggest: 0.3% is the fee and 0.5% is the trade's own effect on the price
- A trade can never empty the pool

## A trade takes two approvals

1. On the token being sold: `approve(user, pool, amount, end)`. This allows the pool to take exactly that amount
2. On the pool: `swap(user, sell, amount, min_out)`

The pool takes the amount with `transfer_from`, in its own name. So the approval of the swap covers the swap alone, with no further calls under it. One of the tests checks exactly that. The fee sponsor relies on it: it pays only for a call whose approval covers nothing else.

Amounts are counted in ten-millionths of a token, as both tokens count.

## Errors

| Number | Meaning |
|---|---|
| 1 | The token named is not one of the pool's two |
| 2 | An amount of zero or less, or a minimum below zero |
| 3 | The pool holds none of one of its tokens |
| 4 | The amount is so small that the pool would pay out nothing |
| 5 | The pool would pay out less than the minimum asked for |
| 6 | The numbers are too large to work out |
| 7 | At deployment: the two tokens are the same |

## Where it is built

**In a cloud development environment, not on a personal computer.** The set-up is the same as for the test token. See "Set up, once per cloud environment" in [`../test-token/README.md`](../test-token/README.md).

Note for a computer that has Rust installed: any Rust command run inside this folder makes `rustup` download the version named in `rust-toolchain.toml`. Do not run `cargo`, `rustc` or `rustfmt` here unless you mean to build here.

## Test

```sh
cd /workspaces/*/contracts/test-pool
cargo test
```

The very first run writes `Cargo.lock`, the list of exact dependency versions with their checksums. Commit that file. From then on use `cargo test --locked`.

The tests check: the price rule with its rounding and its fee, the pool's tokens and balances, that a swap pays out what the quote said, both directions, that a swap never leaves the pool poorer, that the user's approval covers the swap and nothing under it, that a swap needs that approval and the permission on the token, that a permission for less than the amount is not enough, the minimum, and each refusal.

## Deploy

```sh
bash deploy.sh
```

The script builds the contract with `stellar contract build --locked` and deploys it to the test network for XLM and the test token. It prints the two token addresses and then the pool's address, 56 characters starting with `C`.

It uses the same deploying account as the test token, `token-deployer`. If that account does not exist in this environment, the script makes it and funds it from the test faucet. The account pays for the deployment and has no say over the pool afterwards.

## Fill

```sh
bash seed.sh <pool address>
```

This sends 2,000 XLM from the deploying account to the pool and claims 1,000 test tokens for the pool twenty times. It takes about two minutes. At the end it prints what the pool holds. For an empty pool that is `["20000000000","200000000000"]`.

To add other amounts, give them after the address: whole XLM, then the number of claims.

```sh
bash seed.sh <pool address> 500 5
```

Then try a quote. 10 XLM, for a pool that holds exactly 2,000 XLM and 20,000 test tokens, answers `"992054607"`:

```sh
stellar contract invoke --id test-pool --source-account token-deployer --network testnet -- quote --sell "$(stellar contract id asset --asset native --network testnet)" --amount 100000000
```

## After deploying

The pool's address is written into three places. For the address above that is done. A new deployment at another address means changing all three:

- the wallet's network settings, `swapPools` in `packages/core/src/network/index.ts`, so that the wallet knows the fee sponsor pays for it
- the fee sponsor's settings, `swapPool` in `services/api/src/settings.ts`, so that it does pay
- the demo site, `POOL` in `demo/dapp/swap.js`, so that it knows what to call

## After a reset of the test network

A reset removes every account and contract. With the same `token-deployer` key the pool gets the same address again, as the test token does. Deploy the token first, then:

```sh
stellar keys fund token-deployer --network testnet
bash deploy.sh
bash seed.sh <pool address>
```

## Files

| File | Role |
|---|---|
| `src/contract.rs` | The contract |
| `src/test.rs` | Its tests |
| `Cargo.toml` | The one dependency, at an exact version, and the build settings |
| `rust-toolchain.toml` | The Rust version and the build target |
| `deploy.sh` | Build and deploy, test network only |
| `seed.sh` | Fill the pool, test network only |

## Limits

- Data on the network has a lifetime. A swap that finds fewer than fourteen days left extends the pool's lifetime to thirty days. A pool that nobody uses for longer than it has left is archived and has to be restored before it can be used
- A fault in the contract cannot be fixed, because the contract cannot be changed. It can only be replaced by a new deployment at a new address
- No shares of the pool and no way to take liquidity out. This is a piece for a demo, not a place to keep anything
