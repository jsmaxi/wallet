# 19 — Plan: adding tokens from a list, and several wallets on one browser

Written 2026-12-22, Part A rewritten 2026-12-23. Two plans, **neither is built**. Each ends with the choices that must be made first.

## Part A: the person's own token list

Rewritten 2026-12-23 after the lists were read again. **Not built.** It ends with the choices that must be made first.

### What exists today

- Four built-in tokens in `TESTNET.tokens` (`packages/core/src/network`): XLM, JTEST, Circle's test USDC and EURC
- Everything reads that one list: balances, Send's token choice, spending limits, the activity list (drops events of contracts that are not listed), the risk rule `token-not-listed`, prices (by ticker), the coin drawings, and the fee sponsor (pays `transfer` only on listed tokens, from its own copy of the list in `services/api/src/settings.ts`)
- A smart wallet needs no trust line: a `C…` address can hold any token as soon as someone sends it. So tokens can arrive that the wallet does not show
- The first screen is ready for a long list: it orders by what is held, keeps the height of three lines, scrolls inside and loads 20 at a time (`docs/15`)

### Where lists of assets come from (read 2026-12-23)

- **There is no list of all assets, and no list that says "safe".** There are two standards, and they do different jobs
- **[SEP-1](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0001.md) is the issuer's own file**, `stellar.toml` on the issuer's site. It describes that issuer's assets. It is not a list to browse. Its use for a wallet is a check in two directions: the issuer account names a site (`home_domain`), and the file on that site names the asset
- **[SEP-42](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0042.md) is the list format** (status Draft, version 0.2.1): `name`, `provider`, `description`, `version`, `network`, `feedback`, and `assets[]` with `code`, `issuer`, `contract`, `name`, `org`, `domain`, `icon`, `decimals`, `comment`. The standard says: "Inclusion of any particular asset in a list should not be considered as endorsement or recommendation of any kind"
- Lists in that format, all of which a page of the app may fetch (each answers with `Access-Control-Allow-Origin: *`):

