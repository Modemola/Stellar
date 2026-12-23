# Full audit, Dec 22, 2026

A complete pass over the product: map, baseline, correctness, every screen, design, speed, structure, second review. This file is the running log. Each finding says where it was, how it was reproduced, what changed and how the fix was checked. A check that could not be run is listed as such.

Starting point: commit `a3fa954` (live on Dec 22). Work happens on `claude/new-session-jabxrq`.

## 1. The system

```
 Visitor's browser (static site on GitHub Pages, no server of ours)
 ┌───────────────────────────────────────────────────────────────────┐
 │ index.html   Ada's phone + Tolu's phone                app.js     │
 │ partner.html what another wallet sees, agent demo      partner.js │
 │ warn.html    a shared warning, checked live            warn.js    │
 │        └── chain.js ─ fees.js ─ passkey.js ─ wallet.js            │
 │ localStorage: test keys, story stage     IndexedDB: passkey id    │
 └───────┬───────────────────────┬───────────────────────┬───────────┘
   read + simulate + send    test XLM               sign (own wallet)
         ▼                       ▼                       ▼
 soroban-testnet.stellar.org  friendbot.stellar.org   extension / web wallet
         ▼
 ┌──────────┐  record_block / record_success / check   ┌────────────────┐
 │  vault   │ ───────────────────────────────────────► │    firewall    │
 │ Ada's $  │                                          │ shared signals │
 └──────────┘                                          └────────────────┘
 ┌──────────┐  a second, separately written wallet           ▲
 │  pocket  │ ───────────────────────────────────────────────┘
 └──────────┘   faucet: test dollars, once an hour per account
```

### Parts

| Part | Where | What it holds |
|---|---|---|
| `firewall` | `contracts/firewall` (764 lines) | Blocks and vouches per recipient, which wallets may write, the radar. `Admin` is a 2-of-3 council. |
| `vault` | `contracts/vault` (1,297 lines) | Ada's money, pauses, her guardian, changes that wait. No admin, no upgrade. |
| `pocket` | `contracts/pocket` (528 lines) | One-person wallet with its own rules; the second independent writer. |
| `faucet` | `contracts/faucet` (163 lines) | Mints test dollars to whoever signs for them, with a daily cap. |
| App | `apps/family/src` (15 modules, 5 style sheets) | The three pages above. |
| Scripts | `scripts/*.mjs` (12) | deploy, seed, verify, renew, health, smoke, rule, pocket, new-pharmacy, check-recipient, mainnet-cost, shared lib. |
| CI | `.github/workflows/ci.yml`, `pages.yml` | Tests on every push; the site is published from `main`. |

### Contract surface

| Contract | Changes state | Reads | Events | Stored keys |
|---|---|---|---|---|
| firewall | `set_vault` `set_attester` `propose_admin` `accept_admin` `record_block` `record_success` `set_verified` | `check` `flags` `recipient` `radar` `is_vault` `is_attester` `vault_active_at` `admin_id` | 5 | Admin, PendingAdmin, MinAmount, TrustDelay, Vault, Attester, Recipient, Radar |
| vault | `open` `deposit` `pay` `withdraw` `cancel` `block` `approve` `release` `propose` `cancel_change` `approve_change` `object_change` `accept_guardian` `apply_change` `untrust` | `account` `hold` `holds_of` `guarding` `pending_change` `get_config` `token_id` `firewall_id` | 6 | Firewall, Token, Config, Account, Hold, Pending, Guarding, Pieces |
| pocket | `open` `deposit` `withdraw` `pay` `cancel` `report` `release` | `account` `hold` `get_config` `firewall_id` `token_id` | 2 | Firewall, Token, Config, Account, Hold |
| faucet | `claim` `fund_vault` | `minted` `minted_today` | 0 | Token, Vault, Amount, Cooldown, Cap, Minted, DayStart, MintedToday, Last |

### Screens and states

