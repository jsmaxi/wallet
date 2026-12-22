# 13 — Test token (slice 8): research and plan

Researched 2026-12-21. Slice 8 of `12-core-plan.md`: our own test token on testnet, shown next to XLM, with a way to get some.

**Status 2026-12-21:** design B chosen (an open `claim` in the contract). **The contract, its tests, its README and a deploy script are written in `contracts/test-token/`. First cloud run 2026-12-21: the contract compiles as written and all nine tests pass.** **Deployed on testnet 2026-12-21** by the user with `deploy.sh`, as "JAYX Test Token", symbol `JTEST`, at `CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG`. Read back from the network the same day without sending anything: name, symbol and 7 decimals are as given. A `claim` and a `balance` call from the command line worked. **The engine, app and sponsor changes were written the same day** and checked in the test page against the real token: claim, payment and the sponsor's new rule all work. Results are in `12-core-plan.md`, "Progress", slice 8. **All 34 checks in `apps/mobile/README.md` then passed (2026-12-21), so slice 8 is done.** Not reported yet: the type check, the deployed sponsor with the token.

## What it is for

- The wallet's stand-in stablecoin for the demo: a second balance, a second thing to send and receive (`09-hackathon-plan.md`, "Must")
- Proof that the wallet handles any SEP-41 token through the same calls, with no token-specific code in the screens
- Must be labelled a test token with no value and no peg, and must not look like an existing stablecoin (`09-hackathon-plan.md`, condition 5)

## The library, as it is today

