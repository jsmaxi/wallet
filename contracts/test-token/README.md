# Test token

A token for the wallet's demo, shown next to XLM. It runs on the Stellar **test network only**.

- **It has no value and no peg.** Anyone can mint it, as often as they like
- Not audited as a whole. Use at your own risk
- Not associated with the Stellar Development Foundation

## Where it is

Deployed on the Stellar test network on 2026-12-21 as "JAYX Test Token", symbol `JTEST`:

```
CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG
```

A reset of the test network removes it. See "After a reset of the test network" below.

## What it is

A standard token (SEP-41) put together from OpenZeppelin's Stellar library, `stellar-tokens` 0.8.0. Balances, transfers, allowances, burning, name, symbol and decimals are the library's code, unchanged.

One function is our own:

- `claim(to)` mints 1,000 tokens to the address `to`. Anyone may call it, for any address, and nobody has to approve it

That is the whole faucet. No key is needed to hand out test tokens, so there is no secret to keep.

The contract has no owner, no administrator and no upgrade function. Once it is deployed, nobody can change it, its authors included. The name and the symbol are given at deployment and stay.

The token has 7 decimals, as Stellar assets do.

## Where it is built

**In a cloud development environment, not on a personal computer.** Building a Rust project runs code from its dependencies on the building machine, so it is kept off personal computers, like the app's installs.

Note for a computer that has Rust installed: any Rust command run inside this folder makes `rustup` download the version named in `rust-toolchain.toml`. Do not run `cargo`, `rustc` or `rustfmt` here unless you mean to build here.

## Set up, once per cloud environment

Rust, without a default version. The version named in `rust-toolchain.toml` is fetched on first use, together with the build target for contracts.

```sh
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
. "$HOME/.cargo/env"
```

The Stellar CLI, version 30.1.0, checked against the SHA-256 that is published with the release.

```sh
cd /tmp
curl -fsSLO https://github.com/stellar/stellar-cli/releases/download/v30.1.0/stellar-cli_30.1.0_amd64.deb
echo "f4c5fdc161ee6945da9983ea29ed1573cbc57b35856534e9f35a5a7fc31a5bc6  stellar-cli_30.1.0_amd64.deb" | sha256sum -c -
sudo apt-get update
sudo apt install ./stellar-cli_30.1.0_amd64.deb
stellar --version
```

The checksum line, the third one, must print `OK`. If it does not, stop and do not install the file.

`sudo apt-get update` fetches the system's package lists. A fresh cloud environment has none, and the install then fails with "libdbus-1-3 but it is not installable". That package is a system library the CLI needs.

## Test

The set-up above ends in `/tmp`. Go to this folder first. In a cloud environment the repository is under `/workspaces/`:

```sh
cd /workspaces/*/contracts/test-token
pwd && ls
```

The `*` stands for the repository's folder name. The path printed should end in `contracts/test-token`, and the list should show `Cargo.toml` and `src`. If the folder is missing, pull the latest commits first.

Then run the tests:

```sh
cargo test
```

If the answer is `cargo: command not found`, Rust is not set up in this terminal yet. Run the first block of the set-up, then try again.

The very first run writes `Cargo.lock`, the list of exact dependency versions with their checksums. Commit that file. From then on use `cargo test --locked`, which fails instead of changing the list.

The tests check: name, symbol and decimals, a balance of zero for a new address, that a claim adds exactly 1,000 tokens and asks nobody, that claims add up, that a transfer moves exactly its amount and needs the sender's approval, that a transfer of more than the balance fails, burning, and the same through the standard token client.

## Deploy

```sh
bash deploy.sh "<name>" "<symbol>"
```

The script builds the contract with `stellar contract build --locked` and deploys it to the test network. It prints the token's address, 56 characters starting with `C`. It refuses a name and symbol that do not contain the word "test".

The first run makes an account named `token-deployer` in the CLI's key store and funds it from the test faucet. That account pays for the deployment. It has no say over the token afterwards.

Then try it, with any address of yours:

```sh
stellar contract invoke --id test-token --source-account token-deployer --network testnet -- claim --to <address>
stellar contract invoke --id test-token --source-account token-deployer --network testnet -- balance --account <address>
stellar contract invoke --id test-token --source-account token-deployer --network testnet -- symbol
```

The balance reads `"10000000000"`: 1,000 tokens in the smallest unit.

## After a reset of the test network

The test network is reset a few times a year, with notice. A reset removes every account and contract.

A contract's address follows from the deploying account and a fixed value in `deploy.sh`. With the same `token-deployer` key the token gets the same address again, so nothing in the app has to change:

```sh
stellar keys fund token-deployer --network testnet
bash deploy.sh "<name>" "<symbol>"
```

If the key is gone, for example because the cloud environment was deleted, the script makes a new one and the token gets a new address. Then the address has to be updated where the wallet and the fee sponsor list their tokens.

To keep the same address across environments, keep the deploying key. `stellar keys address token-deployer` prints its public address, which is safe to share. `stellar keys secret token-deployer` prints its secret key. Store that in a password manager and nowhere else: not in this repository, not in a chat, not in a log. In a new environment, `stellar keys add token-deployer --secret-key` asks for it and stores it again.

Running the script while the token still exists fails with a message that the contract already exists. That is expected.

## Files

| File | Role |
|---|---|
| `src/contract.rs` | The contract |
| `src/test.rs` | Its tests |
| `Cargo.toml` | Dependencies, at exact versions, and the build settings |
| `rust-toolchain.toml` | The Rust version and the build target |
| `deploy.sh` | Build and deploy, test network only |

## Updating pinned versions

- **Token library and SDK:** they move together. The library names the SDK version it is built for. Change both in `Cargo.toml`, run `cargo test`, read the diff of `Cargo.lock` and commit both files
- **Rust:** change `channel` in `rust-toolchain.toml` and run the tests
- **Stellar CLI:** change the version and the checksum in this file together. Take the checksum from the release page

A deployed token does not change when these files change. A new build is a new token at a new address, unless the old one is gone after a reset.

## Limits

- Data on the network has a lifetime. A balance that no transaction touches for a long time is archived and has to be restored before it can be used. The same holds for the contract itself. Fine for a demo
- The contract as a whole is not audited. The library it is built from has audit reports in its own repository
