# App

The wallet app: an Expo project with the web target. Right now it can:

- create a wallet with a passkey, keep you signed in after a reload, sign out and sign in again, also on a browser that has never seen the wallet
- show the balances of XLM and of JTEST, the project's own test token, and get test funds of both
- send XLM or JTEST to an account or a smart wallet, with a review built from the network's own preview before the passkey is asked
- receive, with the address and a QR code
- set a spending limit per token, which the wallet's own contract enforces
- take a transaction that was made somewhere else, explain what it would do and warn or stop before the passkey is asked
- let a fee sponsor service pay the network fees, when the build names one
- send, receive and approve a pasted transaction from the first screen, and keep the rest in a wallet panel that slides in from an edge of the screen, with the edge and the amount of detail as settings

An About screen shows the network's protocol version as read from the network, what the wallet relies on there and the disclaimers. The build check is reached from About. The browser's Back button closes the screen on top and does not leave the site from inside the app.

- Testnet only. Not audited, use at your own risk
- Not associated with the Stellar Development Foundation
- Installed and run **inside a cloud development environment**, not on a personal computer

## Run it

1. Push the repository, including `.devcontainer/`
2. On the repository page: **Code → Codespaces → Create codespace on main**. Use a new one so the updated settings are picked up. The smallest machine is enough
3. In its terminal, from the repository root:

   ```sh
   sudo corepack enable
   pnpm --version
   pnpm install
   pnpm test
   pnpm web
   ```

   `sudo` is needed because the image keeps its command links in a system folder. `pnpm --version` should print the version named in the root `package.json`.

4. Open the **Ports** tab, find port **8081** and open it in the browser. Leave the port **private**
5. Walk through the checks below

An existing cloud environment can be reused: `git pull`, then `pnpm install` and `pnpm web`. `pnpm install` changes nothing when `pnpm-lock.yaml` is up to date.

The tests and the type check also run on GitHub for every push and pull request (`.github/workflows/ci.yml`, see the **Actions** tab). A second job checks the dependencies against known security advisories and fails on high or critical ones. The tests of the contracts have a file of their own (`.github/workflows/contracts.yml`) and run only when a contract changes. In the cloud environment they are only needed when you want the answer before pushing.

## What to check

Where things are: the first screen shows the wallet's picture and its full address with its name in brackets (press the picture for **Wallets**, the list of wallets on this browser), then what the wallet is worth in all as one large figure, then the buttons **Send**, **Receive** and **Paste** (a transaction), and then the balances, with the link **Tokens** (the wallet's own token list) at the end of their title line. Everything else is in the **wallet panel**, the bar at the bottom of the screen with the address on it, under the wallet's name or the word "WALLET". Press the bar to open it. It holds no balances, since the first screen shows them. It lists, one line each with a sign in front: **Wallets**, **Test funds**, **Contacts**, **Security** (the wallet's keys and spending limits), **Post-quantum** (a second key that signs beside the passkey), **Network** (the addresses the wallet reads the network through), **About**, **Terms**, **Privacy Policy**, **Support** (only where the build names a support address) and **View on the explorer**. Below that come **Name and picture**, **Display settings** and, last, **Sign out**. On a wide window the panel stands open at the right instead. Where a check below says to press one of the panel's lines, open the panel first. Older checks that say "in the panel press Funds" mean the line **Test funds**.

1. **Create wallet.** The device prompt should open at once. After about ten seconds the wallet opens with balances of 0.00 XLM, 0.00 JTEST and 0.00 USDC, and 0.00 EURC one line further down the list
2. **Reload the page.** The same wallet opens again without a prompt
3. **Sign out, then Sign in.** One prompt, the same wallet
4. **A browser that has never seen the wallet.** Sign out, clear the site's data in the browser or open the address in a second browser, then Sign in. One prompt, the same wallet
5. **Close a prompt on purpose.** The page should say that nothing was sent
6. **Build check.** Press **About**, a link under the opening text of the first screen, then **Build check**. The verdict says "Workspace works" and the list says "All code came from this address"
7. **Get test XLM.** On the first screen of the empty wallet press "Get test XLM". No device prompt. After about fifteen seconds the balance reads 1,000.00 XLM and a note next to the button says "1,000 XLM arrived"
8. **Compare with the explorer.** In the wallet panel press "View on the explorer". The XLM balance there should be the same
9. **Reload the page.** The balance is read again and shows the same figure
10. **Get test XLM a second time.** In the wallet panel press **Test funds**, then "Get test XLM". The line under "You have" reads 2,000.00 XLM, and so does the first screen after **Back to the wallet**
11. **Send to an account.** On the first screen press Send. Paste a `G` address that exists, press Continue, type a small amount and press Review. No device prompt appears. After a few seconds the review shows the amount, the address and "An existing account"
12. **Confirm.** Press "Confirm with passkey". The device prompt should open at once. After a few seconds the screen says "Sent". Press Done. The balance is lower by exactly what you sent, so the wallet paid no fee
13. **Send to a smart wallet.** Create a second wallet, copy its `C` address, sign back in to the first and send to it. The review says "An existing smart wallet, the same kind as yours". A smart wallet exists from the moment it was created, also with a balance of zero, so the payment opens nothing and there is no caution
14. **Close the prompt on purpose.** On the review press Confirm and close the device prompt. The page says nothing was sent and gets ready again. Confirm once more and let it through
15. **Lose focus on purpose.** On the review, click into another window so that the browser is no longer in front, come back and press Confirm. If the browser refuses the prompt, the page says so and gets ready again. If the prompt simply opens, that is fine too
16. **An account that does not exist.** Send 0.5 XLM to a `G` address nobody has used. The page says the amount is too small to open the account. Change it to 1.5 XLM. The review shows a caution, and Confirm stays off until you tick the box
17. **A wrong recipient.** Paste the XLM token's own address, `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`. The review says STOP and there is no Confirm button
18. **Your own address and a secret key.** Paste the address of the wallet you are signed in to: the page says so and Continue stays off. Paste any text starting with `S` that is a secret key of a throwaway test account: the field is emptied and a warning appears
19. **The whole balance.** On the amount step press "Use the whole balance" and Review. The review shows a caution that nothing will be left. You do not need to confirm it
20. **On a phone-sized window.** Make the browser window narrow or use a phone. Nothing should need sideways scrolling
21. **Receive.** On the first screen press Receive. A QR code and your address appear. Press "Copy address" and paste it somewhere: it is the same address
22. **Scan the code.** Point a phone camera or any QR reader at the code. It should read the same address, 56 characters starting with `C`
23. **Pay the scanned address.** If you have a second wallet or the Stellar CLI at hand, send test XLM to the address you scanned and check that the balance on the first screen goes up

### Fee sponsor

Without further settings a throwaway test account in the browser pays the network fees. To let the fee sponsor service pay instead, run it next to the app.

In one terminal:

```sh
pnpm sponsor
```

In the Ports panel, set port 8787 to public (right-click the port, Port Visibility, Public). The browser cannot reach a private port from the app's page. The service holds only a throwaway test account and refuses everything outside its rules.

In a second terminal:

```sh
EXPO_PUBLIC_SPONSOR_URL="https://${CODESPACE_NAME}-8787.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}" \
  pnpm web
```

Then check:

24. **The sponsor pays.** Send a payment as before. In the review, open Details: "FEE PAID BY" says "The sponsor". The payment confirms, and your balance goes down by exactly the amount you sent
25. **A new wallet through the sponsor.** Sign out and create a wallet. It appears as before. The sponsor's terminal shows no refusal
26. **The fee limit refuses.** Stop the sponsor and start it again with a very low limit: `MAX_FEE_STROOPS=1000 pnpm sponsor`. Set the port to public again if it was reset. Send a payment. The app says "The fee sponsor does not pay for this request" and nothing is sent. The terminal shows `403 fee-too-high`
27. **A foreign call is refused.** With the sponsor running, this asks it to pay for a call that is not a transfer. The answer is `403` with the code `not-covered`

```sh
curl -s -X POST http://localhost:8787/sponsor \
  -H "Origin: http://localhost:8081" -H "Content-Type: application/json" \
  -d '{"func":"AAAAAAAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAAAdiYWxhbmNlAAAAAAA=","auth":[]}'
```

If the app cannot reach the sponsor, open the sponsor's address once in a browser tab. A public port may ask for a confirmation the first time.

### Test token

JTEST is the project's own test token, from [contracts/test-token/](../../contracts/test-token/). Anyone can get 1,000 of it with one request, as often as they like, so it has no value. These checks work with either fee payer.

28. **Get test JTEST.** In the wallet panel press **Test funds**, then "Get test JTEST". No device prompt. After a few seconds the second balance reads 1,000.00 JTEST and a note next to the button says "1,000 JTEST arrived". The XLM balance does not change
29. **Send JTEST.** Press Send and enter a recipient. On the amount step choose JTEST under "Token", type an amount and press Review. The review shows the amount in JTEST. Open Details: the fee figure is in XLM, because network fees are always counted in XLM. Confirm. The JTEST balance is lower by exactly what you sent and the XLM balance is unchanged
30. **Switch the token.** On the amount step type an amount, then choose the other token. The field is emptied and "Available" shows the other balance
31. **JTEST to an account that does not exist.** Send any amount of JTEST to a `G` address nobody has used. There is no minimum. The review shows a caution that says the payment will not open the account
32. **The token's own address.** Paste `CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG` as the recipient. The review says STOP and there is no Confirm button
33. **Through the fee sponsor.** With the sponsor in use, repeat checks 28 and 29. Both work, and the review's details say "The sponsor"
34. **The sponsor refuses a claim for another address.** This asks the sponsor to pay for a claim to the token's own address, which is not a wallet. The answer is `403` with the code `wallet-code-not-covered`

```sh
curl -s -X POST http://localhost:8787/sponsor \
  -H "Origin: http://localhost:8081" -H "Content-Type: application/json" \
  -d '{"func":"AAAAAAAAAAELlpBe0ddxg1ybBOvHWiT+o/jiYsefF19CWgOqiZuoTQAAAAVjbGFpbQAAAAAAAAEAAAASAAAAAQuWkF7R13GDXJsE68daJP6j+OJix58XX0JaA6qJm6hN","auth":[]}'
```

### Wallet rules

The app now reads the wallet's own rules from the network before every payment. It names the rule each signature is made under, and it knows about a spending limit before the device prompt opens. No screen has changed yet, so these checks make sure that everything still works as before.

35. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 330 passed. The type check prints no error
36. **Send as before.** Repeat checks 11 and 12 with XLM, then check 29 with JTEST. Both payments confirm with one device prompt each. The review may take a moment longer than before
37. **A browser that has never seen the wallet.** Repeat check 4. The wallet opens
38. **Close the prompt on purpose.** Repeat check 14. The page says nothing was sent and gets ready again

### Spending limit

The wallet panel has a **Security** line. Security shows one line per token: its spending limit, or "No limit". A limit is a rule in the wallet's own contract on the network. The app shows it and asks for your passkey to change it. The contract is what enforces it.

With the fee sponsor, the sponsor must run the code of this version. Restart `pnpm sponsor`, or deploy again on the host, before these checks.

39. **Set a limit.** Open **Security** and press **Set a limit for XLM**. Enter `5` and press **Review**. The review says "Payments of XLM from this wallet: at most 5 XLM within about a day" and names who can open the wallet afterwards: the passkey you are using now. Press **Details**: the call is `add_context_rule` on your own wallet. Confirm with your passkey. The page says **Changed**, then "The wallet's rules on the network are as the review said". Press **Done**. The XLM line now reads "At most 5 XLM within about a day. 5 XLM is left right now"
40. **Send under the limit.** Go back and open **Send**. The amount step shows "Spending limit: 5 XLM of 5 XLM is left" and the button under the field reads **Use all that the limit allows**. Send 2 XLM to any address. It confirms with one device prompt. In the review's details, **Signed under** names the rule that carries the limit
41. **The app stops a payment over the limit.** Send again, 4 XLM this time. The amount step shows 3 XLM left. The review shows a STOP: "This is more than your XLM spending limit allows right now". There is no Confirm button and no device prompt
42. **The contract refuses it too.** On that same review press **Let the contract refuse it**. The STOP becomes a caution that says the wallet's contract will refuse the payment. Tick the box and confirm with your passkey. The page says **Not sent**: "The wallet's contract refused this payment: it is over the spending limit". Press **Details**: the text names contract error 3221, or the sponsor's answer that says the same. Your balance has not changed
43. **Exactly what is left.** Send 3 XLM. It confirms. Security then shows 0 XLM left
44. **The other token is not limited.** Send any amount of JTEST. It confirms, and the amount step shows no limit line for it
45. **A second limit is not offered.** In Security the XLM row offers **Remove the XLM limit** and no way to set another one. To change a limit, remove it and set a new one
46. **Remove the limit.** Press **Remove the XLM limit**. The review says the limit is removed and that the wallet can still be opened by your passkey. Confirm. The page says **Changed** and that the rules are as the review said. The XLM line reads "No limit" again, and a payment of 6 XLM confirms
47. **Close the prompt on a change.** Start setting a limit again and close the device prompt. The page says the prompt was closed and gets the same change ready again. Press **Cancel**. Security still shows "No limit"