- **OpenZeppelin Stellar Contracts 0.8.0**, released 2026-10-20, licence MIT. The fungible token is in the crate `stellar-tokens` ([crate](https://crates.io/crates/stellar-tokens), [release notes](https://github.com/OpenZeppelin/stellar-contracts/releases/tag/v0.8.0))
- An audit report for 0.8.0 is in the repository's `audits/` folder ([folder](https://github.com/OpenZeppelin/stellar-contracts/tree/v0.8.0/audits)) **(report not read)**
- A release candidate 0.9.0-rc.1 exists (2026-12-04), marked as not audited and not for production → **not used**. 0.8.0 is also the release family of the account code the wallet creates (`09-hackathon-plan.md`, "Step B")
- How a token is put together in 0.8.0 (changed against 0.7): the contract names the extensions it is made of, `type ContractType = Compose<(…)>`, and leaves the trait body empty. The library fills in every SEP-41 function ([example](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/examples/fungible-blocklist/src/contract.rs))
- Minting goes through the chosen contract type: `<Self as FungibleToken>::ContractType::mint(e, &to, amount)`. The library has no public mint function of its own: the contract adds one and decides who may call it ([example](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/examples/fungible-pausable/src/contract.rs))
- Metadata is set once in the constructor: `Base::set_metadata(e, decimals, name, symbol)`
- SEP-41 also asks for `burn` and `burn_from` → add the `FungibleBurnable` trait, one more empty block ([source](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/tokens/src/fungible/extensions/burnable/mod.rs))
- Extensions on offer: burnable, capped, total supply, allowlist, blocklist, votes. **Allowlist and blocklist can be combined since 0.8.0** (this corrects the note in `12-core-plan.md`)
- Owner-only functions: crate `stellar-access` (`ownable`, two-step ownership transfer) with the `#[only_owner]` macro from `stellar-macros` ([example](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/examples/ownable/src/contract.rs))
- **Contract Wizard:** has a Stellar "Stablecoin" kind (a fungible token with an optional allowlist or blocklist) and generates code for library 0.8.0 with `soroban-sdk` 28.0.0 ([wizard](https://wizard.openzeppelin.com/stellar), [its source](https://github.com/OpenZeppelin/contracts-wizard/tree/master/packages/core/stellar/src)). Our contract is small enough to write by hand from the examples

## What the token looks like to the wallet

Read from the 0.8.0 source ([token trait](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/tokens/src/fungible/mod.rs), [storage](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/tokens/src/fungible/storage.rs)).

- `balance(account)` returns 0 for an address that never held the token → the wallet's balance read (a simulated call) works unchanged
- `transfer(from, to, amount)`: `from` must approve, exactly as with XLM → the wallet's passkey approves one call, the same shape the pipeline's decode accepts today
- `to` is typed as a muxed address. A plain `G…` or `C…` address is passed the same way as now
- **Transfer event:** topics `["transfer", from, to]`, data the bare amount. XLM's token contract adds a fourth topic and is otherwise the same → the app's reading of token movements already fits (it reads topics 1 and 2 and the amount)
- A mint emits a `mint` event, not a `transfer` → nothing for the review to explain there
- **No account is needed to hold it.** Balances live in the token contract, keyed by address. A transfer to a `G…` address that was never opened goes through and opens nothing **(deduced from the source, to confirm on testnet)** → the wallet's "this payment will open the account" caution is wrong for this token and needs its own wording
- Decimals are a constructor value. We use 7, as Stellar assets do
- **Lifetime of the data:** the library keeps a balance entry alive for 30 days from the last transaction that touched it, and does not extend the contract instance itself. A balance nobody touches for longer (a month, or the network's minimum lifetime for such entries where that is longer) is archived and has to be restored before the next payment. The wallet and the sponsor refuse previews that need a restore for now → fine for a demo, on the list before real use ([state archival](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival))

## Versions that go together

| Piece | Version | Note |
|---|---|---|
| `stellar-tokens` | 0.8.0 | Depends on `soroban-sdk` `^28.0.0` |
| `soroban-sdk` | 28.0.0 | The only 28.x release. Needs Rust 1.91 or newer ([crate](https://crates.io/crates/soroban-sdk)) |
| Rust | stable, 1.100.1 on 2026-11-25 | Pinned in a `rust-toolchain.toml` next to the contract. Target `wasm32v1-none` |
| Stellar CLI | 30.1.0 (2026-12-15) | Prebuilt for Linux as `.deb` and `.tar.gz`, each with a published SHA-256 ([release](https://github.com/stellar/stellar-cli/releases/tag/v30.1.0)) |
| Testnet | Protocol 30 since 2026-11-03 | ([software versions](https://developers.stellar.org/docs/networks/software-versions)) |

- **SDK 28 on a protocol 30 network is the safe direction.** A contract built with an SDK for a newer protocol than the network runs is refused at upload. The other way round works: the account code the wallet uses is a 0.8.0 build and runs on testnet today
- Do **not** move to `soroban-sdk` 30 on our own: the library pins 28, and two SDK copies in one contract do not go together
- From SDK 30 on, a contract must be built with `stellar contract build` from a CLI of the same or a newer major version. With SDK 28 that rule does not bite, and CLI 30.1.0 satisfies it anyway ([setup guide](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup))
- Exact versions in `Cargo.toml` (`=0.8.0`, `=28.0.0`), `Cargo.lock` committed, builds with `--locked`. Cargo has no release-age delay and no switch for build scripts: build scripts and macros of dependencies run on the building machine → **cloud environment only**, as decided

## Getting test tokens: two designs

Someone has to mint. The library leaves that to the contract.

| | A. Owner mints, through a server route | B. Open claim in the contract |
|---|---|---|
| How | `mint` is owner-only. A `/faucet` route next to `/sponsor` holds the owner key and mints a fixed amount | The contract has `claim(to)`: mints a fixed amount to `to`, callable by anyone, no approval needed |
| Secret | The owner key, in the host's secret store. Could be the sponsor's paying account, so no second secret | **None** |
| Works with the development fee payer (no sponsor running) | No. The plan's "throwaway admin key in the development build" would put a key in the bundle | **Yes.** The fee payer submits the call like any other |
| Works with the sponsor | New route and its own limits | One new, narrow rule in the sponsor |
| Our own contract logic | None beyond the library's owner check | **About five lines**, no storage of our own |
| What it says about the token | Someone controls the supply | Anyone can make more: it plainly has no value |

- **Recommended: B.** No secret anywhere, the same flow in the cloud environment and on the host, and less server code. It bends the line "no logic of our own" in `12-core-plan.md` by one function that calls the library's mint with a fixed amount
- With B the contract has no owner and no upgrade function: once deployed it cannot be changed by anyone, us included
- A stays the right design for a token that should look regulated (owner, blocklist, "the issuer can freeze this token" in the review). That is the Edge idea in `12-core-plan.md` and can be a second token later

### The contract for B

- **Chosen 2026-12-21: B.** Written as `contracts/test-token/src/contract.rs`, with tests in `src/test.rs`
- One change against the sketch below: **name and symbol are constructor arguments**, given at deployment (`deploy.sh "<name>" "<symbol>"`). The code does not have to change when they are chosen, and the tests use example values. The deploy script refuses a name and symbol without the word "test"
- Checked without building: the three Rust files parse and are formatted in the standard style (`rustfmt --check`). Spellings were compared with the library's source at the 0.8.0 tag: `Compose<(Base,)>` resolves to the plain token type, which has the mint and the burn code the contract uses
- ~~Not checked: that it compiles, that the tests pass~~ → both passed in the cloud environment 2026-12-21 (`cargo test`: 9 passed, 0 failed), with no change to the code

The first sketch, for reference:

```rust
#![no_std]
use soroban_sdk::{contract, contractimpl, Address, Env, MuxedAddress, String};
use stellar_tokens::fungible::{burnable::FungibleBurnable, Base, Compose, FungibleToken};

/// 1,000 tokens at 7 decimals.
const CLAIM_UNITS: i128 = 1_000 * 10_000_000;

#[contract]
pub struct TestToken;

#[contractimpl]
impl TestToken {
    pub fn __constructor(e: &Env) {
        Base::set_metadata(e, 7, String::from_str(e, "NAME"), String::from_str(e, "SYMBOL"));
    }

    /// Mints a fixed amount of this test token to `to`. Anyone may call it. The token has no value.
    pub fn claim(e: &Env, to: Address) {
        <Self as FungibleToken>::ContractType::mint(e, &to, CLAIM_UNITS);
    }
}

#[contractimpl(contracttrait)]
impl FungibleToken for TestToken {
    type ContractType = Compose<(Base,)>;
}

#[contractimpl(contracttrait)]
impl FungibleBurnable for TestToken {}
```

- Dependencies: `soroban-sdk` and `stellar-tokens` only (the examples import `MuxedAddress` and `String` for the generated code, so the contract does too)
- Tests, with the SDK's test tools: metadata reads back, a new address holds zero, `claim` adds exactly the fixed amount and asks for no approval, claims add up, a transfer moves its amount and needs the sender's approval, a transfer of more than the balance fails, burning, and the same through the SDK's standard token client

## What changes in our code

Small everywhere, because slices 3 to 7 were written per token.

**Engine (`packages/core`)**

- `network`: a second entry in the token list (contract address, symbol, name, 7 decimals, not native)
- `ledger` and `balances`: the faucet takes the token to fund. "Arrived" is already measured per token
- `risk`: the missing-account caution gets wording per token kind. For XLM the payment opens the account. For a contract token it opens nothing and the funds wait at the address
- `pipeline`, `decode`, `send`, `amount`, `address`: no change expected
- Already right: the "too small to open the account" check applies to XLM only

**App (`apps/mobile`)**

- `stellar.ts`: build the `claim` call. The fee payer submits it, so it works with both fee payers
- Home: one row per token instead of the first token only, and a way to get test tokens next to test XLM
- Send: the token is fixed to XLM in one line at the top of the screen → a token choice before the amount step
- Send, details: the fee figure is printed with the sent token's symbol. The fee is always XLM → to fix with this slice
- Receive: no change, the address is the same for every token

**Sponsor (`services/api`)**

- The test token joins the list of tokens whose transfers are paid for, next to XLM in `settings.ts` (the `EXTRA_TOKENS` setting stays for others)
- For B, one new rule: a call to `claim` on a listed token, with exactly one argument and no authorization, where the receiving address is a wallet made from the approved wallet code. The check that the transaction to sign carries no authorization other than the checked ones already exists, so a call that needed the paying account's approval is refused
- Rules get unit tests as before. README: the new rule and the token list

**New: `contracts/test-token/`**

- `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `src/lib.rs`, `src/test.rs`, `README.md` with the cloud steps, one redeploy script
- Not part of the pnpm workspace. `target/` and `*.wasm` are already ignored
- The first contract of our own in the repository. It is not part of the wallet's security

## Build and deploy, in the cloud environment

To be run by the owner. **None of this has been run.** Rust and the CLI are installed in the cloud environment only, on demand, not in the dev container image (the image stays small for app work). **The steps to follow are in `contracts/test-token/README.md`**, which is kept current. The block below is the first draft: the deploy now goes through `deploy.sh`.

- **Found in the first cloud run (2026-12-21):** installing the CLI package failed with "libdbus-1-3 but it is not installable". A fresh cloud environment has no package lists, so `sudo apt-get update` has to come first. Added to the README. Confirmed the same day: with the lists refreshed the install went through and the CLI reports version 30.1.0. The CLI prints a notice about a setting named `dotenv_parent_resolution` on every command, which is harmless
- **Found while writing (2026-12-21):** a `rust-toolchain.toml` makes `rustup` download the named Rust version as soon as any Rust command runs in that folder, also a harmless one such as a format check. On a computer that has Rust, do not run Rust commands inside `contracts/test-token/`. The README says so

```sh
# Rust, without a default toolchain. The pinned one is installed from rust-toolchain.toml on first use.
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
. "$HOME/.cargo/env"

# Stellar CLI 30.1.0, checked against the SHA-256 published with the release.
curl -fsSLO https://github.com/stellar/stellar-cli/releases/download/v30.1.0/stellar-cli_30.1.0_amd64.deb
echo "f4c5fdc161ee6945da9983ea29ed1573cbc57b35856534e9f35a5a7fc31a5bc6  stellar-cli_30.1.0_amd64.deb" | sha256sum -c -
sudo apt install ./stellar-cli_30.1.0_amd64.deb

cd contracts/test-token
cargo test                      # first run writes Cargo.lock: commit it, then use --locked
stellar contract build --locked

stellar keys generate token-deployer --network testnet --fund
stellar contract deploy \
  --wasm target/wasm32v1-none/release/test_token.wasm \
  --source-account token-deployer --network testnet \
  --salt <fixed 32-byte hex> --alias test-token

stellar contract invoke --id test-token --source-account token-deployer --network testnet -- claim --to <wallet address>
stellar contract invoke --id test-token --source-account token-deployer --network testnet -- balance --account <wallet address>
```

- The checksum comes from the same release page as the file. It guards against a damaged or swapped download, not against a bad release
- A contract's address follows from the deploying account and the salt. With a fixed salt and the same deployer key, a redeploy after a testnet reset gives **the same address**, so the app needs no change *(general knowledge, the same rule the wallet's own address follows)*. If the deployer key is lost, the address changes: two lines to update (engine and sponsor)
- With design B the deployer key has no power over the token after the deploy
- `deploy` uploads the code and creates the instance, in up to two transactions. Constructor arguments, if any, follow `--` ([deploy guide](https://developers.stellar.org/docs/build/smart-contracts/getting-started/deploy-to-testnet), [CLI reference](https://developers.stellar.org/docs/tools/cli/stellar-cli))
- **Testnet resets:** none left in 2026, dates for 2027 not announced, at least two weeks' notice ([networks](https://developers.stellar.org/docs/networks))
- In the dev container image, seen 2026-12-21: Rust's build scripts link without extra packages, and the `.deb` installs once the package lists are refreshed. Compile time on the smallest machine was not measured

## Order of work

1. ~~Decisions below~~ → design chosen 2026-12-21, name and symbol open until the deploy
2. ~~Contract, its tests and its README written here~~ → done 2026-12-21. First compiled in the cloud run the same day: 9 tests pass
3. **Next, owner:** cloud set-up, `cargo test`, commit `Cargo.lock`, `bash deploy.sh "<name>" "<symbol>"` → the contract address comes back, with the first error text if a step fails
4. Engine, app and sponsor changes with the real address. Pre-checked in the local browser harness against testnet with a simulated passkey, as for slices 2 to 7
5. Owner: cloud run with a real passkey. New checks: balance of both tokens, get test tokens, send the token to a `C…` and to a `G…` address, a token payment through the sponsor, a foreign `claim` refused by the sponsor
6. Later, optional: a CI job that builds and tests the contract (the CLI has an official action, to be pinned by commit like the others) ([install guide](https://developers.stellar.org/docs/tools/cli/install-cli))

Steps 2 and 4 can swap if the contract takes long: the app work can start against a stand-in SEP-41 token, see "Fallback".

## Decisions needed

1. ~~How test tokens are handed out~~ → **decided 2026-12-21: B, an open `claim` in the contract**
2. ~~Name and symbol~~ → **"JAYX Test Token" / `JTEST`, fixed at the deploy 2026-12-21.** The options were: They must say "test" and must not resemble an existing stablecoin. Safest: name "JAYX Test Token", symbol `JTEST`. With a dollar feel: name "Test Dollar (no value)", symbol `TESTUSD`. Symbols close to real ones (for example anything read as TUSD or USDT) are out
3. ~~Go-ahead for the engine, app and sponsor changes~~ → given 2026-12-21, written the same day

Taken as defaults unless told otherwise: 7 decimals, 1,000 tokens per claim, Rust and the CLI installed on demand in the cloud environment and not added to the dev container image.

## Risks and things not yet known

- ~~The first compile happens in the cloud. Macro spellings in the sketch may need a correction there~~ → compiled without a correction 2026-12-21
- Whether the smart-account kit signs a transfer of a non-native token the same way as XLM. Expected, since the wallet's rule is not tied to one contract **(unverified)**
- What a first token transfer costs the fee payer (a new balance entry is written). The sponsor's limit is 0.5 XLM per request. To measure
- Whether a public explorer shows the token balance of a wallet, for the "compare with the explorer" check **(unverified)**
- Balances archived after a month without use (above)
- Half a day is the limit set in `12-core-plan.md` for the Rust route before the fallback is taken

## Fallback

- A classic Stellar asset with its built-in token contract: no Rust, same SEP-41 calls. Deployed with `stellar contract asset deploy --asset CODE:ISSUER` ([cookbook](https://developers.stellar.org/docs/tools/cli/cookbook/deploy-stellar-asset-contract))
- Minting then needs the issuer's signature, so it is design A with the issuer key as the secret
- Useful also as a stand-in while the Rust contract is not deployed yet

## A third token: Circle's test USDC (added 2026-12-22)

- Asked for with the contract address `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` and Circle's page for USDC on Stellar
- Checked before it went into the token list:
  - Circle publishes the test network asset as `USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` ([Circle, USDC on Stellar](https://www.circle.com/multi-chain-usdc/stellar), [USDC contract addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses)). Neither page gives a contract address
  - The network derives exactly the address above from that asset (`stellar contract id asset --asset USDC:GBBD…FLA5`), and the contract answers `name` with `USDC:GBBD…FLA5`, `symbol` with `USDC`, `decimals` with 7
- It is a classic asset used through its built-in asset contract, the form described under "Fallback" above. Same calls as the other two tokens (`balance`, `transfer`, `approve`), so the engine needed no new path
- What is different from JTEST:
  - **A classic account (G…) must have added the asset (a trustline) to hold it.** A payment to one that has not fails in the preview. The app then looks the trustline up and says "This account cannot receive this token yet" (`CannotReceiveToken`, kind `cannot-receive`) in place of the general "would fail". A smart wallet (C…) needs no trustline
  - **The app cannot hand it out.** Circle's faucet does: 20 USDC per request, one request every 2 hours, behind a robot check ([faucet](https://faucet.circle.com/), read 2026-12-22, lists "Stellar Testnet"). The Funds screen links to it. Token field `faucetUrl`
  - Token field `issuer` marks such an asset
- Sponsor: the USDC contract is on the list of tokens it pays transfers and permissions for. Claims stay JTEST only. The hosted sponsor needs a new deployment
- Tried in the test page on the test network: balance reads 0, the trustline look-up answers false for an account that never added USDC and true for the issuer, the three screens list three tokens, About names the asset
- **Not tried, because the wallet holds no USDC:** receiving from the faucet, a real USDC payment, a USDC spending limit, the "cannot receive" message from end to end. **Whether Circle's faucet accepts a smart wallet's address (C…) is (unverified)**: its page says nothing about address forms
- Checks 130 to 136 in `apps/mobile/README.md`

### Circle's faucet and a smart wallet, read from the network 2026-12-22

- **The faucet does take a smart wallet's address.** For a C address it calls the token contract's `transfer` from its own account. For a G address it makes a classic payment
- **On that day its payments to smart wallets failed** with `insufficient_refundable_fee`, at least three times between 13:57 and 16:18 UTC, while its payments to classic accounts went through. The faucet's page still said "sent". Nothing was moved, and nothing waits anywhere: no claimable balance is made
- Cause: the test network's storage fees (see `15-shell-plan.md`, "Seen on the way"). The first USDC a smart wallet receives needs a new balance entry, and the preview priced that at about 35 XLM. The faucet's transactions offered about 30. A transfer to a holder that already has an entry costs next to nothing
- No trustline is involved: a contract address cannot have one and needs none
- A transfer to a classic account without a trustline fails in the preview with the asset contract's error number 13
- Way round while fees are high: receive at a classic account that has added USDC, then move it to the wallet with the contract's `transfer`, paid by that account
- The same price applies to this wallet's own first payment of USDC to any smart wallet that has none yet, which is above the fee sponsor's default cap

## A fourth token: Circle's test EURC (added 2026-12-23)

- Asked for by the owner as a default token, next to the test USDC
- Checked before adding:
  - Circle's page of EURC addresses names the Stellar testnet asset as `EURC-GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO` ([Circle, EURC contract addresses](https://developers.circle.com/stablecoins/eurc-contract-addresses), read 2026-12-23)
  - The network derives `CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ` from that asset (`stellar contract id asset`), and the contract answers `name` with `EURC:GB3Q…ZTVO`, `symbol` with `EURC`, `decimals` with 7
  - The price feed in use knows `EURC`: about 1.07 US dollars that day
- Wired in exactly as USDC: fourth entry of the engine's token list (issuer, faucet address, price name), on the sponsor's list of tokens, a coin of its own (`brand/tokens/eurc.svg`), one shared sentence and button for Circle's faucet on the test funds card
- About now says "not backed by real money" for both Circle tokens, where it said "dollars"
- With four tokens the first screen's balance list scrolls from the start (three lines high, as decided for long lists)
- Seen in the test browser at phone size: the fourth balance with its coin and its worth line, the sponsor's list holding the contract, the test funds card, About, the Security line, the token choice in Send
- **Not tried, because the wallet holds no EURC:** receiving from the faucet, a real EURC payment, an EURC spending limit. What the section above says about the first payment to a smart wallet while fees are high applies here too
- The hosted sponsor needs a new deployment

## Seen on the way

- Library 0.7.3 (2026-10-20) was a security release for the account contracts: a delegated signer could approve without a signature in some arrangements. 0.8.0 carries the fix. The wallet creates accounts with one passkey signer and no delegated signer ([advisory](https://github.com/OpenZeppelin/stellar-contracts/security/advisories/GHSA-jpg9-m7w4-c7wc)) **(that the pinned account code hash is the fixed build is taken from the kit's configuration, not checked by us)**
- `soroban-sdk` 30.1.0 came out on 2026-12-18. Not relevant until the library moves to SDK 30
- Stellar CLI 30.1.0 can build inside a container image (`stellar contract build --image …`) and produce a reproducible source archive. Not needed now, useful if a build ever has to be verified by others