Set-up (running, failed, passkey steps, own-wallet steps), wallet chooser, wiped testnet, Ada (loading, ready, sending, paused, two paused, receipt, unreachable, free play), the call (ringing, missed, talking), Tolu (calm, alert, blocked, share panel, radar empty or failed), partner page (clear, caution, danger, invalid, no answer, agent run), warning page (danger, caution, clear, broken link, no address, no answer).

### Settings and outside services

- Contract IDs, limits and demo accounts: `deployments/testnet.json`, read by the app and the scripts. No copies elsewhere.
- Secrets: only `.stellar/` (never committed): the deployer and three council keys.
- Environment variables: `RPC_URL`, `LIVE_URL`, `DEADLINE`, `MAINNET_RPC_URL` (scripts), `PERF`, `SHOTS`, `SCHEME`, `DEVICE`, `DETAIL`, `MIN`, `MEM`, `FEE`, `ONLY`, `SET` (browser tests). All optional.
- Services: testnet RPC (required), Friendbot (only to make accounts), an own wallet (optional), stellar.expert (links only).

## 2. Baseline, before any change

| Check | Result |
|---|---|
| Contract tests (`cargo test`) | 106 pass |
| App unit tests | 85 pass |
| Format, lint, wasm build, app build | pass |
| Story, phone and desktop | pass |
| Passkey · extension wallet · web wallet · web wallet's own code | pass |
| Eight paths (undo, approve, reload, offline, …) | 8 of 8 pass |
| Error and empty states | pass |
| Accessibility scan, 16 states, three set-ups | no violations |
| Deployed contracts equal this code (`npm run verify`) | pass |

Speed on a 390×844 phone with the CPU slowed 4×, three runs: 0.77 to 1.00% of frames over 33 ms, 95th percentile 16.8 ms, longest single task 340, 346 and 642 ms (at start-up), no layout shift. Desktop at the same slowdown: 8% of frames over 33 ms, longest task 440 ms.

## 3. Found and fixed

### Screens and journeys

New test `apps/family/e2e/screens.cjs` walks the real story and checks every state on nine sizes (320×568 to 1920×1080) for sideways scrolling, cut-off text, text printed over text, targets under 44 px and covered controls. It found 49 problems on the baseline; now 0 on 261 screens, light and dark.

| # | Problem | Where | Fix | Commit |
|---|---|---|---|---|
| S1 | On wide screens the warning page printed "SCAM WARNING" over the word "Pause". This is the page a shared link opens. Seen on the live site at 1280 and 1920 px. | `screens.css` two-column header rule also matched `warn.html` | The warning page keeps its one-column header | `warn.css` |
| S2 | On phones the incoming call sat inside the page: the caller's name was half hidden by the tabs at 390 px and not visible at all at 320 px. | `app.js` `callState`, `screens.css` | The call takes the whole screen, as a real one does; the rest of the page is out of reach meanwhile | |
| S3 | On a 390×844 phone a message covered the red Send $900 button for about 3 seconds after hanging up. | `app.js` `hangUp` | The step card says it instead; no message there | |
| S4 | When set-up ended on a phone, the first Send button was 220 px below the screen. | `app.js` `setup` | The page moves up until the step and Send both show, unless the visitor already scrolled | |
| S5 | Share panel buttons were 40 px, "view on explorer" 20 px and feed arrows 16 px high. | `app.css`, `screens.css` | All 44 px to tap | |
| S6 | The radar cut "you blocked this" to "you blocked …". | `app.css` | Moved to its own line, as real text | |
| S7 | A balance of $987,654,321 printed over the next column on Tolu's card. | `app.js` `renderSlot` | Short form ($988M) from $100,000 | |
| S8 | "Tolu is accepting…" flipped to "No guardian yet" while her acceptance was in flight. | `app.js` `refresh` | Keeps saying she is accepting | |
| S9 | The "Live on Stellar testnet" pill stretched across the column on desktop. | `screens.css` | Hugs its text | |

### Speed

Measured on the production build at phone size with the CPU slowed 4×, medians of five starts, old and new build side by side.

