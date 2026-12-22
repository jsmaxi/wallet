# 19 — Plan: adding tokens from a list, and several wallets on one browser

Written 2026-12-22. Two plans, **neither is built**. Each ends with the choices that must be made first.

## Part A: add a token from a list

### What exists today

- Three fixed tokens in `TESTNET.tokens` (`packages/core/src/network`): XLM, JTEST, Circle's test USDC
- Everything reads that one list: balances, Send's token choice, spending limits, the activity list (drops events of contracts that are not listed), the risk rule `token-not-listed`, prices (by ticker), the coin drawings, and the fee sponsor (pays `transfer` only on listed tokens, from its own copy of the list in `services/api/src/settings.ts`)
- A smart wallet needs no trust line: a `C…` address can hold any token as soon as someone sends it

### Lists that exist (read 2026-12-22)

- `https://api.stellar.expert/explorer/testnet/asset-list/top50` answers with a list in the shape of [SEP-42](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0042.md): `name`, `provider`, `description`, `version`, `network: "testnet"`, `feedback`, `assets[]` with `code`, `issuer`, `contract`, `name`, `org`, `decimals`. 50 entries. Its first entry is Circle's test USDC with the same contract address this wallet already uses
- The same address with `public` instead of `testnet` gives the mainnet list, which also carries `domain` and `icon`
- `https://api.soroswap.finance/api/tokens` answers with three lists: `mainnet`, `testnet`, `standalone` (contents not read)
- The curated Soroswap list on GitHub (`soroswap/token-list`, `tokenList.json`) is mainnet only
- A page of the app can fetch the StellarExpert list (tried 2026-12-23 in a test browser: 50 entries came back)
- **One unreadable token breaks the whole balance read today.** With 22 entries of that list added by hand, the read failed for all tokens. Slice 27 must read each token on its own and show the ones that fail as "could not be read"
- The first screen is ready for a long list: it orders by what is held, keeps the height of three lines, scrolls inside and loads 20 at a time (`docs/15`, sixth pass)
- **(unverified)** how "top 50" is chosen on testnet. On a test network it is most likely by activity, which says nothing about trust

### What can go wrong

- **A list is someone else's claim.** A code such as USDC can be issued by anyone. The pair of code and issuer, or the contract address, is what identifies a token
- **A custom contract is not an asset.** A contract can call itself a token and do anything in `transfer`. The review is built from the network's preview, so what a call would move is shown, but the sponsor should not pay for arbitrary code
- **The first balance of a token costs rent.** At the fees of 2026-12-22 the first transfer of a token to an address that holds none cost tens of XLM, far over the sponsor's default cap
- **A token with a price ticker.** A look-alike must never get the price of the real one. Prices stay tied to the fixed list

### Design

- **Added tokens are the person's own list**, kept on this browser per wallet (`jayx/tokens/v1/<wallet>`): contract, code, issuer or none, decimals, name, where it came from and when. The three fixed tokens stay first and cannot be removed
- **Engine module `tokens`**: checks one list entry (shape, address forms, decimals 0 to 18, code 1 to 12 characters), merges fixed and added tokens, refuses a contract that is already listed, caps the list (20)
- **Checked against the network before it is added**: read `decimals`, `symbol` and `name` from the contract by preview and compare with the entry. For an asset with an issuer, compute the asset's contract address from code and issuer and require it to equal the entry's (done by hand for USDC in slice "USDC"). What does not match is not added, with the reason
- **Shown as what it is**: code, then the short issuer or contract, and a mark "added by you". Never a price, never a brand coin: the plain coin
- **Removing** takes the token out of the lists on this browser. The balance on the network is untouched, and the screen says so
- **Everything that reads the token list** takes the merged list: balances, Send, limits, activity, risk

### Slices

- **27 Engine and proofs**: `tokens` module with tests. Harness proofs: the list address can be fetched from a page, the contract address of an asset computed in the page equals the list's, a preview of `decimals` / `symbol` / `name` on five list entries
- **28 Screens**: "Add a token" under the balance list, a search field over the fetched list, the check against the network, the added token in balances / Send / activity, remove
- **29 Sponsor**: only if choice 2 is A. A rule "pays `transfer` on a contract whose code is the built-in asset contract", read from the contract's instance like the wallet-code check today

### Choices needed

