# Future ideas and improvements

Written 2026-12-24.

**These are possibilities, not the roadmap.** Nothing here is started, promised, chosen or ordered by date. Some of it may never be built. An idea becomes work only when it gets a plan of its own and a go-ahead, as every step so far did. What the project has actually decided to do is in `07-roadmap.md`, and the open questions are in `08-open-topics.md`.

- The first part is worked out furthest, because it is the idea that changes most what the wallet is
- Anything not checked against the network or a source is marked **(unverified)**

## 1. A wallet that can be programmed

The thought: a person lets their own software agent, for example an AI assistant, shape the wallet for them. Rules, a key of its own, the layout. The wallet stays safe to use because the agent can only **propose** or act **inside a fence**, never rewrite the parts everybody relies on.

### What stays fixed, for everyone

- **The review.** Built from the network's own preview of the transaction. No custom part can change what it says
- **The device prompt.** Nothing custom can draw over it, start it or skip it
- **The lock-out guard.** Every change to the wallet's keys and rules passes through it
- **The account's own code.** The wallet creates and trusts accounts with one known code hash, and the fee sponsor refuses any other. Per-person account code would break the sponsor, any audit and every site's trust. Custom behaviour goes into rules and policies, never into the account

### 1a. An agent with a key of its own (the idea to start with)

**The agent gets its own key under a narrow rule: one contract, a spending limit, an end date. It can never do more than that rule allows, whatever it is told.**

- Why it is the right first step: the fence is on the network, enforced by the wallet's contract. It does not depend on the agent behaving, on the app being open, or on a server. An agent that was tricked by text it read is still inside the fence
- What it is built from, all of which the wallet already uses:
  - a rule of the account that covers **one contract** only (the kind of rule a spending limit sits on today)
  - the **spending limit policy** on that rule. Under such a rule any function other than `transfer` is refused by the policy, so the key cannot give permissions or call anything else. Seen on the test network in the step 3 spike (`14-edge-plan.md`)
  - the rule's **end date**. The field exists on every rule. The wallet has never set it **(unverified: a rule that ends by itself has not been tried)**
  - a **plain key** for the agent, checked by the same contract that checks a recovery code today
- What the person sees:
  - "Add an agent" in Security: a name, the token, the amount per day, the end date. The review says in plain words what the key will be able to do, and the guard checks the change like any other
  - the agent's key is made in the browser, shown once and handed to the agent by the person. The wallet does not keep it
  - a list of agents with what each may do, what is left of its limit and when it ends. **Remove** takes the rule off the account, which stops the key at once
  - the activity list says which payments an agent made. The rule a payment was signed under can be read from the transaction
- Decisions it needs:
  - who pays the fees of the agent's payments. The fee sponsor is set up for the wallet's own page today, so an agent would bring a paying account of its own, or the sponsor gets a second, narrower door
  - whether an agent may pay anyone or only addresses on a list. A list needs a policy that does not exist yet (see 1c)
  - how the key reaches the agent without passing through a clipboard that other software reads
  - a cap on the number of agents and on the longest end date
- To prove first, on a throwaway wallet in the test page:
  - a one-contract rule with a plain key, the limit policy and an end date, signed and used by code outside the wallet
  - the same key refused for another token, for `approve`, above the limit, and after the end date
  - the lock-out guard and the ways-in list treating such a rule correctly: it is not a way into the wallet
- The same building block gives a **temporary key for one site**: a site asks once, and for an hour small payments to that one contract need no prompt. Same rule, held by the browser tab instead of an agent

### 1b. The layout as data

- Order of the sections, shortcuts, hub links, the display settings and small automations ("show me this token first") as one settings file the person's agent can write
- Data only, never code. The wallet reads it, checks it against a fixed list of what may be set, and ignores the rest
- Export and import of that file, so a set-up moves between browsers

### 1c. Policies from a tested set

- A policy is a contract that decides whether a signed call may pass. The wallet uses one today: the spending limit
- More policies the person switches on with parameters, each written once, tested and reviewed: only these recipients, only between these hours, at most N payments a day, two keys above an amount
- An agent proposes "add this policy with these values". The wallet explains it and the person signs
- Free-form policies written per person are an expert mode at most. An unaudited policy is unaudited code deciding who may spend

### 1d. Custom screens as code, only in a sandbox

- A custom screen runs where it cannot read keys, cannot reach the review and cannot open the device prompt. It can show things and ask the wallet for a transaction, which then goes through the normal review like a site's request
- This is the same door a site uses today (`17-demo-dapp-plan.md`), opened from inside the wallet

### What can go wrong, and what answers it

| Risk | Answer |
|---|---|
| The agent is tricked by text it read | The fence is on the network (1a). A proposal is only a proposal until the person signs the review |
| A shared set-up or screen is malicious | Data only (1b), sandbox (1d), and the review is never part of the custom side |
| A policy has a fault | A tested set with parameters (1c), not free-form code |
| A change locks the person out | The guard, as today |
| The custom side makes the review lie | It cannot reach it. This is the one rule that must never bend |

### Kits and stores

- A wallet kit talks to a wallet through a fixed set of messages. How the inside is arranged does not matter to it, as long as the account's code stays the standard one. What holds integration back today is the open standard for contract wallets (`18-dapp-support-discussion.md`), not this
- App stores accept settings and rules as data. Downloading and running code that changes what an app does is restricted by both large stores, with narrow room for web content **(unverified: from memory, read the current guidelines before relying on it)**. As a web app no store rule applies