### Transactions from outside

The first screen has a **Paste** button, "Paste a transaction" in its full form. It is for a transaction that another site or tool made and asks this wallet to sign. The wallet takes the one contract call out of it, lets the network preview that call and explains it. A call that a rule stops never reaches the device prompt.

With the fee sponsor, the sponsor must run the code of this version. Restart `pnpm sponsor`, or deploy again on the host, before these checks.

48. **A small permission.** Press **Paste a transaction**, then **A small permission to spend the test token** under "Try an example". The field fills, and the page says it recognised a whole transaction with one contract call, `approve` on the test token. Press **Review**. The review says "A permission to spend": who may take it (an address ending in `AWHF`, which belongs to no one), up to 1 JTEST, until about a day from now. A note says that the sender, sequence number, fee and time limits of the pasted transaction are not used. There is one CAUTION, and **Confirm with passkey** stays off until you tick the box. Confirm. One device prompt, then **Done**
49. **An unlimited permission.** Press **Paste another** and try **An unlimited permission to spend the test token**. The review shows STOP: "This is an unlimited permission to take funds from your wallet". There is no Confirm button and no device prompt. Under **Details** the signature line says that none was prepared
50. **A new key for this wallet.** Go back and try **A new key for this wallet**. The review says "A change to this wallet" and shows STOP: "This would change your wallet itself". There is no Confirm button
51. **A permission under a spending limit.** In Security set a limit of 5 for JTEST. Try the small permission again. The review now has a second CAUTION: "Your spending limit does not count this permission". Under **Details**, **Signed under** names rule 0, not the limit's rule. Confirm it, then remove the limit in Security. The JTEST line reads "No limit" right away, with no error message
52. **Text the wallet does not take.** Type `hello` into the field: the page says it is not transaction data, and **Review** stays off. Paste `web+stellar:pay?destination=GABC&amount=5`: it says to use Send. Paste a secret key of a throwaway test account: the field is emptied and a warning appears
53. **A transaction that is not a contract call.** Paste this. It is an ordinary payment between accounts. The page says it is a "payment" operation, not a contract call, and **Review** stays off

    ```text
    AAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGQAAAAAAAAAAQAAAAAAAAAAAAAAAQAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAmJaAAAAAAAAAAAA=
    ```

54. **A pasted payment.** This needs the Stellar command-line tool, which the test token steps installed in the cloud environment. Put your wallet's address and any recipient address into this command, and paste what it prints

    ```sh
    echo '{"invoke_contract":{"contract_address":"CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG","function_name":"transfer","args":[{"address":"YOUR_WALLET_ADDRESS"},{"address":"RECIPIENT_ADDRESS"},{"i128":"20000000"}]}}' | stellar xdr encode --type HostFunction --output single-base64
    ```

    The page says it recognised one contract call, which is a plain payment out of this wallet. Press **Review**. The Send review opens with 2 JTEST and the recipient, and a note that the payment was read out of a pasted transaction. It behaves like any payment: the recipient is checked, and with a JTEST limit of 1 in place it shows the STOP of check 41
55. **A call the wallet cannot explain.** In the command above replace `transfer` by `burn` and the arguments by `[{"address":"YOUR_WALLET_ADDRESS"},{"i128":"10000000"}]`. Paste the result and press **Review**. The review says "A call the wallet cannot explain" and shows the call as it is. With the test fee account there is a CAUTION and the call can be confirmed, which destroys 1 JTEST. With the fee sponsor there is a STOP, "The fee sponsor does not pay for this kind of call", and no Confirm button
56. **Close the prompt.** Start the small permission again, tick the box, press Confirm and close the device prompt. The page says the prompt was closed and gets the same call ready again. Press **Cancel**

### Recovery code

Security now starts with **Ways into this wallet**: every key that can use the wallet, read from the wallet's own rules on the network, and what each key can do. A recovery code is a second key that you keep on paper. The first screen has a **Recover with a code** button for the day the passkey is gone.

The code is a secret key. The app makes it in the page, shows it once, and never stores or sends it. For these checks use a wallet with test funds only, and treat the code as you would a real one: do not paste it into a chat, an issue or a commit.

The fee sponsor needs no new version for these checks. It already pays for the two rule functions since the spending limit.

57. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 330 passed. The type check prints no error
58. **The keys of the wallet.** Open **Security**. The first card shows "THIS PASSKEY" with "Can open the wallet (rule 0)", a note that one key opens this wallet, and the button **Add a recovery code**. There is no button to remove the passkey you are signed in with
59. **Add a recovery code.** Press **Add a recovery code**, read the page and press **Show me a code**. The page shows 14 numbered groups of four characters and, beneath them, the wallet's address. Write both down. Press **I have written it down**. The page asks for two of the groups by number. Type two wrong groups and press **Check**: the page says they are not those groups. Press **Show the code again**: it is the same code. Go on, type the right two groups and press **Check**. The review says "Adds a recovery code: a second key that can open this wallet by itself" and lists your passkey and a recovery code as the keys that can open the wallet afterwards. There is a CAUTION and a box to tick. Confirm with your passkey: one device prompt. The page says the wallet's rules on the network are as the review said. Security now also shows "A RECOVERY CODE" with "Can open the wallet (rule 1)"
60. **Copy the code.** Only if you want to test the button: start check 59 on another test wallet and press **Copy the code** on the page that shows it. The page says "Copied" and tells you to paste it into a password manager and then copy something else. In a browser that refuses, it says to write the code down by hand
61. **One code at a time.** With a code on the wallet, Security offers **Remove the recovery code** and no way to add a second one
62. **A limit for the passkey you are about to lose.** Set a limit of 5 for XLM, as in check 39. It is used in check 68
63. **What the recovery screen refuses.** Press **Back to the wallet** and **Sign out**. On the first screen press **Recover with a code**. Press **Check** with both fields empty: both fields say what is missing. Enter an address that starts with `G`: the page says a wallet's address starts with C. Enter the right address and the code with its last group left out: the page says a code has 56 characters and how many this has. Enter the code with one character changed: the page says a character is wrong. No device prompt opens in any of these cases. The code field hides what you type. **Show the code** reveals it
64. **The review of a recovery.** Enter the wallet's address and the code as you wrote them down. Spaces between the groups and lower-case letters are fine. Press **Check**. The review names the wallet, says it can be opened now by another passkey and by the recovery code you entered, and after this also by a new passkey on this device. It says nothing is moved and no key is removed. "SIGNED BY" names the recovery code and its rule
65. **Close the prompt in a recovery.** Press **Create a new passkey** and close the device prompt. The page says the prompt was closed, and the button is there again. Nothing was sent
66. **Recover.** Press **Create a new passkey** and let the device create it. That is the only device prompt. After a few seconds the wallet opens with the same balances and a card "Recovered", which says that the earlier passkey still works
67. **The keys after a recovery.** Press **Open Security**. "THIS PASSKEY" is the new one, on rule 3. "ANOTHER PASSKEY" is the earlier one, with "Can open the wallet (rule 0)" and "Spending limit on XLM (rule 2)". The numbers are higher on a wallet that had limits before, because a rule number is never used twice. The recovery code is still listed. Under "Spending limits" XLM reads "No limit": the limit belongs to the earlier passkey, not to the new one. Send 1 XLM: it confirms with one device prompt. Back on the first screen the "Recovered" card is gone
68. **Remove the earlier passkey.** In Security press **Remove the other passkey (rule 0, 2)**. The first review removes the limit rule and says the limit does not pass to any other key. Confirm. The result page says the key is still on the wallet and offers **Remove its next rule**. Press it. The second review says "Removes another passkey as a way into this wallet (rule 0)", with a CAUTION and a box to tick. Confirm. Security then lists this passkey and the recovery code, nothing else
69. **The removed passkey opens nothing.** Sign out and press **Sign in**. In the device's list choose the earlier passkey, the one without "added" in its name. The page says "This passkey is no longer a key of its wallet" and the wallet stays closed. The passkey itself is still on the device. It can be deleted in the device's passkey settings
70. **The new passkey on a browser that has never seen it.** Clear the site's data as in check 4, press **Sign in** and choose the passkey with "added" and a date in its name. The wallet opens. The new passkey carries the wallet's address, which is how the page finds the wallet. If this step fails, press **Details** and copy the text: it is the part of this version that depends most on the device
71. **Replace the code.** In Security press **Remove the recovery code**. The review has a CAUTION that one key is left that can open the wallet. Tick the box and confirm. Then add a new code as in check 59. Sign out and try **Recover with a code** with the old code: the page says "This code does not open this wallet", and no device prompt opens
72. **Through the fee sponsor.** With the sponsor in use, repeat checks 59 and 66. Both work. The sponsor's terminal shows no refusal

### Another passkey

"Ways into this wallet" in Security has a button **Add another passkey**. It puts a second passkey on the wallet as one more key that opens it, meant for a second device such as a phone or a security key. The new passkey carries the wallet's address, so it signs in on its own device with nothing typed.

The fee sponsor needs no new version for these checks.

73. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 330 passed. The type check prints no error
74. **What the page says.** In Security press **Add another passkey**. The page says the new passkey is as strong as the one in use, that it starts with no spending limits, and that two device prompts follow
75. **Close the first prompt.** Press **Create the passkey** and close the device prompt. The page says the prompt was closed and the button is there again
76. **Make the passkey.** Press **Create the passkey** and let the device create it. The device's window offers where to keep it. For a first test this device is fine. The review opens: "Adds a passkey: one more key that can open this wallet by itself", with a CAUTION and a box to tick, and a line that the device now asks for the passkey you are signed in with
77. **Go back and come again.** Press **Cancel** on the review, then **Add another passkey** once more. The page says a passkey is waiting. Press **Go on with that passkey**. No device prompt opens, and the same review appears
78. **Confirm.** Tick the box and press **Confirm with passkey**. The device asks for the passkey you are signed in with. If it shows a list, the new passkey is not on it. The page says the wallet's rules on the network are as the review said, and how to use the new passkey. Security lists one more "ANOTHER PASSKEY" with its rule number
79. **Sign in with the new passkey.** Sign out and press **Sign in**. Choose the passkey with "added" and a date in its name. The wallet opens. In Security "THIS PASSKEY" is now on the rule number from check 78. Send 1 XLM: it confirms
80. **On a browser that has never seen it.** Clear the site's data as in check 4 and sign in with the new passkey again. The wallet opens
81. **On a second device.** Only with a phone or a security key at hand: repeat check 76 and choose the phone or the key in the device's window. Then open the same address on the phone, or plug in the key, press **Sign in** and use that passkey. The wallet opens. This step has not been run on any device yet
82. **Remove it again.** Sign out and sign in with the first passkey, the one without "added" in its name. In Security press **Remove the other passkey** with the rule number from check 78, tick the box and confirm. The key is gone from the list. Signing in with it now says "This passkey is no longer a key of its wallet"

If a step fails, press **Details** in the message and copy the text.

Good to know:

- Each passkey is a key of its own with full power over the wallet. Security tells them apart by rule number only, so note the number when you add one
- A passkey that was made and then not added stays on its device, unused. It opens nothing and can be deleted in the device's passkey settings

### The look

Every screen now takes its colours, type sizes and distances from one file, `src/theme.ts`, and shows the logo. No screen changed what it says or what it does. The brand's two fonts and the choice between dark and light came later, see "Colours, fonts, number pad and activity".

The fee sponsor needs no new version for these checks.

83. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 330 passed. The type check prints no error
84. **The logo.** Signed out, the first screen shows the large logo above "Your wallet. Move freely. Stay sovereign.". Every other screen shows the small logo at the top left and TESTNET at the top right. TESTNET can be pressed, see check 153
85. **The browser tab.** The tab reads "JAYX Wallet" and shows the two birds of the logo as its icon, with no tile behind them. On a dark tab they are the lighter red and blue, on a light tab the darker pair
86. **Everything as before.** Sign in and walk through Send up to the review, Receive, Paste a transaction with an example, and Security. Each reads as it did. On a narrow window nothing needs sideways scrolling
87. **The keyboard.** Press the Tab key a few times. The control it reaches gets a blue ring. A button pressed with the mouse or a finger shows no ring
88. **A text button is as wide as its words.** On the first step of Send, press the empty space to the right of "Paste from the clipboard", on the same line. Nothing happens
89. **The tick box says its state.** Only with a screen reader at hand: on a review with a CAUTION, the box is announced as not ticked, and as ticked after a press
90. **On a phone.** Only with a phone at hand: open the address there. Nothing sits under a notch or the home bar. Pulling a screen past its end shows the same ground as the page. This step has not been run on any phone yet

If a step fails, press **Details** in the message if there is one, and say which screen it was.

### The wallet panel