| List | Address | Network | Entries | Notes |
| --- | --- | --- | --- | --- |
| SDF Tracked Assets | `https://assets.stellar.org/assetlist.json` | mainnet only | 59 | By the Stellar Development Foundation, "for network analytics", made daily, cached for an hour. Every entry has issuer and contract. No testnet file at that host (two likely names tried, both absent). Problems are reported at [stellar/stellar-asset-list](https://github.com/stellar/stellar-asset-list) |
| StellarExpert Top 50 | `https://api.stellar.expert/explorer/testnet/asset-list/top50` and the same with `public` | both | 50 each | The only one with a testnet list that is kept current |
| LOBSTR curated | `https://lobstr.co/api/v1/sep/assets/curated.json` | mainnet | 51 | |
| Soroswap curated | `https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json` | mainnet | 57 | |
| Soroswap's own service | `https://api.soroswap.finance/api/tokens` | testnet and a local network | 13 | Not in the list format (an array of networks). Its test tokens: XLM, then nine custom contracts with familiar names (USDC, EURC, BTC, XRP, AQUA and others, none with an issuer) and four classic assets |

- **What another wallet does.** Freighter's defaults, read from its source (`@shared/constants/soroban/asset-list.ts`): on mainnet the SDF list first, then Soroswap, StellarExpert, LOBSTR, where the first list that has an asset supplies its name and picture. On testnet StellarExpert alone. The person can switch lists off and add a list by address
- **Not read:** how xBull and Aquarius choose their assets
- **No list provider names its lists in its own `stellar.toml`** (the `ASSET_LISTS` entry of SEP-42 is absent at stellar.org, stellar.expert and lobstr.co), so the addresses above are configuration, not something to discover

### What the testnet list is really like

- 50 entries: 44 classic assets, 6 with only a contract address and no code (the name is the address itself)
- **`USDC` is on it seven times, from seven issuers.** One of the seven is Circle's. `mZAR` is on it three times
- `org` is "unknown" for all 50, and one entry has a site
- It holds Circle's test USDC and EURC with the contract addresses this wallet already uses. It does not hold JTEST
- **(unverified)** how the 50 are chosen. On a test network it is most likely by activity, which says nothing about trust
- **The issuer's file does not help on testnet.** Circle's test issuer names the site `centre.io`, whose file lists the mainnet issuer only. So the two-way check of SEP-1 would mark the real test USDC as unconfirmed. It is a check for mainnet
- **One unreadable token breaks the whole balance read today.** With 22 entries of that list added by hand, the read failed for all tokens

### What can go wrong

- **A list is someone else's claim.** A code such as USDC can be issued by anyone. The pair of code and issuer, or the contract address, is what identifies a token
- **A custom contract is not an asset.** It can call itself a token, answer any balance, and do anything in `transfer`. The review is built from the network's preview, so what a call would move is shown, but the sponsor should not pay for arbitrary code
- **Tokens that arrive unasked.** Sending worthless tokens with a link in the name is a known trick. Whatever arrives must not show by itself
- **Hiding must never look like losing.** A hidden token is still in the wallet, and the screen must say so
- **A look-alike with a price.** A token must never get the price or the drawing of the real one because it has the same code. Prices and brand coins stay tied to the built-in list
- **A picture from a list** is loaded from someone's server: it tells that server who opened the wallet, and it can imitate a known mark
- **The first balance of a token costs rent.** At the fees of 2026-12-22 the first transfer of a token to an address that holds none cost tens of XLM, far over the sponsor's default cap

### Design: three kinds of token

| Kind | Examples | Shown in balances and Send | Price and brand coin | Can be hidden | Can be removed |
| --- | --- | --- | --- | --- | --- |
| Built in | XLM, JTEST, USDC, EURC | yes | yes, where there is one | yes, except XLM | no |
| Added by the person | from a list, or by address | yes, with the short issuer or contract beside the code | never: the plain coin | yes | yes |
| Not on the list | anything that was sent to the wallet unasked | no | never | not needed | not needed |

- **One screen, "Tokens"**, reached from a line under the balance list. Its parts:
  - **Your list**: built-in and added tokens, each with a switch to show or hide it. Hidden tokens stay here with their balance, so nothing can look lost. Added tokens have "Remove"
  - **Add from a list**: the list is fetched when this part is opened, never before. A search field over code, name and issuer. The source is named above it with its own description. Every row shows the code and the short issuer. What the list says about name and site is shown as the list's words, not the wallet's
  - **Add by address**: a contract address (`C…`) or `CODE:ISSUER`
  - **Found in this wallet**: see below
- **Adding is a small review, with no device prompt and no fee**: what the network says about the token, the cautions, then "Add"
- **Checked against the network before it is added.** For a classic asset: the contract address is computed from code and issuer and must equal the entry's, the contract's code must be the network's built-in asset contract, and `decimals` and `name` are read by preview (a built-in asset contract answers `CODE:ISSUER` as its name, seen for USDC and EURC). For a custom contract: `decimals`, `symbol` and `name` are read by preview. What does not match or does not answer is not added, with the reason
- **A second token with a code that is already on the list** gets a caution on the review: "Another USDC is already on your list. This one comes from a different issuer". In every list both then show their short issuer
- **What is taken from a list entry**: contract, code, issuer, decimals. Name and site are kept as "said by the list". The picture is not loaded
- **Kept on this browser, per wallet** (`jayx/tokens/v1/<wallet>`): the added tokens (contract, code, issuer or none, decimals, kind, where it came from, when), the hidden ones, the ignored ones. Another browser shows the built-in tokens only until the person adds theirs again. The funds are in the wallet either way, and the screen says so
- **Hidden means**: out of the balance list, out of Send's choice and out of the sum of what the wallet is worth. A line under the balances says "2 tokens hidden". A spending limit on a hidden token keeps working
- **Removing** takes the token out of the list on this browser. The balance on the network is untouched, and the screen says so
- **Found in this wallet.** The activity read already sees every token event that names the wallet in the past 7 days and drops the ones from unlisted contracts. Those contracts are counted instead of dropped, and offered here as "Arrived from a token that is not on your list", with the contract address, "Look at it" (the same review as adding) and "Ignore". Nothing of it shows on the first screen: no name, no amount, no badge
- **Everything that reads the token list** takes the merged list of built-in and added tokens that are not hidden: balances, Send, limits, activity, risk. A pasted or asked-for call on an added token reads "a token you added", which is weaker than "listed"
- **Balances are read one token at a time**, a few at once. A token that cannot be read shows "could not be read" and the rest still show
- **Lists are configuration per network** (`NetworkConfig.tokenLists`, in order). Testnet: StellarExpert Top 50. For the main network later: SDF Tracked Assets first, then StellarExpert, LOBSTR and Soroswap, and the issuer's own file as a further check
- **Engine module `tokens`**: reads a list in the SEP-42 shape and drops entries it cannot use (no contract, bad address forms, decimals outside 0 to 18, code outside 1 to 12 characters), checks one entry, merges built-in and added tokens, refuses a contract that is already listed, caps the added tokens (20), keeps hidden and ignored
- **Limits**: a spending limit can be set on an added classic asset as on a built-in one. Not on a custom contract
- **After adding**, the saved activity of the wallet is read afresh for the past 7 days, since events of that token were dropped before

### To prove first, in the test browser

- The contract address of an asset computed in the page equals the list's, for ten entries
- Reading a contract's code tells a classic asset from a custom contract (the instance's kind, as the wallet-code check reads it today)
- A preview of `decimals`, `symbol` and `name` on ten entries, among them the six that have no code. Which ones fail, and why the read of 22 failed before
- 24 balance reads in batches without the network answering "queue full"
- The count of unlisted contracts from the activity read, on a wallet that was sent a token it does not list

