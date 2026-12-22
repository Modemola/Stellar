# Security

Pause runs on **Stellar testnet** with test money only. It has been reviewed by separate AI agents that hadn't written the code, but not by an outside person or a professional auditor, so don't put real value in it.

## Reporting a problem

Please open a [GitHub security advisory](https://github.com/Modemola/stellar/security/advisories/new) (private) rather than a public issue. Say what you found, how to reproduce it (a failing test is ideal: see `contracts/*/src/test.rs`), and what it lets an attacker do.

## What is promised

- Money in a vault moves only with its owner's signature. No admin, guardian, partner wallet, attester or RPC server can send it anywhere else.
- The vault has no admin and no upgrade path; the firewall can't be upgraded either.
- Each defence names what checks it, a test, an on-chain run or the code itself: see [`docs/threat-model.md`](docs/threat-model.md) for attacks, defences and the tests, and [`docs/review.md`](docs/review.md) for the review findings and fixes.

## Known limits

Listed honestly in [`docs/threat-model.md`](docs/threat-model.md) under "What is left": patient, well-funded sybils can still smear (at a locked cost); the testnet council's three keys are held by one operator; the demo app keeps throwaway testnet keys in the browser on a shared GitHub Pages origin.