The first screen is a calm page: the balances, a way to hide them, the buttons Send, Receive and Paste, and a short list of what would make the wallet safer. Everything else lives in the wallet panel, which slides in from an edge of the screen. Until 2026-12-22 the three buttons were in the panel too. They moved to the first screen because they are what a wallet is for. Where it docks and how much it shows are settings inside the panel, under **Display settings**. They are kept in this browser.

The fee sponsor needs no new version for these checks.

91. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 330 passed. The type check prints no error
92. **Open and close.** On a narrow window press the bar at the bottom. The panel slides up and the page behind it dims. It shows no balances. It lists the lines Test funds, Contacts, Security, About, Support and View on the explorer. Press the bar again, or the dimmed page: it closes
93. **Every action.** On the first screen press Send, Receive and Paste in turn and come back from each. From the panel open Test funds, Security and About in turn and come back from each. Each opens the screen it names, and the panel is closed again on return. In the panel Test funds, Contacts, Security, About, Terms, Privacy Policy, Support and View on the explorer stand one under the other, each with its own sign. Below a line follows **Name and picture**, then Display settings, and last, below a line of its own, Sign out
94. **A payment from the first screen.** Press Send and make a small payment as in checks 11 and 12. After **Done** the first screen shows the lower balance
95. **Hide the balances.** Press the eye at the top right of the first screen. Resting the pointer on it shows its title, "Hide the balances". All amounts on the page become dots, and so does the address on the bar. The eye is crossed out. Reload the page: they are still hidden. Press the crossed-out eye, titled "Show the balances"
96. **More detail.** Open the panel, press **Display settings** and choose **Full**. The choices under Display settings carry small signs. Choose **Condensed**: they are words only. The panel shows no balances in either
97. **Another edge.** Under **Dock to** choose Top, then Left, then Right. The panel moves to that edge each time and stays open. Close it: the page leaves room for the closed bar and nothing is covered. Reload the page: the panel is where you left it. Choose Bottom and Condensed again
98. **A wide window.** Make the window wider than about 900 points and choose **Right**. The panel stands open beside the page, the page is not dimmed and stays in use
99. **Make it safer.** With funds in the wallet the first screen shows "Make this wallet safer" with three lines. Each line is a tile with a sign of its own, a name and a reason. Above them a row of three short bars shows how many are done. A line for something the wallet lacks has an arrow and opens Security when pressed. Add a recovery code or set a limit, come back: that line now has a blue tile with a tick and says "Done", and one more bar is filled
100. **An empty wallet.** Sign out and create a new wallet. The first screen shows "This wallet is empty" with the two buttons for test funds. Send is off and Receive is the main button. Press "Get test XLM": the note that it arrived stays on the first screen until you dismiss it
101. **With the keyboard.** Press Tab on the first screen with the panel closed. Focus goes to the links on the page and to the bar, and never to a button inside the closed panel
102. **Less movement.** Only if the device has a "reduce motion" setting: turn it on and open the panel. It appears at once without sliding

If a step fails, say which edge and which window width it was.

### About and Back

About says what this build is and what the network says about itself. The browser's Back button now belongs to the app: every full screen and the open wallet panel is one step for it. Back closes the one on top.

The fee sponsor needs no new version for these checks.

103. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 330 passed. The type check prints no error
104. **About, signed in.** In the wallet panel press **About**. The screen starts with the four disclaimers. Under "The network" it shows the protocol version as a number and the latest ledger, with the time they were read. Press **Read again**: the ledger number is higher
105. **About, signed out.** Sign out. The first screen has an **About** link at the bottom. It opens the same screen, and **Back** returns to the first screen
106. **What the wallet relies on.** The list in About names the wallet code, the passkey check, the recovery code check, the spending limit and both tokens. Press "JTEST token on the explorer": the explorer opens that contract
107. **The build check.** In About press **Build check**. The verdict says "Workspace works". Press the browser's Back button: About is back. Press it again: the screen before About is back
108. **Back closes a screen.** Open Send and press the browser's Back button. The first screen is back and the site was not left. Do the same with Receive, Paste, Funds and Security
109. **Back closes the panel.** On a narrow window open the panel and press the browser's Back button. The panel closes
110. **Back during a payment.** Make a small payment. While the review says "Sending to the network", press the browser's Back button, twice if you are quick. Nothing changes and the payment ends with "Sent". Now Back returns to the first screen
111. **Forward does nothing.** After Back has closed a screen, press the browser's Forward button. The screen does not come back
112. **After a reload.** Open Security, then reload the page. The first screen shows. One press on Back leaves the site, as on any site, with no press that does nothing first
113. **On a phone.** Only with a phone at hand: repeat checks 108 to 110 with the phone's own Back button or Back gesture

If a step fails, say which button you pressed last and what the screen showed.

Good to know:

- Back closes a whole screen, not one step inside it. On the review of a payment, Back closes Send, as **Cancel** does
- From the first screen with the panel closed, Back leaves the site, as it does on any site
- If the fee sponsor answers that a request would cost more than it pays, the test network's fees for storing data may be high at that moment. They rise steeply when the network holds more data than its target. The sponsor's limit is `MAX_FEE_STROOPS`, see `services/api/README.md`

- The panel cannot be dragged yet. It opens and closes by a press
- While the panel lies open over the page, the keyboard can still reach the links on the dimmed page

- A recovery code is as strong as the passkey. Whoever has it can do everything with the wallet, with no device and no fingerprint. Enter it only in the wallet itself
- The code alone does not say which wallet it opens. Keep the wallet's address with it
- A recovery adds a key and removes none. The earlier passkey works until its rules are removed in Security
- A passkey made by a recovery is named "JAYX testnet wallet, added" with the date. A recovery that is started over after the device prompt leaves an unused passkey of that name on the device
- A browser's password manager may offer to save the code field. Decline, unless that is where you want to keep the code. If it also keeps the passkey, keep the code somewhere else (see "Where the passkey and the recovery code are kept")

- A passkey belongs to the site address it was made on. A new cloud environment has a new address, so wallets made on the old one do not show up there
- The public faucet cannot pay a wallet directly. The page makes a throwaway account, lets the faucet fund it and passes 1,000 test XLM on. Its key is not kept
- Send moves real test XLM or JTEST. Neither has any value
- Of a pasted transaction only the contract call is used: the contract, the function and its arguments. Its sender, sequence number, fee, time limits, memo and signatures are left behind, and the review says so
- A permission to spend lets someone else take a token from the wallet later, without asking again. A spending limit does not count it. Give one only to a contract you know, for the exact amount
- The examples give their permissions to an address that belongs to no one. The small one ends by itself after about a day
- A spending limit counts the payments of about the last day. It is counted in ledgers of the network, 17,280 of them. Each payment stops counting about a day after it was made
- A spending limit holds for payments signed through this wallet app. It is not a lock against someone who holds your passkey: that person can remove the limit the same way you set it
- A limit belongs to the passkey that set it. A passkey added by a recovery starts with no limits. Set them again in Security
- Test JTEST does not come from the public faucet. The token's contract hands out 1,000 to any address that asks, and the fee payer submits that request
- Only XLM opens an account. JTEST sent to an account that does not exist waits at that address until the account is opened
- The QR code holds the plain address and nothing else. The app draws it itself, with no QR library
- An account address (`G`) that nobody has used does not exist yet. A first payment of at least 1 XLM opens it
- An account that asks for a memo with every payment, as exchanges do, is refused for now. The wallet cannot add a memo yet
- The public test network sometimes answers that it is busy. The app tries again by itself and says so if that does not help
- If the faucet refuses, wait a minute and press the button again. It limits how often it pays
- Without a fee sponsor, network fees are paid by a throwaway test account that the page makes for itself. Its key stays in the browser and is worth nothing
- Wallets live on the test network, which is reset from time to time

### Colours, fonts, number pad and activity

Four additions to the look and feel. The app now uses five colours: the red of the logo, a deep blue called Ultramarine, black, white and grey. It can be dark, light, or follow the device. The brand's two fonts are served by the app itself. Amounts are typed on the wallet's own number pad. The first screen lists what came in and went out in the past seven days.

The fee sponsor needs no new version for these checks.

114. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 346 passed. The type check prints no error. Earlier sections name the count of their time
115. **Light and dark.** Open the panel, press **Display settings** and under **Colours** choose **Light**. The ground turns white, the text black, and the logo shows its darker red and blue. Choose **Dark**: black ground, white text. The main button is a deep blue in both, deeper than the blue bird of the logo, and links are a plainer blue. On no screen is there a colour other than red, blue, black, white and grey, with three exceptions: the coins of the tokens, the wallet's own picture, and the green dot beside the network in use (check 227)
116. **It is kept.** Choose **Light** and reload the page. It is still light. Sign out: the first screen is light too
117. **System.** Choose **System**. Change the device or the browser between its dark and its light setting. The app follows at once, without a reload
118. **Meaning without colour.** Start a payment to an address that has never been used and go to the review. The CAUTION has a strong bar down its left side and the sign ⚠. The NOTE under it has a faint grey bar and the sign ℹ. Then enter the JTEST token's own address as the recipient: the STOP has a red bar. No card and no notice has a line around it. Blue is for what you can press, red is only for stop
119. **The fonts.** Open the browser's developer tools on the Network tab and reload. Two files ending in `.woff2` load from `/fonts/` on the app's own address, and nothing loads from a font service. Titles and large amounts are set in a different face than the text under them. If the two files are answered with "not found", say so: the app then shows the device's own typeface and works as before
120. **The number pad.** Open Send and go to the amount. Under the field is a pad with the digits, a point and a delete key. Press 1, 2, point, 5: the field reads 12.5. The point key is now dim. Press eight more digits: the eighth decimal does not appear, because XLM has seven. Press the delete key: the last digit goes. Hold it: the field is empty
121. **A keyboard still works.** On a computer, click the amount field and type an amount, or paste one. The field takes it, and **Review** behaves as before
122. **No phone keyboard.** Only with a phone at hand: tap the amount field. The phone's own keyboard stays away and the pad is all there is
123. **The pad for a limit.** In Security press **Set a limit for XLM**. The same pad is under the field
124. **Activity.** The first screen has a card "Activity" under the balances. The first time it says "Reading the past 7 days from the network" with a rising percentage, which can take up to a minute, and that line then goes away. What it has found so far shows while it reads. At the top right of the card is a small sign with a calendar and "7 days": press it and a sentence says why the list covers seven days. Press it again and the sentence is gone. Under the list is **Explore full activity**, which opens the wallet on the explorer
125. **A payment shows up.** Make a small payment. After **Done** the list has a new first line "Sent" with the amount, the start and end of the recipient's address and the time. Press the line: the explorer opens that transaction
126. **Test funds show up.** Get test JTEST and come back. The list has a line "Added", "Newly made", +1,000 JTEST. Test XLM shows as "Received" from the address the faucet used
127. **The second visit is quick.** Reload the page. The list is there at once and the reading line is gone within a few seconds
128. **Hidden means hidden.** Press the eye. The amounts in the list are dots as well
129. **Money from elsewhere.** Only if you have another wallet or the command line tool at hand: send a little XLM to this wallet's address from there and press the round arrow next to the eye, titled "Refresh". A line "Received" appears with the sender's address

If a step fails, say which button you pressed last and what the screen showed.

Good to know:

- The list is read from the records the two token contracts write on the network, through the same data service the wallet uses for everything else. Horizon was not used: it has no list of payments for a smart wallet's address. The public service keeps these records for about seven days, which is why the list ends there
- The list holds money that moved: received, sent, newly made, destroyed. A permission, a spending limit or a new key is not in it
- What the list held last time is kept in this browser so that a later visit only reads what is new. It is public information and it is checked again before it is shown
- Each font file sits in `apps/mobile/public/fonts/` next to its licence text. Signs such as ✓, ⚠ and the delete key's sign come from the device's own typeface
- The page icon in the browser tab follows the browser's own dark or light setting, not the choice made under **Colours**

### USDC

The wallet now lists a third token: Circle's test USDC on the Stellar test network. It is the classic asset USDC of the issuer Circle publishes for this network, used through its asset contract. It has no value and is not backed by dollars. The wallet can hold it, send it, show it in Activity and put a spending limit on it, the same as the other two tokens. Circle's test EURC came later as a fourth token, see "EURC" further down.

The fee sponsor needs a new version for these checks: it has to know the USDC contract before it pays for a USDC payment.

130. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 346 passed. The type check prints no error
131. **USDC among the balances.** The first screen lists XLM, JTEST, USDC and EURC. A new wallet shows 0.00 USDC
132. **Where USDC comes from.** In the panel press **Test funds**. There are buttons for test XLM and test JTEST, and under them a sentence about USDC and EURC with **Open the USDC and EURC faucet**. The button opens Circle's faucet in the browser. There is no "Get test USDC" button, because the app cannot hand it out
133. **Get some.** At Circle's faucet choose USDC and the Stellar test network, and give this wallet's address from **Receive**. Come back and press the round arrow. The USDC balance shows what arrived and Activity has a line "Received" in USDC. On 2026-12-22 the faucet took a smart wallet's address (it starts with C), but its transfer failed on the network, because the fees for storing data were high that day. What worked: a classic account with a trust line for USDC received the faucet's payment and passed it on with the token's `transfer`. The wallet then showed the balance
134. **Send USDC to a smart wallet.** With USDC in the wallet, open Send, enter the address of another wallet made by this app, choose USDC and send a little. It is confirmed, and the review said the fee is free for you
135. **An account that cannot hold it.** Send a little USDC to a classic account (it starts with G) that has never added USDC, for example GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF. The screen says "This account cannot receive this token yet" and that nothing was sent
136. **About.** In About, the list of what the wallet relies on has a line "USDC token" that names Circle test USDC and the start and end of its issuer