### Slices

- **27 Engine and proofs**: `tokens` module with tests, balances read per token, the five proofs above
- **28 Screens**: "Tokens" with your list, add from a list, add by address, the review, hide, remove, the marks in balances, Send and activity. Checks from 214
- **29 Found in this wallet**: counted in the activity read, the part on the screen, ignore. Cut first
- **30 Sponsor**: only if choice 4 is A. A rule "pays `transfer` on a contract whose code is the built-in asset contract", read from the contract's instance like the wallet-code check today. Needs a redeploy of the host

### Choices needed

1. **Which lists.** A: per network from configuration, on testnet StellarExpert Top 50 alone, as Freighter does (recommended). B: also Soroswap's 13 test tokens, most of them custom contracts with familiar names. C: a list file kept in the repository
2. **Adding by address.** A: yes, a contract address or `CODE:ISSUER`, with the same checks (recommended, since the testnet list misses most test tokens of the dapps in `docs/18`). B: from the list only
3. **Custom contracts.** A: can be added and seen, marked "custom contract", never paid for by the sponsor, so sending one stops at the review on the hosted app (recommended). B: classic assets only
4. **Who pays to send an added classic asset.** A: the sponsor, by the rule of slice 30 (recommended). B: the sponsor pays for the built-in tokens only
5. **Hiding.** A: every token except XLM can be hidden (recommended). B: only added tokens can be hidden, built-in ones always show
6. **Tokens that arrive unasked.** A: never shown by themselves, offered under "Found in this wallet" (recommended). B: not looked for at all. C: shown in the balances with a mark

Decided in the design unless said otherwise: no pictures from lists, no price for an added token, a cap of 20 added tokens, the "Tokens" line under the balance list, and no list address typed in by the person.

### Progress