## 2. Three more that grow out of the same rules

Each of these uses what part 1 uses: a key that is not the person's own, held to a rule by the wallet's contract. Each also needs one policy that does not exist yet, so each starts with part 1c.

### 2a. A wallet that can be inherited

- The person names an heir: a key that can do nothing today. A policy holds a date. Each time the person uses the wallet, or presses "I am still here", the date moves forward, for example by a year
- If the date passes, the heir's key starts to work. Until then it is refused by the contract, whatever the heir or anyone else does with it
- No lawyer, no company and no shared secret is involved, and the person can remove the heir at any time
- What it needs: a policy that compares the network's time with a date only the owner can move. Rules can end by themselves today, but none can **begin** later **(unverified: no such policy has been looked for among the published ones)**
- What to decide: whether the heir gets everything or an amount per day, and how the heir learns that the key exists without being able to use it early

### 2b. Subscriptions without a card on file

- A service gets a key under a rule: this token, at most this much per month, only to the service's own address, until this date. It collects what it is owed by itself, and can never collect more
- The person sees every subscription in one list, with the amount and the end date, and ends one with a single press. Nothing has to be cancelled on the service's side
- A permission with an end date does a simpler form of this today (`approve` on a token), but it is one total and not an amount per month
- What it needs: the spending limit that exists, plus a policy that fixes the recipient. Without the second, the key could pay anyone up to the limit

### 2c. A waiting time for large payments, and one press that stops everything

- A payment above an amount the person chose is announced first and goes out a day later. During that day the person can call it off from any of their devices. Most theft and most scams depend on speed, and a day is enough to notice
- Beside it a **freeze**: one press removes every agent, site and subscription key and leaves only the person's own ways in. It uses the rule removal the wallet already has, so it needs nothing new
- What it needs for the waiting time: a policy or a small holding contract that keeps announced payments and releases them only after the time has passed **(unverified: how a held payment is paid for, and what the review says while it waits)**
- What to decide: whether the person may skip the wait with a second key, which is the "two keys above an amount" of part 4

## 3. Paying

- **Memos and addresses that carry an id.** A payment from a contract account cannot carry a memo. The wallet stops a payment to an account that is marked as needing one, and refuses addresses starting with `M`. Supporting `M` addresses in the token's `transfer` is the proper fix **(unverified against the test network)**
- **Several recipients in one payment**
- **Save as a contact** after a payment, a Pay button in Contacts, the person's own wallets in the contact list
- **An exact fee on the review when two keys sign**, by a second preview that carries both signatures
- **Scan a QR code** to fill the recipient, and the logo inside the wallet's own code (`12-core-plan.md`, slice 6)
- **A request for payment**: an address with an amount and a token as a link or a code

## 4. Keys and safety

- **Two keys above an amount, approval on another device, a shared wallet**: the three stages of `20-multisig-options.md`. The proof on the test network is done
- **Post-quantum, the next stages** (`21-post-quantum.md`): a key derived from the passkey instead of kept by the browser, limit rules that need both keys, a post-quantum recovery code, "require it" (no passkey-only way in), a verifier that is audited
- **Lock the limit**: the passkey alone cannot raise or remove a limit, only the recovery code can (`14-edge-plan.md`, slice 14b)
- **A passkey that survives a change of address**: the app on a domain of its own from the first day, the passkey bound to the domain and not to one host name, a related-origins file as a bridge
- **Refuse to run on a rooted or jailbroken device**, with a view-only way out. Decided on the first day, belongs to the native apps
- **A move code**: take a wallet to another browser without the recovery code leaving the device it was made on

## 5. Sites and other projects

- **A module for the wallet kits**, once the standard for contract wallets is settled. Until then the wallet follows the open draft and shows it with its demo site
- **A review line of its own for a known pool**, so that a swap reads "sell 10 XLM for at least 94 JTEST" and not "a call the wallet cannot explain" (`22-demo-swap-plan.md`, slice 36)
- **A swap inside the wallet**: the wallet builds the approval it expects and stops on any difference from the preview. Needs a rule in the fee sponsor for exactly that shape
- **Built-in entries for projects whose tools already take contract accounts**, lending first (`18-dapp-support-discussion.md`). Each needs a dependency and a go-ahead
- **Sites the person trusts**: a list in Security, with what each may ask without a new window

## 6. Tokens and prices

- **The main network**, with the published asset lists that exist only there
- **More display currencies** from the same price feeds
- **Prices and pictures for added tokens**, each with a named source
- **Trust lines for classic accounts the person pays**, explained before the payment and not after it fails

## 7. The app

- **Native apps** from the same code, then the stores
- **More languages**. English is the only one today
- **Tests for the app's own screens**. The engine, the sponsor and the demo site have tests, the screens are checked by hand
- **Notifications** for payments that arrive
- **Keeping a half-done step across a reload**, where that is safe. Today a reload returns to the start of the screen
- **The wallet panel**: close it by dragging its content, keep the keyboard focus inside while it covers the page
- **Classic accounts** as a second kind of wallet, for the services that only know those (`06-architecture.md`)

## 8. Running it

- **An audit** of the wallet's own code and of every contract it relies on, before any real funds
- **The fee sponsor**: request limits that hold across several copies of the service, a watch on the paying account, a plain message when the network's fees are above its cap
- **Real terms and a real privacy notice**. Today's pages are plain true statements, not legal texts
- **A domain and a home for the code that carry the project's name**