If a step fails, press **Details** in the message and say which step it was.

Good to know:

- A classic account has to add USDC before it can hold it. A smart wallet needs no such step, which is why this wallet can receive USDC at once
- The contract address was not taken on trust: the network itself derives it from the asset USDC and its issuer, and the contract answers with that same asset when asked for its name
- JTEST stays. It is the token anyone can get in one press, which a demo needs

### A site asks the wallet

Until now a transaction from somewhere else had to be pasted. Now a site can ask the wallet directly. The site opens the wallet's own address in a new window, the window shows who is asking and what the request would do, and you decide there. The site gets one answer. When the answer is no, it is not told why.

The repository has a small demo site for this in `demo/dapp`. It needs Node and nothing else. In a second terminal, from the repository root:

```sh
node demo/dapp/serve.mjs
```

Open it on port 4180 with the wallet's address added once, as in `?wallet=WALLET_ADDRESS`. Under the Connect button the page says which wallet it opens. A copy of the page on a host has no guess of its own: without `?wallet=` it asks for the address in its field "Which wallet". In the cloud environment, forward port 4180 and use the two forwarded addresses. The site and the wallet must be on different addresses.

These checks need a wallet with at least 1 JTEST. With the fee sponsor, see the note on fees under the list.

137. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 362 passed. The type check prints no error
138. **Connect.** On the demo site press **Connect a wallet**. A new window opens with the wallet. It says "A site asks for your address" and under ASKED BY it names the demo site's address, not a name the site chose. Press **Share the address**. The window says "Shared" and closes by itself. The demo site shows CONNECTED WALLET with your wallet's address and a **Disconnect** button, and the three buttons under "Ask for something" can be pressed
139. **Say no.** On the demo site press **Disconnect**, then **Connect a wallet**. While the wallet's window is open the button reads "Waiting for the wallet" and cannot be pressed. In the window press **Refuse**. It closes. Under the Connect button the demo site says "Not connected" and that it learned nothing. The button can be pressed again
140. **Close the window.** Press **Connect a wallet** once more and close the wallet's window with its close button. After a moment the demo site says the same "Not connected". Then connect again and share the address, for the next checks
141. **A small permission.** Press **Ask for 1 JTEST, for a day**. The wallet's window says "A site asks you to approve a call" and shows the same review as a pasted transaction: "A permission to spend", who may take it (an address ending in `AWHF`), up to 1 JTEST, until about a day from now. There is a CAUTION, and a NOTE that starts with "Asked by" and the site's address. **Confirm with passkey** stays off until you tick the box. Confirm. One device prompt, then "Done". Close the window. The demo site lists that the wallet approved it, with a link to the transaction
142. **Everything.** Press **Ask for everything, for a day**. The review shows STOP: "This is an unlimited permission to take funds from your wallet". There is no Confirm button and no device prompt, only **Refuse and close**. Press it. The demo site lists a plain no
143. **A new key.** Press **Ask to add a key to the wallet**. The review says "A change to this wallet" and shows STOP: "This would change your wallet itself". Press **Refuse and close**
144. **Close the prompt.** Ask for the small permission again, tick the box, press Confirm and close the device prompt. The window says the prompt was closed and gets the same call ready again. The demo site has heard nothing yet. Press **Refuse**
145. **No wallet open.** In the wallet's own tab, sign out. On the demo site press **Disconnect**, then **Connect a wallet**. The window shows a card "A site is waiting for an answer" with the site's address, above the usual buttons to create a wallet or sign in. Sign in. The request for the address appears. Share it
146. **The wallet by itself is unchanged.** Open the wallet's address in a tab of its own and add `#ask` to the end by hand. It shows the normal wallet. Only a window that a site opened shows a request
147. **One operation in Paste.** The Paste screen now also reads one operation by itself, the form a site sends. This is for information. No example is given here, because the data holds the wallet's own address
148. **On the host.** After the next deploy, open the wallet's address and look at the response headers of the page in the browser's network tools. They include `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`. The app still opens and works
149. **It stays connected.** With the demo site connected, reload its page. It still shows CONNECTED WALLET with the same address, and no window opened. The site kept the address in the browser. The wallet kept nothing about the site: ask for the small permission and the wallet still shows the whole review. Press **Refuse**
150. **Disconnect.** Press **Disconnect**. The site shows **Connect a wallet** again, the three request buttons are off, and "What happened" says that permissions already given stay on the network until they run out. Reload the page. It is still not connected
151. **Light and dark on the demo site.** The top line reads JAYX DAPP DEMO with a TESTNET badge. Press the round button at its right end. The page changes between light and dark, and the button changes between a moon and a sun. Reload the page. The choice is kept. Before the first press the page follows the device

If a step fails, press **Details** in the message and say which step it was.

Good to know:

- Nothing is remembered about a site. The wallet asks again every time, also for the address
- A site can ask for one contract call at a time. A payment out of the wallet is not made on a site's request: that stays in Send, with its own checks
- The wallet answers a few things without asking you, because they say nothing about your wallet: which network it uses, and that a request is malformed or of a kind it does not take. Anything that could tell a site something about your wallet waits for your press
- Fees on the test network are far above normal at the time of writing. The network's preview reserved about 45 XLM for the small permission. A fee sponsor with a lower limit refuses it, and the window then says so. The test fee account of the dev server has no limit
- A site cannot show the wallet inside its own page. There the app draws one sentence and a button to open itself in a tab, and nothing else
- The methods follow a proposal for the Stellar wallet interface that is still a draft. The window and its messages are this project's own
- Not tried yet: a real second window. The checks above were run with a stand-in for it, with both sites on different addresses and a simulated passkey. Checks 138 to 145 with a real browser window and a real passkey are the first real run

### Coins, the network marker and the waiting line

152. **Coins in front of the balances.** On the first screen each balance has a small coin in front of it: a light one with a dark sign for XLM, a grey one with a six-sided sign for JTEST, a blue one with a dollar sign for USDC, a deeper blue one with a euro sign for EURC. The amounts start at the same place on every line. Open the wallet panel: its list has the same coins, smaller. Switch between dark and light in **Display settings**: every coin stays clear on both
153. **The network marker.** Press TESTNET at the top right of any screen. A card opens with two lines, **Testnet** (in use) and **Mainnet** (coming later). Checks 226 to 228 cover how it opens and what its dots and "i" signs do. Press **Mainnet**. A note says that mainnet is coming later and that the wallet stays on testnet. **Testnet** is still the chosen one. Press the cross in the card's corner, or press TESTNET again: the card goes
154. **One waiting sign.** Sign out and press **Sign in**. While the wallet is being found, the button shows a turning sign, and the line under it, "Finding your wallet and checking it against the network.", has none. The same holds for **Create wallet** and for **Check** on the recovery screen

Good to know:

- The coins are drawings made for this app and are part of it. Nothing is loaded from another site. The ones for XLM, USDC and EURC are drawn after those assets' signs so that they are recognised. They are not the official artwork
- A token without a drawing of its own gets the grey coin
- The network choice changes nothing. There is one network in this build

### A name for the wallet, the main buttons and icons that move

155. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 368 passed. The type check prints no error
156. **The main buttons.** The first screen has three buttons above the balances: Send, Receive and Paste, each with a sign beside its name. With funds in the wallet Send is the filled one. The wallet panel no longer has these buttons
157. **Sign out is last.** Open the panel. The last line is **Sign out**, below a line of its own, after Display settings and set well apart from what is above it
158. **Name the wallet.** In the panel press **Name and picture**. The wallet's picture and a field open. Type `my wallet!`: the field reads `mywallet`, because a name is made of letters and digits only. Type more than 12 characters: it stops at 12. Press **Save the name and picture**. The bar now shows the name above the address. Open Receive: it shows the name above the address
159. **Change and remove the name.** Press **Name and picture**, change the name and save: the bar follows. Press it again, empty the field and save: the bar reads WALLET again. Reload the page in between: a saved name is still there
160. **A name at creation.** Sign out. Under "New here" type a name into **Wallet name (optional)** and press **Create wallet**. The new wallet opens with that name on the bar. Sign out and create another wallet with the field left empty: it opens without a name
161. **Icons move.** Press the round arrow titled "Refresh": it turns once. Press the eye: it twists a little and comes back. Press a coin in front of a balance: it spins once about its upright axis. Open the panel and press **Display settings**: its sign twists. Only if the device has a "reduce motion" setting: turn it on, and nothing of this moves

Good to know:

- The name is a label on this browser and nothing else. It is not stored on the network, not sent to the fee sponsor and not told to a site that asks the wallet. Another browser shows the same wallet without it, and clearing the site data removes it
- The name is not what identifies a wallet. The address is. Two wallets can carry the same name
- A coin is not a button. The keyboard skips it and a screen reader does not read it
- Not seen: how smooth the movement is. The test browser showed that an icon starts to turn and comes back to rest, not every frame in between

### The panel's scrollbar and signs, and what the balances are worth

162. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 378 passed. The type check prints no error
163. **The panel scrolls.** Open the panel and press **Display settings**. The open panel has a thin scrollbar at its right side, and it is there also when everything fits. Scroll down: the last line is **Sign out**. On a phone the browser may draw its scrollbar only while you scroll. That is the phone's own way and is fine
164. **At the side, in a short window.** On a wide window choose **Dock to: Right**, then make the window low, about a third of the screen. The panel is as tall as the window and no taller, it scrolls, and **Sign out** can be reached. Do the same with **Left**
165. **System, and signs beside the choices.** Under **Colours** the first choice reads **System**. Choose **Full** under **Show**: every choice now carries a small sign at its end, a screen, a moon and a sun for the colours, an arrow pointing to its edge for each dock side, arrows pointing in for Condensed and out for Full. Choose **Condensed**: the signs are gone and the words stand alone
166. **Worth.** With some test XLM in the wallet, the first screen shows a small line under the XLM balance, like "≈ 114.18 USD @ 0.1141": what the amount is worth in US dollars, then the price of one XLM. At the top of the screen, under the label **WORTH IN ALL**, the sum stands as one large figure. The note below it says whose prices these are and of what time, and that a token without a price, such as JTEST, is not counted. USDC and EURC have such a line too, since a coin is not always worth exactly one dollar or one euro
167. **Worth follows the eye.** Press the eye. The amounts and every worth turn into dots. The price of one XLM after the @ stays, since it says nothing about this wallet
168. **No balances in the panel.** Open the panel. It shows no tokens, no amounts and no worth. The closed bar shows the wallet's name and address and no amount. All of that is on the first screen only
169. **Prices are read seldom.** Open the browser's network tools and press Refresh on the first screen a few times within a minute. The balances are read each time, and the prices are not read again. They are read again after about five minutes
170. **No prices, nothing breaks.** Only if you can do this easily: in the network tools block the requests of the wallet for a minute, or go offline and back, then reload. If the prices cannot be read, the worth lines and the sum are simply not there, no message appears about them, and everything else works

Good to know:

- Prices come from Reflector's public feed of exchange prices on the test network. They are the prices of the real tokens, in US dollars, renewed every five minutes. Worth in USD is that price as it is. For worth in EUR the wallet divides by what one euro costs in dollars, which it reads from Reflector's feed of currency prices (check 235)
- Test funds have no value. The worth says what the same amounts of the real tokens would fetch. The first screen says so next to it
- The feed is read through the same network address as the balances. No other site is contacted, and nothing about the wallet is sent to anyone for it: the question is "what does XLM cost", not "what does this wallet hold"
- A price older than an hour is not shown. Nothing in the wallet is decided by a price: no warning, no limit and no fee depends on it
- A worth is cut off after two decimals and never rounded up, like every amount in the wallet

### About keeps its Back button, shorter texts and a cross

171. **Back stays.** Open the panel and press **About**. The **Back** button is at the bottom of the screen at once, without scrolling, and it stays there while the page scrolls
172. **The page fades where it goes on.** While the end of the About page is not in view, its last lines fade out just above the Back button. Scroll to the end: the fade is gone and the last line stands clear. Scroll up again: it is back. There is no sign with words any more
173. **Shorter texts.** Open the panel and press **Test funds**. The card reads "Free test funds, with no real value. Each request adds 1,000 XLM or 1,000 JTEST." and, above the faucet button, "USDC and EURC come from their issuer's faucet. Choose Stellar testnet there and paste this wallet's address."
174. **The cross.** Press TESTNET. The card has a cross in its top right corner and no "Close" link. The cross closes the card
175. **Sign out, apart.** Open the panel and scroll to its end. There is clear space between the last line above and **Sign out**, more than between any other two lines

