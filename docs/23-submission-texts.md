# Texts for the submission form

**Used for the submission of 2026-12-27.** The wording in the form may differ in places, since it was finished by hand.

Written 2026-12-24 for Stellar Hacks: Full Orbit (deadline 2026-12-29 20:00 UTC). Drafts to paste into the form. Every claim here can be confirmed from the repository or on the test network. Plan: `16-submission-plan.md`, section D.

- Two links are left open on purpose and are filled in by hand in the form: `LIVE LINK`, and `REPOSITORY LINK`, which stands in two places under "How to try it"
- If a field has a length limit, cut from the end of a text. Each text puts its most important sentence first

## Name

JAYX Wallet

## One line

A passkey smart wallet for Stellar that needs no seed phrase, pays no fees and explains every transaction before you sign it.

## Short (about 50 words)

JAYX is a non-custodial wallet for Stellar where the account is a smart contract opened by a passkey. There is no seed phrase and no fee to start. Every transaction is previewed by the network and explained in plain words. Spending limits and recovery are rules of the wallet's own contract. Testnet prototype, not audited.

## Long (about 300 words)

JAYX is a non-custodial wallet for the Stellar network, built for a phone's browser. Each wallet is a smart account, a contract of its own, opened by a passkey. Creating one takes a single fingerprint or face check. There is no seed phrase to write down, and a fee sponsor pays the network fee, so a new person needs nothing in hand to start.

Before anything is signed, the wallet asks the network for a preview of the transaction and turns it into plain words: what leaves, who receives it, which permission is given. Risky requests carry a caution. Dangerous ones, such as an unlimited permission or a change to the wallet's keys that arrives from outside, are stopped before the device asks for a fingerprint.

The protections live on the network and not in the app. A spending limit per token and day is enforced by the wallet's own contract. A recovery code or a second passkey opens the wallet when a device is lost, and a guard refuses any change that would lock the owner out. A wallet can also add an ML-DSA-65 key beside its passkey, so that a payment carries a post-quantum signature as well.

Sites can ask the wallet for an address or a transaction in a window of its own. This follows the open draft for contract wallets in SEP-43. A small demo site shows it with token permissions and a swap on a test pool.

Around this sit the things a daily wallet needs: several wallets, contacts, a token list of your own, worth in dollars or euros from Reflector's price feeds, seven days of activity, dark and light themes and your own network addresses.

Everything runs on the Stellar test network. The project deployed two contracts of its own, a test token and a test pool. The account contracts are OpenZeppelin's. It is a hackathon prototype, not audited, and not associated with the Stellar Development Foundation.

## What is new

- **Every signature is previewed and explained.** The review is built from the network's own simulation, not from what the app meant to send. A pasted transaction and a site's request go through the same review as a payment
- **Stops before the prompt.** A blocked request never reaches the passkey prompt, so a tired tap cannot approve it
- **Limits and recovery as contract rules.** The spending limit is refused by the wallet's contract itself, which the app can show on request. Recovery needs no seed phrase and no custodian
- **A lock-out guard.** Any change to the wallet's keys is checked against the rules read from the network, and refused when it would leave no way in
- **A post-quantum key from the browser.** ML-DSA-65, made and kept by the browser's own cryptography, used beside the passkey for payments
- **A site can ask a contract wallet without an extension.** A window and messages, following the SEP-43 draft, with answers that do not reveal which wallet is open before the person agrees

## What it is built with

- **Wallet engine:** plain TypeScript with no dependencies, more than a thousand unit tests
- **App:** Expo for the web, one code base for phone and computer browsers
- **Accounts:** OpenZeppelin's smart account contracts for Stellar, through the smart account kit, with passkeys (WebAuthn)
- **Fee sponsor:** a small service on the Stellar SDK that pays only for the kinds of call on its list
- **Contracts of its own:** a test token on OpenZeppelin's token library and a constant-product test pool, both in Rust with the Soroban SDK
- **Prices:** Reflector's public feeds, read only

## What it is not

- Testnet only. There is no main network support and no real funds
- Not audited. The post-quantum check is another project's contract and is not audited either
- No swap, bridge or buying inside the wallet. The hub of links opens other projects in a new tab
- Existing dapps cannot connect to it yet. How a contract wallet connects is still an open draft, and the wallet follows that draft with its own demo site
- A passkey belongs to the address of the app it was made on
- Not associated with the Stellar Development Foundation

## How to try it

- **Live:** `LIVE LINK`. Open it on a phone or a computer with a screen lock, press **Create wallet**, then get test funds on the first screen
- **From the source:** `REPOSITORY LINK`, section "How to run": `corepack enable`, `pnpm install`, `pnpm web`. No account, key or secret is needed
- **What to try:** the README's "Try it in ten minutes" walks through a payment, a refused payment over a limit, a pasted transaction that is stopped, a site's request and a recovery
- **Screenshots:** `REPOSITORY LINK/tree/main/brand/screenshots`. Twelve screens at phone size, each in the light and the dark theme, taken from the running app on the test network

## On the network

- Test token, JTEST: `CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG`
- Test pool: `CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP`
- The contracts made by others that the wallet uses are listed in the README, section "Contracts on the test network", each with a link to a public explorer
- Every wallet a person creates is a contract of its own. Its address is on the wallet's first screen with a link to the explorer

## Before pressing submit

- The repository is public and the README opens well for a visitor who is not signed in
- A fresh clone runs: `pnpm install`, `pnpm test`, `pnpm web`
- The live link opens, a new wallet can be created there and one payment goes through
- JTEST was claimed within the last few days, so that its contract is alive during judging
- The two open places above are filled in
