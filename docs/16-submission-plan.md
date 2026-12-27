# 16 — Plan for step 5: Submission

**The project was submitted on 2026-12-27.** The plan below is kept as it was written.

Written 2026-12-22 after slice 17, on the user's "Plan step 5". **Status: plan only. Nothing in it is started. The hackathon's rules were read on 2026-12-22 and are written in below ("What the rules ask"). It waits for the choices at the end.** Deadline: 2026-12-29, 20:00 UTC. Scope source: step 5 and step 6 of the work order in `09-hackathon-plan.md` ("demo script, 2–3 minute video, README with screenshots, live link, list of testnet contract IDs and transaction hashes as proof", "a recorded fallback in case testnet or the RPC is down during judging").

## Done when

- Someone who has never seen the project can open the README and learn in one minute what the wallet does, what is new about it, how to try it and what it must not be used for
- A clean copy of the repository starts with the steps and the one command in the README's "How to run", with no secret. The judges clone and run the project themselves
- The demo path is written down, has been walked on a phone at least twice, and is in the README as a short "what to try"
- A recording of that path exists, so that a network fault while a judge looks costs less. The rules make a video optional
- The project is entered on the hackathon's platform before the deadline
- A list of proof exists: every contract the wallet relies on and one transaction for each thing the demo shows, each checkable on the explorer
- No tracked file says something that is no longer true ("nothing is built yet", "early build")
- Every corner cut for the demo is written down in `09`, "Shortcuts taken"
- What the hackathon's rules ask for is ticked off one by one

## What the rules ask

The hackathon is Stellar Hacks: Full Orbit. Its facts, rules and judging are in `09-hackathon-plan.md`, "The hackathon", with links to the pages they were read from on 2026-12-22. What they ask of a submission, and where this plan answers it:

| The rules ask | State today | Where |
|---|---|---|
| A public repository with the full source | The repository exists. Whether it is public yet is the user's step | Before the deadline |
| A README that says what it does, who it is for and how to run it | The root README has no "How to run" and says who it is for in one line only | Slice 22, moved to the front |
| "If something is unfinished or mocked, say so" | Planned as the README's "Limits" list | Slice 22 |
| Something that runs on testnet or mainnet, with contract IDs or a few transaction hashes | Runs on testnet. No proof list yet | Design B, slice 22 |
| Setup steps, environment variables without secrets, and "the one command that starts your demo", in the README or an `AGENTS.md` | The steps are spread over `DEVELOPMENT.md` and `apps/mobile/README.md`. Never tried from a clean copy **(unverified)** | Slice 22, and "To prove first" |
| "A live link works too" | Both sites are deployed | Choice 1 |
| A demo video, optional | None | Slice 23 |
| Only work from the submission period (from 2026-12-14) is scored | The first commit is from 2026-12-20 | Nothing to do |
| No secrets or private keys in the submission | The rule for tracked files already demands it | A last read before the repository is made public |
| An entry on the hackathon's platform before 2026-12-29, 20:00 UTC | Not made | The user. Texts from design D |

How it is scored, out of 100: working product 30, innovation 25, market fit 25, code quality 20. "Anything the judges can't confirm counts as not done."

### What this changes in the plan

- **There is no stage.** A judge clones the repository or opens the link, at a time we do not choose. The script of design A becomes the README's "what to try", and the rehearsal checks that this path works for a stranger
- **The README is the submission.** Slice 22 moves ahead of the polish. Its "How to run" must work from a clean copy with one command and no secret: without a sponsor address the app pays fees from a throwaway account that the test network's faucet funds
- **The proof list is required**, not an extra
- **The video is optional.** Slice 23 shrinks to one short recording, made if time is left
- **The live link has to work after the deadline too**, for as long as judging takes, which the rules do not say. See "Risks"
- **Honesty is scored.** Every feature the README names must be something a judge can make happen. What has only run with a simulated passkey is said as such, or run for real before the deadline

### Still not known

- How long judging takes and when winners are announced
- Whether the judges use a phone, a computer or an automated run. The rules name an `AGENTS.md` file as a place for run instructions, which points to the last
- Whether there is a limit on team size, and whether any rule covers AI tools. The pages state neither

## Where things stand

- Work-order steps 1 to 4 are written and their code is type-checked by CI (last commit: About and Back)
- **Not run with a real passkey or on a phone:** checks 57 to 113 in `apps/mobile/README.md` (recovery code, another passkey, the look, the wallet panel, About and Back). Nothing in the project has been opened on a phone
- The demo script in `09` ("What to show") was written before the app. It differs from the app in these points:

| Script in `09` | The app today |
|---|---|
| Step 3: send "to a contact or QR" | No contacts and no QR scanner. An address is pasted, or picked from the last four paid |
| Step 6: "sign out, clear the browser" | Works, but clearing a browser's data on a phone in front of a camera is slow and unclear |
| Step 8: protocol version "30, Bell" | About shows the number the network gives, and no code name |
| Nothing about fees | Every step except reading needs the fee sponsor to say yes (see "Risks") |

