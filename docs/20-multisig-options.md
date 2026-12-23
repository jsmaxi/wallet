# 20 — Several signers for one wallet (multisig): options and a recommendation

Research of 2026-12-23. No app code is built. The proof of section "Proof on the test network" ran the same day. The question: should this wallet get multisig, with its own means or through an existing tool such as [Stratum](https://github.com/tupui/stellar-stratum) ([site](https://stellar-stratum.xyz/))?

## Short answer

- **Stratum cannot manage this wallet today.** It handles classic accounts (`G…`). This wallet is a contract account (`C…`). Its support for contract accounts is planned, on another account stack than ours
- **The wallet's own contract can already require several signers.** The policy that does it is deployed on the test network. What is missing is the part around it: passing a half-signed approval from one device or person to the next
- **Recommendation: build it on our own contract, in stages, after the hackathon.** Follow Stratum's work and meet it where the two can join (a shared way to pass half-signed approvals, and this wallet as a member of a shared account)

## Two kinds of multisig on Stellar

| | Classic account (`G…`) | Contract account (`C…`), ours |
|---|---|---|
| Where the rule lives | In the protocol: signers with weights, three thresholds | In the account's contract: rules, signers, policies |
| What a co-signer signs | The transaction hash | The approval of one call (an authorization entry) |
| Who can co-sign | Any wallet, since the protocol counts the signatures | Only software that knows this account's signature format |
| Existing tools | Stellar Lab, Refractor, LOBSTR Vault, Stratum | None that reads our format |

## Stratum, as read on 2026-12-23

Sources: its [README](https://github.com/tupui/stellar-stratum/blob/main/README.md), [docs/ARCHITECTURE.md](https://github.com/tupui/stellar-stratum/blob/main/docs/ARCHITECTURE.md) and [USER_FLOWS.md](https://github.com/tupui/stellar-stratum/blob/main/USER_FLOWS.md).

- A web app with no server of its own. MIT licence. Active: last change the day before this was read. Small: 4 stars, 4 forks
- **Today: classic accounts only.** Its own words: it "builds classic transactions for G accounts". Signers, weights and thresholds with a check that refuses a change that would lock the account, a review that explains every operation, payments, contract calls, swaps and vaults
- **How signatures travel:** a link through Refractor (a store for partly signed transactions), or QR codes for a device that is offline. A transaction can also come in as XDR or as a SEP-7 request
- **Who can connect:** wallets from Stellar Wallets Kit, hardware wallets, or any address to watch without signing
- **Contract accounts: planned, not there.** The plan does not use the stock account this wallet uses. It uses [Perch](https://github.com/stellar-registry/perch), a policy layer with its own account, its own factory and a patched copy of OpenZeppelin's account library. Its notes list as risks that Perch is not audited yet and that the patch may have to be kept as a fork
- **Where this wallet appears in that plan:** a smart account of another maker can be a *member* of a shared Perch account, as a delegated signer. It cannot be the shared account itself. Whether the stock account this wallet uses can sign in the form that plan needs is **(unverified)**
- **Open on their side too:** "How a half-signed entry moves between wallets is the subject of the SEP discussion". Their notes also say that Refractor does not accept authorization entries yet, so those travel by link or QR code. A SEP draft for multisig on contract accounts is on their list of things to write

## What this wallet's contract has already

Read from the source of the account library at v0.8.0 ([`smart_account/storage.rs`](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/accounts/src/smart_account/storage.rs), [`policies/simple_threshold.rs`](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/accounts/src/policies/simple_threshold.rs)).

- **A rule with several signers and no policy needs all of them.** Its comment: "For rules without policies, all signers must be authenticated. For rules with policies, validation is deferred to `enforce()`"
- **A rule with the threshold policy needs N of its signers.** The policy counts the signers that signed and compares with a stored number
- **Both threshold policies exist on the test network**, deployed by the makers of the passkey library next to the spending-limit policy this wallet uses. Their interfaces were read from the network on 2026-12-23: the simple one (`install`, `enforce`, `get_threshold`, `set_threshold`) and the weighted one (the same plus weights per signer)
- **One approval can carry several signatures.** The signature this wallet sends is a map from signer to signature. The recovery code (`docs/14`, slice 13) already signs through it with a key that is not the passkey
- **Signers can be passkeys, plain keys or other accounts.** A passkey on a second device, a recovery code, a hardware-wallet key or another person's wallet all fit
- **Sharp edges, stated in the source:** the stored number is not changed when signers are added or removed. Remove a signer from a strict 3-of-3 and the rule can never be met again. The library does not prevent locking the account for good. The weighted policy refuses changes made in the wrong order

## What is missing

1. **Passing a half-signed approval along.** The passkey library can gather several signatures only inside one browser session, and it sends the transaction itself. Signers on other devices need the approval to travel: as a link, as a QR code or through a store. This is the real work, and it is the part with no standard yet
2. **Time.** An approval names the last ledger it is valid for. This wallet uses about five minutes. Co-signers need hours or days, and a signed approval stays usable for that long by anyone who holds it. The network sets almost no bound (see the proof), so the window is ours to choose with care and to show on the review
3. ~~**Opening the wallet.**~~ Settled by the proof: the passkey library opens a wallet for a passkey that sits only on a rule with several signers
4. **The lock-out guard.** The guard of `docs/14` (design D) counts ways into the wallet. It has to learn thresholds: "2 of 3, and you hold 1" is not a way in
5. **Review.** "Needs 2 of 3. 1 has signed. Valid until …" plus who the other signers are
6. **Who pays.** The fee sponsor pays a fixed list of calls. Installing a threshold, changing it and a rule with that policy are not on the list
7. **QR size.** The wallet's own QR code part holds an address, not a signed approval. A larger code or a sequence of codes would be new

## Options

| | What | For | Against |
|---|---|---|---|
| A | Use Stratum as it is | Nothing to build | Not possible: it does not handle this wallet's account kind |
| B | Our own, on the wallet's contract | Works with the account as deployed, no new contract, the policy is on the network, reuses the code signing and the guard | We carry the passing-along part alone until a standard exists |
| C | Join Stratum's planned shared accounts as a member | A shared format with other wallets, their review and tooling | Not released, another account stack, unaudited parts, their timeline |
| D | Classic multisig for a `G…` account in this wallet | Every tool co-signs | This wallet has no classic account yet. It would be a second product |

## Recommendation

1. **Not before the deadline.** Submission (`docs/16`) is not started and has six days. Multisig is no must-have of the hackathon
2. **Then option B, in three stages, each one useful by itself:**
   - **Stage 1, two of your own keys.** One person, two devices. A payment above the spending limit needs the passkey and a second key (another passkey or the recovery code). This is the family of "Lock the limit" (`docs/14`, slice 14b), which was planned and not built. It needs no passing-along between people, only between two devices of one person
   - **Stage 2, approve on another device.** The half-signed approval travels as a link that opens this wallet on the other device. The link carries its data after the `#`, so no server sees it. The review shows who signed and until when
   - **Stage 3, a wallet shared with other people.** N of M, with a screen for members and the threshold, and the guard extended
3. **Start with a proof in the test browser, on a throwaway wallet, no app code.** Done the same day, see "Proof on the test network". Left for the next step: the fee sponsor's list (point 6 of "What is missing"), real passkeys on two devices, and a wait of hours
4. **Follow option C without building for it.** When the SEP draft on half-signed entries appears, read it and shape stage 2 after it. Being a member of someone else's shared account is then mostly "a site asks the wallet to sign" (`docs/17`, `docs/18`)
5. **Not option D**

## Proof on the test network

Run on 2026-12-23 in a test browser, on a throwaway wallet made for it, with simulated passkeys and a throwaway fee payer. No app code was changed. The wallet got two extra rules for every call, each with the threshold policy at 2: one with the passkey and a plain key, one with two passkeys. Its first rule, the passkey alone, stayed.

| What was tried | Result |
|---|---|
| Add a rule with two signers and the threshold policy at 2 | Accepted. The preview reserved about 0.04 XLM |
| Pay under that rule with the passkey alone | Refused before sending. The policy's own error, 3202, threshold not met |
| Pay with the plain key alone | Refused, 3202 |
| Pay with both signatures in one approval | Accepted and confirmed. 1 XLM left the wallet |
| The same with two passkeys | One alone refused with 3202, both accepted and confirmed |
| Use an approval a second time | Refused by the network: its nonce is used |
| Change the wallet's rules under the two-signer rule | One signature refused with 3202, two accepted in the preview. Not sent |
| Open the wallet with a passkey that sits only on the two-signer rule | Opens, in about a second |
| Pass a half-signed approval along as text | The first passkey signs, the approval travels as text, the second passkey completes it with one call of the library, and the payment confirms |
| Remove a signer from the 2-of-2 rule | **Accepted by the contract.** The stored number stays 2, the rule has one signer left and refuses everything with 3202 |
| Repair that rule by setting the number to 1 | Worked, signed under the wallet's first rule. Without another way in there would be nothing left to sign the repair with |

Numbers:

- **How long an approval may be valid:** accepted up to 3,110,399 ledgers ahead, about 180 days. One ledger more is refused. The reserved fee for the same payment: about 0.0022 XLM for five minutes or one hour, 0.0027 for seven days, 0.0044 for thirty days, 0.0157 at the bound
- **Size:** one approval is 828 bytes with one passkey signature, 1,008 with a passkey and a plain key, 1,356 with two passkeys. As text with the call it belongs to: about 1,340 characters half-signed and 2,050 complete. That fits a link. For a QR code it needs a large code or a sequence
- **Sending later:** an approval is tied to the call, not to the paying transaction. Each one above was sent in a new transaction, after a new preview, and was accepted. The longest wait between the last signature and sending was about a minute (13 ledgers)

What the library does by itself:

- A second passkey that signs the same approval is added to the signatures already there. Nothing has to be merged by hand
- It signs an approval given as text and answers with text (`signAuthEntry` with the rule's number and the last valid ledger), which is the piece that "approve on another device" needs
- A plain key is not merged by it in this form. The proof placed that signature by hand, in the order the contract expects, with the code the recovery code already uses

What this changes in the plan:

- Stage 1 and stage 2 rest on things that work today on the account as deployed. No new contract and no change to the library
- **A wallet that needs two signatures must never lose its last single way to repair itself by accident.** The guard has to refuse removing a signer from a rule whose stored number would then exceed its signers, and has to change the number in the same step or first
- The window of validity is a product decision, not a limit of the network

Not shown:

- Real passkeys and two real devices. Both passkeys here were simulated and in one browser
- A wait longer than about a minute between signing and sending
- A wallet with no single-signer rule at all
- The fee sponsor: every call here was paid by a throwaway account directly
- The weighted policy

## Not looked at

- Refractor itself: only Stratum's notes about it were read
- Perch's contracts and its patch of the account library
- The weighted policy beyond its interface
- Mainnet
