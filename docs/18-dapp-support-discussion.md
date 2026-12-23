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
  - Read again 2026-12-23, all 131 issues and pull requests: passkey and smart-account support is discussed in issues [#90](https://github.com/Creit-Tech/Stellar-Wallets-Kit/issues/90), [#91](https://github.com/Creit-Tech/Stellar-Wallets-Kit/issues/91), [#93](https://github.com/Creit-Tech/Stellar-Wallets-Kit/issues/93), [#95](https://github.com/Creit-Tech/Stellar-Wallets-Kit/issues/95) and offered as code in pull requests [#94](https://github.com/Creit-Tech/Stellar-Wallets-Kit/pull/94), [#112](https://github.com/Creit-Tech/Stellar-Wallets-Kit/pull/112), [#132](https://github.com/Creit-Tech/Stellar-Wallets-Kit/pull/132). All are open, none is merged
  - The maintainer's view (replies in #90 and #91, June 2026): passkey support is welcome, as a regular module that a site chooses to include. A contract account does not fit the kit's signing method, which expects a whole transaction with a source account, so such a module mostly signs approvals. A module that sends the transaction through its own relay "breaks the natural flow" and sites may ignore it
  - The maintainer's reply on #132 (2026-12-21): no smart-wallet pull requests are accepted for now, until the discussion in `stellar-protocol` #1928 shows how a site can treat G and C accounts alike
  - So a new issue there would repeat what is open. The place that decides is #1928

## What this project can add

Three things from the build are useful to that discussion:

1. **A privacy point.** A wallet must not answer by itself when the answer depends on which wallet is open. Otherwise a site can test a guessed address without the person seeing anything: it sends a request that names an address and reads from the kind of refusal whether the guess was right. This was found in this project's own code and fixed: such refusals wait for the person's press and are answered as a plain "no". Rule and test: `packages/core/src/requests`, and `17-demo-dapp-plan.md`, "Progress"
2. **A wallet without an extension.** This wallet is a website that a dapp opens in a window of its own. The two windows pass messages, and the wallet takes the name of the asking site from the browser. The draft describes the methods, not how a site reaches a wallet that is not an extension
3. **A demo site anyone can try against it.** `demo/dapp` is a page with no libraries that connects, asks for a small permission, an unlimited one and a change to the wallet itself, and shows what the wallet answers

One more finding belongs with point 2:

- A wallet that answers once and closes its window cannot wait for a signed approval to run out. It can say `pending`, but never a final `failed`. The dapp has to read the network itself. The draft's `getOperationsStatus` assumes a wallet that can be asked again later

## A dapp that already works with contract wallets: Zenex (read 2026-12-23)

- Zenex is a perpetual futures exchange on Stellar. Sources: its documentation at [docs.zenex.trade](https://docs.zenex.trade/) and the source of those pages in the `zenith-protocols/zenex-docs` repository. The app's own source is not public
- **Its contracts take a contract address as the owner of orders and positions.** Nothing in them asks for a classic account
- **Its app supports "browser wallets and passkey smart wallets".** The passkey wallet is one the app sets up itself, through its own wallet factory. It is built on the same kind of smart account as this wallet: signers, context rules, policies, a passkey verifier and an ed25519 verifier from the same kit
- A passkey wallet there never submits a transaction. It signs permissions for single calls, and a relayer submits and is paid a token fee through a fee forwarder, within a cap the person signed. The same split as here: the wallet signs the call, somebody else pays the network
- "One-click trading" is a context rule with a session key and a policy that pins the markets, the token, the fee forwarder and the fee recipient. The policy has no amount cap, which the pages say plainly
- **What this does not give:** a way to connect a contract wallet made elsewhere. A passkey belongs to the site that made it, so Zenex's site cannot use this wallet's passkey, and its wallet factory makes a different address. Its test app's Connect dialog, seen the same day, offers three things: **Passkey** (its own, marked recommended), **Create passkey wallet**, and **Browser wallet**, whose list is xBull, Albedo, Ledger, HOT Wallet, WalletConnect, Varial, LOBSTR and Hana Wallet. No entry takes a contract wallet made elsewhere
- **What it shows:** the dapp side of the question is being solved one dapp at a time, each with its own built-in wallet. That is the cost the open standard above would remove
- For later: its integration pages describe a wallet that signs authorization entries while a hosted relay submits, which is how this wallet signs already. A Perps entry in this wallet could therefore be built on its SDK and relay. Access to the relay is by its own rules and would have to be asked for. Not planned

## Five more dapps, checked the same way (2026-12-23)

Each was checked in three places: the wallet choices its app shows, what its contract asks of the caller, and what its documentation or kit says about a contract account. Nothing was connected, signed or created anywhere.

| Dapp | Wallet choices in the app | Contract takes a contract address | App can be used with this wallet today | A documented way for a contract wallet |
| --- | --- | --- | --- | --- |
| Blend (lending) | Classic wallets, through Stellar Wallets Kit | Yes | No | No |
| Soroswap (swap) | Classic wallets, through Stellar Wallets Kit | Yes | No | No |
| XOXNO (lending) | Classic wallets | Yes | No | **Yes, in its kit** |
| Allbridge Core (bridge) | Classic wallets | Yes, by the code | No | No |
| Aquarius (swap, pools) | Classic wallets | Yes, by its documentation | No | No |
| Zenex (perps, above) | Its own passkey wallet, plus classic wallets | Yes | No | Its own wallet only |

**The same answer five times:** the contracts do not care what kind of address calls them, and the apps offer classic wallets only. A classic wallet signs the whole transaction and is its source. A contract wallet cannot do either, so it does not fit behind the same button. That is the gap the open proposal above closes.

### Blend

- Test app: [testnet.blend.capital](https://testnet.blend.capital/). Documentation: [docs.blend.capital](https://docs.blend.capital/). The app's source is public (`blend-capital/blend-ui`), and the documentation says the same source runs the test app and the main one
- **Wallets:** read from that source, not from the dialog, because the test app opens with a terms notice that was left alone. The list is xBull, Varial, LOBSTR, Albedo, Hana, Ledger, WalletConnect, HOT Wallet and MetaMask, through Stellar Wallets Kit
- **How the app signs:** it loads the connected address as a classic account, makes it the source of the transaction, and asks the wallet to sign the whole transaction. A contract address is not an account that can be loaded this way
- **Contract:** the pool's `submit(from, spender, to, requests)` asks `spender` to approve, and `from` as well when they differ. Any address can do that, a contract included (`blend-capital/blend-contracts-v2`, `pool/src/contract.rs`)
- **Documentation:** no mention of smart wallets, passkeys or contract accounts
- **For this wallet:** a pasted or site-asked `submit` call would work against the pool as it is. It would be a caution at the review, and the sponsor does not pay for it

### Soroswap

- App: [app.soroswap.finance](https://app.soroswap.finance/), and on the test network [testnet.soroswap.finance](https://testnet.soroswap.finance/). Documentation: [docs.soroswap.finance](https://docs.soroswap.finance/). The current app's source is not public (the public `frontend` repository is marked old)
- **Wallets, seen in the dialog:** Albedo, xBull, HOT Wallet, Ledger, WalletConnect, Varial, MetaMask, Rabet, LOBSTR, Hana Wallet and Klever Wallet, through Stellar Wallets Kit
- **Contract:** the router's swap and liquidity functions ask the `to` address to approve. Any address can, a contract included (`soroswap/core`, `contracts/router/src/lib.rs`)
- **Kit and service:** the service builds a transaction for a `from` address and hands it back to be signed. Every example uses a classic address. Whether it builds for a contract address was not tried (unverified)
- **Documentation:** no mention of smart wallets, passkeys or contract accounts. It also says the aggregator has no test network deployment with live venues, so a test swap goes through the router alone
- **For this wallet:** the Swap tile could call the router directly with the wallet as `to`, which needs no service. Not planned

### XOXNO

- App: [xoxno.com/defi/lending](https://xoxno.com/defi/lending). Documentation: [Stellar Lending](https://xoxno.com/docs/stellar-lending/overview) and its [kit page](https://xoxno.com/docs/stellar-lending/dev/sdk)
- **Wallets, seen in the dialog:** MetaMask, LOBSTR, Varial, Ledger, Trezor, and a further entry "Stellar Wallets" for extensions, which was not opened. The getting-started page names Freighter, xBull, Albedo and Lobstr, on the main or the test network
- **The kit documents contract accounts by name.** Its page has a section "Simulation and smart accounts": pass the contract address that owns the assets as the caller, a classic account as the fee payer and source, and a function that signs each authorization entry. The kit then checks the recorded approvals and runs a second, enforcing preview before anything is sent
- That is exactly how this wallet works already: the wallet signs the call, the sponsor is the source and pays
- A test address for its read service is documented, so positions and markets can be read without a key
- A lending account there is held as a transferable position token in the wallet. Sending that token away moves the collateral and the debt with it, which a review screen in this wallet would have to say
- **For this wallet:** the only one of the six where a built-in entry needs no change on the dapp's side. It would need its kit as a new dependency, a rule in the sponsor for those calls, and a review that names the position token. Not planned

### Allbridge Core

- App: [core.allbridge.io](https://core.allbridge.io/). Documentation: [docs-core.allbridge.io](https://docs-core.allbridge.io/). This is the main network app. No test network was found for it, see the table below
- **Wallets for Stellar, seen in the dialog:** Varial, WalletConnect and Hana
- **Contract:** `swap_and_bridge` and `swap` ask the sender to approve, and the helper that turns an address into 32 bytes handles both a classic account and a contract (`allbridge-io/allbridge-core-soroban-contracts`). So a contract can send, by the code
- **Kit:** the Stellar send path builds the transaction with the sender as its source, so it expects a classic account (`allbridge-io/allbridge-core-js-sdk`). A helper for one of its routes accepts a contract address as the recipient
- **Receiving into a contract wallet:** the documentation says a recipient on Stellar needs a trust line first. A contract address needs none. Whether the app accepts a contract address as the recipient, and whether the delivery then arrives, was not tried (unverified). A bridge is the wrong place to guess: try it with a small amount on a test network before telling anyone it works
- **Documentation:** no mention of smart wallets, passkeys or contract accounts

### Aquarius

- App: [aqua.network](https://aqua.network/). Documentation: [docs.aqua.network](https://docs.aqua.network/). A test network app runs at [testnet.aqua.network](https://testnet.aqua.network/), see the table below
- **Wallets, seen in the dialog:** LOBSTR, "Stellar Wallets" (Varial, MetaMask, HOT Wallet, xBull, Albedo, Hana Wallet, Rabet), WalletConnect and Ledger. Under "Advanced options": signing with Stellar Laboratory, and a secret key
- **Contract:** the documentation says every write asks the `user` address to approve, and lists the nested calls each one needs, such as the token transfer inside a swap. Nothing there needs a classic account. The contract source was not found in public, so this rests on the documentation
- **Kit:** built for a classic account. The approval it builds is tied to the source of the transaction ("the `user` argument is the transaction source account"), and the signer signs the whole envelope. Its only word on other account kinds is multisig, which is still a classic account
- **Limit orders:** the free way of placing one needs a classic account with a single key. Everything else goes through a transaction
- **Documentation:** no mention of smart wallets, passkeys or contract accounts
- **One rule there is worth taking over.** Its page on approvals says never to sign the approval that a preview records, because a pool can hold any token and a token's transfer can ask for an unrelated approval on the way. It says to build the approval from the arguments you mean, then preview in enforcing mode, which fails if the contract asks for more
- This wallet signs what the preview records, and shows every further call the approval covers as a caution on the review. Its sponsor does not pay for an approval with further calls. A built-in swap should go one step past that: build the expected approval itself, as that page lists it, and stop on any difference
- **For this wallet:** the Swap tile could call the router with the wallet as `user`. The approval would carry the nested transfer, so the sponsor needs a rule for exactly that shape. Not planned

## Where each one runs on the test network (read 2026-12-23)

| Dapp | Test network app | Addresses and services | Test funds |
| --- | --- | --- | --- |
| Zenex | [testnet.zenex.trade](https://testnet.zenex.trade/) | In its documentation | Not looked for |
| Blend | [testnet.blend.capital](https://testnet.blend.capital/) | `testnet.contracts.json` in `blend-capital/blend-utils`, linked from the documentation | Not looked for |
| Soroswap | [testnet.soroswap.finance](https://testnet.soroswap.finance/) | `public/testnet.contracts.json` in `soroswap/core`. The service takes `?network=testnet` | [faucet.soroswap.finance](https://faucet.soroswap.finance), and a mint button in the app's balance section |
| XOXNO | None found | Test addresses for its read service, swap service and RPC gateway are in its documentation, and its kit has a test deployment | Not looked for |
| Allbridge Core | None found | None. The documentation and the kit's settings name the main network only | None |
| Aquarius | [testnet.aqua.network](https://testnet.aqua.network/) | "Addresses & networks" page: router `CBCFTQSPDBAIZ6R6PJQKSQWKNKWH2QIV3I4J72SHWBIK3ADRRAM5A6GD`, and a test service | Test assets from one shared issuer, got by swapping test XLM |

- **Found by address, not in the documentation:** the Soroswap and Aquarius test apps. Their documentation speaks of a test interface without giving its address. Both were confirmed by what they load: the Soroswap one lists the test network's XLM contract, the Aquarius one links to the test issuer its documentation names
- **Their wallet dialogs were not opened again.** They are the same apps as the main ones, so the same classic wallet lists are expected
- **XOXNO:** the documentation says lending and the swap service support both networks. A test address for the app itself did not answer
- **Soroswap router on the test network:** `CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD`. Its aggregator has no live test deployment
- **Every dapp has its own test tokens.** The USDC in Blend's, Soroswap's and Aquarius's test pools is each one's own token, not the issuer's test USDC this wallet lists. Only test XLM is shared. A trial from this wallet would start from XLM
- **Resets:** Aquarius says its contract addresses stay the same across test network resets, while pools and balances are rebuilt

## Answers from the community

Paraphrased, not quoted.

- **Stellar Wallets Kit:** smart wallets could be added to the kit, and two are already waiting. First the kit's own change is being defined, so that it supports G and C accounts alike. Until then no smart wallet goes in
- **Zenex:** it could switch an outside wallet on for its test app, but would not maintain a connection of its own. Either Smart Account Kit or Stellar Wallets Kit would have to carry it. Then adding it to the site is easy
  - Its earlier points: a passkey is tied to the site that made it, so a passkey wallet made elsewhere cannot sign on its site, even with the same account contract. Its app is built on Smart Account Kit, which expects to verify the wallet's main signer itself
- **What both say together:** the dapps wait for the kits, and the kits wait for the standard. Nobody refuses contract wallets, and nobody will build a one-off connection
- **What it confirms here:** the order under "What to do with it" below. A wallet that signs in its own window (the method the demo site uses) is the form that fits, because the site never needs the passkey. Whether the kit's change will carry that method is not known yet
- **Not known:** when the kit's change is expected, and whether it follows draft #2081 or another shape

## What to do with it

- **No new issue.** The question is already open in #1928
- **A comment in #1928**, as a second implementer, with the points above and a link to the demo site. Only after the repository is public, and posted by the project's owner, because it names the project
- **Wallet list:** a module for Stellar Wallets Kit, after the hackathon, and only once the kit's own change for G and C accounts is out. (see the answers above)
- **Single dapps:** not approached one by one. They follow the standard and the wallet list. Zenex said the same of itself
- **The exception worth a closer look:** XOXNO, because its kit already describes a contract account with a separate fee payer. A lending entry built on it would need nothing from them. After the hackathon, and it needs a new dependency
- **Receiving from a bridge:** test a delivery into a contract address on a test network before the Bridge tile promises anything
