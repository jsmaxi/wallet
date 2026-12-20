<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/jayx-logo-horizontal-on-dark.svg">
    <img src="brand/jayx-logo-horizontal.svg" alt="JAYX" height="72">
  </picture>
</p>

# JAYX Wallet

**Move freely. Stay sovereign.**

A non-custodial, mobile-first wallet for the Stellar network: passkey smart accounts by default, and a plain-language view of every transaction before you sign it.

## Status

- **Hackathon prototype, early build.** The engine basics and an app skeleton exist. There are no wallet features yet.
- **Not audited. Use at your own risk.**
- **Testnet only.** Do not send real funds.
- **Not associated with, endorsed by or sponsored by the Stellar Development Foundation.** JAYX is an independent project.

## Documentation

Planning notes live in [`docs/`](docs/). Start with the [product brief](docs/01-product-brief.md), the [hackathon plan](docs/09-hackathon-plan.md) and the [roadmap](docs/07-roadmap.md). Brand files are in [`brand/`](brand/) with notes in [`docs/10-brand.md`](docs/10-brand.md).

## Repository

- [`packages/core/`](packages/core/): the wallet engine. Its tests run with Node alone, no install needed.
- [`apps/mobile/`](apps/mobile/): the app. It is installed and run in a cloud development environment, see its README.
- [`spikes/`](spikes/): the three feasibility tests that came first.

## Licence

Apache-2.0, see [LICENSE](LICENSE). Provided as is, without warranty.
