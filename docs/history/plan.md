# Plan: Pause (stop a scammer once, warn every wallet that checks)

*The plan we worked from, last revised on Dec 20, 2026 (only its headline has changed since). What exists today is in the [README](../../README.md). Deadline **Dec 29** (DoraHacks countdown is the official clock).*
**Judging (official, /100):** Working product 30 · Innovation 25 · Market fit 25 · Code quality 20. Judges clone, build and run; unconfirmable claims count as not done; video optional.


> **Status on Dec 20:** ahead of schedule. Contracts (vault, firewall, faucet) are done with 51 tests, deployed and verified on testnet. The family app and partner page run the full story on testnet with an end-to-end test and phone-speed measurements. Passkey wallets are proven against the vault. Next: live link (GitHub Pages from `main`), real-user tests, demo video, submission text.

## The product in one line
**Every family's block protects every wallet on Stellar.**

A payment pauses only when the **network** says the recipient is risky. Your guardian can stop it, you can undo it, and every real block counts: one warns everyone about a new account, and two families' blocks pause even a known shop. Any Stellar wallet or payment company can plug in with one contract call.

## What we claim and prove
- **Risk-based pausing from network signals**: the pause triggers on what the network knows about the *recipient*, not on blanket rules for every new payee.
- **Hard-to-fake signals**: a flag counts only when a real guardian blocks a real paused payment, weighted by *distinct, established* families, fading over time.
- **Enforced on-chain at payment time** by a contract any wallet or payment company can call.

Holds, limits and guardians on their own aren't the claim; the network-driven, shared signals are.

## Architecture
Two Soroban contracts plus two web apps.

**1. `vault`: holds users' money and enforces the rules** (route decided in [`spike.md`](spike.md))
- Balances are kept inside the contract per owner (owner = any Stellar address: passkey smart account, normal wallet or demo key).
- `pay(owner, to, amount)` asks the firewall for a verdict:
  - **clear** → sent instantly;
  - **caution** → short hold (1h) + warning, owner can undo;
  - **danger** → 24h hold, guardian alerted, owner can undo, guardian can block or approve early, auto-release if nobody acts.
- Trusted payees go instant **unless the firewall flags them** (safety beats convenience).
- Protected settings (remove guardian, add trusted payee, raise limits) go through the same hold and alert the guardian.
- Guardians can block or approve. They **can never move funds**; tests prove it.

**2. `firewall`: the shared scam-signal registry**
- `check(recipient, amount, payer_context) -> Verdict { level, reasons[] }`: a read-only call any wallet can use.
- Signals:
  - **flagged by families**: weighted count of verified blocks in the last 30 days;
  - **new to the network**: recipient never paid successfully through Pause before;
  - **unusual for you**: amount ≫ your typical payment, or > 50% of your balance (vault supplies this context).
- `record_block(...)` is accepted **only from a registered vault, for a payment that was actually escrowed** (≥ a minimum amount) and blocked by that owner's guardian. A random caller can't add flags.
- `record_success(...)` from vaults: completed, unblocked payments slowly build a recipient's good standing.

**3. Family app** (from the prototype): scam call → pause → guardian block → radar ticks up, now **on testnet**, reading the radar from the firewall contract.

**4. Partner console**: a second, separate app playing "a payment company / another wallet". It integrates the firewall in about 10 lines (shown on screen and in README) and sees the *same* flagged account the family just blocked. This proves the network effect live.

## Anti-gaming design (the biggest risk; designed Dec 21, tested Dec 23)
| Attack | Defence |
|---|---|
| Scammer uses a fresh account every time | "New to the network" is itself a signal: fresh recipients get *caution* on large amounts |
| Rival flags an honest shop with fake families | A flag counts only for a real escrowed payment ≥ minimum, from an **established** owner (account age + completed payments in the vault), weighted per *distinct* family, and decaying over 30 days |
| Flag storm against a recipient | Flags only ever cause a **pause, never a block**. The worst case for an honest shop is a delay, with the reason shown and a decision still left to humans |
| Wrongly flagged business | **Verified recipient** status from a registered attester (e.g. a licensed payment company) caps them at *caution*; an appeal clears stale flags |
| Owner talked into removing protections | Settings changes are themselves paused + guardian alerted |
| Guardian turns malicious | Guardian can't move money; a block only returns money to the owner; owner can replace a guardian (delayed change) |

## Pre-mortem (still applies)

