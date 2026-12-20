# Standing rules for this project

## Goal
We are entering **Stellar Hacks: Full Orbit** on DoraHacks
(https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).
Deadline: **Dec 30, 2026** (exact time and timezone: TBD — confirm on the DoraHacks page).
Prize pool $10K: 1st $3,000 · 2nd $2,000 · 3rd $1,250 · 4th $1,000 · 5th $750 · 6th–10th $400.
Build anything on Stellar, testnet or mainnet; no set theme.

The goal is to win, not to finish. A previous hackathon was lost to mediocrity. Average is failure here.

## Quality bar
- Before building anything big, think deeply and challenge the idea. If something is merely good, say so and propose better.
- Be honest: say when an idea, design or result is weak, and what would make it stronger.
- Work piece by piece: break each part down (UI, visuals, animation, motion, responsiveness, typography, wording, mechanics, engine, performance) and take it from a 10 to a 1000.
- Only improve, never damage: after every change, rerun the tests and the end-to-end checks, and say plainly what passed and what didn't.
- Nothing may lag: measure input latency and frame cost on a phone-speed CPU before and after visual or feature changes.
- Test as a real first-time user on a phone (several screen sizes) and on a desktop, offline and logged out too.
- Keep the judging criteria in mind: **TBD — paste from the DoraHacks page**. Every big decision should serve one of them.

## Working style
- Commit small, push to the working branch, and open a pull request when a milestone is ready; the user says "merge" when it should go to main.
- Keep README, submission text and demo plan in sync with what the product actually does.
- Explain things in plain words; the user is not always technical.

## Commands
- Contract tests: `cargo test`