- **2026-12-23: all six choices taken as recommended (A). Slices 27 to 30 written the same day.** Tried in a test browser on the test network at phone size, in both colour schemes. Not type-checked, and not run with a real passkey
- Engine: module `tokens` (reading a list, searching it, reading what was typed, the check against what the network says, the per-wallet store with add, remove, hide and ignore), `TokenInfo.added`, `NetworkConfig.tokenLists`. Balances are read per token, four at a time: an added token that fails is marked unread and the rest still shows, a built-in token that fails still fails the read. The activity read counts contracts that are not listed and sent something to the wallet. Risk notes `token-added` and, for a payment, `not-paid-for`
- App: `src/tokenList.ts` (the store per wallet in `jayx/tokens/v1/<wallet>`, the list fetch, the look at a candidate), `readTokenFacts` and `assetContract` in the network adapter, the screen `screens/Tokens.tsx`, the link under the balances, the issuer or contract under the code where it tells tokens apart, the plain coin for every added token, the token choice in Send from the shown list, reviews of pasted and asked calls know added tokens
- What was kept of the activity list is thrown away when the token list changes, so the 7 days are read again and show the new token's lines
- A custom contract takes no part in spending limits: it is left out of the tokens a limit can be set for
- Sponsor: `classicAssets` in the policy (setting `CLASSIC_ASSETS`, on unless `off`). A transfer of a token that is not listed costs one read of the token's instance, after every other check of the request has passed. Permissions and claims on such a token stay unpaid
- Proved on the test network: the address computed from code and issuer equals the list's for 44 of 44 entries, the instance kind tells the built-in asset contract from uploaded code, a built-in asset contract names itself `CODE:ISSUER`, 13 of the list's 44 classic assets have no contract yet (the reason a read of many list tokens failed as a whole before)
- Seen in the test browser: a second USDC from the list (caution, tick, plain coin, issuer under both), a custom contract from the list, an asset typed as code and issuer, the six refusals of check 220, hide, show, remove, reload, a planted unasked arrival with Look and Ignore, an added token whose read fails. The sponsor let an unsigned transfer of two classic assets through its token rule (the request then failed at the wallet's own signature check, as it must) and refused a custom contract, a permission on an added asset and a wallet address used as a token
- Not seen: a payment of an added token (the test wallet held none), the stop in Send for a custom contract with the sponsor (covered by a unit test), a real arrival from an unlisted token (the line was planted in what the browser keeps), the hosted sponsor with the new rule
- Checks 214 to 225 in `apps/mobile/README.md`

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

- **31 Engine and proofs**: known-wallet list, `switchTo`, tests, the four proofs above
- **32 Screens**: switcher in the panel, known wallets when signed out, forget, the paying wallet on reviews, "Your wallets" in Send

### Choices needed

1. **What it means.** A: several wallets, each with its own passkey (recommended). B: several wallets under one passkey. C: classic accounts as well
2. **Switching.** A: no device prompt to open, always one to sign (recommended). B: a device prompt for every switch
3. **Where.** A: at the top of the wallet panel, and on the first screen when signed out (recommended). B: only when signed out
4. **How many.** A: five known wallets (recommended). B: no cap
5. **One sum over all wallets.** A: not now (recommended). B: yes, on the first screen

### Progress

- **2026-12-23: built**, after "add support for multiple addresses in wallet ui": add, switch, the active one marked. The recommended choices were taken, with two changes: the list holds ten wallets and lets go of the one opened longest ago, and the way in is the wallet's picture on the first screen plus a line in the panel
- **Engine**: `wallets` (the list: `createKnownWallets`, `readKnownWallets`), `session` gained `switchTo`, `createAnother`, `signInAnother` and `signIn(only)`, the account interface gained `open(wallet)` and `signIn(only)`, one more explained error (`needs-passkey`). 444 tests, 15 of them new
- **App**: `knownWallets.ts` (every wallet that opens joins the list), `WalletList.tsx` (the lines, the FROM WALLET row, "Your other wallets"), `screens/Wallets.tsx`, the list on the signed-out screen, the picture as a button on the first screen
- **Proved in a test browser on the test network, with a simulated passkey**:
  - The library keeps a passkey's record through sign-out, and opens a stored record again with no device request. Read in its source and seen: a switch took about two seconds and made no request to the device
  - A new wallet created while another is open leaves the open one untouched until the new one has opened. A closed prompt leaves the open one open
  - After a switch, the request for a signature named exactly the open wallet's passkey. The payment went through
  - Signed out, pressing a wallet on the list made a request that named that wallet's passkey only
  - With the stored record deleted by hand, a switch made no device request and said that the wallet needs its passkey. Opening it with its passkey restored it
  - A reload opened the wallet that was open last
- **Found while reading the library**: its sign-in quietly reopens the stored wallet when one is open. The app now asks it for a fresh sign-in each time, so that "open a wallet with its passkey" works while another wallet is open
- **The owner's question, remove or hide**: one action, **Remove**, which takes the wallet off this browser's list and nothing else. It is undone by opening the wallet with its passkey, and the name and picture come back. A second action for hiding would do the same thing
- **Not seen**: a real passkey, a phone, a site-request window with several wallets, the list at its full ten. Not type-checked on the machine it was written on
- **Left out, as planned**: one sum over all wallets, moving funds between wallets in one step, several wallets under one passkey, classic accounts

## Order

- Neither part is needed for the hackathon's must-haves (`docs/09`, `docs/16`). Both come after the submission step unless chosen otherwise
- If one is built before the deadline, Part B is the smaller one: no new outside service and no sponsor change