### Contacts, the balance list, Back on every screen and smaller things

176. **Tests and types.** In the terminal, from the repository root, run `pnpm install`, then `pnpm test`, then `pnpm typecheck`. The tests report 391 passed. The type check prints no error
177. **The opening line.** Signed out, the first screen reads "Your wallet. Move freely. Stay sovereign." Right under the text about the passkey stands **About** with a round sign in front. There is no About link at the end of the page any more
178. **The name on the passkey.** Under "New here" type `Trip` into **Wallet name (optional)** and press **Create wallet**. The device prompt, and later the device's list of passkeys, names the passkey "JAYX Trip (test)" with the date. Create a wallet with the field left empty: its passkey is named "JAYX testnet wallet" as before
179. **The balance list.** On the first screen every token has one line: its coin and its symbol at the left, the amount at the right, and a thin line between two tokens. The worth of a priced token stands under its amount, at the right
180. **What you hold comes first.** In a new wallet press **Get test JTEST** and wait. JTEST moves to the top of the list, above XLM, USDC and EURC with nothing in them. Then get test XLM: XLM is now on top, because it is held and has a price, then JTEST, then USDC and EURC.
181. **The eye hides the address.** Press the eye. The amounts turn into dots, and so does the address, both above the balances and on the bar of the wallet panel. The wallet's name stays. Press the eye again: all of it is back
182. **DeFi Hub.** Under the three main buttons a part titled DEFI HUB holds two rows of small tiles. The first row is Swap, Bridge, Perps, Stocks and NFTs. The second is RWAs, Loans, Vaults and Games, and its last place is an empty slot with a broken outline and a faint hourglass in it, kept for one more. The empty slot cannot be pressed. What a tile opens is in checks 273 to 281
183. **Support, language and no logo in the panel.** Open the panel. If the build names a support address, the list has a line **Support**, which opens that address in the browser. The address comes from the build setting `EXPO_PUBLIC_SUPPORT_URL`. In a run without that setting the line is not there, which is right. Press **Display settings**: the last choice is **Language** with **EN** alone, chosen. On a wide window choose **Dock to: Left**: the narrow strip at the side shows its grip and no logo
184. **Back stays, everywhere.** Open Send, Receive, Paste, Test funds, Security and Contacts in turn. Each has its Back, Cancel or Done button at the bottom of the screen at once, and it stays there while the page scrolls. Where the page is longer than the screen, its last lines fade out above the button. On a review, while the device is asked or the transaction is sent, Cancel is greyed
185. **Add a contact.** Open the panel and press **Contacts**. The screen starts with a caution: a name is only a label. Type `Alice-B!` as the name: the field reads `AliceB`. Paste an address with its last characters cut off and press **Save the contact**: a message says the address does not check out. Paste a whole address and save: the list shows the name, what kind of address it is and the address in groups of four
186. **No two alike.** Try to save a second contact with the same name in other capitals: it is refused. Try to save the same address under another name: the message says under which name it is saved already
187. **A secret key is not kept.** Only with a throwaway test key: paste a secret key into the address field. The field is emptied at once and a message says why
188. **Change, remove, remove all.** Press **Change** on a contact: the form holds its name and address. Change the name and press **Save the change**. Press **Remove**: the line asks first. Press **Keep**, then Remove again and confirm: the contact is gone. Reload the page: the others are still there. Press **Remove all contacts** and confirm: the list is empty
189. **Pick a contact in Send.** With a contact saved, press Send. A card **Contacts** lists the names. Press one: its address fills the field, shown in full, and a line reads "In your contacts as" with the name. Go on to the review: under the address a row reads IN YOUR CONTACTS AS with the name
190. **Names in the activity list.** Save the sender or the recipient of a listed payment as a contact. On the first screen that line now reads the name in front of the short address
191. **The full address on the first screen.** At the top of the first screen the wallet's address stands in full, all 56 characters, with the wallet's name in brackets after it. Without a name there are no brackets. On a narrow window it takes two lines and nothing runs off the side. The text can be selected and copied, and a copy button stands after it (check 201)

### EURC

The wallet lists a fourth token: Circle's test EURC on the Stellar test network. Like the test USDC it is a classic asset of the issuer Circle publishes for this network, used through its asset contract. It has no value and is not backed by euros.

The fee sponsor needs a new version for these checks: it has to know the EURC contract before it pays for an EURC payment.

192. **Four balances.** The first screen lists XLM, JTEST, USDC and EURC. The list stays three lines high, so EURC is reached by scrolling inside it, and the scrollbar is always shown. EURC has a deeper blue coin with a euro sign
193. **Worth of EURC.** Under the EURC balance a small line reads like "≈ 0.00 USD @ 1.0677": the price of one EURC in US dollars. With EURC in the wallet it counts towards **Worth in all**
194. **Where EURC comes from.** In the panel press **Test funds**. One sentence names USDC and EURC, and one button, **Open the USDC and EURC faucet**, opens Circle's faucet. Choose EURC and the Stellar test network there
195. **Send and limit.** In Send, the token choice lists EURC with what you have. In Security, EURC has its own line and can get a spending limit
196. **About.** The list of what the wallet relies on has a line "EURC token" that names Circle test EURC and the start and end of its issuer

Good to know about EURC:

- The contract address was not taken on trust. The issuer is the one on Circle's own page of EURC addresses, the network derives the contract address from the asset EURC and that issuer, and the contract answers with that same asset when asked for its name
- What the USDC section says about classic accounts and about the first payment to a wallet that holds none applies to EURC as well
- With four tokens the balance list scrolls from the start. EURC moves up as soon as the wallet holds some

### One ground, one large figure, and depth for the coins of assets only

The look was made stricter on 2026-12-23. The page is one ground. Its parts are set apart by a thin line and by space, not by grey panels. Buttons are flat. The only things drawn with depth are the coins in front of the balances. This replaces the raised buttons and the icons on coins of the round before, which checks 197 to 200 used to describe.

197. **Flat buttons.** On the first screen **Send**, **Receive** and **Paste** are flat, each with a line sign beside its word. One of them is filled with blue: Send when the wallet holds funds, Receive when it is empty. The other two are an outline. Press and hold an outlined one: its ground turns grey. Let go: it is clear again. The same goes for every button in the app and for the keys of the number pad in Send
198. **One large figure.** Under the label WORTH IN ALL the sum stands much larger than anything else on the screen. The whole units are in the strongest colour, the part after the point and the unit are grey. Press the eye: the figure turns into dots. On a narrow phone the figure stays on one line, and a longer one is set smaller
199. **No panels.** No part of the first screen has a grey ground of its own. The balances, Activity and "Make this wallet safer" each begin with a thin line. A grey ground remains in three places: a note, a caution or a stop, a choice that is chosen or held down, and the wallet panel that lies over the page
200. **Coins for assets only.** The coins in front of XLM, JTEST, USDC and EURC look as before, with an edge, a rim and a gloss. Nothing else has that look: the eye, the round arrow, the signs on the buttons and the three lines under "Make this wallet safer" are plain line icons. Switch between dark and light: all of it stays clear on both

Good to know about this look:

- What older checks call a card is now a part of the page with a thin line above it. The words and buttons in it are the same
- The logo stands at the top left of every screen as before, flat
- Without prices there is no large figure. The label reads BALANCES and the line "No prices right now" stands in its place
- Nothing moves except the button under the finger, and that movement is a few points. A person who asked the device for less movement gets the same

### Copy the address from the first screen

201. **The copy button.** After the address at the top of the first screen stands a small grey icon of two sheets. Press it. The icon turns into a tick and a line under the address says that the address was copied. After about four seconds both are back as before. Paste somewhere: it is the whole address, 56 characters, without the name
202. **Hidden, it still copies.** Press the eye, so that the address shows as dots. Press the copy button: the same line appears, the address stays hidden on the screen, and pasting gives the whole address
203. **When the browser refuses.** If the browser does not let the page write to the clipboard, the line says that it could not copy and what to do instead. Nothing else changes

### The wallet bar on a phone

204. **The bar stays on the edge.** On a phone, with the panel docked at the bottom, scroll the first screen down and up again, so that the browser's address bar slides away and comes back. The wallet bar stays on the bottom edge of the screen the whole time. It does not hang above the edge while the page moves
205. **The other edges.** Dock the panel to the top, the left and the right in turn and scroll again. The panel stays on its edge each time

Why this is a check of its own: a phone's browser slides its address bar away while a page is scrolled and measures the page again only afterwards. The panel used to be placed by the page's size, so for that moment it hung above the bottom edge by the height of the address bar. It is now placed by what is visible. This was reported from a real phone and fixed without one, so check 204 on a phone is the proof

### Pull the wallet panel open or shut

206. **Pull it open.** With the panel docked at the bottom, put a finger on the wallet bar and pull it up. The panel comes with the finger. Let go past a third of the way and it opens fully. A press on the bar still opens it as before
207. **Pull it shut.** Pull the bar of the open panel down and let go. It closes. A quick flick is enough in either direction, however short
208. **A short pull goes back.** Pull the bar a little, slowly, and let go. The panel returns to where it was. Nothing opens or closes by accident, and the page under the bar does not scroll or reload while you pull
209. **The other edges.** Dock the panel to the top, the left and the right in turn. Each one opens by pulling away from its edge and closes by pulling back toward it. With a mouse the same works by holding the button down on the bar

What was tried: all four edges in a test browser at phone size, with a mouse and with made-up touch input. A real finger on a real phone has not been tried, so checks 206 to 208 on a phone are the proof. Only the bar can be pulled. A pull on the panel's own content scrolls that content.

### The last sign-in

210. **The first time.** In a browser where this wallet was never open before, the last line of the first screen, right above the disclaimer, reads **Last signed in on this browser: this is the first time.**
211. **The time before.** Sign out and sign in again, or close the tab and open the wallet in a new one. The line now gives the day and time of the visit before this one, on your device's own clock, with the clock named by its distance from UTC. For example: 25th December, 14:05 (UTC+9)
212. **Loading the page again changes nothing.** Reload the page in the same tab. The line stays the same. It does not jump to a moment ago
213. **It stays with the wallet and the browser.** A second wallet on the same browser has its own line. The same wallet in another browser starts at "the first time" there

What the line is and is not: it is kept in this browser and nowhere else. It is not stored on the network and not sent to the fee sponsor. It knows nothing about a sign-in on another device or in another browser, so it is no proof that nobody else used the wallet. Clearing the site's data removes it.

### Your own token list

The wallet is built with four tokens. A person can add more, hide what they do not want to see, and look at what arrived unasked. The list is kept in this browser, for this wallet. Nothing in these checks needs the passkey or pays a fee, except check 223.

214. **Where it is.** On the first screen, at the end of the line that reads BALANCES, press **Tokens**. The screen has four parts: **Your list**, **Add from a list**, **Add by address** and **Found in this wallet**. Your list shows the four built-in tokens with their balances. XLM has no button. The others have **Hide**
215. **Add from a list.** Press **Fetch the list of StellarExpert**. About 50 tokens appear, ten at a time, with a search field. Several are called USDC, each with a different issuer. The one that is built in reads **On your list**
216. **A second USDC.** Press **Look at it** on a USDC that is not on your list. A review opens with the code, the kind **Classic asset**, the issuer and the contract in full, and a caution: another USDC is on your list already, the two are different tokens, and this one gets no price. The **Add** button works only after the box is ticked. Add it
217. **How it shows.** Go back to the wallet. Both USDC lines now carry the start and the end of their issuer under the code. The added one has the plain grey coin, not the blue one, and no worth line. Open **Send**, go to the amount step: the token choice names the issuer on both as well
218. **A custom contract.** In the list, find an entry that reads **No code given** and press **Look at it**. The review says **Custom contract**, shows what the contract calls itself, and cautions that its own code decides what a balance and a payment mean and that the fee sponsor does not pay to send it. Add it. On the first screen it shows the start and the end of its contract address
219. **Add by address.** Under **Add by address** type a classic asset as CODE:ISSUER, or paste a token's contract address, and press **Look at it**. The same review opens. Its line FOUND reads **Typed by you**
220. **What is refused, and why.** Try each of these in the same field. An account address (G...): "This is an account address". Any other text: "This is not a contract address, and not a code with an issuer". The address of a token that is on your list: "This token is on your list already". Your own wallet's address: "What is at this address does not answer like a token". A classic asset nobody has set up a contract for: "This asset has no contract on the network yet". Text in the form of a secret key: the field is emptied at once and says why. Never use a real secret key for this
221. **Hide and show.** In **Your list** press **Hide** on a token. It gets the mark HIDDEN and the button becomes **Show**. On the first screen its line is gone, the link reads **Tokens (1 hidden)**, and Send no longer offers it. Its balance still shows in the Tokens screen. Press **Show** to bring it back
222. **Remove.** Press **Remove** on a token you added, then **Yes, remove**. It leaves the list. A built-in token has no Remove button. Removing changes nothing on the network: add the token again and its balance is as before
223. **Who pays.** With the fee sponsor, sending an added classic asset is paid for like any other payment. Sending a custom contract's token stops at the review with "The fee sponsor does not pay to send" it, and no device prompt appears. The amount step says so ahead of time. This needs some of the token in the wallet
224. **Found in this wallet.** Have another account send this wallet a token that is not on its list, then open **Tokens**. Under **Found in this wallet** a line names the contract in full and how often it sent something in the past 7 days. No name and no amount is shown. **Look at it** opens the same review, with FOUND reading **Among what arrived in this wallet**. **Ignore** removes the line and a count of ignored contracts stays
225. **It stays.** Reload the page. The added tokens, the hidden ones and the ignored ones are as you left them. In another browser, or for another wallet in this browser, the list starts with the four built-in tokens again