| | Before | After |
|---|---|---|
| Longest single task while starting | 276 ms | 103 ms |
| Time the page was blocked while starting | 279 ms | 114 ms |
| First live answer from the network | 1,302 ms | 1,034 ms |

What did it: money and times are written by hand (`format.js`) because the browser's own formatter loads its whole language table on first use, a freeze of over 100 ms; start-up is split into short steps; a contract's interface is parsed once, not per page; reads no longer look up an account first, which halves their requests. Commit `cf6c9b9`.

### Contracts

An independent reviewer attacked the deployed firewall and vault: 47 attack tests, 12,000 random steps, 5,500 verdict combinations. **No way was found to move money without the owner's signature, to send it to someone they didn't choose, to lose it or to lock it.** The weak parts were the network's signals, and how much can leave without a pause. All of these are fixed in the contracts now deployed, and each has a test in `contracts/*/src/attacks.rs` that passes only while the attack fails.

| # | Severity | What an attacker could do | Rule now |
|---|---|---|---|
| C1 | High | A scammer's three friends could vouch for the account and wash off the first family's warning within minutes. | A warning counts at once, a vouch only after a public delay; a block cancels vouches that haven't aged, and a flagged account earns none. |
| C2 | High | The same $250, passed from vault to vault, made any number of accounts "known". | The stake must have stayed in the vault for the whole minimum age. |
| C3 | Medium | Half the savings could go to one stranger in $49 pieces without a pause. | Small payments to the same stranger add up. |
| C4 | Medium | Blocking a "send everything to the safe account" scam warned nobody: the vault looked empty. | The stake is judged after the money is back. |
| C5 | Medium | One hacked partner wallet could push every other wallet's warnings off the record. | A wallet can only add or renew its own signals. |
| C6 | Medium | A couple guarding each other counted as two families. | One person counts once, as family or guardian, in any wallet. |
| C7 | Medium | Victims who let a dangerous payment run out gave the scammer good standing. | Only a danger payment the guardian approved counts as a vouch. |
| C8 | Medium | 75% of the money could leave within a second at the edge of the 24-hour window. | What left fades evenly over 24 hours; there is no edge. |
| C9 | Low | One scammer trying three times used up a family's warnings for the month. | A repeat about the same account renews the first one. |
| C10 | Low | A payment to an account that was flagged while it waited still went out. | It waits again, and the guardian is told. |
| C11 | Low | $4 after a $1 test payment was "danger" for 24 hours. | "Three times her usual" starts at $50. |
| C12 | Low | A guardian could approve trusting themselves, or approve a change that had been swapped. | Refused; the approval names the change. |
| C13 | Low | After a vault was replaced, its families couldn't vouch for the same shops again; a removed attester's event had the wrong time. | Fixed. |

### The app's logic

A second reviewer ran the unchanged app on a stand-in network that can do what testnet can't be told to: two devices at once, a node that is behind, a refused transaction, a request nobody answers, a wrong phone clock. It stays in the repo as `apps/family/e2e/states.cjs`.

| # | Severity | Problem | Now |
|---|---|---|---|
| D1 | High | A payment blocked in another tab, or just before a reload, was shown as "Sent". | Told apart by the balance from before the pause ended. |
| D2 | High | With two pauses, Tolu's "Block it" stopped the harmless one, not the scam she had just been told about. | The most dangerous pause is first on both phones; a tap that lands as one replaces another does nothing. |
| D3 | High | After an undone first payment, the "Call back" card was hidden and the story stopped. | The card shows. |
| D4 | Medium | The story ended ("You've seen the whole story") although the scam payment was refused and never sent; or said "Press Send" with nothing selected. | The step stays, with the payment ready again. |
| D5 | Medium | Both phones claimed actions nobody took ("Undoing…" while the payment was being sent). | Each button names what is running. |
| D6 | Medium | "Send now", then paused anyway: the preview didn't know the vault's 24-hour rule. | The preview asks the vault itself. |
| D7 | Medium | Wrong reasons on screen ("her account is too new", "6% of her balance"). | One tested function per rule (`why.js`). |
| D8 | Medium | A request that is never answered left Send stuck until a reload. | 20-second limit and a retry, like every other request. |
| D9 | Medium | A phone clock 15 minutes off broke the countdown. | Uses the ledger's clock. |
| D10 | Low | A pause could stay at 0:00; a node that is behind could bring a settled pause back; stale answers on the partner and warning pages; a coin flying in the corner on phones; keyboard focus lost on the radar; a link twice in shared text. | All fixed. |

