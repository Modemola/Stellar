# Code review and soak test (Dec 21)

**Who the reviewers were:** separate AI agents (Claude Code) that hadn't written the code and started without our reasoning. They are not people outside the team or a professional audit firm; no such audit has been done yet.

Two reviewers that had not written the code each read one half of the project:
- one read the three contracts;
- one read the app, scripts and CI.

They worked read-only and proved what they could with their own failing tests. Separately, a soak test let bots use every screen at random on real testnet.

This page lists every real finding, the fix, and how it was checked: a test that now guards it, a replay of the attack, or the code itself.

## How to rerun the checks

```sh
cargo test                                          # 106 contract tests on Dec 22 (51 before the review, 65 before the security pass)
cd apps/family && npm test                          # 85 unit tests on Dec 22
node e2e/paths.cjs                                  # 8 user paths on testnet, 3 of them new
node e2e/paths.cjs http://localhost:5201/ releaseoffline
node e2e/soak.cjs http://localhost:5201/ 8          # 3 bots, 8 minutes
```

Fixing the contracts meant a **new testnet deployment**: the contract IDs in `deployments/testnet.json` changed on Dec 21. The previous deployment's flags and history don't carry over.

## Contracts

The reviewer found nothing critical. Nobody can move or lock another owner's money, every money-moving call checks the right signature, a hold can't be released twice, and every list is capped. Five weaknesses were confirmed with tests:

| # | Finding | Fix | Tests |
|---|---|---|---|
| R1 (high) | Three sock families could push **any number** of honest shops to "danger", and their stake was never at risk: it was checked at block time and reused for every target. | A family's block warns the network at most `max_reports` (3) times per `signal_window` (30 days). After each counted block, `min_stake` stays locked in the vault for that window (`StakeLocked`). Over the limit, the money still goes back to the owner; only the warning is skipped. | `a_sybil_ring_can_smear_only_a_few_shops_and_its_stake_is_locked`, `blocking_still_refunds_after_the_report_limit` |
| R2 (medium-high) | One established sock family paying a fresh scam account **1 stroop** made it "known", which dropped a victim's payment from danger (24 h) to caution (1 h). | "Known" now needs `KNOWN_VOUCHES` = 3 distinct established families **with distinct guardians**. Each must pay at least the firewall minimum ($50). A family vouches for at most `max_vouches` (10) new recipients per window. | `a_recipient_is_known_only_after_three_families_paid_it`, `dust_payments_do_not_vouch`, `one_guardian_vouches_once`, `a_dust_payment_does_not_make_a_scammer_look_known`, `a_family_vouches_for_a_limited_number_of_new_recipients` |
| R3 (medium) | Withdrawing half the balance at a time took 99.9% out with no pause and no alert to the guardian. Payments in halves worked the same way. | "Large" is judged on everything sent out (payments and withdrawals) in a rolling 24 h window, against the balance at its start. Refunded money comes off the total. | `splitting_a_large_withdrawal_into_halves_is_still_held`, `splitting_a_large_payment_into_halves_is_still_paused`, `refunded_payments_do_not_count_toward_the_daily_outflow` |
| R4 (low-medium) | Any attester could remove or overwrite another attester's verification. | An attester can only change its own (`VerifiedByOther`). A removed attester's verification can be replaced. | `an_attester_can_only_change_its_own_verification` |
| R5 (low) | Removing a vault voided its flags only until it was added back. | A flag counts only if it was written after the vault's current registration began. | `re_adding_a_removed_vault_does_not_revive_its_flags` |
| S1 (suspected) | The firewall extended its own storage lifetime only when a block happened, so in a quiet period it could expire and every payment would fail. | It is extended at deploy and on every `check`, which every vault payment calls. | `checks_keep_the_firewall_storage_alive` |
| S2 (low) | Anyone could drain the faucet's lifetime cap with fresh addresses, leaving it dead for judges. | The cap is per day. | `a_drained_faucet_works_again_the_next_day` |
| note | `cancel_change` and `approve_change` emitted no event, so a guardian wasn't told. | New `ChangeUpdated` event. | covered by the existing change tests |

**Mutation check.** Each of the 12 new rules above was broken on purpose, one at a time, in a scratch copy, and at least one test failed every time (12 of 12). This, and the other checks like it below, was done by hand: the exact changes weren't kept, so it can't be repeated from here.

**Not changed, by design or as known limits:**
- Reads don't extend the lifetime of accounts and holds; only writes do. An account untouched for 60 days needs a restore step before its next call. No money is lost.
- A guardian can approve a payment to *another* address they control. Only a payment to themselves is refused, and the docs say so.
- A held payment to an address that can't receive the token can't be released. The owner can still cancel it. No money is lost.

## App

The reviewer found no XSS, no committed secrets and no double-submission, and a clean clone builds. Eight bugs were reproduced or traced:

