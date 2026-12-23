<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/jayx-logo-horizontal-on-dark.svg">
    <img src="brand/jayx-logo-horizontal.svg" alt="JAYX" height="72">
  </picture>
</p>

# JAYX Wallet

**Move freely. Stay sovereign.**

A non-custodial, mobile-first wallet for the Stellar network: passkey smart accounts by default.

## Status

- **Hackathon prototype, early build.** It can create a passkey wallet on testnet, sign in again, show the balance, get test funds, send a payment and show its address as a QR code. Every payment is reviewed first, and the review is built from the network's own preview.
- **Not audited. Use at your own risk.**
- **Testnet only.** Do not send real funds.
- **Not associated with the Stellar Development Foundation.**

## How to run

Everything runs on the Stellar test network. No account, key or secret is needed to try it.

You need Node.js 22 (22.13 or newer) with Corepack, and a browser with passkey support on a device that has a screen lock.

### The wallet

From the repository root:

```sh
corepack enable
pnpm install
pnpm web
```

Open `http://localhost:8081`. Press **Create wallet**, confirm with your device, then get test funds on the first screen.

- Network fees are paid for you. As started here, a throwaway test account kept in the browser pays them. To run the project's fee sponsor instead, see [`services/api/`](services/api/README.md).
- A passkey belongs to the address it was made on. A wallet created on `localhost:8081` opens there only.

### The demo site

A small page that asks the wallet for things, the way any site would. It needs Node only. In a second terminal:

```sh
node demo/dapp/serve.mjs
```

Open `http://localhost:4180` and press **Connect a wallet**. The wallet opens in a window of its own, explains each request and lets you approve or refuse it. The bar at the lower edge of the page switches between its two examples, permissions and a swap. If the wallet runs at another address, open `http://localhost:4180/?wallet=WALLET_ADDRESS` instead.

### Tests

```sh
pnpm test
pnpm typecheck
```

### Settings

None is required. Two are optional and are read when the app is built:

| Setting | What it does |
|---|---|
| `EXPO_PUBLIC_SPONSOR_URL` | Address of the fee sponsor. Without it the test account in the browser pays |
| `EXPO_PUBLIC_SUPPORT_URL` | Address the **Support** line opens. Without it the line is not shown |

The fee sponsor has settings of its own, listed in [`services/api/README.md`](services/api/README.md). Its secret key belongs in the host's secret store and never in this repository.

### More

- In a cloud development environment such as GitHub Codespaces the commands are the same. Use `sudo corepack enable`, and open the forwarded ports in place of `localhost`.
- [DEVELOPMENT.md](DEVELOPMENT.md) lists every command.
- [`apps/mobile/README.md`](apps/mobile/README.md) lists what to check by hand, screen by screen.
- [`demo/dapp/README.md`](demo/dapp/README.md) explains how the demo site talks to the wallet.

## Contracts on the test network

Every address below is on the Stellar test network. Each links to its page on a public explorer. The wallet reads all of them from one file, [`packages/core/src/network/index.ts`](packages/core/src/network/index.ts).

### This project's own

| Contract | Address | What it is for |
|---|---|---|
| Test token, JTEST | [`CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG`](https://stellar.expert/explorer/testnet/contract/CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG) | A token without value that anyone can mint, 1,000 at a time. The wallet uses it for payments, limits and permissions. Source in [`contracts/test-token/`](contracts/test-token/) |
| Test pool | [`CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP`](https://stellar.expert/explorer/testnet/contract/CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP) | Trades XLM for JTEST, for the demo site's swap example. It has no owner and cannot be upgraded. Source in [`contracts/test-pool/`](contracts/test-pool/) |

Every wallet a person creates is a contract of its own, with an address that starts with `C`. The wallet shows that address on its first screen, with a link to the explorer.

### Made by others, used by the wallet

| Contract | Address | What it is for |
|---|---|---|
| Passkey check | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) | Checks a passkey's signature for a wallet |
| Plain key check | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) | Checks the signature of a recovery code |
| Spending limit | [`CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`](https://stellar.expert/explorer/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5) | Holds and enforces a wallet's limit per token and day |
| Post-quantum check | [`CANJ3PIMAOBUEIJRQN7FZ2MHUISKQH7PDXHU4L5HLRMK6HSUSFTB6J43`](https://stellar.expert/explorer/testnet/contract/CANJ3PIMAOBUEIJRQN7FZ2MHUISKQH7PDXHU4L5HLRMK6HSUSFTB6J43) | Checks an ML-DSA signature, for a wallet that added a post-quantum key beside its passkey. By Manatee Wallet, not audited |
| Price feed, tokens | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) | Reflector's prices of the real tokens in US dollars. Read only, for the worth lines |
| Price feed, euro | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) | Reflector's price of one euro in US dollars. Read only |
| XLM | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) | The network's own token, through its built-in contract |
| Circle test USDC | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) | The test asset of Circle's test issuer, through its built-in contract. No value |
| Circle test EURC | [`CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ`](https://stellar.expert/explorer/testnet/contract/CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ) | The same for the euro test asset. No value |

The first three are OpenZeppelin's smart account contracts, as deployed on the test network for the smart account kit. A wallet's own code is theirs too. The wallet creates accounts only from the code with the hash `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` and refuses any other.

### The fee sponsor

The fee sponsor is a small service, not a contract. It pays the network fee of a wallet's transaction from a test account of its own, and only for the kinds of call on its list: creating a wallet, payments, test funds, the wallet's own rule changes, permissions on listed tokens and a swap on the test pool. It never holds a wallet's key and cannot change what a wallet signed. Source and settings are in [`services/api/`](services/api/README.md).

## Documentation

Planning notes live in [`docs/`](docs/). Start with the [product brief](docs/01-product-brief.md), the [hackathon plan](docs/09-hackathon-plan.md) and the [roadmap](docs/07-roadmap.md). Brand files are in [`brand/`](brand/) with notes in [`docs/10-brand.md`](docs/10-brand.md).

## Repository

- [`packages/core/`](packages/core/): the wallet engine. Its tests run with Node alone, no install needed.
- [`apps/mobile/`](apps/mobile/): the app.
- [`services/api/`](services/api/): the fee sponsor, which pays the network fees of the wallet's transactions.
- [`contracts/test-token/`](contracts/test-token/): the project's own test token.
- [`contracts/test-pool/`](contracts/test-pool/): a small pool that trades XLM for the test token, for the demo site's swap example. On the test network at `CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP`.
- [`demo/dapp/`](demo/dapp/): the demo site that asks the wallet.
- [`spikes/`](spikes/): the three feasibility tests that came first.

## Development

For developers and contributors: see [DEVELOPMENT.md](DEVELOPMENT.md) for every command, the pinned versions and the ground rules.

## Licence

Apache-2.0, see [LICENSE](LICENSE). Provided as is, without warranty.

---

<p align="center"><strong>A wallet for everyone.</strong></p>