### Second attack round, on the rewritten contracts

A fresh reviewer attacked the new contracts before they went live: a separate model of all the rules checked after each of 66,000 random steps, with ten bugs planted to prove that the model notices. **Again no way to steal, lose or lock money.** Found and fixed:

| # | Severity | Problem | Now | Test |
|---|---|---|---|---|
| P1 | High | One shared counter numbered everybody's pauses. Anyone could move it between a payment's signing and its ledger, and make other people's risky payments fail, for a few cents. | Each family numbers its own pauses. | `others_pauses_dont_change_the_record_a_payment_needs` |
| P2 | High | Twelve free transactions could use up the faucet's day, and with it every new visitor's set-up. Our own tests had used half of a day. | Whoever claims must sign; the cap is a million claims a day. | `nobody_can_claim_for_someone_else` |
| P3 | Medium | A report from Pocket about an old pause could smear a shop that was well known by now. | It asks the firewall again. | `an_old_pause_cannot_smear_a_shop_that_is_known_by_now` |

### The network and signing layer

A reviewer read every path from a tap to the ledger, on a simulated testnet that can answer "503" to a payment that did arrive.

| # | Severity | Problem | Now |
|---|---|---|---|
| N1 | High | **One tap could pay twice.** After a "503" for a payment that had arrived, the app took the resend's refusal for "not sent" and made a new one: 7 of 20 timings. Not seen on real testnet. | Any failed answer means "it may have arrived": the same signed transaction again, then a look at the ledger. 0 of 80. |
| N2 | Medium | With a device clock more than 5 minutes slow, Send, Undo and Block did nothing, for ever. | Time limits follow the ledger's clock. |
| N3 | Medium | Any dropped connection was reported as "Stellar wipes testnet a few times a year". | Said only when testnet answered that there is no such account. |
| N4 | Medium | One request nobody answered held up every later payment that needed a big fee or the passkey. | 20-second limit and a retry. |
| N5 | Medium | Too little test XLM read as "Can't reach Stellar testnet". | Says what is missing and where to get it. |
| N6 | Medium | A payment sent at once although a pause was expected was shown as "Tolu let it through". | Shown as sent. |
| N7 | Low | After "it may still go through", the same payment was one tap away. A phone that slept reported a landed payment as unconfirmed. An agent was told "pay" for an unreadable risk level. | All fixed. |

### Security of the web app, keys and CI

| # | Severity | Problem | Now |
|---|---|---|---|
| F1 | Medium | A link to a scammer's own new account opened the other-wallet page with a green "Clear", because it asked about $20. | An address from a link is asked about with $100, and nothing but a valid address reaches the page. |
| F2 | Medium | Free test families can put "Danger" on any real person's address; the note that this is only a test network was far away. | It stands beside the verdict. |
| F3 | Low | After a rejected passkey payment, a second approval could be asked for while the first was still good, so whoever is paid could send both. | The same approval is sent again; never a second one while the first is good. It lasts 5 minutes, not an hour. |
| F4 | Low | The dev server handed out the folder with the deploy keys to anyone who could reach it. | It serves two named folders only. |
| F5 | Low | When testnet said "too many requests", a page asked more often: 86 requests a minute instead of 36. | 23. |
| F6 | Low | The share picture said DANGER when the page it links to said Caution; a server's own words could pass for the app's; nothing warned that the faucet ran low. | All fixed. |