## Design

### A. The demo, rewritten against the app

- One wallet, one phone, one second device for the recovery
- Order and the point of each step. The exact buttons and the spoken line for each are written in slice 20

| # | What is shown | The point | About |
|---|---|---|---|
| 1 | Open the link on the phone, **Create wallet**, one fingerprint | No seed phrase, no password, no fee | 20 s |
| 2 | **Get test XLM** and **Get test JTEST** | Funds without leaving the app | 20 s |
| 3 | Panel, **Send**, paste an address, amount, **Review**, confirm | The review is the network's own preview in plain words | 30 s |
| 4 | Panel, **Paste**, the example "An unlimited permission" | A transaction from outside is explained and stopped before the device is asked | 20 s |
| 5 | **Settings**, set a limit of 50 JTEST, then send 60 | The app stops it. "Let the contract refuse it" shows the wallet's own contract refusing | 40 s |
| 6 | On a second device: **Recover with a code**, address and code, one prompt | A lost phone is not a lost wallet | 30 s |
| 7 | Move the panel to another edge, hide the balances | The panel is a surface of its own | 10 s |
| 8 | **About** | Protocol version read from the network, contracts, disclaimers | 10 s |

- That is three minutes with no pause. **Cut order if a video has to be shorter: 7, 8, 2 (start with a funded wallet), 4**
- Step 4 becomes the demo site: a site asks for an unlimited permission and the wallet stops it (decided 2026-12-22, `17-demo-dapp-plan.md`, choice 5). Paste stays in the app
- "Settings" in step 5 is called Security in the app since 2026-12-22
- Step 6 on a second device instead of a cleared browser: it is the real case (the phone is gone), it needs no settings menu on camera, and it shows that the code and the address are enough
- Step 6 needs the recovery code to be added before the recording (it is shown once and typed back), not on camera
- The wallet for the demo is made fresh for it and used for nothing else

### B. Proof

- **Contracts:** the wallet code hash, the two signature checks, the limit policy and both tokens. They are already listed in the app's About screen and in `packages/core/src/network`. The proof list repeats them with one line each on what they do and who deployed them (ours: the test token only)
- **Transactions:** one per demo step that writes to the network: wallet created, test token claimed, payment, permission given from a pasted transaction, limit rule added, recovery (rule added by the code), a key removed
- A refusal leaves no transaction: the contract refuses in the preview and nothing is sent. The proof for step 5 is the limit rule on the explorer and the recording
- Where the transactions come from is choice 2

### C. The README

- Status line says what exists now. The feature list follows the demo steps
- "Try it" in three lines: what is needed (a phone or a computer with a passkey), what happens, what not to do (real funds)
- Pictures of the main screens (choice 3)
- "How it is built" in five lines with links into `docs/`: engine with no dependencies, one app, one small fee sponsor, one test token, the account contract and its checks from OpenZeppelin
- "Limits" as a short honest list, taken from the "Known, not done" lists of `12`, `14` and `15`
- The repository list gets `services/api/` and `contracts/test-token/`
- README style rules hold: no long dashes, no semicolons

### D. Texts for the submission form

- A one-line description, a short one (about 50 words) and a long one (about 300 words)
- "What is new": every signature is previewed and explained, the limit is enforced by the wallet's own contract, recovery without a seed phrase
- "What it is built with" and "What it is not": test network only, not audited, not associated with the Stellar Development Foundation
- Claims stay honest, as `09` demands: "testnet prototype", "unaudited"
- Kept as a file in `docs/` so that they are reviewed like everything else
- **Drafted 2026-12-24: `23-submission-texts.md`.** The repository link and the live link are left open there and are filled in by hand in the form. The root README gained "Who it is for", "What is different" and "Try it in ten minutes" the same day

### E. Before every run: the pre-flight list

