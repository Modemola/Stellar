# Pre-mortem and build plan — Pause

*Dec 20, 2026. Deadline Dec 30 (time/timezone TBD).*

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

| Rank | Fix | Solves | Impact /10 | Days | Impact/day |
|---|---|---|---|---|---|
| 1 | Get the official judging criteria & submission rules | 11 | 8 | 0.1 | 80 |
| 2 | Pick a strong name + one-line tagline | 3, 12 | 4 | 0.1 | 40 |
| 3 | Timeboxed spike: smart-account kit vs our own vault contract; decide by end of Dec 21 | 8 | 8 | 0.5 | 16 |
| 4 | Smart defaults: trusted payees, small amounts and verified merchants are instant | 4 | 7 | 0.5 | 14 |
| 5 | Security changes (add trusted payee, raise limit, remove guardian) go through the delay + alert | 6 | 7 | 0.5 | 14 |
| 6 | Real-user test with 5 people (parents, relatives) → quotes for the video | 9 | 7 | 0.5 | 14 |
| 7 | Submission polish: README, architecture diagram, threat model, contract & explorer links | 3, 10 | 7 | 0.5 | 14 |
| 8 | **Zero-setup demo**: one link, pre-funded accounts, split screen "Grandma \| Daughter" on one device, works on a phone | 2 | 10 | 1 | 10 |
| 9 | **Story-driven 2-minute video** (scam call → pause → block → money back → the network learns) | 1 | 10 | 1 | 10 |
| 10 | Security tests: invariants ("guardian can never move funds", "held funds always return or release") + property tests | 6, 3 | 6 | 0.75 | 8 |
| 11 | Real alerts to the guardian's phone (installable web app push, Telegram bot as fallback) | 7 | 7 | 1 | 7 |
| 12 | **Shared scam registry** + risk signals (brand-new account, large share of balance, blocked by others) | 5, 3 | 9 | 1.5 | 6 |
| 13 | Design system + the hero "pause" animation + large-text accessibility | 12 | 8 | 2 | 4 |
| — | *Cut unless ahead:* cash in/out via anchor (3.3), AI-agent spending mode (2.7), AI "is this a scam?" coach (2.7), multi-language (3), social recovery (2), mainnet deploy (needs real funds) | | | | |

Framing (13) costs nothing and goes into every piece of writing: *"Protection for everyone; a guardian if you want one."*

## Day-by-day plan

| Day | Date | Claude builds | You do |
|---|---|---|---|
| 0 | Sun Dec 20 | Plan; contract design; start spike | Paste judging criteria + deadline time; approve testnet network access; think about names |
| 1 | Mon Dec 21 | **Spike** (passkey smart account vs own vault). **Decision by evening.** | Line up 5 test users for Dec 27–28 |
| 2 | Tue Dec 22 | Contract: holds, undo, guardian block/approve, auto-release, trusted payees, instant limits | — |
| 3 | Wed Dec 23 | Contract: protected security changes, scam registry; full tests + invariants; testnet deploy | Review the threat model in plain words |
| 4 | Thu Dec 24 | Web app: passkey sign-in, sponsored fees, send / undo / hold screens | — |
| 5 | Fri Dec 25 | Guardian side, split-screen demo mode, pre-funded demo accounts | (Christmas — rest) |
| 6 | Sat Dec 26 | Real alerts; risk warnings in the send flow | Try it on your phone; tell me what's confusing |
| 7 | Sun Dec 27 | Design pass + hero animation; phone/desktop tests; performance on slow CPU | Run user tests #1–3 |
| 8 | Mon Dec 28 | Fix what user tests found; README, diagram, threat model | User tests #4–5; collect quotes |
| 9 | Tue Dec 29 | Video script + screen captures; submission text; final end-to-end checks | Record voice-over / phone footage |
| 10 | Wed Dec 30 | **Buffer only.** Submit by morning. | Submit on DoraHacks |

**Rule:** at the end of each day the app works end to end, even if it's rough. Nothing is ever half-built overnight.
