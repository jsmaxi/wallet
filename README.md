<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/jayx-logo-horizontal-on-dark.svg">
    <img src="brand/jayx-logo-horizontal.svg" alt="JAYX" height="72">
  </picture>
</p>

# JAYX Wallet

**Move freely. Stay sovereign.**

A non-custodial, mobile-first wallet for the Stellar network: passkey smart accounts by default.

## Who it is for

People who want to use Stellar without a seed phrase to guard and without XLM in hand to pay the first fee. The first users in mind are people who already use Stellar's apps and want a wallet that explains what they are about to sign. It should serve someone who has never held a key just as well: the screen lock of their device is all they need.

## What is different

- **No seed phrase and no fee to start.** The wallet is a passkey smart account. A fee sponsor pays the network fee, and only for the kinds of call on its list.
- **You see what you sign, in plain words.** Every review is built from the network's own preview of the transaction. What looks dangerous is stopped before the device asks for a fingerprint.
- **The protections are on the network, not in the app.** The spending limit, the recovery code and the second passkey are rules of the wallet's own contract. A guard refuses a change that would lock you out.
- **Ready for post-quantum signatures.** A payment can carry an ML-DSA-65 signature beside the passkey's.
- **A way for sites to ask a contract wallet.** It follows the open draft for contract wallets in SEP-43, with a demo site to try it.

## Try it in ten minutes

