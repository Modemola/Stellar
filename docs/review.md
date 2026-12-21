# Independent review and soak test (Dec 21)

Two reviewers that had not written the code each read one half of the project:
- one read the three contracts;
- one read the app, scripts and CI.

They worked read-only and proved what they could with their own failing tests. Separately, a soak test let bots use every screen at random on real testnet.

This page lists every real finding, the fix, and the test that now guards it.

## How to rerun the checks

```sh
cargo test                                          # 65 contract tests (51 before the review)
cd apps/family && npm test                          # 15 unit tests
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

**Mutation check.** Each of the 12 new rules above was broken on purpose, one at a time, in a scratch copy, and at least one test failed every time (12 of 12).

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

**Not changed:** the Stellar SDK chunk is 639 kB (136 kB gzipped). Loading it lazily would speed up the first paint on phones. Measured performance is in the README.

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
