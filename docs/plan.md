# Pre-mortem and build plan — Pause

*Dec 20, 2026. Deadline **Dec 29** (DoraHacks countdown is the official clock).*

**Judging (official, /100):** Working product 30 · Innovation 25 · Market fit 25 · Code quality 20. Judges clone, build and run; unconfirmable claims count as not done; video is optional.

## Pre-mortem: "Results are out. We didn't place. Why?"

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

## The 1000x idea: from a lock to an immune system
A pause protects one person. A **shared, on-chain scam registry** protects everyone:
when any guardian **blocks** a payee, that address gets a public warning score. The next Pause user who tries to pay it sees *"3 families blocked this account this week"* before they even send. Every block makes the network smarter.

Because it lives on Stellar's public ledger, it's **an open anti-scam layer any Stellar wallet can query**, a public good for the ecosystem rather than a walled garden. This changes the pitch from "a safer wallet" to "**the scam firewall for Stellar**".
Abuse control: warnings are weighted by how many *distinct* guardians blocked, decay over time, and only ever *warn*. They never block a payment on their own.

## Fixes ranked by impact per day of work
*Re-ranked against the official criteria (WP = Working product, In = Innovation, MF = Market fit, CQ = Code quality).*

| Rank | Fix | Criterion | Impact /10 | Days | Impact/day |
|---|---|---|---|---|---|
| 1 | Name + one-line tagline | In, MF | 4 | 0.1 | 40 |
| 2 | **Judge-proof run path**: fresh clone → 3 commands → works; live link on GitHub Pages; contract IDs + explorer links in README | WP | 10 | 0.5 | 20 |
| 3 | CI on GitHub (fmt, clippy, contract tests, web build + tests) with a green badge | CQ | 6 | 0.3 | 20 |
| 4 | Timeboxed spike: passkey smart account vs own vault contract; decide by end of Dec 21 | WP | 8 | 0.5 | 16 |
| 5 | Smart defaults: trusted payees and small amounts are instant | MF | 7 | 0.5 | 14 |
| 6 | Security changes (add trusted payee, raise limit, remove guardian) go through the delay + alert | In, CQ | 7 | 0.5 | 14 |
| 7 | Real-user test with 5 people, documented with consent → market-fit evidence | MF | 7 | 0.5 | 14 |
| 8 | Market-fit write-up: who pays, why now, evidence ($7.7B), diaspora wedge, wallet SDK model | MF | 6 | 0.5 | 12 |
| 9 | **Zero-setup demo**: one link, split screen "Grandma \| Daughter", demo accounts funded automatically (no keys in repo) | WP | 10 | 1 | 10 |
| 10 | Security tests: invariants ("guardian can never move funds", "held funds always return or release") + property tests | CQ | 7 | 0.75 | 9 |
| 11 | **Shared scam registry** + risk warnings (new account, big share of balance, blocked by others) | In | 9 | 1.5 | 6 |
| 12 | Design system + hero "pause" animation + large-text accessibility | WP, MF | 7 | 1.5 | 5 |
| 13 | 2-minute story video (optional per rules; helps judges grasp it fast) | MF | 4 | 0.5 | 8 → done last |
| 14 | Per-user deposit addresses on one contract via **muxed contract addresses** (Protocol 30) so relatives can fund a Pause account from any wallet | In, MF | 6 | 0.5 | 12 |
| 15 | Publish to **Stellar Registry** with a reproducible build + "verified source" badge | CQ, WP | 5 | 0.5 | 10 |
| — | *Cut:* real phone push alerts (judges test on one screen; split view covers it), cash in/out via anchor, AI-agent mode, AI scam coach, multi-language, social recovery, mainnet | | | | |

Framing (13) costs nothing and goes into every piece of writing: *"Protection for everyone; a guardian if you want one."*

## Day-by-day plan (deadline Dec 29)

| Day | Date | Claude builds | You do |
|---|---|---|---|
| 0 | Sun Dec 20 | Plan; enable testnet access; contract design; start spike | Check the countdown's exact deadline time; check you meet the eligibility rules (18+, not in a sanctioned region, crypto legal where you live) |
| 1 | Mon Dec 21 | **Spike → decision by evening.** Contract core: holds, undo, block/approve, auto-release, trusted payees, instant limits | Line up 5 test users for Dec 26–27 |
| 2 | Tue Dec 22 | Protected security changes, scam registry, invariant tests, CI; **testnet deploy** | Suggest/approve a name |
| 3 | Wed Dec 23 | Web app: sign-in, send / undo / hold screens | — |
| 4 | Thu Dec 24 | Guardian side, split-screen demo, auto-funded demo accounts, **live link up** | Try it on your phone |
| 5 | Fri Dec 25 | Risk warnings in the send flow (light day) | Christmas |
| 6 | Sat Dec 26 | Design pass + hero animation; phone/desktop/slow-CPU tests | User tests #1–3 |
| 7 | Sun Dec 27 | Fix what users found; README, diagram, threat model, market-fit section | User tests #4–5 |
| 8 | Mon Dec 28 | **Feature freeze.** Judge simulation: fresh clone on a clean machine, follow README exactly. Optional video. PR → you say "merge" | Record voice-over (optional) |
| 9 | Tue Dec 29 | Buffer only. | **Submit on DoraHacks early in the day** |

**Rule:** at the end of each day the app works end to end, even if it's rough. Nothing is half-built overnight.

## Notes from the organisers' inspiration list (Dec 20)
- Pause isn't on their "already built a lot" list (shielded pools, x402 paywalls, agent registries/marketplaces, ZK KYC gates, proof-of-reserves, game clones).
- Their closest prompt, "agent wallet with real limits", will be common; we mention an agent mode only as future work.
- "A sharp, working mild project beats an unfinished moonshot": our scope rule.
- Folded in: "No seed phrase, no fees" (already core), "One contract, a million deposit addresses" (#14), "Name it and prove it" (#15). All three are checked in the Dec 21 spike.