What the list is and is not:

- Adding a token makes this browser show it. It creates nothing on the network and costs nothing
- The wallet checks what is at the address: for a classic asset that the contract is the one the network derives from that code and issuer, for a custom contract only that it answers like a token. It cannot tell who stands behind a token or what it is worth
- A published list is someone's own collection. Being on it says nothing about a token. The list is fetched only when you press the button, and the request carries nothing about the wallet
- An added token never gets a price, a picture from a list, or the coin of a known token. A custom contract also gets no spending limit
- A token that arrives unasked is never shown by itself. Anyone can send any token to any address
- At most 20 tokens can be added

### The network chooser, a picture for the wallet, terms and the display currency

Four additions of 2026-12-23. The network chooser opens and closes with movement and explains both networks. Every wallet has a small picture of its own, which can be changed. The first screen names the Terms and the Privacy Policy before anything is created or signed in to. Worth can be shown in USDC or in EURC.

226. **The chooser opens and closes.** Press TESTNET at the top right of any screen. A card slides open under it and the page below moves down with it. Press the cross in the card's corner: the card slides shut. Press TESTNET twice: the same. Only if the device has a "reduce motion" setting: turn it on, and the card opens and closes at once
227. **Two dots.** In the card, **Testnet** has a green dot and the words "In use". **Mainnet** has a grey dot and the words "Coming later". Neither dot has an outline. Press **Mainnet**: a note says that mainnet is coming later, and Testnet keeps the green dot
228. **What each network is.** Press the small "i" at the end of the Testnet line. A few plain sentences say what the testnet is. Press the "i" of Mainnet: its explanation opens and the other one closes. Press it again: it closes
229. **A picture for the wallet.** On the first screen a small round picture stands in front of the wallet's address: a pattern in two colours. It is level with the middle of the address, whether the address takes one line or two. The wallet bar shows the same picture as a square tile, level with the middle of the name and the address beside it, and of the word WALLET and the address where there is no name. Create a second wallet, or sign in to another one: its picture is different
230. **Another picture.** Open the panel and press **Name and picture**. The picture shows larger, as a square tile. Press **Another picture** a few times: each press shows a different one, and nothing else changes yet. Press **Save the name and picture**. The first screen and the bar show the new picture. Reload the page: it is still there
231. **The first picture, and the name.** Press **Name and picture** again, press **The first picture** and save: the wallet has the picture it started with. In the same part type a name and save: the bar shows the name. Empty the field and save: the bar reads WALLET again
232. **Hidden balances.** Press the eye on the first screen. The address shows as dots. The picture stays
233. **Terms and privacy come first.** Sign out. Under the opening text the first screen says "By continuing you agree to the Terms and the Privacy Policy", with the links **Terms** and **Privacy Policy** under it. Each opens a short page that says this is a test wallet built for a hackathon and that more information follows. **Back** returns to the first screen, and so does the browser's Back button
234. **The same two pages, signed in.** Sign in and open the panel. **Terms** and **Privacy Policy** are lines of its list, after About. Each opens the same page
235. **Currency.** Open the panel and press **Display settings**. Under **Currency**, **USD** is chosen. With test XLM in the wallet the first screen reads "≈ … USD @ …" under the XLM balance, and the large figure under WORTH IN ALL ends in USD. Choose **EUR**: both read EUR, with smaller figures, since a euro costs more than a dollar. Every token with a price keeps its line in both, USDC and EURC included
236. **The currency stays.** Reload the page: EUR is still chosen. Choose **USD** again: the lines read USD as before. A browser that had USDC or EURC chosen in an earlier build shows USD or EUR

What these are and are not:

- The picture is drawn in the browser from the wallet's address. Nothing is fetched for it and nothing is sent. Which variation was chosen is kept in this browser only. Another browser shows the wallet with its first picture
- The picture is a label for its owner. It does not prove an address, since two addresses can have pictures that look alike. An address is compared as a whole
- Only the open wallet has a picture. Contacts and recipients have none on purpose, so that a picture is never taken as a check of where a payment goes
- Both currencies are money, not tokens. The price feed counts in US dollars, so worth in USD is its own figure. Worth in EUR is that figure divided by what one euro costs in dollars, read from Reflector's feed of currency prices on the test network. With no price for the euro, no worth is shown while EUR is chosen
- The markets for currencies close over weekends and holidays. A euro price up to four days old is therefore still used. Token prices are dropped after an hour. Whether the currency feed keeps recording on a weekend has not been seen
- The Terms and the Privacy Policy are short statements of what is true of this build. They are not legal texts
- Green is used for the dot of the network in use and for nothing else
- Not seen: any of this on a phone, and a real "reduce motion" setting. The test browser draws a frame only now and then, so the slide was seen as single steps

### The panel as it was left, all tokens at once, what a token is, and where the passkey is kept

Additions of 2026-12-23, after the currency became USD or EUR.

237. **The panel stays closed.** Make the window wider than about 900 points and dock the panel to the right or the left, so that it stands beside the page. Close it. Press **Tokens** beside BALANCES, then **Back to the wallet**. The panel is still closed. Reload the page: still closed
238. **And it stays open.** Open the panel, press **Contacts** in it, then **Back**. The panel is open. Reload the page: still open
239. **A panel over the page starts closed.** In a narrow window, or with the panel docked to the bottom or the top, open the panel, press **Contacts**, then **Back**. The first screen is in view and the panel is closed, as before. What check 237 kept does not open it here
240. **Hide all, show all.** Open **Tokens**. Above the list press **Hide all**: every token except XLM carries HIDDEN, and only **Show all** is offered. Back on the first screen only XLM is listed and the link reads "Tokens (N hidden)". Press **Show all** in Tokens: every token shows again, and only **Hide all** is offered. With some hidden and some shown, both are there
241. **A token's code is a link.** On the first screen each code in the balance list has a small arrow after it. Press a code: the explorer opens in a new tab, on the page of that token's contract. The amount at the right is not part of the link
242. **What a token is.** Under each code stands one word. **Native** for XLM. **Classic** for USDC, EURC and any classic asset you added. **Contract** for JTEST and any custom contract you added. A token you added, and one that shares its code with another, has the short form of its issuer or contract after the word. In **Tokens** the built-in ones read "Classic asset" or "Custom contract" too
243. **Where the passkey is kept, in words.** Sign out. The card that creates a wallet says that the device decides where the passkey is kept, and names a phone's password manager. In **Security**, on the page that shows a new recovery code, the text says to keep the code apart from a password manager that already keeps the passkey

What these are and are not:

- A panel beside the page is part of the page's layout, so how it was left is kept with the other display settings, in this browser. A panel that lies over the page is a layer, like a screen: it starts closed, and the browser's Back button closes it
- Hiding all is the same as hiding each one. A hidden token is still read, still counted by a spending limit and still shown in a review
- **Classic** means an asset of an issuer that the network itself keeps, reached through the contract the network gives every asset. **Contract** means a token that is a program of its own, written by whoever made it. Both answer the same calls, so balances and payments work the same way. The difference is who holds the rules: the network, or the token's own code. The fee sponsor pays for a classic asset you added and for no custom contract you added
- The explorer link opens the token's contract page for every kind, the network's own token included

Where the passkey and the recovery code are kept:

- The wallet does not choose where a passkey is kept. It asks the device for a passkey that the device can find again by itself, and the device or the browser decides. A phone usually keeps it in its password manager, Google Password Manager on Android and iCloud Keychain on an iPhone, which also brings it to the person's other devices. A computer may keep it on that one device
- A passkey kept by a password manager survives a lost phone. It is as safe as the account behind that password manager: whoever gets into the account and past its screen lock has the passkey
- The recovery code can be kept in a password manager too. **Copy the code** is there for that. The wallet has no button of its own that writes into a password manager, and a browser may offer to save the field where the code is typed back
- Do not keep the code in the password manager that keeps the passkey. The code is for the day the passkey is gone, and losing that one account would then lose both
- A second passkey on a device of another maker (checks 74 to 82) is the other way to not depend on one account
- Not seen: a passkey made on a phone. The checks so far ran with a passkey that stays on one computer and with a simulated one

### Several wallets on one browser

Added 2026-12-23. A person can have more than one wallet here, each with its own address and its own passkey, and go from one to another.

244. **Tests.** `pnpm install`, then `pnpm test` reports 444 tests and `pnpm typecheck` is clean
245. **The list exists by itself.** Open the app with a wallet that was open before this change. On the first screen press the wallet's picture at the left of the address, which has a small arrow beside it. The screen **Wallets** opens and lists that one wallet with its picture, its name, its whole address and the word ACTIVE. The panel has a line **Wallets** that opens the same screen
246. **Add a wallet.** On **Wallets** type a name under "Add a wallet" and press **Create a new wallet**. The device prompt opens at once. While it works the screen says that the open wallet stays open until the new one is ready. After about ten seconds the first screen shows the new wallet: another address, the name you typed in brackets, another picture, balances of zero
247. **Switch.** Press the picture again. Both wallets are listed, in the order they joined, and the new one carries ACTIVE. Press the other one. No device prompt appears. After about two seconds the first screen shows the first wallet with its own balances, activity, token list and name
248. **The right passkey signs.** Send a small payment right after a switch. The review has a line FROM WALLET with the name and the shortened address of the wallet that is open. The device prompt that follows is for that wallet's passkey. With two passkeys of different names on the device, the prompt offers the one that belongs to the open wallet and no other
249. **Pay your other wallet.** Press **Send**. Step 1 has a card "Your other wallets". Press a line in it: the address is filled in, and the whole address is shown to be checked as for any recipient
250. **Close the prompt while adding.** On **Wallets** press **Create a new wallet** and close the device prompt. The message says that nothing was sent, it stands in the "Add a wallet" card, and the wallet that was open is still open
251. **Open a wallet that exists already.** On **Wallets** press **Open a wallet with its passkey** and pick the passkey of a wallet that is not on the list, or of the other one on it. One prompt, and that wallet opens and is on the list
252. **Remove.** On **Wallets** press **Remove** under a wallet that is not the open one, then **Keep**: nothing changes. Press **Remove** and then **Yes, remove from this list**: the line is gone. The open wallet has no Remove. Bring the removed wallet back as in check 251: it returns with the name and picture it had
253. **Signed out.** Press **Sign out** in the panel. The first screen has a card "Your wallets on this browser" right after the card with **Sign in**, with one line for each wallet. Press a line: the device asks for that wallet's passkey and for no other, and that wallet opens. **Sign in** above it still opens the device's own list of passkeys
254. **Reload.** With the second wallet open, reload the page. The second wallet opens again, without a prompt
255. **Hidden.** Press the eye on the first screen, then the picture. The list shows each wallet's picture and name, and dots in place of each address

What this is and is not:

- Each wallet is its own contract on the network with its own passkey, its own funds, its own keys and limits. Nothing ties them together on the network. This browser only remembers which ones were opened here
- The list holds addresses and passkey identifiers, which are both public, and it stays in this browser. Clearing the site's data empties it. Every wallet still opens with its passkey
- Switching asks for no passkey because an open wallet shows only what anyone can read on the network. Every payment and every change asks the device for the passkey of the wallet it is made from. That request names that one passkey
- Signed out, a wallet on the list opens with its passkey, not without. Signing out closes the open wallet and leaves the list, so a person who shares the browser removes the wallets from the list as well
- Removing is the only way to take a wallet off the list, and it is not final: the wallet, its funds and its passkey are untouched, and its name, picture and token list stay in this browser. A separate way to hide a wallet for a while would do the same thing under another word, so there is none
- If the browser lost what it kept of a wallet's passkey, a switch to that wallet does not open a device prompt. It says that the wallet needs its passkey, and the open wallet stays open. **Open a wallet with its passkey** brings it back
- The list holds ten wallets. When one more is opened, the one opened longest ago leaves the list
- A window that a site opened to ask the wallet uses the wallet that was open last. Its review carries the FROM WALLET line too
- Creating a wallet costs the fee sponsor a fee each time. At the fees of the test network in late December 2026 that was far more than usual
- Not there: one sum over all wallets, moving funds between two of your wallets in one step, the same list on another device, several wallets under one passkey, classic accounts
- Not seen: a real passkey and a phone. The run so far used a simulated passkey, which showed that the request names the right passkey, not how a device words its prompt