| # | Why we lost | What we didn't do |
|---|---|---|
| 1 | **Judges never felt the scam.** The video was a screen recording of forms. | No story, no stakes, no human. |
| 2 | **Judges couldn't try it.** It needed a wallet extension, testnet funding and two devices to see the guardian side. Most gave up in 30 seconds. | No zero-setup "try it now" mode. |
| 3 | **"It's just a timelock / multisig."** Judges filed it as a feature, not a product. | Never showed what's new: asymmetric rules, auto-release, no custody, attack-proofing. |
| 4 | **"Nobody wants to wait 24 hours."** The delay looked like friction. | Never showed that ~all everyday payments stay instant. |
| 5 | **The pause was dumb.** Every new payee was treated the same, real scams and new hairdressers alike. | No risk signals, no learning. |
| 6 | **A scammer could talk Grandma out of it.** "Remove your guardian", "add me as trusted", "raise your limit". A judge spotted it. | Security changes weren't protected by the same delay. |
| 7 | **The guardian alert felt fake.** It was a toast in the same browser tab. | No real notification reaching a real second phone. |
| 8 | **We burned 4 days fighting the new smart-account kit** and shipped half a product. | No timeboxed spike, no fallback decided early. |
| 9 | **"Would anyone use this?"** We had no answer. | Never put it in front of a real parent. |
| 10 | **The submission page was thin.** No architecture diagram, no contract links, no threat model. | Treated the write-up as an afterthought. |
| 11 | **We optimised for the wrong criteria.** We missed a stated requirement. | Never read the official judging rules. |
| 12 | **It looked like a template.** Small grey text; not something you'd trust with your mum's money. | No design system, no "hero moment", no accessibility for older eyes. |
| 13 | **It felt niche ("an app for old people").** | Didn't frame it as protection for everyone, with a guardian as an option. |


## Fixes ranked by impact per day (re-ranked for the firewall version)
| Rank | Fix | Criterion | Impact /10 | Days | Impact/day |
|---|---|---|---|---|---|
| 1 | Name + one-line tagline (above) | In, MF | 4 | 0.1 | 40 |
| 2 | **Judge-proof run path**: fresh clone → 3 commands → works; live link; contract IDs + explorer links | WP | 10 | 0.5 | 20 |
| 3 | CI (fmt, clippy, contract tests, web build/tests) + green badge | CQ | 6 | 0.3 | 20 |
| 4 | "What's new" section + market-fit write-up (UK 50:50 APP refunds, $7.7B elder fraud, payment companies as buyers) | In, MF | 7 | 0.5 | 14 |
| 5 | Real-user test with 5 people, documented with consent | MF | 7 | 0.5 | 14 |
| 6 | Protected settings changes paused + alerted | In, CQ | 7 | 0.5 | 14 |
| 7 | **Firewall contract**: verdicts, verified blocks, weights, decay, verified recipients | In | 10 | 1 | 10 |
| 8 | **Zero-setup demo** on testnet: one link, Mum + Tolu side by side, auto-funded demo keys | WP | 10 | 1 | 10 |
| 9 | **Partner console** + "10-line integration" | In, MF | 8 | 1 | 8 |
| 10 | Anti-gaming tests (each attack in the table is a test) + invariants | CQ, In | 8 | 1 | 8 |
| 11 | Passkey sign-in (if the Dec 21 test passes) | WP, MF | 6 | 1 | 6 |
| 12 | Design pass carried over from the prototype (it's already measured and smooth) | WP, MF | 6 | 1 | 6 |
| 13 | Stellar Registry publish + verified-source badge | CQ | 5 | 0.5 | 10, if time |
| 14 | 2-minute video (optional) | MF | 4 | 0.5 | last |
| — | *Cut:* muxed deposit addresses, phone push alerts, cash in/out, AI agent mode, AI coach, multi-language, social recovery, mainnet | | | | |

## Day-by-day (deadline Dec 29)
| Day | Date | AI assistant builds | You do |
|---|---|---|---|
| 1 | Mon Dec 21 | Passkey test (timeboxed ½ day). Write contract interfaces + anti-gaming spec. Start `vault` | Check the deadline time and your eligibility; line up 5 testers for Dec 26–27 |
| 2 | Tue Dec 22 | `vault` complete: pay / hold / undo / block / approve / auto-release / protected settings; tests | Read the anti-gaming table in plain words; push back on anything that feels off |
| 3 | Wed Dec 23 | `firewall` complete; anti-gaming tests; CI; **testnet deploy** | — |
| 4 | Thu Dec 24 | Family app on testnet (prototype design, real contracts, demo keys); **live link** | Try it on your phone |
| 5 | Fri Dec 25 | Radar from on-chain data; polish (light day) | Christmas |
| 6 | Sat Dec 26 | Partner console + 10-line integration; performance re-check on slow CPU | User tests #1–3 |
| 7 | Sun Dec 27 | Passkeys (if the test passed); fixes from user tests; README, diagram, "what's new" section, threat model, market fit | User tests #4–5 |
| 8 | Mon Dec 28 | **Feature freeze.** Judge simulation on a fresh clone. Optional video. PR → you say "merge" | Optional voice-over |
| 9 | Tue Dec 29 | Buffer only | **Submit on DoraHacks early in the day** |

**Rule:** at the end of every day the product works end to end, even if rough. Nothing is half-built overnight. If a day slips, cut from the bottom of the ranked list, never the run path, tests or README.
