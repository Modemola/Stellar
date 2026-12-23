# Standing rules for this project

## Goal
We are entering **Stellar Hacks: Full Orbit** on DoraHacks
(https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).
Deadline: **Dec 29, 2026**; the DoraHacks countdown is the official clock (exact time TBD — check the countdown). Late = rejected.
Official rules: last updated Dec 9, 2026 (summary below).
Prize pool $10K: 1st $3,000 · 2nd $2,000 · 3rd $1,250 · 4th $1,000 · 5th $750 · 6th–10th $400.
Build anything on Stellar, testnet or mainnet; no set theme.

The goal is to win, not to finish. A previous hackathon was lost to mediocrity. Average is failure here.

## Product
**Pause: stop a scammer once, warn every wallet that checks.** A payment pauses only when there's a warning sign: other families blocked the recipient, it's a brand-new account, or the amount is unusual for the payer; the owner can undo, a guardian can block, and every real block counts: one warns every wallet about a new account, and two families' blocks pause even a known shop. Contracts: `vault` (money + holds) and `firewall` (shared signals). Our claim is the network-driven, hard-to-fake signals any Stellar wallet can enforce; holds and guardians on their own are not the claim. Don't name other wallets or products in the pitch. Full plan: `docs/plan.md`.

## Quality bar
- Before building anything big, think deeply and challenge the idea. If something is merely good, say so and propose better.
- Be honest: say when an idea, design or result is weak, and what would make it stronger.
- Work piece by piece: break each part down (UI, visuals, animation, motion, responsiveness, typography, wording, mechanics, engine, performance) and take it from a 10 to a 1000.
- Only improve, never damage: after every change, rerun the tests and the end-to-end checks, and say plainly what passed and what didn't.
- Nothing may lag: measure input latency and frame cost on a phone-speed CPU before and after visual or feature changes.
- Test as a real first-time user on a phone (several screen sizes) and on a desktop, offline and logged out too.
- Keep the judging criteria in mind. Every big decision should serve one of them. Judges **clone, build and run** the repo and score /100:
  - **Working product — 30** (also the tie-breaker)
  - **Innovation — 25**
  - **Market fit — 25**
  - **Code quality — 20**
- **Claims the judges can't confirm count as not done.** Every README/submission claim needs proof: contract IDs, transaction hashes, explorer links, test commands.
- Submission requirements: public source repo; runs on Stellar testnet or mainnet with contract IDs or tx hashes; clear run instructions or a live link. Demo video optional.
- Only work done Dec 14–29 counts; **the repo as it stands at the deadline is what's judged**, so the final code must be merged to `main` before then.
- Never: hidden/misleading content aimed at judges, fake on-chain evidence, multiple accounts, committed secrets or private keys (testnet included).

## Working style
- Commit small, push to the working branch, and open a pull request when a milestone is ready; the user says "merge" when it should go to main.
- Keep README, submission text and demo plan in sync with what the product actually does.
- Explain things in plain words; the user is not always technical.

## Commands
- Contract tests: `cargo test`