### A post-quantum key beside the passkey

The wallet panel has a line **Post-quantum**. It adds a second key of a newer kind, ML-DSA-65, which the network has been able to check since Protocol 30. The browser makes the key and keeps it. The wallet gets one more rule, which needs the passkey and that key together, and payments from this browser are then signed under that rule. The passkey keeps its own rule, so nothing here can lock the wallet.

256. **Tests.** `pnpm install`, then `pnpm test` reports 461 tests and `pnpm typecheck` is clean
257. **The line and the screen.** Open the panel. The line **Post-quantum** stands under Security, with its own sign. Press it. The screen "Post-quantum key" says what the key is, says that the passkey keeps working by itself, and shows STATUS "Not set up"
258. **Add.** Press **Add a post-quantum key**. No device prompt opens yet. A review follows. It says that a rule for this passkey and that key together is added, it lists the same ways into the wallet as before, and it carries a note, not a caution, so there is nothing to tick. Press **Confirm with passkey**: the device asks for the passkey once. The next screen says "Changed" and that the wallet's rules are as the review said
259. **In place.** Press Done. STATUS now names the rule's number. Under it is the choice "Payments from this browser are signed by", with **Both keys** chosen
260. **A payment with both.** Send 1 XLM to any address. The review has a line SIGNED BY that names the passkey and the post-quantum key. Under Details, SIGNED UNDER names the same rule number. Confirm: the device asks for the passkey once, and for nothing else. The payment is confirmed
261. **On the explorer.** Open that payment on the explorer. Its approval names that rule and holds two signatures, one of them several thousand bytes long
262. **Passkey alone.** On the Post-quantum screen choose **Passkey alone**, then send again. The review has no SIGNED BY line and the payment goes through as it always did. Choose **Both keys** again
263. **Reload.** Reload the page and send again. The review has the SIGNED BY line again: the key was kept by the browser
264. **A limit comes first.** In Security set a spending limit for XLM, then send XLM. The review has no SIGNED BY line, and SIGNED UNDER names the limit's rule. Remove the limit again
265. **Security shows it.** Open Security. Under "Ways into this wallet" the passkey has a line "Signs together with a post-quantum key", and there is an entry A POST-QUANTUM KEY that reads "Signs together with a passkey, never by itself"
266. **Remove.** On the Post-quantum screen press **Remove the post-quantum key**, check the review and confirm. STATUS then says that this browser holds a key which no rule of the wallet names. A payment is signed by the passkey alone again
267. **Drop.** Press **Drop the key from this browser**. STATUS reads "Not set up"
268. **A browser without it.** Open the wallet in a browser that cannot make such a key. The Post-quantum screen says so. Under it a line REASON gives the browser's own answer, such as `NotSupportedError`, and a line THIS BROWSER gives the name the browser reports. Everything else works as before

What this is and is not:

- It is post-quantum ready, not quantum-safe. The passkey can still do everything by itself, so someone who could forge the passkey's signature would not need the second key. The step that closes that gap is to remove the passkey's own rule, and this build does not offer it
- The payments that carry both signatures are checked for both by the wallet's own contract on the network. A payment under that rule with one of the two missing is refused there
- The key is made by the browser's own cryptography. No library is loaded for it. Its private half cannot be read out, not by the app either, and it never leaves the browser
- So the key lives in one browser. Clearing the site's data removes it, and it cannot be moved to another device. Each browser, and each passkey in it, gets a key and a rule of its own
- The transaction itself is still signed with a classic key by whoever pays the fee, and the network's own accounts are classic too. Those parts are the network's to change
- A token with a spending limit is paid by the passkey alone, under the limit. The rule for both keys covers every call and counts nothing, so a payment under it would pass the limit by
- Changes to the wallet, pasted transactions and requests from sites are signed by the passkey alone
- The fee on the review is the network's preview, made before the second signature exists. The real fee is higher, by about 0.002 XLM at usual fees, and the first payment under a new rule costs more. The fee payer pays it either way
- The contract that checks the signature was published by another wallet project and is on the test network already. It keeps no state and cannot be changed. It is not audited. About lists it
- Not seen: a real passkey and a phone. The run so far used a simulated passkey and one test browser, on the real test network with the fee sponsor's code

### Buttons and icons, flat or raised

Display settings has a choice for how buttons and their icons are drawn. **2D** is the flat look and is what a new browser gets. **3D** is the raised look of before: buttons stand up from the page and the icons on the main ones sit on small coins. Only the drawing differs. Every screen has the same parts in the same places in both.

269. **The choice.** Open the panel and press **Display settings**. Under **Buttons and icons**, **2D** is chosen. Press **3D** and close the panel. Send, Receive and Paste are taller tiles that stand on a darker edge, each with a white coin over its word. The eye and the round arrow are small grey coins. The three lines under "Make this wallet safer" are raised tiles with grey coins
270. **Everywhere.** Still in 3D, press **Send** and go to the amount. The token choices stand up like keys, the chosen one stays down, and the keys of the number pad stand up too. Press and hold a key: it sinks onto its edge. Every button of every screen does the same
271. **It is kept.** Reload the page. The look is still 3D. Choose **2D** again: everything is flat at once, with no reload, and the buttons are an outline again
272. **What does not change.** In both looks the page has the same order, the large figure under WORTH IN ALL is the same, the parts are divided by thin lines, and the coins in front of the balances look the same. Try both in dark and in light

Good to know about the two looks:

- The choice is kept in this browser with the other display settings. Another browser starts in 2D
- In 3D no button carries a coin in colour. The coins on buttons are white or grey, and a coin in colour is always an asset
- The small icon buttons beside a line of text, such as the copy button after the address, stay plain in both looks
- Checks 197 and 200 describe the 2D look

### The DeFi Hub

Each tile under DEFI HUB opens a list of other projects on Stellar of that kind. A line opens the project's app in a new tab. The wallet does not connect to these sites and vouches for none of them. You can add links of your own, which stay in this browser.

273. **A tile opens a list.** On the first screen press **Swap** under DEFI HUB. A screen titled **DeFi Hub** opens. A caution at the top, with a warning sign in front, says that these are other projects' sites, that the wallet has not audited or checked them, that it does not endorse them and is not sponsored by them, and that you use them at your own risk
274. **The kinds are tabs.** Under the caution the nine kinds stand as tabs in two rows, five and four, each row on a line of its own, with a heavier line under **Swap**, the chosen one. All nine are in view at once, and nothing scrolls sideways. Press **Stocks**: the heavier line moves under it and the list says that nothing is listed yet and that it is coming later. Press **Loans** in the second row: the list changes to lending projects. Open the hub from the **Games** tile on the first screen: Games is the chosen tab
275. **A line.** Each line starts with a small blue asterisk, the same for every project. It is the wallet's own mark and no project's logo. Then comes the project's name, and under it the name of the site it opens, such as `app.soroswap.finance`. Some have a few words after the name, such as "Runs on LayerZero". A line under the list says that the order means nothing and that being listed is not a recommendation
276. **A site opens in a new tab.** Press a line. The project's app opens in a new browser tab, with its address in the address bar. The wallet's tab stays as it was. Nothing of the wallet goes with it: not the address, not a connection
277. **What the wallet cannot do there.** Under each list a line says that this test wallet cannot connect to these sites, that they take other wallets, and that most of them run on the main network with real money
278. **Add your own.** Under **Add a link under Swap** type a name, such as `My pool`, and a link, such as `app.example.com/pools`. Press **Save the link**. Your line appears at the top of the list under the words ADDED BY YOU, before the wallet's own list, which now stands under LISTED BY THE WALLET. The site's name under your line reads `app.example.com`. A link typed without `https://` gets it
279. **Links that are refused.** Try `http://example.com`: only https links can be saved. Try `https://known-site.com@other-site.com/`: refused, with the reason that such links pass one site off as another. Try `javascript:alert(1)`: refused as not a link to a site
280. **Remove and keep.** Press **Remove** under your line, then **Yes, remove**. The line is gone and a line in its place says that it was removed. Add it again and reload the page: it is still there under the kind you added it to, and not under the others
281. **Back.** Press **Back to the wallet**, or the browser's Back button. The first screen is there again

### Tiny amounts off the lists, and screens that fade in

282. **Tests.** `pnpm install`, then `pnpm test` reports 475 tests and `pnpm typecheck` is clean
283. **Tiny and empty balances.** On the first screen, under the balances, a link reads **Hide tiny and empty** with a count. Press it. Every token with nothing or next to nothing in it leaves the list, and the link now reads **Show tiny and empty**. XLM keeps its line, also when it is empty. The large figure above does not change
284. **Kept.** Reload the page. The list is still the short one. Press **Show tiny and empty**: every line is back
285. **No link without a reason.** In a wallet where every token holds a real amount, the link is not there
286. **Tiny activity.** When the activity list has a line with a tiny amount, a link **Hide tiny amounts** with a count stands under the list. Press it: those lines leave, and "Show all" counts only what is left. Reload: still hidden. Press **Show tiny amounts**: they are back
287. **A screen arrives.** Open any screen, such as Tokens, and come back. The content fades in quickly each time, while the logo line on top and the Back bar at the bottom stand still. With "reduce motion" switched on in the device's settings, nothing moves

What counts as tiny:

- An amount worth less than 0.01 in the currency chosen under Display settings, or nothing at all
- For a token without a price: less than 0.01 of the token
- Hiding only shortens a list. The worth in all still counts every token, and nothing in the wallet decides anything by it
- Both switches are kept in this browser with the other display settings, and both start off

### A swap on the demo site

The demo site has a second example: a trade of XLM for JTEST through this project's test pool. The pool runs on the test network. Its address is in `contracts/test-pool/README.md`.

288. **Tests.** `pnpm install`, then `pnpm test` reports 478 tests and `pnpm typecheck` is clean
289. **The bar.** Open the demo site. A bar stays at the lower edge of the page with **Permissions** and **Swap**, also while the page scrolls. Press **Swap**: the heading reads "A site that swaps" and the address ends in `#swap`. Reload: still the swap. The browser's Back button returns to Permissions
290. **Connected once.** Connect on either example. The other one shows the same wallet. On Swap, a line under each amount says what the wallet holds of XLM and of JTEST, the same figures as on the wallet's first screen
291. **The pool.** Below the swap button a line names the pool's contract address, the same one as in `contracts/test-pool/README.md`. It says that the pool is a test contract, that it is not audited and that what it holds has no value
292. **A price.** Type `10`. Under "You receive, about" stands a figure, and below it the rate, the price impact, the pool's fee, the least you would get and what the pool holds. Type more XLM than the wallet holds: the button reads "Not enough XLM". Type `0.0000001`: too small to trade
293. **First answer.** The button reads **1. Allow the pool to take 10 XLM**. Press it. The wallet's window shows a permission to spend: who may take it is the pool's address, up to 10 XLM, until about an hour from now, with a caution. Tick the box and confirm with the passkey. With the sponsor in use the fee line says it is free for you
294. **Second answer.** Back on the site the button reads **2. Swap 10 XLM**. Press it. The wallet shows "A call the wallet cannot explain" with two cautions: that it cannot explain this call, and that 10 XLM leave the wallet in the network's preview. There is no stop about the sponsor, and with the sponsor in use the fee line says it is free for you. Tick the box and confirm. On the site the XLM figure is 10 lower and the JTEST figure is higher by about the amount that was shown, never by less than the least shown. "What happened" has a line with a link to the transaction for each answer
295. **The price moves.** Ask for the same amount again. The rate is a little worse than before, because the pool now holds more XLM and less JTEST
296. **The other way.** Press the button with the two arrows between the amounts. Now JTEST is given and XLM received. The first answer is a permission on JTEST
297. **No.** Press **Refuse** in the wallet on either answer. Under the site's button a line says that the wallet said no. Nothing changed, and the button offers the same step again

Good to know about the swap:

- The pool is a test contract of this project. It has no owner and nothing can be withdrawn from it. What it holds was sent to it, and anyone can send it more
- The pool takes the amount with the permission from the first answer. That is why the swap needs two answers, and why the wallet's approval of the swap covers that one call and nothing under it
- The fee sponsor pays for a swap on this one pool only. A `swap` on any other contract is refused
- The first swap of the first run cost the sponsor about 3.8 XLM, and the next one about 0.01 XLM. The first one gave the wallet a token it had never held, and the network charges for a new balance entry. Whether that explains all of it was not measured. A sponsor with the default cap of 0.5 XLM refuses such a swap as too expensive. Raise `MAX_FEE_STROOPS`, or get some JTEST from Test funds before the first swap
- A larger trade gets a worse price. How much worse depends on what the pool holds, which the swap view shows
- A hosted copy of the demo site can be given its wallet once, with the host setting `WALLET_URL`. It then opens that wallet without `?wallet=` in the link. See `demo/dapp/README.md`, "Put it on a host"
- Seen in a test browser, with a simulated passkey and the fee sponsor running in the page, against the real pool: both answers in both directions. 10 XLM paid 94.9659475 JTEST, exactly the figure shown before, and 50 JTEST then paid 5.355049 XLM. Each swap carried one approval with nothing under it. Not seen: a real passkey, a real second window, a phone