Checked and found fine: script in link parameters, framing, the content policy on the built pages, swapped contract code (refused), keys in requests or the console (none), wallet pop-up checks, secrets in the git history (none in 122 commits), dependencies (0 known holes), workflow permissions.

### The tests themselves

1,098 small bugs were planted in the contracts, one at a time, to see whether a test notices. Before: 188 went unnoticed, among them **removing the signature check** from `block`, `approve`, `open` and the admin handover. 49 tests were added then; now 30 go unnoticed, and none of those changes what the contract does. Lines covered: firewall 99.75%, vault 99.73%, Pocket and faucet 100%. Contract tests: 106 before, 201 now. App unit tests: 85 before, 114 now.

New browser tests: `e2e/screens.cjs` (every state on nine sizes) and `e2e/states.cjs` (26 situations testnet can't be told to produce, on a stand-in network with the real contracts' interfaces).

### Claims and documents

Every sentence in the README and the submission was checked against the code, the chain or a source. Rewritten where a judge could not confirm it, for example: how flags count, what a guardian can do, who has tested it, costs, and which numbers come from our own test runs. Every linked transaction was looked up on testnet: all succeeded. The limits measured by the attack tests are stated in the [threat model](threat-model.md#what-is-left-and-why).

### Structure

- 89 dead style declarations and four layered style generations became one; 0 of 71,496 computed styles changed (11 screens in 8 looks).
- `check.sh`, the Rust version and the command-line tools are pinned, so a clone builds the same bytes that are on testnet.
- Deploying from scratch was run twice for real. The first run found a bug in its last step (a recipient without a record yet stopped it); the second ran through.

### Second review of all of it

A last review went over every change on this branch at maximum effort: 12 findings, 5 important, 7 of them reproduced by running code. All 12 are fixed, each behaviour change with a test that fails without it.

| # | Severity | Problem | Now |
|---|---|---|---|
| R1 | Important | A payment waiting for a known shop with one block went out although a second family's block had started the warning. | It waits again and the guardian is told (`the_block_that_starts_a_warning_protects_payments_already_waiting`). |
| R2 | Important | A full list of warnings could lose one just renewed instead of its oldest. | The oldest goes (`a_full_list_loses_its_oldest_warning_never_a_renewed_one`). |
| R3 | Important | Three slow answers right after set-up opened "no longer on testnet" over a healthy vault. | Not while set-up is on screen, and the message goes away by itself. |
| R4 | Important | Your own deployment failed `npm test` and `npm run verify`. | Both work with any number of demo pharmacies and with records that don't exist yet. |
| R5 | Was there before | When the connection dropped right after step 1's payment, the story offered the same $30 again after a reload. | It waits until that payment can't land any more, and goes on by itself when it does. |
| R6 | Minor | The tabs covered the call in older browsers; old numbers in the README and in this report; seeding again dropped earlier records; an error without a name. | All fixed. |

### While deploying and rerunning

| # | Severity | Problem | Now |
|---|---|---|---|
| L1 | Medium | `npm run pocket` crashed once on real testnet. Another family's block had landed between preparing Bola's report and sending it, so the ledger refused it (it needed to write 2,592 bytes and had paid for 2,388). The app already copes with that; the scripts didn't, so `npm run smoke` could fail while someone else plays. | The scripts ask again and send a new transaction, at most three times and only when the ledger said no (`scripts/lib.test.mjs`: fails without the fix; runs in CI). |
| L2 | Low | A second-wallet run that stopped half-way could only be started over, with one more registered wallet left behind. | `npm run pocket` picks it up where it stopped, and records all of it. |

### Third review, of the last fixes only

A fresh reviewer attacked only what the second review had led to: 256 generated sequences against the new waiting rule, 10 planted bugs, the app on the stand-in network. **The contracts held:** never more than two extra waits, always released, no money rule touched, no new deployment needed. The app did not hold everywhere:

| # | Severity | Problem | Now |
|---|---|---|---|
| T1 | Important | With a passkey, a dropped connection right after a first refusal still led to a second approval while the first was good. Only the third refusal was covered. | Whatever goes wrong after an approval was sent, that payment can't be made again for 5 minutes, in any step, by hand or after a reload. The step says when it is ready again (`states.cjs`, "the scam payment, and no news of it"; unit tests). |
| T2 | Important | The "wait 5 minutes" message also came for an undo, where waiting would let the payment go out. | Only for payments. An undo can be tried again at once. |
| T3 | Important | The step card said "Sending… a few seconds" for up to 5 minutes. | "Not confirmed. Ready again at 9:46 PM." |
| T4 | Minor | `verify` no longer noticed when a seeded pharmacy's record had run out. | It fails for that, and only mentions records that can't exist yet. |
| T5 | Minor | No test noticed when news turned a waiting danger into a caution. | `a_first_block_never_turns_a_waiting_danger_into_a_caution`. |
| T6 | Minor | The second-wallet script didn't wait for the public delay when picked up again. | It does. |

Kept as it is: a warning that runs out after 30 days and starts anew within one and the same wait doesn't add another wait, because the payer was warned when paying ([threat model](threat-model.md), row 28); and a stranger's first warning makes their payments about half as expensive again to compute, still far below the network's limit, so one that was prepared just before may have to be sent once more.

## 4. Before and after

| | Before (`a3fa954`) | After |
|---|---|---|
| Contract tests | 106 | 201 |
| App unit tests | 85 | 114 |
| Script unit tests | none | 3 |
| Situations tested on a stand-in network | none | 26 (67 checks) |
| Screens checked for overflow, cut-off text, small or covered buttons | by hand | 217, on nine sizes, by a script |
| Planted contract bugs that no test noticed | 188 of 1,098 | 30, none of which changes what a contract does |

Speed, both builds side by side on the same quiet machine, CPU slowed 4×:

| | Before | After |
|---|---|---|
| Longest single task at start-up (median of 5) | 286 ms | 87 ms |
| Time the page was blocked at start-up | 263 ms | 113 ms |
| First live answer from the network | 1,175 ms | 938 ms |
| Longest task in the whole story, phone | 262 ms | 82 ms |
| Longest task in the whole story, desktop | 255 ms | 119 ms |
| Tap to first paint | 18–52 ms | 19–56 ms |
| Frames over 33 ms in the whole story, phone | 0.44% | 0.49% |
| Layout shift | 0 | 0 |
| Requests a minute when testnet says "too many" | 86 | 23 |
| Download of the first page with its font, compressed | 218 KB | 229 KB |

**Against the targets:** taps answer in under 60 ms (target 100) and memory doesn't grow. "Nothing blocks for more than 50 ms" holds on a normal computer; on a processor slowed four times, six to eight tasks, nearly all at start-up, still take 52 to 119 ms. Most of that is reading the Stellar library itself. On a slow connection (400 kbit/s, 400 ms delay) the first words show after 2.1 s, the live verdict after 7.5 s, and Ada can pay after 26 s.

**Load tests.** There is no server of ours to load: the site is static files, and everything else is public testnet, which isn't ours to flood. Tested instead: how the app behaves when testnet is slow, silent, wrong, full or says "too many requests".

**Soak.** Three bots at a time (a slowed phone, a desktop that also goes offline and starts over, and the other-wallet page fed with hostile input) used every screen at random on real testnet: twice 12 minutes side by side, then twice 10 minutes, the last time on exactly the build in this branch, about 6,600 actions in all. No page error, no stuck button; over the 6 to 7 minutes compared, memory after a forced clean-up grew by 0.25 to 0.67 MB, and no listeners piled up.

## 5. Checked and fine

- **Money:** 66,000 random steps against a separate model of the rules, plus the tests that compare the books with the token's own ledger after every step. No way found to take, lose or lock money, in any contract.
- **Every journey, on the final build and the final contracts, on real testnet:** the story on a phone and a desktop; passkey (7 prompts, the authenticator's own count agrees); extension wallet; the real web wallet (two of the six runs that day stopped on that wallet's own page, which didn't show its button within 30 seconds; the app wasn't involved, and the next two runs passed); undo, let through, pause runs out, reload while paused, while ringing and during set-up, going offline.
- **Every error and empty state:** 56 checks (no network, silent network, a login page instead of testnet, server errors, wiped testnet, wrong, mistyped and secret keys pasted, no JavaScript).
- **Accessibility:** 16 states each on a 390 px phone (light), a 1280 px desktop (dark) and a 320 px phone (dark): no violations, focus never lost. No sideways scrolling at 200% and 400% zoom; readable in forced colours; nothing moves with reduced motion on.
- **A visitor who comes back from the previous deployment** gets a fresh start without an error.
- **A fresh clone from GitHub** installs, tests, builds and matches testnet byte for byte with one command, `./check.sh --chain`, in under 4 minutes on a machine that already had the tools.
- **Deployed code:** all four contracts equal this repo's build; the admin needs 2 of 3 keys; the token issuer is locked; storage is paid for at least 179 days.
- **Dependencies:** none unused, none with a known hole. No secret in the repo or its history.

## 6. Not verified, and why

| What | Why | How to check |
|---|---|---|
| A real iPhone, Safari, a real passkey sensor | Only Chromium with a simulated authenticator is available here. (Since Dec 23 the whole story also passes in a Linux build of WebKit, Safari's engine, from iPhone SE to desktop size: `e2e/webkit.cjs`. Passkeys and the iOS share sheet aren't in that build. The same day a team member played it on a real iPhone with Face ID: [paused](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6), [blocked](https://stellar.expert/explorer/testnet/tx/6a8ef2787eeee92f3a652ebbf0bea55a6f1962d212183328821317cf9a5f174d).) | Open the live site on an iPhone and choose the passkey (5 minutes). |
| The real browser-extension wallet | It can't be installed here. A stand-in speaks its protocol. | Connect it on Test Net and play the story once. |
| A real screen reader | None here. Structure, names, focus and announcements are checked by script. | VoiceOver or TalkBack through one story. |
| A real "503" from testnet for a payment that did arrive | Testnet can't be told to do that. Shown on a stand-in, in 80 timings. | |
| People who aren't us | When this was written, nobody outside the team had used it. One person has since (Dec 23). | [`user-tests.md`](user-tests.md) |

## 7. Decisions for the owner

| Decision | Recommendation |
|---|---|
| Merge | Done on Dec 22 (pull request 23). |
| Dependabot's seven open updates | After the deadline. They bring big version jumps and nothing we need. |
| Private vulnerability reporting on GitHub | Turn it on (Settings, Security): `SECURITY.md` points to it. |
| Main address | Since Dec 23 it is https://stellar-pause.vercel.app/, which serves only Pause. GitHub Pages, where the audit ran, stays as the backup with the same files, for automated visits (the main address's host can refuse those) and link-preview pictures. |
| Repository description and website link | Fill them in: it is the first thing a judge sees on GitHub. |
| Working notes that are public in `docs/` (plan, reviews) | Keep them: they show how the work was done, and nothing in them is secret. |
| `min_age` on mainnet | 30 days instead of 7: smearing gets four times slower and honest families hardly notice. |
| `CLAUDE.md` said a payment pauses "only when the network says the recipient is risky" | Corrected on Dec 23: unusual amounts pause too. |

## 8. What would make it much better, by impact per day

1. **Five real people, one of them on an iPhone** (half a day). It is the only claim we can't make at all, and it covers what couldn't be verified here. Market fit and working product.
2. **One wallet or payment firm that says "we would read this"**, even as one quotable sentence (half a day of messages). "No one has integrated it" is the weakest line in the submission.
3. **A video of the story.** Made on Dec 23: [57 seconds, with captions](video.md). Two voices are still missing.
4. **A real alert on Tolu's own phone** (1 to 2 days). Today both phones share one screen. A link that makes any second phone "Tolu's" turns a demo into something a family does together.
5. **The grant application and a booked audit** (2 days, after the hackathon). It is what stands between this and real savings.
