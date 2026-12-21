# Wallet engine

Plain TypeScript with no dependencies. No React, no React Native, no network code. The app imports it from source and plugs the network in through two interfaces.

| Module | Does |
|---|---|
| `address` | Reads a typed or pasted address, checks it against the Stellar address format (SEP-23) and says what it is or what is wrong. Accepts account (`G`) and contract (`C`) addresses. Recognises a pasted secret key and warns |
| `amount` | Turns typed amounts into whole units and back. No floating point. Extra decimals are cut off, never rounded up |
| `network` | The test network's addresses and constants, the token list and explorer links. There is no mainnet entry |
| `errors` | Turns a failure into what happened, what to do next and whether trying again is safe |
| `session` | The sign-in state: starting, signed out or signed in. One action at a time. A wallet with a bad address is never opened |
| `ledger` | Interfaces: read a token balance, ask for test funds. The app implements them with the Stellar SDK |
| `balances` | The balances of the open wallet. Keeps the last known value when a refresh fails. Reports how much a test-funds request really added |
| `decode` | Reads the network's preview of a transaction and says in plain statements what is sent, to whom and what the passkey approves. What it cannot tie to the payment is listed as unverified. A second reader takes any single call: a payment, a token allowance, a call to the wallet itself or something it cannot explain |
| `send` | Checks for what a person types when sending: the recipient and the amount |
| `qr` | Makes QR codes, so that no library is needed to show the wallet's address |
| `risk` | Rules that mark a prepared payment, or any other prepared call, with notes, cautions or a block |
| `rules` | The wallet's own rules as plain data: which rule a signature names, what is left of a spending limit, and the guard that refuses a change which would lock the wallet |
| `pipeline` | Prepare, review, confirm, submit. All network work happens in Prepare, so that Confirm opens the device prompt at once. The steps live in one shared flow (`flow.ts`), which payments and rule changes use. A flow can take a second look after the network confirmed. What it finds is shown, and it never turns a confirmed transaction into a failed one |
| `changes` | Changes to the wallet's own rules: set or remove a spending limit, add a recovery code or another passkey, remove one rule of another key. The guard is asked before anything is built, the network's preview must be exactly the expected call, and after confirmation the rules are read again and compared with the review |
| `limits` | The spending limits of the open wallet, per token, with what is left of each |
| `intake` | What a person pasted: a secret key, a link, transaction data or none of these. Then, from plain facts about the data, whether the wallet can take it: one call to an existing contract, nothing else. Says what of the paste is left behind |
| `outside` | A call that came from outside the wallet, through the same flow as a payment. The review is built from the network's preview of the very call that was pasted. A call that a risk rule stops never gets a signature prepared. A plain payment is sent on to the payment review instead |
| `recovery` | Getting back into a wallet with its recovery code. Reads a typed code without ever repeating it, checks from the wallet's rules that the code opens it, and adds a new passkey as one more key: guard first, exact preview, signed by the code, compared with the network afterwards. Also the helpers for showing a code in groups and asking some of them back |
| `keys` | The keys of the open wallet, one entry per key: what it is, whether it is the one in use, what it can do and in which order its rules would be removed |
| `account` | Interface: restore, create, sign in, sign out. The app implements it with the smart-account library |
| `fees` | Interface: who submits a transaction and pays its fee. A development account now, a sponsor service later |

## Tests

No install needed. Node 22.13 or newer runs them directly:

```sh
node --experimental-strip-types --test "packages/*/src/**/*.test.ts"
```

Run it from the repository root. The address tests use the valid and invalid examples published in the SEP-23 specification.

## Rules for code in this package

- Import other files with the full file name, for example `./strkey.ts`
- Use `import type` for types
- No enums, namespaces or constructor parameter properties. Node removes types but does not translate these
- No dependency without a decision recorded in `docs/`