- The fee sponsor answers at its status address, and its limit for one request is above what a new wallet costs that day
- The sponsor's paying account holds enough for the run
- The test token answers (it stays alive about seven days after its last use)
- The test network has not been reset. [No reset is scheduled for the rest of 2026, and resets are announced at least two weeks ahead](https://developers.stellar.org/docs/networks) (read 2026-12-22). After a reset: the steps in `contracts/test-token/README.md`, and every wallet is gone
- The phone has a screen lock (a passkey needs one) and the demo wallet's recovery code is at hand, on paper
- The recording from the last good run is at hand

### F. The fallback

- A recording of the whole script, made as soon as a run goes through cleanly, and made again after any change to a screen
- If the network or the sponsor fails during a live demo: say so in one sentence and play the recording. No retry on stage
- The recording shows the wallet's address, so that anyone can check on the explorer that what it shows happened

## Slices

| # | Slice | Holds | Who |
|---|---|---|---|
| 19 | **Rules and honest docs** | Read the rules and write what they ask into this file (done 2026-12-22). Fix the stale lines in `07` and `09`. Fill "Shortcuts taken" in `09`. Update the status table in `08` | Written here |
| 20 | **Demo script and pre-flight list** | The script with exact buttons and spoken lines, the cut order, the pre-flight list, the fallback rule | Written here, then rehearsed by the user |
| 21 | **Rehearsal fixes** | The user walks the script on a phone and a second device. Whatever fails or reads badly is fixed, one fault at a time. Includes choice 4 | The user runs. Fixes written here |
| 22 | **README, pictures, proof list** | The new README with "How to run", "what to try", who it is for and the limits. The pictures, the proof list, the form texts | Written here. Pictures and transactions per choices 2 and 3. The clean-copy run: the user, in the cloud environment |
| 23 | **Recording and entry** | One short recording, optional under the rules. The entry on the hackathon's platform | The user records and submits. Shot list from slice 20 |

- Order as first planned: 19, 20, 21, 22, 23. **With the rules read and seven days left (2026-12-22): the "How to run" part of slice 22 and its clean-copy run come first, because eligibility hangs on them. Then 20 and 21, then the rest of 22, then 23.** Pictures and long texts still come after the rehearsal, so that they show the app as it is submitted
- Slices 19, 20 and 22 change no app code. Slice 21 is the only one that may
- Stopping after any slice leaves the repository in a true state

## To prove first

- The script's timing: each step is timed in the test page before the user rehearses it, so that the cut order rests on numbers
- Step 5 end to end as the script has it (limit of 50, payment of 60, the stop, "Let the contract refuse it", the refusal). It last ran in slice 11
- Step 6 on a second device with a real passkey. It has only ever run with a simulated one **(unverified)**
- A clean copy of the repository, in a fresh cloud environment: the README's steps and one command bring up the app, a wallet can be made and a payment sent, with no secret set **(unverified)**
- That the hosted sponsor, with its raised limit, pays for every step of the script at the fees of that day

## Risks

- **Fees on the test network.** On 2026-12-22 creating a wallet cost about 18.5 XLM, more than 200 times the day before, because the network held more contract data than its target (`15`, "Seen on the way"). The sponsor's limit for one request and the balance of its paying account decide whether the demo runs. Both are on the pre-flight list. Whether fees fall again is not known
- **A real phone has never run this app.** The first run may show faults in layout, in the passkey prompt or in Back. That is why the rehearsal comes before the README and the recording
- **Recovery with a real passkey is unproven.** If it fails on real devices, step 6 is cut from the demo and said in words, and the fault is fixed after the deadline only if time allows
- **A passkey belongs to the site address.** If the live link changes, every demo wallet is gone. The address is fixed before the rehearsal and not touched again
- **The deadline is 2026-12-29, 20:00 UTC, and late entries are not accepted.** The slices are ordered so that what eligibility needs comes first and polish last
- **Judging happens after the deadline, for a time the rules do not state.** All through it the live link needs a sponsor whose paying account is funded and whose limit is above the fees of that day, and a test token that is still alive (about seven days after its last use). A judge who runs a clean copy does not depend on the sponsor, only on the test network
- **Rules on prior work: settled.** Only work from the submission period is scored, and the first commit is from 2026-12-20, inside it
- **"Claims the judges can't confirm count as not done."** Recovery, another passkey and the site request have never run with a real passkey. Until they have, the README says so

## Not in this step unless asked for

- Locking the limit (slice 14b), the two font files, Back stepping inside a flow, dragging the panel, keeping the keyboard inside the open panel, a QR scanner, contacts
- A native build. The demo is a web link

## Choices for the user

1. **The live link in the README**: **decided 2026-12-24: A, only in the submission form**
   - A. Only in the submission form. The README says how to run it. The host's address stays out of the repository, as the rule for tracked files says
   - B. In the README as well (recommended since the rules were read: the judges read the README first, "a live link works too", and the address is public in the entry anyway)
2. **Where the proof transactions come from**
   - A. From a throwaway wallet run through the whole script in the test page, listed in `docs/` with its address (recommended: it can be made at once and holds nothing of the user's)
   - B. From the user's own demo wallet, after the rehearsal. Then its address and transactions are published
   - C. Both: A now, B added after the recording
3. **Pictures for the README**
   - A. Taken in the test page at phone size with a throwaway wallet, kept in `docs/pictures/` (recommended: quick, and repeatable after any change)
   - B. Taken by the user on the phone
4. **When the sponsor refuses because a request costs too much**
   - A. The app says in plain words that the test network's fees are high right now and nothing was sent, in place of the general "does not pay for this request" (recommended: small, and it is the fault most likely to be seen on the day)
   - B. Leave the message as it is
5. **How far this step goes**
   - A. All five slices (recommended)
   - B. Only what a judge needs: slices 19, 20, 21 and 23, with a short README change in place of slice 22