### Network settings, the hub as cards, and fields with one line

Three changes. The wallet can read the network through addresses of your own. The DeFi Hub can show its links as a list or as cards. And every field for typing is now one line under the text, with no box around it.

298. **Where it is.** Open the wallet panel and press **Network**. The screen opens with a caution first: addresses you set are your own responsibility, and the wallet cannot check who runs a service. Under it, "In use now" names the test network, the network passphrase and the two sites the wallet reads from, each marked "built in". Only the site's name is shown, never the whole address. The same screen opens from the card under TESTNET at the top right (**Network settings**) and from **About**
299. **The defaults show in grey.** The three fields are empty. In grey they show what is built in: `https://soroban-testnet.stellar.org`, `https://horizon-testnet.stellar.org` and `Test SDF Network ; September 2015`. **Check and save** cannot be pressed while all three are empty
300. **Not an address.** Type `soroban-testnet.stellar.org` as the RPC address and press **Check and save**. A red line under the field asks for the address in full, starting with `https://`. Nothing is asked of the network and nothing is kept
301. **No answer.** Type `https://rpc.invalid` and press **Check and save**. The button shows that it is busy, and a line under it says that each address is being asked which network it serves. Then a red line says that the address did not answer and that nothing was changed
302. **Another network.** Empty the RPC field. Type `https://horizon.stellar.org` as the Horizon address and press **Check and save**. A red line says that this address serves another network and names it. Nothing was changed
303. **The main network.** Empty the Horizon field. Type `Public Global Stellar Network ; September 2015` as the passphrase. A caution appears at once, saying that the wallet's contracts, tokens and fee sponsor are on the test network. Press **Check and save**: a red line says that this is the main network and that mainnet is coming later
304. **Your own address is kept.** Empty the passphrase. Type `https://soroban-testnet.stellar.org:443` as the RPC address and press **Check and save**. This is the same service under another spelling, which is enough to see the setting at work. After a few seconds a line says "Checked and kept", and a card appears: **Load the page again to use them**, with the button **Reload now**. Until then the wallet still uses the earlier address
305. **It is used.** Press **Reload now**. The marker at the top right now reads **TESTNET · CUSTOM**. The wallet opens as before, with its balances. Open **Network**: the RPC line reads "set by you". Open **About**: the line "Read through" says the same
306. **Back to the defaults.** In **Network**, press **Back to the built-in settings**. A line says that your own settings were removed. Press **Reload now**: the marker reads **TESTNET** again
307. **List or cards.** Open **Swap** from the tiles under DEFI HUB. At the end of the heading line stand two small buttons, a list sign and a grid sign, and the list sign is the chosen one. Press the grid sign: the links become cards, two beside each other, each with the asterisk, the project's name and the name of its site. Press a card: the site opens in a new tab, as a line did
308. **One choice for the whole hub.** Press the **Bridge** tab: it shows cards too, and so does every other kind. Reload the page and open the hub again from any tile: still cards. Press the list sign: every kind is a list again. A link of your own shows as a card too, with **Remove** under it
309. **One line under a field.** Open **Contacts**. The fields have no box, only a thin line under them. Press into one: its line turns blue and heavier, and the text does not move. Press into the other: the line of the first goes back to grey
310. **A field that grows.** Open **Send**. The address field is two lines high. Paste a long text into it, such as an address several times over: the field grows with the text, and from about ten lines on it keeps its height and scrolls inside. Delete the text: the field is two lines high again. The amount field of the next step has the same single line

Good to know about the network settings:

- They are kept in this browser and nowhere else, one set for all wallets on it. They are read once, when the page loads. That is why a change needs a reload
- Before a setting is kept, each changed address is asked which network it serves. An address that does not answer, or that serves another network than the passphrase names, is not kept, and there is no way to keep it anyway
- The check says which network an address serves. It does not say who runs it or whether its answers are true. That part is yours
- A service you set sees the wallet's address and everything the wallet reads or sends through it. It cannot sign for the wallet, since signing needs the passkey
- An address may carry an access key. The wallet shows only the site's name of a kept address on its screens. The whole address is in the field of the settings screen and in this browser's storage
- Addresses must start with `https://`. An address on your own computer over plain `http://` is refused for now
- The passphrase of the main network is refused. Another network of your own can be named, if both addresses serve it. The wallet's contracts, test tokens, test funds and fee sponsor exist on the test network only, so most of the wallet will not work there
- A hosted fee sponsor keeps its own connection to the test network. These settings do not change it
- The screen is not offered in a window that a site opened to ask the wallet something
- Seen in a test browser with a simulated passkey: all of the above. With a marked address kept, every request of the wallet to the network carried the mark, also when the wallet was opened again with its passkey. Not seen: a service of another operator, a network other than the test network, a real passkey, a phone

### The same screen after a reload

Loading the page again used to end on the first screen, whatever was open. Now a screen that only shows things comes back.

311. **The hub comes back.** Open **Loans** from the tiles under DEFI HUB and reload the page. After the short "Opening" screen the DeFi Hub is there again, with **Loans** as the chosen tab. Press the browser's Back button: the first screen shows, as it would have without the reload
312. **Other screens too.** Do the same on **Tokens**, **Contacts**, **Security**, **Test funds**, **Receive**, **About** and **Network**. Each one is back after the reload. After **Reload now** in the network settings the Network screen is the one that shows
313. **A payment is not brought back.** Open **Send**, type an address and reload. The first screen shows, and the next Send starts empty. The same holds for **Paste**
314. **Two layers.** Open the hub, press TESTNET at the top right, then **Network settings**, and reload. Network shows. Press Back: the hub is under it. Press Back again: the first screen
315. **For this tab and this wallet.** Open **Tokens** and open the wallet's address in a second tab: that tab starts on the first screen. Back in the first tab, sign out and sign in again: the first screen shows, not Tokens

Good to know about the reload:

- What was open is kept in the tab's own storage. It is gone when the tab closes, and another tab does not see it
- A wallet's screen is kept with that wallet's address and comes back for that wallet only
- About, Terms, Privacy Policy and Network also come back when no wallet is open
- A screen comes back at its start. What was typed into it, or a step inside it, is not kept
- Send, Paste and the recovery of a wallet never come back. Nothing is kept in a window that a site opened to ask the wallet something
- Seen in a test browser with a simulated passkey: the hub at its kind, Tokens, Network over the hub with Back twice, About without a wallet, Send not brought back, and a screen kept for another wallet not shown. The other screens use the same code and were not each tried. Not seen: a second tab, a phone, and a browser that restores a closed tab

### A first screen that stands still

The first screen used to start empty on every visit and then jump as the figures arrived. Now it holds its place.

316. **Coming back moves nothing.** Open the hub from a tile under DEFI HUB and press **Back to the wallet**. The first screen is there at once with the total, the balances, the activity and the safety steps it had before. Nothing shifts down after a moment. The whole screen still arrives with its short fade, as every screen does
317. **A fresh load keeps its place.** Reload the page on the first screen. For about a second a grey bar stands where the total will be, each token has its line with a small grey bar in place of the amount, and the activity list shows what it had on the last visit. When the figures arrive they take those places. The buttons **Send**, **Receive** and **Paste** and the tiles under DEFI HUB do not move
318. **The activity's note.** While the activity list reads what is new, the words "Reading" and a percentage stand in its title line, beside "7 days". No line appears and disappears under the list
319. **After a payment.** Send a small amount and go back to the first screen from the result. The balance is the new one

### The way to the demo site

Shown only when the build has `EXPO_PUBLIC_DEMO_SITE_URL` (see `services/api/README.md`).

320. **Try it on a site.** On the first screen, under the DeFi Hub and the test funds, a part named **Try it on a site** has the button **Open the demo site**. Press it: the demo site opens in a new tab and names this wallet's address after "The wallet this page opens". Press **Connect a wallet** there: the wallet opens in a window of its own with the same wallet open. Press **Share the address**: the demo site shows the address
321. **Without the setting.** In a build without the variable the first screen has no such part, and nothing else on it changes

Good to know about the way to the demo site:

- Seen in a test browser at phone size with a simulated passkey, in both themes, with a real second window up to the shared address. Not seen: the hosted build, a phone

Good to know about the still first screen:

- On coming back, the first screen shows what it last read on this page and reads again behind it. A figure that changed in between is replaced after about a second, in the same place
- Only the first screen does this. Send, Security, Tokens and Test funds always wait for their own read, since they decide by what they read
- What was last read is kept in the page's memory only. A reload or a closed tab forgets it
- On a fresh load three things can still change height once: the line that hides tiny balances when no balance is tiny, the balance list when tiny balances are hidden, and the card "Make this wallet safer" at the end, which is there only for a wallet that holds something
- Seen in a test browser at phone size, by reading the positions every 30 ms: before, the buttons moved by 55 points and the hub tiles and the activity by 291. After, by none, on coming back and on a fresh load. Not seen: a phone, a slow network

Good to know about the hub:

- The list is names and links, in no particular order. Each address was opened once on 2026-12-23 to see that an app answers there. Nothing else about the projects was checked
- A site opens in a new tab and never inside the wallet's page. Inside the wallet there would be no address bar, so nobody could see which site it is. Most of these sites also refuse to be shown inside another page
- The new tab cannot reach back into the wallet's tab, and the site is not told which page the visit came from
- Your own links are kept in this browser, at most 40, and are shared by the wallets on it. Nobody checks them. The name of a link is letters, digits and spaces, so a name cannot look like an address
- A link you add must be https and must have a plain site name. Names with letters from other alphabets are refused, because look-alike letters are a common trick. Bare number addresses are refused too
- No project's logo or picture is shown, only names

Good to know:

- The balance list is made for more tokens than fit. Past three it keeps the height of three lines and scrolls inside, with a scrollbar that is always there. It puts 20 tokens on the page and offers **Load more** at its end
- Not seen for the token list: a payment of an added token, since the test wallet held none. The sponsor's rule was tried with unsigned requests on the test network: a classic asset passed the token rule, a custom contract was refused
- An added token whose balance cannot be read keeps its line, which then reads "could not be read". The other balances still show
- Contacts are kept on this browser and nowhere else. They are not stored on the network, not sent to the fee sponsor and not told to a site that asks the wallet. There is one list for the browser, whichever wallet is open
- A contact's name is a label and proves nothing. The checks of a payment do not look at the list: the review still shows the full address, and a first payment to an address is still pointed out
- The wallet cannot know whether a saved address is right. A payment to a wrong address cannot be taken back
- The name on a passkey is set when the passkey is made and cannot be changed by the app afterwards. Renaming the wallet in the panel changes the name in the app only
- With the balances hidden, the Receive screen and the activity list still show addresses. Hiding is for a glance over the shoulder, not for more
- The nine tiles under DEFI HUB open lists of other projects' sites. The wallet itself still does none of these things
- Not seen: any of this on a phone, and the passkey's name in a real device prompt. The test browser used a simulated passkey, which was handed the name "JAYX Trip2027abcd (test)"

## If the dev server page stays blank or will not load

Test the exported build instead. It is also closer to what gets deployed.

```sh
pnpm build:web
pnpm serve:web
```

Then open port **8082** from the Ports tab.

## Known things to try

- **`sudo corepack enable` reports an error**: run every command through Corepack instead, for example `corepack pnpm install`. That needs no command links
- **The install stops on a version that is "too new"**: the workspace skips versions published in the last two days. Copy the message. It names the package
- **"Unable to resolve" a file ending in `.ts` inside `packages/core`**: the engine imports its own files with the full file name so that its tests run without a build step. If the bundler rejects that, create `metro.config.js` next to this file:

  ```js
  const { getDefaultConfig } = require('expo/metro-config');

  const config = getDefaultConfig(__dirname);
  config.resolver.resolveRequest = (context, moduleName, platform) =>
    context.resolveRequest(
      context,
      /^\.{1,2}\/.*\.ts$/.test(moduleName) ? moduleName.slice(0, -3) : moduleName,
      platform,
    );

  module.exports = config;
  ```

- **"Unable to resolve module @creit-tech/stellar-wallets-kit"**: an optional part of the smart-account kit that the app does not use. See the snippet in `spikes/expo-web/README.md`
- **Type check**: runs on GitHub for every push. To run it by hand use `pnpm typecheck`, after `pnpm install`. It should print nothing but the two command lines. The exported build in `dist/` is left out of the check on purpose: the checker runs out of stack on a bundled file
- **Anything else**: copy the first error from the terminal or the browser page

## Safety notes

- Settings live in `pnpm-workspace.yaml`: exact versions, a release-age delay, and no dependency may run install scripts
- The package manager version is fixed with a checksum in the root `package.json`
- Delete the cloud environment when the test is done