Start the wallet and the demo site as described under [How to run](#how-to-run). Everything is on the test network and costs nothing.

1. **Create a wallet.** Press **Create wallet** and confirm with your device. There is no seed phrase and no fee.
2. **Get test funds.** A new wallet offers them on its first screen. Press **Get test XLM**, then **Get test JTEST**. Later you find both under **Test funds** in the wallet panel.
3. **Pay someone.** Press **Send**, enter any test network address and an amount, and read the review before you confirm. To have an address at hand, press **Create a new wallet** under **Wallets** and pay that one.
4. **Let the wallet stop you.** Open **Security** in the wallet panel and set a spending limit of 50 JTEST a day. Then send 60 JTEST. The app stops it. **Let the contract refuse it** shows the wallet's own contract refusing the same payment.
5. **Paste a transaction from outside.** Press **Paste** and choose the example **An unlimited permission to spend the test token**. The wallet explains it and stops.
6. **Let a site ask.** On the demo site press **Connect a wallet**, then try a permission and a swap of 10 XLM. Each request opens the wallet in a window of its own, where you approve or refuse it.
7. **Get back in without the passkey.** In **Security** add a recovery code. Sign out, press **Recover with a code** and enter the wallet's address and the code. The wallet opens with a new passkey.

[`apps/mobile/README.md`](apps/mobile/README.md) has the full list of checks, screen by screen.

## How it fits together

The picture is in [`docs/architecture.svg`](docs/architecture.svg): what runs in the browser, what runs beside it, what lives on the test network, and the five steps of a payment.

The engine decides and explains, and never talks to the network itself. The adapters are the only code that reaches outside. The fee sponsor pays fees and cannot change what was signed. The account contract on the network has the last word on every key, rule and limit.

## Status

- **Hackathon prototype**, built during Stellar Hacks: Full Orbit in December 2026. It runs in a browser, on a phone or a computer. There are no store apps.
- **Testnet only.** Do not send real funds.
- **Not audited. Use at your own risk.**
- **Not associated with the Stellar Development Foundation.**

### What works today

Everything below runs on the Stellar test network.

- **A wallet behind a passkey.** Create one with your device's screen lock and sign in again later. There is no seed phrase. The wallet is a smart account, a contract of its own on the network.
- **Several wallets on one browser.** Each has its own passkey, and you can give it a name and a picture.
- **Balances and worth.** XLM, the project's test token and Circle's test USDC and EURC are built in. You can add more tokens from a published list or by address. Worth is shown in US dollars or euros, from Reflector's public price feeds.
- **Send and receive.** Pay an address or a contact, and show your address as a QR code. Every payment is reviewed first. The review is built from the network's own preview, with cautions and hard stops in plain words.
- **No fees for the person.** A fee sponsor pays the network fee, and only for the kinds of call on its list.
- **Activity.** Payments in and out over the past seven days.
- **Limits and ways back in.** A spending limit per token and day that the wallet's own contract enforces. A recovery code. A second passkey. A guard that refuses a change which would lock you out.
- **A post-quantum key beside the passkey.** Optional, ML-DSA-65. A payment can then carry both signatures. This makes the wallet post-quantum ready. It is not protection yet, because the passkey alone still opens the wallet.
- **Transactions from outside.** Paste a transaction to have it explained before you sign. A site can also ask the wallet in a window of its own, following the open draft for contract wallets in SEP-43. The demo site shows this with permissions and a swap on a test pool.
- **A hub of links.** Other projects on Stellar by kind, plus your own links. Each opens in a new tab.
- **Your own network addresses.** The wallet can read the test network through an RPC and a Horizon service of your choice. Each address is asked which network it serves before it is kept.
- **The look.** Dark and light, flat or raised buttons, and a wallet panel that docks to any edge. A reload comes back to the screen that was open.

### What is not there

- **No main network.** The network chooser names it as coming later and nothing more.
- **No swap, bridge, buying or selling inside the wallet.** The hub only links out.
- **Existing dapps cannot connect to it.** They offer classic accounts through their own wallet lists. How a contract wallet such as this one connects is still an open draft, and the wallet follows that draft with its own demo site.
- **A passkey belongs to the address it was made on.** A wallet created on one address of the app does not open on another, except through its recovery code.
- **The post-quantum check is another project's contract** and is not audited.
- **Prices are for show.** They are the prices of the real tokens. Test tokens are worth nothing.
- **English only.**

### How it was checked

- More than a thousand unit tests cover the wallet engine, the fee sponsor and the demo site's own code. They run with a type check on every push to the main branch, together with a check of the dependencies against known security advisories.
- Each of the two contracts has tests of its own. A separate check runs them when a contract changes.
- Browser tests open the built wallet and the demo site in a real browser and press what a person would press. Among them is the second window a site opens to ask the wallet. They run in a check of their own, and one of them can create a wallet on the test network with a simulated passkey when asked to.
- [`apps/mobile/README.md`](apps/mobile/README.md) lists what to check by hand, screen by screen. The checks up to and including the post-quantum key were gone through on a phone, with no failure reported. What came after that was seen in a test browser with a simulated passkey: the hub, the swap on the demo site, the network settings and the screens that keep their place.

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

Browser tests are in [`tests/browser/`](tests/browser/). They run in the repository's checks or in a cloud development environment, and its README has the commands.

### Settings

None is required. Three are optional and are read when the app is built:

| Setting | What it does |
|---|---|
| `EXPO_PUBLIC_SPONSOR_URL` | Address of the fee sponsor. Without it the test account in the browser pays |
| `EXPO_PUBLIC_SUPPORT_URL` | Address the **Support** line opens. Without it the line is not shown |
| `EXPO_PUBLIC_DEMO_SITE_URL` | Address of the demo site. The first screen then has a button that opens it. For a local run: `http://localhost:4180` |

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

Ideas for later are collected in [`docs/24-future-ideas.md`](docs/24-future-ideas.md). They are possibilities, not the roadmap. The one worked out furthest there is a wallet that a person's own software agent can shape: the agent gets a key of its own under a narrow rule, and the wallet's contract holds it to that rule.

## Repository

- [`packages/core/`](packages/core/): the wallet engine. Its tests run with Node alone, no install needed.
- [`apps/mobile/`](apps/mobile/): the app.
- [`services/api/`](services/api/): the fee sponsor, which pays the network fees of the wallet's transactions.
- [`contracts/test-token/`](contracts/test-token/): the project's own test token.
- [`contracts/test-pool/`](contracts/test-pool/): a small pool that trades XLM for the test token, for the demo site's swap example. On the test network at `CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP`.
- [`demo/dapp/`](demo/dapp/): the demo site that asks the wallet.
- [`tests/browser/`](tests/browser/): browser tests of the built wallet and the demo site. Outside the workspace, with a lockfile of their own.
- [`api/`](api/) and [`vercel.json`](vercel.json): what a host needs to serve the app and the fee sponsor from one address.
- [`spikes/`](spikes/): the three feasibility tests that came first.

## Development

For developers and contributors: see [DEVELOPMENT.md](DEVELOPMENT.md) for every command, the pinned versions and the ground rules.

## Licence

Apache-2.0, see [LICENSE](LICENSE). Provided as is, without warranty.

---

<p align="center"><strong>A wallet for everyone.</strong></p>
