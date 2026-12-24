# Demo site

A small page that stands in for any site that wants something from a wallet. It shows how a site and this wallet work together: the site asks, the wallet explains what the request would do, and the person decides in the wallet.

It runs on the Stellar test network only. Nothing on it has value. Not audited. Not associated with the Stellar Development Foundation.

## What it does

The page has two examples. A bar at the lower edge of the page switches between them: **Permissions** and **Swap**. Connecting is shared by both.

- **Connect a wallet.** The wallet opens in a window of its own and asks whether this site may know the wallet's address. If the person refuses or closes the window, the page says it is not connected and that it learned nothing
- **Stay connected, and disconnect.** The page keeps the shared address in the browser, so a reload does not ask again. **Disconnect** makes the page forget it. The wallet keeps nothing about the site either way, and asks the person about every request
- **Ask for 1 JTEST, for a day.** A permission for "this site's account" to take 1 of the test token. The wallet shows a caution and lets it through after a tick and the device prompt
- **Ask for everything, for a day.** The same permission without an upper bound. The wallet stops it
- **Ask to add a key to the wallet.** A change to the wallet itself. The wallet stops it

"This site's account" is the account whose key is all zeros. Nobody holds it, so a permission given to it can never be used.

## The swap example

**Swap** trades XLM for the test token JTEST and back. The other side of the trade is a small pool, a test contract of this project in [`contracts/test-pool/`](../../contracts/test-pool/). Both tokens are free on the test network, so the price means nothing.

- The page shows what the connected wallet holds of both tokens, what the pool holds, the rate, how far the trade moves the price, the pool's fee and the least you would get. Every one of these figures is read from the test network. The amount you would receive is the pool contract's own answer
- A trade takes two answers in the wallet. The first is a permission for the pool to take exactly the amount you give, for about an hour. The second is the swap itself. The button says which one is next
- The swap names the least it may pay out, one percent under the figure shown. If the price moved further than that in the meantime, the trade fails and nothing changes hands
- The page never asks for more than the wallet holds, and never for a permission without an upper bound

The pool runs on the test network. Its address is the line `const POOL` at the top of `swap.js`, and [`contracts/test-pool/README.md`](../../contracts/test-pool/README.md) names it too. With `null` in that line the Swap view shows balances only and says that the pool is missing.

## How it talks to the wallet

There is no browser extension. The wallet is a site, and the page opens the wallet's own address in a new window for each request. The two windows pass messages. The wallet takes the name of the asking site from the browser, never from the message.

The methods follow the web wallet interface of the Stellar ecosystem (SEP-43) with the additions proposed for contract accounts: `getAddress`, `getNetwork`, `submitOperations` and `getOperationsStatus`. The site says which contract call it wants. The wallet builds the transaction, signs it and sends it. That proposal is a draft and may change. The window and its messages are this project's own and not part of any standard.

The files:

- `index.html`, `page.css`, `page.js`: the page
- `theme.js`: sets light or dark before the page is drawn. The button at the top switches it, and the choice is kept in the browser
- `wallet-client.js`: opens the wallet's window and passes the messages
- `swap.js`: the swap example
- `encode.js`: writes one contract call in the network's binary format by hand, and reads a number out of the network's answer, so the page needs no library
- `serve.mjs`: serves these files on your computer
- `make-config.mjs`: writes `config.js`, which names the wallet a hosted copy opens by itself. See "Put it on a host". `config.js` is not kept in the repository
- `vercel.json`: settings for the host, see "Put it on a host"

The page keeps three things in the browser's storage for its own address: where the wallet is, the address a wallet shared, and light or dark. All three are public. A remembered address is only used with the wallet that shared it.

The encoder, the build step and the talk with the wallet have unit tests in [`demo/tests/`](../tests/). They need Node only. Run them from the repository root with `node --test "demo/tests/*.test.mjs"`, or with `pnpm test`.

The page loads nothing from other sites. It asks the test network for the number of the latest ledger, to set the end date of a permission. For the swap example it also asks for balances, for what the pool may take and for the pool's price. These are previews: they change nothing and need no wallet.

## Run it

It needs Node and nothing else. From the repository root:

```sh
node demo/dapp/serve.mjs
```

Then open `http://localhost:4180/?wallet=WALLET_ADDRESS`, with the address where the wallet runs in place of `WALLET_ADDRESS`. The page remembers it. You can also type it into the field at the bottom of the page, or start the server with the setting `WALLET_URL`. Without any of these the page guesses the wallet's dev server at `http://localhost:8081`.

In a cloud development environment, forward port 4180 and open the forwarded address instead. Use the wallet's forwarded address for `?wallet=`.

The browser must allow this page to open a window. A press on a button counts as permission in every current browser. If nothing opens, look for a blocked pop-up sign in the address bar.

## Put it on a host

The folder is a static site. No install. The build step is one line, `node make-config.mjs`, which uses Node's built-in modules only. On a host, make a second project next to the wallet's, with `demo/dapp` as its root folder.

No address of a host is written into these files. Tell the hosted page where the wallet is in one of three ways:

- **For everyone who opens the site:** give the host a setting named `WALLET_URL` with the wallet's address, as in `https://WALLET_SITE`, and deploy again. The build step writes it into `config.js`, and the page then opens that wallet without being told. A value that is not an `https://` address stops the build with a message
- **For one link:** open the site with the wallet's address added, as in `https://DEMO_SITE/?wallet=https://WALLET_SITE`
- **For one browser:** type the wallet's address into the field under "Which wallet" and press **Use this address**

A link or a typed address comes before the host's setting, and the browser remembers it for that site. So a browser that was once pointed at another wallet keeps opening that one until the field is changed. Under the Connect button the page always says which wallet it opens. Look at that line when you follow a link someone else made: a link can point the page at any address.

For Vercel the folder has its own `vercel.json`. It says: no framework, no install, the one-line build step, and the folder itself is what gets served. The project settings to make by hand are **Root Directory**, which must be `demo/dapp`, and `WALLET_URL` under Environment Variables if you want it. A changed setting only applies to a new deployment. If a deploy fails with "No Output Directory named ... found", the project is looking for the output of a build that does not exist here. Check that Root Directory is set, and that Output Directory in the project settings is not overridden.

The site and the wallet must be on different addresses. That is the point of the demo: the wallet treats the site as a stranger.

## What a site cannot do

- It cannot sign or send anything. It only asks
- It learns the wallet's address only after the person agrees
- When the wallet says no, the site is not told why
- It cannot put the wallet inside its own page. Shown in a frame, the wallet draws one sentence and a button to open itself in a tab. The wallet's host also tells the browser not to show it in a frame at all

The checks for all of this are in `apps/mobile/README.md`, under "A site asks the wallet" and "A swap on the demo site".