| # | Finding | Fix | Check |
|---|---|---|---|
| A1 (high) | Reloading while a set-up step was in flight left the visitor on an error that "Try again" couldn't fix: the step had already landed, and every set-up step can only happen once. | Each step treats "already done" answers (`AccountExists`, `ChangePending`, `TooSoon` with money already there, `NoChange` with Tolu as guardian) as done. Faucet and invite both settle before an error is shown. | e2e `setupreload`; the reviewer's script now shows set-up finishing |
| A2 (medium) | If Tolu's acceptance failed after the set-up sheet closed, the error went to the hidden sheet and the header said "Tolu is accepting…" forever. A reload while the phone rang left no call. | The sheet comes back with the reason and "Try again". A reload during the call always gives a missed call with "Call back". | e2e `ringreload` |
| A3 (medium) | If the automatic release failed once (for example, offline at that moment), it never retried, and the card stayed at 0:00. | Retries quietly after 3–8 s. "Not yet" (the ledger clock behind the phone's) is silent. | e2e `releaseoffline` |
| A4 (medium) | During an instant payment, the 4 s poll showed the old chain balance: $1,970 → $2,000 → $1,970. | Instant sends in flight count as pending, so the poll leaves the balance alone. | the reviewer's script now shows the balance only going down |
| A5 (a11y) | Choosing a payee or amount with the keyboard rebuilt the buttons and dropped focus to the page top. | Rebuilds restore focus to the button with the same id. The partner page's radar rows are reachable with the keyboard. | e2e `keys` |
| A6 (low) | A hold loaded after a reload was never noticed as gone if another tab settled it. | It gets a "first seen" time like any other hold. | code path |
| A7 (low) | On the partner page, a slow earlier answer could overwrite the latest one. | Only the latest question may answer. | code path |
| A8 (low) | If a read after a successful pause or block failed, the success was shown as an error. | Those follow-up reads can't fail the action. | code path |
| + | A damaged saved session blanked the page. | The saved session is checked, and a fresh one is started if it is damaged. | unit `saved sessions` |
| + | "Testnet hasn't confirmed yet" was shown as "Something went wrong". | Shown as it is: the payment may still land. | unit `slow ledger` |

**Not changed:** the Stellar SDK chunk is 639 kB (136 kB gzipped). Loading it lazily would speed up the first paint on phones. Measured performance is in [`performance.md`](performance.md).

## Soak test

[`apps/family/e2e/soak.cjs`](../apps/family/e2e/soak.cjs) runs three bots at once against real testnet. They fail the run on:
- a page error;
- "undefined", "NaN" or "[object Object]" on screen;
- a button stuck busy for over 2 minutes;
- input that runs as code;
- sideways scrolling;
- memory that keeps growing after forced garbage collection.

The three bots:
- **phone:** Pixel 7 at 4× slower CPU. It taps and double-taps anything, with Send, Undo, Block, Let it through and the call buttons favoured.
- **desktop:** as above, and it also resizes from 320 to 1440 px, goes offline, reloads, starts over, uses the keyboard and switches dark mode.
- **partner:** the partner page, with good, malformed and hostile input (script tags, 400-character strings, right-to-left marks, 1e30 amounts).

Its first 2-minute run found a real bug. When the vault refused a payment (for example, too many payments already paused), the app showed **"Something went wrong on testnet: [object Object]"**: the SDK reports a contract error as an object with an empty message. Contract refusals are now read from the simulation by code and shown in plain words, such as "Ada already has 20 payments paused…". Unit tests in `src/errors.test.js` cover this. On the final build, an 8-minute run passed: 1,318 actions and 20 reloads, including 13 sends, 17 undos, 11 blocks and 11 let-it-throughs on real testnet, with no page errors, no stuck buttons and no memory growth (heap +0.5 to +0.7 MB, not climbing). An earlier run of that build went off-site through the footer's "Source" link, which opened in the same tab and dropped the visitor out of the demo: it now opens in a new tab like every other external link.

## Security pass (second review, Dec 21)

After the review above, three more AI reviewers attacked the project, each from one angle:
- **contracts:** phishing, a rogue or impostor guardian, a captured admin, sock puppets, token quirks, storage expiry;
- **web app:** script injection, a lying RPC server, framing, the partner page as a fake trust badge;
- **keys, supply chain and CI:** git history, secret files, GitHub Actions, dependencies.

None of them found a way to move an owner's money without the owner's signature. Every real finding is fixed below. Fixing the contracts meant **another testnet deployment** (new IDs in `deployments/testnet.json`); `verify`, `seed`, `smoke` and the passkey run were all redone on it.

### Contracts

| # | Finding | Fix | Tests |
|---|---|---|---|
| P1 (high) | Phishing: up to half the balance went **at once** to a brand-new account, unseen by the guardian ("send half now"). | Any payment of at least $50 to an account no established family has paid waits the short, undoable pause (verified businesses excepted). | `a_new_recipient_gets_a_short_pause_for_real_amounts`, `half_the_balance_to_a_new_account_waits_and_the_guardian_sees_it`; on testnet: the $300 step in `smoke.mjs` |
| P2 (high) | Phishing: "make me your guardian" took effect at once for an owner with no guardian, and the new guardian could then wave the scam payment through. | A guardian can't approve a payment or a settings change early until they have held the role for `settings_delay`. They can still block at once. | `a_scammer_made_guardian_cannot_rush_their_own_payment`, `a_replacement_guardian_also_has_to_settle_in`; on testnet: `GuardianTooNew` in `smoke.mjs` |
| P3 (medium) | Phishing: with no guardian, "add me as a trusted payee, then pay me" skipped the pause; a trusted payee also skipped even a danger verdict. | Trusting a payee always waits `settings_delay`. A trusted payee still waits the short pause on a danger payment. | `trusting_a_payee_always_waits_even_without_a_guardian`, `trusted_payee_is_instant_unless_the_network_flags_them` |
| P4 (medium) | The guardian had no way to slow down their own removal (the docs implied a temporary veto that didn't exist). | `object_change`: once per change, the guardian adds one more delay. Never a veto. | `the_guardian_can_object_once_but_never_veto` |
| P5 (medium) | A captured council could wipe every flag a vault wrote in one call by removing it. | Removal stops new reports at once; old flags and vouches stop counting only after `role_delay`, announced by event. The vault can't be re-added meanwhile (`RoleRetiring`). | `removing_a_vault_voids_its_flags_only_after_the_public_delay` |
| P6 (medium-low) | Vouches from a removed (rogue) vault kept counting forever. | Vouches are stored with their vault and filtered like flags; dead ones are cleared to make room. | `vouches_from_a_removed_vault_stop_counting`, `dead_vouches_make_room_for_honest_ones`, `vouches_kept_per_recipient_are_bounded` |
| P7 (low-medium) | Families with no guardian met the "distinct guardians" rule for free. | All guardianless families share one "no guardian" id, so together they count once. | `guardianless_families_vouch_only_once_together` |
| P8 (low) | An impostor made guardian could block honest payments to smear shops and lock the owner's stake. | **Not changed, on purpose.** Gating a new guardian's blocks broke the core story: Tolu's first block, seconds after accepting, no longer warned anyone (the end-to-end story test caught it). The damage is capped (one family's flag only pauses) and is listed in the threat model. | `a_brand_new_guardian_can_block_at_once` |
| P9 (low) | Re-adding a removed attester revived its old verifications. | Verifications record when they were made, and count only within the attester's current registration. | `re_adding_an_attester_does_not_revive_its_verifications` |
| note | `propose_admin` emitted no event. | New `AdminProposed` event. | — |

**Mutation check:** each of the 13 new rules was broken on purpose, one at a time; a test failed every time (after adding `dead_vouches_make_room_for_honest_ones`, the one survivor of the first run).

### Web app

| # | Finding | Fix | Check |
|---|---|---|---|
| W1 (high) | A lying RPC server could return a fake transaction "hash" containing script, which the page rendered and saved, and which could read the demo keys. Proven by the reviewer. | The app computes the hash itself and refuses a mismatching reply. Only a 64-hex hash ever becomes a link. | The reviewer's attack script, replayed on the fixed build: lie detected, nothing stored, no code ran |
| W2 (high) | The SDK took each contract's interface from the RPC unchecked, so a lying server could retype a field and inject script through the radar list. Proven by the reviewer. | The app trusts contract code only if its SHA-256 matches the hash pinned in `deployments/testnet.json`, and escapes every value it shows. | Replayed: the tampered code is refused and the radar shows "Couldn't load" instead; unit test "trusts contract code only if it matches the pinned hash" |
| W3 (medium) | No Content-Security-Policy. | Built pages carry a CSP: only the app's own scripts; connections only to the testnet RPC and Friendbot; no plugins, forms or base changes. `no-referrer` too. | Full set-up on the built app with zero CSP violations |
| W4 (medium) | The partner page said "Clear: send it" for any brand-new account, so a scammer could send `partner.html?addr=<scam>` as a "verified by Pause" badge. | "Clear: no warnings", "No warnings is not the same as safe", and an address from a link is labelled as such. New accounts now get "caution" for $50 or more (P1). | Replayed: $20 / $900 / $1,000,000 to a fresh account |
| W5 (low) | Nothing was checked before signing, so a lying server could pad fees. | Before signing: exactly one call, to the pinned contract and method, authorised only by the signer, fee capped (5 test XLM at first; 400 since Dec 22, see "Rent spike"). | Unit tests "before signing" |
| W6 (low) | The app could be framed by another site (clickjacking), and "Start over" discarded keys without asking. | It refuses to run in a frame and shows only "Open Pause in its own tab". "Start over" asks first. | Loaded in a frame: only the link is shown |
| W7 (low) | A test hook exposed the signing keys to the browser console. | The hook keeps only display state. | code |
| known | GitHub Pages shares one origin across an account's sites, so the demo keys in `localStorage` are only as safe as the account's other Pages sites. | Documented: throwaway testnet keys; a real wallet would use a passkey and its own domain. | `docs/threat-model.md` |

### Keys, supply chain and CI

| # | Finding | Fix |
|---|---|---|
| K1 | All three council keys were written to one file, readable by any local user. | One owner-only (0600) file per member, in an owner-only folder; the deployer key is 0600 too. On testnet one operator still holds all three (documented). |
| K2 | GitHub Actions pinned to tags, the CI token not limited, Pages permissions granted to the whole workflow, and the Stellar CLI downloaded unchecked. | Every action is pinned to a commit SHA; `permissions: contents: read` by default and Pages rights only on the deploy job; checkouts don't keep credentials; the CLI download is checked against a pinned SHA-256. |
| K3 | vitest 3 pulled in a dev-only package with a critical advisory. | vitest 5: `npm audit` reports 0 vulnerabilities (the shipped app had none either). |
| K4 | `.gitignore` covered only `.env`. | `.env*`, `*.pem`, `*.key`. |
| K5 | No security policy or dependency updates. | `SECURITY.md` and Dependabot for cargo, npm and Actions. |

Confirmed clean: no secret anywhere in the git history (all branches), deployment records hold only public data, the vault has no admin or upgrade path, the token issuer is locked, and the deployer key can do nothing after deploy.

### Checks on the final build (Dec 21)

| Check | Result |
|---|---|
| `cargo test` | 79 passed (vault 42, firewall 32, faucet 5); clippy and fmt clean |
| Mutation check of the 13 new rules | 13 of 13 caught |
| `npm test` (app) | 19 passed |
| `npm run verify` | 7 of 7 PASS on the new deployment |
| `npm run seed`, `npm run smoke`, passkey run | all passed on the new deployment |
| e2e story (390 px) | passed, no page errors; Tolu's block flags the scammer |
| e2e paths: undo, approve, offline, reload, setupreload, ringreload, keys, sizes | 8 of 8 PASS (approve now shows the settling-in countdown first) |
| Soak, 8 min, 3 bots | PASS: 1,285 actions, 21 reloads, no errors, memory steady (heap +0.6 MB) |
| The reviewers' attack scripts (fake hash, tampered contract code, framing, partner badge) | all blocked |
| CI (pinned actions, checksummed CLI) | green |

One finding was caught by the checks themselves: the first version of the "Let it through" countdown used the phone's clock, which runs a few seconds ahead of the ledger, so the button woke up just before the contract allowed it. It now keeps a 12-second margin.

### Property-based tests, passkey sign-in and the agent check (Dec 21)

| Check | Result |
|---|---|
| `cargo test` | 81 passed (vault 44, firewall 32, faucet 5); clippy and fmt clean |
| Property-based test of the vault (`money_moves_only_by_the_rules`) | 256 random plans of 1–80 steps by owners, guardians, proposed guardians and strangers; every money and permission rule is checked after every step |
| Does the random test reach everything? (`random_runs_reach_every_kind_of_step`) | all 15 kinds of step occur, guardian blocks and approvals included |
| Planted bugs (9 deliberate mistakes in the vault) | 9 of 9 caught. One ("a new guardian can approve at once") was missed at first; a start state with a just-accepted guardian was added and it is now caught 3 of 3 times |
| `npm test` (app) | 34 passed (new: checks before the passkey signs, saved passkey sessions, cancelled passkey prompts, resource padding) |
| `node scripts/check-recipient.mjs` on testnet | pharmacy $30 → pay (exit 0); new account $120 → ask_human (2); new account $20 → pay (0); flagged scammer $900 → refuse (3); bad input → error (1) |
| e2e story at 390 and 1280 px | passed, no page errors |
| e2e paths | 8 of 8 PASS |
| e2e passkey (`node e2e/passkey.cjs`, virtual authenticator) | 3 of 3 runs passed (5 in a row since the fix), 7 passkey signatures per run, no page errors |
| Soak, 5 min, 3 bots | PASS: 855 actions (phone 230, desktop 173, partner 452), memory steady |
| `npm audit` | 0 vulnerabilities |

The passkey end-to-end test found a real bug: the passkey library re-simulated each transaction without a resource margin and sent it itself, so about half of the passkey payments failed on the ledger ("resource limit exceeded"). The library now only signs the passkey part; the app re-simulates, adds its margin, re-checks the call and the fee, and sends.

Speed, previous build against this one, alternating, 4× CPU, frames over 33 ms: phone 0.16 / 0.17 / 0.39% against 0.30 / 0.17 / 0.17% (medians 0.17 and 0.17); desktop, 6 runs each, median about 0.35% against 0.39%, inside the previous build's own spread (0.26–0.69%). Taps 17–41 ms on both, with rare 50–63 ms on both. The passkey code (58 kB gzipped) loads only when someone chooses it.

### The first minute (Dec 21)

A first-time visit was recorded second by second on the live site. Before the change, the first 18 seconds were a set-up checklist that said nothing about scams. The first task was the everyday pharmacy payment. The network warning, which is the product's claim, first appeared at 43 s for a script clicking instantly, and about a minute or more for a person.

| Change | Check | Result |
|---|---|---|
| A live card on the set-up screen reads the shared firewall: "Bank Security Team" is flagged by 32+ families, and any wallet that asks is told Danger, with a note that most blocks come from our test runs | First-visit screenshots at 1, 2, 3 and 6 s, at 320, 390 and 1280 px | Claim on screen within 1–2 s at every size; above the fold from 390 px |
| The placeholder text has the same shape as the answer | Layout shift while the answer loads | The first version shifted (0.027); after the fix, 0.000 at 320, 390, 768 and 1280 px |
| Offline | RPC blocked | The card says the firewall didn't answer, without overclaiming; no page errors |
| README opens with a real screenshot of the block and a 60-second tour | | |
| Speed, previous build against this one, 4x CPU | 3 alternating phone runs, 1 desktop pair | Phone 0.17% against 0.18%, desktop 0.26% against 0.27%; start-up task about 20 ms longer |
| Regression checks | Unit tests, story at 390 and 1280 px, 8 paths, 2 passkey runs, 3-minute soak | All pass |

A second pass fixed what was still weak:

| Weakness | Change | Check | Result |
|---|---|---|---|
| On a 320×568 phone the word "Danger" sat below the fold | The verdict is now a coloured chip in the card's top row (red Danger, amber Caution, green Clear, grey "No answer"), with a reserved width so it doesn't move the card | Card position and height at 320, 360, 375, 390 and 430 px, before and after the answer | Chip bottom at 483 px on 320×568, so above the fold at every size; card height unchanged; layout shift 0.0000 at 320, 390, 768 and 1280 px |
| The story still took about a minute | The $30 pharmacy payment is filled in, so the first task is one tap ("Press Send below"); the scam call rings 1.2 s after it (was 2.2 s); on phones the paused card has a **Go to Tolu's phone** button so no one has to find the tab bar | Phone story run | The scripted block lands at about 33 s (was about 38 s) |
| An occasional layout shift (0.023) on phone runs | The vault re-read could replace the pending hold before our own submit returned, so the card lost its "Confirming…" line and then gained the explorer link. The re-read now keeps the pending flag until our submit finishes (the failure path still deletes the hold, so it can't get stuck) | 10 phone story runs | 10 of 10 at 0.000, no page errors |
| Speed | | 3 alternating pairs each, 4x CPU, previous build against this one | Phone 0.22% against 0.21% of frames over 33 ms (5–6 frames a run on both), desktop 0.25% against 0.24%: within run-to-run noise; taps 16–37 ms; 8 paths, 2 passkey runs and a 3-minute soak pass |


### The share moment (Dec 21)

The question: what would someone screenshot or send? Before this change, nothing was made to be shared. The block screen said the right thing, but it was a small card inside a phone mock-up, and a screenshot of it proves nothing (anyone can fake a screenshot, and it never updates).

The design: **a scam warning that can't be faked.** After Tolu's block flags the account, her card says "You stopped a $900 scam" and offers a red **Share the warning** button. What it shares is a link, `warn.html?a=<address>`, plus a picture for chats. The link carries only the address; the page asks the firewall live when it's opened. It shows *Danger* only if established families really blocked the account. If the network stops warning, the page says so (in grey, never "safe"). Phones get the system share sheet with the picture; desktops get a panel with the picture, the link, **Copy link** and **Save picture**. Chat apps show a preview image (`og-warning.png`); the app's own link has one too (`og.png`).

| Check | Result |
|---|---|
| Story test (390, 320 and 1280 px) now taps Share, checks the link holds only the address and the block's hash, checks the 1080×1350 picture, opens the link and expects *Danger* | Pass, no page errors |
| Warning page: the story's scam, the pharmacy (no warning), a brand-new account (caution, no scam advice), a mistyped address (checksum fails: "broken link", not a network error), offline, 320 px, dark mode | All as designed; no horizontal overflow, no page errors. The first version showed the full scam advice for a merely new account, a technical error for a mistyped address, and a stray "Ask again" button; all fixed |
| A fake link (threat model row 20) | The page says only what the firewall says; names come from the app's own list, never the link |
| Unit tests for the link and the share text | 38/38 |
| Smallest phone (320×568) | The "Blocked" message covered the button; the card now scrolls it clear |
| Speed, 3 alternating pairs against `main`, 4x CPU | The first version cost 230–390 ms on the Share tap (the picture was encoded again) and a layout shift (the card grew). Fixed: the picture is drawn once in idle time after the block (19–43 ms) and reused; the card was tightened to fit its old height. Final: Share tap 22–36 ms; layout shift 0.000; phone frames over 33 ms 0.29% against 0.21% (one or two more per run, from drawing the picture), desktop 0.29% against 0.26% |
| Paths, 2 passkey runs, 3-minute soak | Pass |

**What the soak test broke, and the fix.** The 3-minute soak run at 21:08 UTC had a bot block an unusual payment to the demo pharmacy. A block flags an account for 30 days and nothing can undo it (by design), so every visitor's step 1 turned from "sent at once" into "waits 2 minutes". Found by the next story run. Fixes: the soak test now cannot block anyone but the scam account (checked: a block on a pharmacy payment is stopped, on the scam it goes through); `scripts/new-pharmacy.mjs` set up a fresh pharmacy the same way the deploy script does ([tx](https://stellar.expert/explorer/testnet/tx/f4de1e5fda2c9ea10d73d54a014e365fa5ed954e44c1bee24a1b8fea05c79cc4)), and `npm run seed` gave it good standing (3 families, no longer new to the network); `npm run verify` passes. The old account is kept on the record (`retiredPayees`) and the radar names it as retired.

**Still weak:** any visitor can do what the bot did, by sending the pharmacy an unusual amount and then blocking it as Tolu. That is the product working as designed (one family's block is a warning), but in a shared demo it can spoil step 1 for later visitors. The recovery is one command; a contract change (for example, caution only after two families) would need a redeploy and is left as a decision. (Made the next day: see the next section.) Also unchanged and older than this work: at 320×568 the call screen shifts Ada's payee list once (layout shift 0.043 on `main` too).

## One family can't smear a business (Dec 22)

The soak incident above showed that one family's block could pause a business for every visitor for 30 days. The firewall rule is now: **one block warns about a stranger** (an account still new to the network), but **an account 3 established families already pay is paused only after blocks from 2 different families**. Danger still needs 3. The contracts can't be upgraded, so the vault, firewall and faucet were deployed again (new IDs in `deployments/testnet.json`), the pharmacy was given its good standing again by `npm run seed`, and the scam account's count started again from zero.

| Check | Result |
|---|---|
| `cargo test` | 86 passed (vault 45, firewall 36, faucet 5), including 4 new firewall tests and a vault test that plays it end to end: one block, the pharmacy still paid at once; a second family's block, paused. Clippy and fmt clean |
| The rule on testnet (`npm run rule`) | A fresh shop, never the demo pharmacy: known after 3 families pay it, 1 block and a $30 payment still goes at once, 2 blocks and the same payment pauses. Every transaction in `deployments/testnet-rule.json` |
| `npm run verify`, `npm run smoke`, `npm run seed` | All pass on the new deployment |
| The app | Tolu's card says "Now flagged … every wallet is warned" only when the block really puts a warning in front of wallets. A first block on a known business says it is on the shared record and that a second family's block is needed. 3 new unit tests mirror the contract rule (41/41) |
| Story test | 12 runs, 3 at a time (390, 360, 1280 px): 9 passed. The first 3 failed: two because the test still expected *Danger* on the warning link, while a fresh scam account with 1 or 2 blocks is rightly *Caution* (the test now accepts either), and one because of the race below. After the fix, 4 at once (320, 390, 768, 1280 px): all 4 pass, no page errors |
| Paths, 2 passkey runs, 3-minute soak | Pass. The pharmacy is still clear afterwards (`check-recipient`: pay, 0 flags) |

**Found on the way: two families' paused payments in the same ledger.** The first 3 story runs started at the same moment and one failed with "Something went wrong on testnet". The ledger said why: a paused payment is stored under the next pause number, and when two families' payments pause in the same few seconds, the second one's simulation listed a number the first had just taken, so the ledger rejected it. Nothing was lost (a rejected transaction changes nothing), and the app already simulated again once. Under 3 runs at once, once was not enough. The app now tries up to 3 times, with a short random wait between tries. With 4 runs at once, 2 of them hit the race and both went through on the next try. This was there before this change too (it is in the vault, not the new rule).

**The trade-off, said plainly.** A scam account that first buys good standing now needs 2 blocks to be paused instead of 1. Buying that standing takes 3 established families, each with its own guardian, a stake kept in its vault and payment history, each paying the scam account at least $50. (The audit of Dec 22 measured it: less a matter of money than of weeks. See "Good standing can be bought with patience" in the [threat model](threat-model.md).) And an unusual amount to a known account still waits, whatever the flags say (test: `one_flag_on_a_known_business_never_hides_an_unusual_amount`).

**Still weak:** two different visitors can still pause the demo pharmacy, on purpose, by each sending it an unusual amount and blocking it. That is the rule doing what it should; if it happens, `npm run new-pharmacy` makes a fresh one. The pause-number race could be removed for good with pause numbers per family instead of one counter for the whole vault. (Done in the audit of Dec 22.)

## A second wallet writes to the firewall (Dec 22)

A harsh technical-judge review said "every wallet on Stellar" was only a claim while one app was the only writer. **Pocket** (`contracts/pocket`) is a second wallet, written separately from the vault, that uses only the firewall's public `check` and `record_block`. It is a different product: one person, no guardian. The owner can cancel or report a paused payment. Its own anti-smear rule is that a report warns the network only about an account the network already doubted (new, or already flagged). So a clean shop can't be flagged from Pocket at all, even through a payment that was paused for being unusually large.

| Check | Result |
|---|---|
| Pocket's tests | 20 pass. They run it next to the real vault on one firewall: a block in either pauses payments in the other, the same person counts once across both wallets, removing Pocket voids its flags, the stake lock, the report limit, only the owner signs, and 40 random 60-step sequences where Pocket's token balance always equals its books and nothing is released early |
| Planted bugs | 6 bugs planted in Pocket one at a time (smear rule off, anyone cancels, early release, new owners count, no stake lock, cancel loses money): each was caught |
| On testnet (`npm run pocket`) | Deployed from a fresh key (no admin), registered by the council with 2 of 3 signatures, and active after the 60-second public delay. Bola's $900 to the scam account was paused as danger because of 20 blocks made in Pause; her report brought it to 21, from two wallets. Her report on a $1,500 payment to the pharmacy warned nobody. Every transaction is in `deployments/testnet-pocket.json` |
| `npm run verify` | Also checks Pocket's on-chain code against the local build, and that it is an active writer |
| The app | The warning page, the partner page and `check-recipient` read the record and say which wallets the blocks came through ("through Pause and Pocket"). The decision never depends on those names (unit-tested; 49/49 in all). The partner page explains how a wallet becomes a writer |
| Pause-number race | Pocket numbers pauses per owner, so the same-ledger race found earlier today can't happen in it |

**Said plainly:** we wrote Pocket and our council registered it. It proves that a second, differently designed wallet can plug in through the public interface and that warnings flow both ways. It does not prove that another company wants to.

**Found while testing it: the same race, with a passkey.** One passkey run, started alongside three story runs, failed with "Something went wrong on testnet: Transaction failed". The ledger had rejected Ada's $900 payment because another family's paused payment took its pause number first. Passkey payments had no automatic retry, because each try is another prompt. Now a rejected passkey payment is simulated again and Ada is asked once more, with a message saying testnet was busy and nothing was sent. Any rejection that still gets through says that in plain words instead of showing a transaction hash. Unit tests force the rejection (with a passkey: one more prompt, after the message; with a browser key: silent retry; other errors: no retry). Then 2 passkey runs, each alongside 2 story runs: all 6 passed, but none hit the race on testnet, so at that point only the unit tests had exercised the retry. (Later on Dec 22, a passkey run alongside two stories and the paths test did hit it: Ada was asked once more, and the payment went through.)

## Storage rent: an idle demo would have locked visitors out (Dec 22)

Found while costing mainnet. Contracts on Stellar pay rent for their storage. Ours top it up to 60 days whenever they are called, and the caller pays for the days since the last top-up. At testnet's current rate that is about 3 XLM a day for the vault's code. One of our retired vaults, idle since Dec 20, would have charged **4.6 XLM** to open. The app refuses to sign for more than 5 XLM, so after about two quiet days nobody could have opened a vault, and the message would have said the transaction "isn't the one this app asked for".

| Fix | Check |
|---|---|
| `npm run renew` prepays the instance, code, wallet roles and demo accounts' records to the network's 180-day maximum, so no visitor pays a top-up for about 120 days. `deploy` and `pocket` now do it too | On the idle vault: opening it went from 4.607 to 0.356 XLM (simulated before and after). On the live contracts: all 13 entries at 180 days, 825 test XLM, every transaction in `deployments/testnet-rent.json` |
| `npm run verify` fails if any shared entry has 75 days or less left | Passes: at least 179 days |
| If a fee is ever over the cap, the app says so ("Testnet asked for an unusually high fee …, so this wasn't signed. Nothing was sent.") | Unit-tested |

The contracts themselves are unchanged. On mainnet the same command is a scheduled job; see `docs/mainnet.md`.

## Connect your own wallet (Dec 22)

Until now every visitor used keys the app made. Now a visitor can sign for Ada with their own Stellar wallet: Freighter (browser extension) or Albedo (web wallet).

| Check | Result |
|---|---|
| The real Albedo site (`node e2e/wallet-real.cjs`, Pixel 7 profile) | Passes: account made in its own page, vault opened, Tolu invited, pharmacy [paid](https://stellar.expert/explorer/testnet/tx/0a3ec991fe207d163e3680cac65e4d0c049e1286c22578416fdd7c730e8ed2a6), $900 [paused](https://stellar.expert/explorer/testnet/tx/50b6830561f265bb36bac335cb9e95d92780443949f2970a18811bb1c643d4d3) and blocked |
| Stand-ins for both wallets (`node e2e/wallet.cjs`, extension at 1280 px, web at 320 px and 390 px) | Pass: not installed, wrong network, "no", closed window and changed transaction are each refused with the balance put back; then the story, a reload, an undo, coming back in the same browser (nothing to sign) and from another browser (new guardian after the wait) |
| Unit tests | 13 new, 62 in all |
| Everything else | Story, passkey and 8 paths pass on the same build |

**Found on the way: the pause-number race, now fixed at its cause.** With six test runs going at once, two connected-wallet runs and the passkey run stopped at the $900 payment with "testnet was busy". We didn't look up those three on the ledger; we reproduced the likely cause on purpose instead (below). A transaction must name every record it will write, and a paused payment writes the record of the vault's next pause number. If another family pauses first, that number is gone. The longer someone takes to approve in a wallet, the likelier that is, and asking again only restarts the race. The app now names the next 16 numbers too.

- On testnet, two other families took the numbers first, on purpose. Without the fix the payment was [rejected](https://stellar.expert/explorer/testnet/tx/5d6d5452300dc88150105715b7c09e5d65424c1bb989abcd5d4dc717100317de). With it, it [went through](https://stellar.expert/explorer/testnet/tx/96e82a2ca79edd98deb3f79ba8c3c0f780afead2b9f914c3ccba5e3b292a6925).
- It adds about 0.002 XLM to the fee of a paused payment.
- The first version also reserved numbers for undo, which doesn't need them, and that undo [failed](https://stellar.expert/explorer/testnet/tx/862ce93e0d1bbad39d02747c8cca2c48054ea9a1ad2c98e49f8992a5a4a4dc6c) for lack of declared CPU. Now only payments reserve, and the CPU is budgeted; both are unit-tested.
- Six runs at once again (both wallet stand-ins, the real web wallet, the passkey, the story and the 8 paths): all passed, with no retry. The wallet test also had a fault of its own, now fixed: on a second try it read the first try's message.

**Still weak:** the real Freighter extension has not been run, only a stand-in speaking its protocol. Safari has not been run.

## Rent spike on testnet (Dec 22, 2026)

New visitors could not finish set-up: "Testnet asked for an unusually high fee (5.6 test XLM)". Nothing in this repo had changed. All of testnet's stored data had just passed the network's 7.0 GB target, and above that target Soroban multiplies storage rent steeply. Opening a vault, which pays 60 days' rent for one record, went from 0.49 test XLM (ledger 6377812) to 8.3 within hours (and to 34 an hour later), over the app's own 5 XLM limit.

**First fix, the same hour:** the limit went to 400 test XLM. Test XLM is free and each account here starts with 10,000 of it, so on testnet the limit only has to stop an absurd fee. Mainnet has its own storage target and prices and would need a tight limit.

**Second fix, because the first runs out.** Testnet was growing by about 27 MB an hour. At that pace the fee would pass 429 XLM, the most an ordinary transaction's fee field can hold, within a day, and the SDK can't even assemble such a transaction. Past 150 XLM the app now lets Ada sign with a fee of 100 stroops, and Tolu's throwaway key in the same browser pays the real fee through a fee-bump transaction, whose field is far larger (`apps/family/src/fees.js`). The app's limit went to 4,000 test XLM.

| Check | Result |
|---|---|
| A fee-bump declaring 500 XLM, sent to testnet | Accepted; charged the real 7.2 XLM, all to the payer |
| The full story, the passkey story and both wallet stories with every fee forced through a fee-bump (`e2e/bigfee.cjs`) | Pass on testnet |
| Unit tests: the big fee is set aside, the signed call inside is unchanged, the limit still refuses | Pass |

**Third fix, to last past the deadline.** `npm run health` reads testnet's storage and works out the price ahead: opening a vault cost 88 test XLM on Dec 22 and, if testnet keeps growing by about 600 MB a day, will cost about 5,000 on Dec 29. A whole story costs roughly two and a half times that, more than one account's free 10,000.

- When the throwaway account that pays big fees runs short, it asks Friendbot for up to eight new accounts and merges them into itself, in one transaction. The visitor sees only a slightly longer wait.
- The app offers half as much again as the estimate instead of double (only the real price is charged), and its limit is now 60,000 test XLM a call, so opening a vault works up to a price of 40,000.
- The passkey wallet is now sent by the app instead of the passkey kit, so it takes the same route. Before the fee key signs, the app checks it is one new contract running the expected smart-account code, with that one passkey as its only signer and no policies. The kit then verifies the wallet's creation on the ledger, as before.
- The scripts share the same code (`apps/family/src/fees.js`), so `npm run renew` and `npm run seed` keep working too.

| Check | Result |
|---|---|
| Story, passkey and web wallet with testnet quoting 6,000 XLM a call (`FEE=6000`, `e2e/bigfee.cjs`) | Pass on testnet, with one top-up each |
| The same with 600 XLM a call: story, passkey, extension wallet | Pass on testnet, no top-up needed |
| Unit tests: tops up once with enough for the next call, never counts the same money twice, stops at its limit and says why, refuses a wallet with other code, a second signer, another verifier or a policy | Pass |

**Found on the way, and older than the spike.** Friendbot sometimes answers "timed out" for an account it did fill. Asked again, it now says "account already funded", which the app didn't recognise, so set-up stopped and blamed Friendbot. Both wordings now count as a yes, and a refused request is tried four times.

**What is left.** Deploying your own copy with `npm run deploy` uploads contract code, which is far larger than a visitor's record: about 6,500 test XLM in all on the morning of Dec 22 and 13,500 that afternoon, and growing at the same pace, so within days it would pass what the script can gather (80,000 at a time) and stop with a message saying so. (That evening testnet raised its storage target from 7 to 9 GB and the price fell to about 25 test XLM; at the current growth it fills up again in about three days.) The live demo and the app run from a clone don't need it: the deployed contracts have their rent paid for about 180 days.

## Accessibility, broken networks and odd input (Dec 22)

Checked by playing the whole story with the keyboard only, scanning every state with axe-core (WCAG 2.2 A and AA, plus its best-practice rules), and breaking the network in four ways: offline, never answering, server errors, and a Wi-Fi login page in the way.

| Found | Fixed |
|---|---|
| Keyboard focus was lost after Send, the phone ringing, Answer, Hang up and Block, and Tab reached buttons hidden behind set-up and the call | Focus goes to the next thing that matters; covered screens can't be reached; Escape closes the wallet chooser |
| Screen readers weren't told that a payment was paused, that Tolu had an alert, or what the caller was saying | All announced, and the caller's lines are read as they appear |
| Eight kinds of small text just under the 4.5:1 contrast rule | All at or above it, light and dark; high-contrast mode has visible edges |
| Large text pushed the page sideways and cut off the end of set-up | Buttons wrap and set-up scrolls, checked at 200% text and with wide text spacing |
| A returning visitor whose network was down saw "$0.00" and "Ada is still protected" | "Can't reach Stellar testnet. Ada's money is on the network… it isn't lost", a red sign, and automatic retries |
| A network that accepted requests but never answered left every page waiting for ever | Requests give up after 20 seconds and say so |
| If the connection dropped during a payment, the app said nothing was sent, though it might have been | It sends the same signed transaction again (which can't pay twice), looks for it on the ledger, and never claims to know what it can't |
| After a testnet wipe, the app kept looking for an account that no longer existed | It explains, and one button starts again |
| An amount picked before the account had loaded was never checked, so Send did nothing useful | It is checked as soon as the account loads |
| The warning page could show "Danger" to a screen reader before any answer came | No verdict can be read until the network gives one; a dropped connection keeps the last answer and its time |
| The partner page accepted a mistyped address and a negative amount, and called them clear | It checks the address's checksum and the amount, and says what is wrong |
| Someone could be talked into pasting a **secret key** into the address box | It is cleared at once, never sent, and the page says why that matters |
| Two established visitors blocking the demo pharmacy would have broken step 1 of the story for everyone for 30 days | Two spare pharmacies with the same standing; the app picks one without a warning. If all three are flagged, the story says so and still goes on |
| `npm audit`: one moderate advisory in a wallet library's dependency | Pinned to the fixed version; 0 left |

`e2e/a11y.cjs` passes at 390×844 light, 1280×900 dark and 320×568 dark. `e2e/errors.cjs` passes all its checks.

**Still weak:** automatic scans find only part of what a person would. No one has yet used this with a real screen reader (VoiceOver, TalkBack), and Safari hadn't been run when this was written (it was on Dec 23, on a real iPhone).

## When the app's own files don't load (Dec 23)

Our end-to-end tests, several at a time against the Vercel copy, made its automatic bot protection answer some of the app's files with 403. The page itself still loaded. The same can happen on any host, or on a bad connection.

| Found | Fixed |
|---|---|
| With one script refused, every page said "Checking…" for ever under a green "Live" sign | A short script written into the page itself (`src/boot.js`, allowed by its hash) notices, loads the page once more, and if that doesn't help takes back every "live", says what happened and links to the other copy |
| A file that never arrived left the same page | After 25 seconds it says the page is slow, and the notice goes when the file comes |
| A refused passkey or wallet-extension file was reported as "Can't reach Stellar testnet" | "Part of this page didn't load. Reload the page and try again" |
| "Try again" after a refused passkey file could never work: the app kept the failed attempt | It asks for the file again |

`e2e/errors.cjs` checks all of these. **Still weak:** the page can explain a refusal, not prevent it. We don't know how often the Vercel copy refuses an ordinary visitor.

## First try on a real iPhone, with a weak signal (Dec 23)

A team member played the story in Safari on an iPhone, on two bars of LTE. Pressing Send answered "Can't reach Stellar testnet right now". Testnet itself was closing ledgers normally at that minute, so the request most likely got lost on the way. The screenshot showed three problems:

| Found | Fixed |
|---|---|
| The app gave up after one lost request, before anything was sent | A read or a check that gets lost is asked again, up to three tries in about two seconds. They change nothing, so asking again is safe. A phone that knows it is offline is still told at once |
| On the second try the button said "Checking with the network…" while the old "Can't reach Stellar testnet" was still on screen | A new Send, Undo, Block or Let through takes the old message away |
| Safari's own toolbar turned the colour of the message, a white strip on a dark page | The message no longer slides across the edge of the screen, and an inner layer carries its colour. Confirmed on the same iPhone |

`e2e/errors.cjs` repeats the first two ("weak signal"): both checks failed on the version before, and pass now.

**The second try, on the fixed version, went all the way through,** with Face ID as Ada's key: set-up, [the $900 paused](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6), [Tolu's block](https://stellar.expert/explorer/testnet/tx/6a8ef2787eeee92f3a652ebbf0bea55a6f1962d212183328821317cf9a5f174d) and the share sheet. The first transaction carries the passkey's signature. Its client data names the site (`https://stellar-pause.vercel.app`), and its flags say the person was verified (by Face ID or the phone's code; the record doesn't say which, or on what phone). Its screenshots showed one more problem:

| Found | Fixed |
|---|---|
| While Ada still had to approve the $900 with Face ID, Tolu's phone said "You'll hear from Pause only if the network warns", as if nothing was happening | It says that Mum is making a payment the network wants paused, and that the alert appears there. If the payment fails, it goes back to the calm text. `e2e/states.cjs` checks both |

## Before submitting: new package advisories (Dec 24)

`npm audit`, clean on Dec 22, reported new advisories on Dec 24.

| Found | Fixed |
|---|---|
| Two in `axios`, which the Stellar SDK pins to 1.20.0 | An override moves only that package to 1.22.0, in `apps/family`, `scripts` and `spikes/passkey`. **The built app is byte for byte the same**: axios never reaches a visitor's browser |
| Several in `sharp` and `tar`, used only on the computer that draws the film | Moved to 0.35.6 and 8.0.2; the packages install and the voice files are the same. The film wasn't drawn again |

`npm audit` reports 0 in all four folders. After the change, the app's unit tests, the scripts' tests, `npm run verify` and `npm run health` pass.

**Still weak:** the Vercel address can refuse a robot even when it comes alone. On Dec 24 one automated visit, with nothing else running against that address, got a 403 for one of the app's files; the same visit had passed earlier that day. The iPhone run above used this address and went all the way through. Automated visits belong on the [GitHub Pages copy](https://modemola.github.io/Stellar/).