1. **Where tokens come from.** A: the StellarExpert testnet list, fetched when the person opens "Add a token" (recommended). B: a list file kept in the repository. C: pasting any contract address. D: A and C
2. **Who pays to send an added token.** A: the sponsor pays for classic assets (built-in asset contract) and refuses custom contracts (recommended). B: the sponsor pays for the three fixed tokens only, so an added token can be held and received but sending it stops at the review
3. **Spending limits on added tokens.** A: yes, same as for fixed tokens (recommended). B: no
4. **Custom contracts from the list.** A: not offered, only classic assets (recommended). B: offered with a caution
5. **Where the button lives.** A: under the balance list on the first screen (recommended). B: in the wallet panel

## Part B: several wallets on one browser

### What exists today

- **One passkey, one wallet.** The wallet's address follows from the passkey's identifier. A later passkey added to a wallet carries that wallet's address in its user ID (`docs/14`, slices 13 and 14)
- **One open wallet.** The engine's `session` holds one wallet. The kit's storage can hold records of several passkeys
- **Sign in** opens the device's own passkey picker. After a reload the same wallet opens without a prompt
- **Kept per wallet on this browser**: the wallet's name, activity, addresses paid before, the "recovered here" mark. **Kept per browser**: display settings, contacts
- The passkey's label carries the wallet's name since 2026-12-22, so several passkeys can be told apart in the device's picker

### What "several accounts" can mean

- **(1) Several wallets, each with its own passkey**, and a list on this browser to switch between them. Fits what exists
- **(2) Several wallets under one passkey.** Not how addresses are derived today. It would need a passkey added to other wallets as a further way in, and an index of "wallets this passkey opens", since a passkey names one wallet only
- **(3) Classic accounts (`G…`) beside smart wallets.** The fallback rail of `docs/06`. A different signing path, deferred

### Design for (1)

- **Known wallets**: a list on this browser of wallets that were opened here: address, the passkey's identifier, when last opened. The name comes from the existing name store. Capped (5)
- **Switching**: the panel's top shows the open wallet with a "Switch wallet" line. Choosing another closes this one and opens that one from its stored record
- **No prompt to look, always a prompt to sign.** Opening a wallet shows public information only. Every signature still asks the device for that wallet's own passkey, which the request names (seen in slice 14: the request lists exactly the signed-in credential)
- **Signed out**: the first screen lists the known wallets above "Sign in", each with name and short address. "Sign in" with the device's picker stays for a wallet this browser does not know
- **Forget a wallet**: removes it from the list on this browser together with its local data. The wallet and its passkey are untouched, and "Sign in" brings it back
- **Never the wrong wallet**: every review names the wallet that pays (name and address) once more than one is known. A site request (`docs/17`) is answered by the open wallet, and the screen names it
- **Contacts**: the person's other known wallets are offered in Send as "Your wallets"
- **Engine**: `session` gains the known list and `switchTo(address)`. The stores per wallet (balances, limits, keys, activity) are already made per address and are disposed on close
- **Not in this plan**: one sum over all wallets, moving funds between wallets in one step, the same wallet list on another device

### What can go wrong

- **Paying from the wrong wallet.** Met by the name and address on every review and on the bar
- **Site data cleared.** The list is gone. Every wallet is still reached with "Sign in". Nothing is lost on the network
- **Many passkeys with one label** (made before 2026-12-22, or without a name). The device's picker cannot tell them apart. The known list can, by address
- **Cost.** Each new wallet is a contract. At the fees of 2026-12-22 creating one cost about 18 XLM for whoever pays the fee

### To prove first, in the test browser

- The kit lists the stored passkey records, and opens a second one without a device prompt **(unverified)**
- After switching, a signature asks for the new wallet's passkey and for no other
- Stores of the wallet that was closed stop reading the network
- A site-request window opens the wallet that was open last, not another

### Slices

- **30 Engine and proofs**: known-wallet list, `switchTo`, tests, the four proofs above
- **31 Screens**: switcher in the panel, known wallets when signed out, forget, the paying wallet on reviews, "Your wallets" in Send

### Choices needed

1. **What it means.** A: several wallets, each with its own passkey (recommended). B: several wallets under one passkey. C: classic accounts as well
2. **Switching.** A: no device prompt to open, always one to sign (recommended). B: a device prompt for every switch
3. **Where.** A: at the top of the wallet panel, and on the first screen when signed out (recommended). B: only when signed out
4. **How many.** A: five known wallets (recommended). B: no cap
5. **One sum over all wallets.** A: not now (recommended). B: yes, on the first screen

## Order

- Neither part is needed for the hackathon's must-haves (`docs/09`, `docs/16`). Both come after the submission step unless chosen otherwise
- If one is built before the deadline, Part B is the smaller one: no new outside service and no sponsor change
