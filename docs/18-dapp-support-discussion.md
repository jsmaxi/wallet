# 18 — Dapp support for contract wallets: the open discussion

Written 2026-12-22. A short record of where the Stellar ecosystem discusses how dapps work with contract wallets (addresses that start with C), and what this project can add to it. **Nothing has been posted from this project yet.**

## Why it matters here

- Today's dapps ask a wallet to sign a whole transaction from a classic account (G). A passkey wallet is a contract and cannot do that
- So this wallet cannot be used with existing dapps until they support contract wallets. `17-demo-dapp-plan.md` describes what was built to show the other way: a site says which call it wants, and the wallet builds, signs and sends it

## Where it is discussed (read 2026-12-22)

- **The main thread:** [stellar-protocol issue #1928, "SEP-43: contract account support"](https://github.com/stellar/stellar-protocol/issues/1928). Open since May 2026, 36 comments, last activity 2026-12-18. It weighs three ways: `getAddress` also returns a source account; `signAuthEntry` gets a `submit` option; a new method `submitOperations`
- **The draft text:** [pull request #2081, "SEP-43: Add contract account support"](https://github.com/stellar/stellar-protocol/pull/2081). Open, a draft, updated 2026-12-19. It specifies `submitOperations` and `getOperationsStatus`. This wallet's request format follows it
- **Another implementation exists.** A comment of 2026-12-18 in the thread reports a wallet with both methods on testnet and mainnet, used by a bridge on mainnet. This project is therefore a second implementation, not the first
- **A rule from the thread that this wallet now follows:** a wallet must not report `failed` while an approval it signed can still be used. See `17-demo-dapp-plan.md`, "Progress"
- **Related discussions**, titles only read **(unverified beyond the title)**:
  - [#2017, wallet provider discovery (SEP-43 extension)](https://github.com/orgs/stellar/discussions/2017): how a dapp finds wallets
  - [#2045, signed messages for contract accounts](https://github.com/orgs/stellar/discussions/2045)
  - [#2026, a clear-signing descriptor standard for contract calls](https://github.com/orgs/stellar/discussions/2026): close to this wallet's review screen, to be read before that screen is called new
- **The wallet list most dapps use:** [Stellar Wallets Kit](https://github.com/Creit-Tech/Stellar-Wallets-Kit) has several open proposals for passkey and smart-account modules, the newest [a pull request of 2026-12-21](https://github.com/Creit-Tech/Stellar-Wallets-Kit/pull/132). A module for this wallet would be a pull request there

## What this project can add

Three things from the build are useful to that discussion:

1. **A privacy point.** A wallet must not answer by itself when the answer depends on which wallet is open. Otherwise a site can test a guessed address without the person seeing anything: it sends a request that names an address and reads from the kind of refusal whether the guess was right. This was found in this project's own code and fixed: such refusals wait for the person's press and are answered as a plain "no". Rule and test: `packages/core/src/requests`, and `17-demo-dapp-plan.md`, "Progress"
2. **A wallet without an extension.** This wallet is a website that a dapp opens in a window of its own. The two windows pass messages, and the wallet takes the name of the asking site from the browser. The draft describes the methods, not how a site reaches a wallet that is not an extension
3. **A demo site anyone can try against it.** `demo/dapp` is a page with no libraries that connects, asks for a small permission, an unlimited one and a change to the wallet itself, and shows what the wallet answers

One more finding belongs with point 2:

- A wallet that answers once and closes its window cannot wait for a signed approval to run out. It can say `pending`, but never a final `failed`. The dapp has to read the network itself. The draft's `getOperationsStatus` assumes a wallet that can be asked again later

## What to do with it

- **No new issue.** The question is already open in #1928
- **A comment in #1928**, as a second implementer, with the points above and a link to the demo site. Only after the repository is public, and posted by the project's owner, because it names the project
- **Wallet list:** a module for Stellar Wallets Kit, after the hackathon, and only once the draft has settled
- **Single dapps:** not approached one by one. They follow the standard and the wallet list
