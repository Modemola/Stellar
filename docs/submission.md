# Submission text (DoraHacks BUIDL)

Keep this in sync with the README. Every claim here links to something a judge can check.

---

## Pause: one family's block warns every wallet on Stellar

**One line:** A payment pauses only when the network says the recipient is risky. The owner can undo it, a guardian can block it, and every real block warns every wallet on Stellar.

### The problem

Scams don't break cryptography. They talk people into pressing Send. Once a push payment is sent, it is final. Older people are hit hardest: the FBI's Internet Crime Complaint Center counted **$2.8 billion** lost to crypto scams by people over 60 in 2024, more than any other age group ([report coverage](https://www.theblock.co/amp/post/351746/fbi-says-americans-over-60-lost-nearly-3-billion-to-crypto-scams-in-2024)).

Regulators are already moving that loss onto payment firms. Since 7 October 2024, UK payment providers must refund authorised push-payment scam victims up to £85,000, with the **cost split 50:50 between the sending and the receiving firm** ([Payment Systems Regulator](https://www.psr.org.uk/news-and-updates/latest-news/news/psr-confirms-its-decision-on-app-scams-reimbursement/)). A firm that can see a scam account before the money moves saves real money.

### What we built

Two Soroban contracts and an app, live on testnet:

- **`firewall`**: a shared registry that any wallet can ask about a recipient before a payment. It answers *clear*, *caution* or *danger*; the strongest signal wins. Its signals are hard to fake:
  - how many distinct, established families blocked a real escrowed payment to that account in the last 30 days;
  - whether the account is new to the network (fewer than 3 established families, with different guardians, have paid it at least $50). A real amount to a new account always waits a short, undoable pause, so "send half now to this new account" can't go out instantly;
  - whether the amount is unusual for this payer.
- **`vault`**: holds a family's money. Clear payments go at once. Risky ones wait (2 min / 10 min on testnet; 1 h / 24 h in the realistic settings the tests use). The owner can undo. The guardian can block or let it through. When a guardian blocks, the money comes back and the firewall is told. The vault has no admin and no upgrade path.
- **The family app**: the full story with zero setup, in your browser.
  - While it sets up, a live card reads the shared firewall: the scam account in the story is already flagged, and any wallet that asks is told *Danger*.
  - Ada pays her pharmacy; it goes straight through.
  - A fake "bank" calls and gets her to send $900; it pauses.
  - Her daughter Tolu blocks it on her own phone.
  - She shares the warning: a link anyone can open, which asks the firewall live, so the warning can't be faked or go stale, plus a picture for chats.
  - A different wallet now sees the warning.
  - Optional: Ada signs with a **passkey** (Face ID, fingerprint or a security key) instead of a browser key. Her vault is then owned by a passkey smart account, and every one of her actions asks for the passkey.

  The count of families shown is real: each is a block on the shared firewall. Most come from our own automated test runs, and every visitor's block adds to it.

### What's new

Holds and guardians alone are not the idea. The idea is the **network signal**: a block in one family's vault becomes a warning in every wallet, and it is built so a scammer can't cheaply fake it or wash it away.

- Only real, escrowed, blocked payments create flags, and only from established families with money at stake.
- One family counts once. So does one guardian, even one who guards many sock-puppet families.
- Faking costs real money and is limited: a family can warn the network at most 3 times a month, and each counted block locks its stake for 30 days. Making a scam account look "known" takes 3 established families, not a dust payment.
- Flags only ever pause a payment, never block it. A wrongly flagged business can be verified, which caps it at a short caution pause.
- The shared registry stores hashes of families and guardians, not addresses.
- The firewall admin is a 2-of-3 multisig. It can't write flags. A new vault only counts after a public delay. Removing a vault voids every flag it wrote, after the same public delay, so even a captured admin can't silently clear a scammer.
- Phishing-resistant settings: trusting a payee always waits a delay, a guardian can object once to their own removal, and a scammer who talks their way into becoming the guardian can't let anything through early.

Any Stellar wallet can enforce the signal with about 10 lines of code. The partner page in the app shows them.

**AI agents too.** An agent that pays on its own can be talked into paying a scammer by a web page or a message. `npm run check-recipient -- <address> <amount>` gives it the same signal: read-only, one line of JSON, and the exit code is the decision (pay, ask its human, or refuse). The partner page runs the same rule live.

### Proof (all checkable)

- **The demo's pharmacy and its "Bank Security Team" scam account are testnet accounts our own deploy script created** ([pharmacy](https://stellar.expert/explorer/testnet/tx/f4de1e5fda2c9ea10d73d54a014e365fa5ed954e44c1bee24a1b8fea05c79cc4), [scam account](https://stellar.expert/explorer/testnet/tx/b75e05bb0706cd2658cdca217a66f411b89c9be42f5ff5cc8d2dc96cbd70e113)). They only receive money, and their keys were thrown away once they were set up, so no one can move money out of them. **The pharmacy was replaced on Dec 21:** our own soak test blocked a payment to the first one, and a block flags an account for 30 days with no way to undo it (by design). [`scripts/new-pharmacy.mjs`](scripts/new-pharmacy.mjs) set up a fresh one the same way and `npm run seed` gave it good standing again; the old account is listed under `retiredPayees` in `deployments/testnet.json` and shows in the radar as "retired". The soak test now can't block anyone but the scam account.

- Contract IDs: firewall `CAIOKK7Q7XDGW7J3LI7HJWQZ764LKBVJP3IW6XGUCEBPZQIEHHHGMNEX`, vault `CAENYACXRYONL5LFFCC6R3MKPWCEX26Z7H6XGN3GVMJKAMOIVZAYWMFU`, faucet `CBY2PVY3A273NIWCXXLFMJMA3E5L6CPSPAUCEBAJ6EADMYIIFEJPOFOZ`. Explorer links and deployment transactions are in the README and `deployments/testnet.json`.
- `npm run verify` reads the chain and confirms:
  - the deployed wasm matches this repo;
  - the admin is a 2-of-3 multisig;
  - the token issuer is locked.
- `npm run smoke` replays the whole story with fresh accounts. Its transactions are in `deployments/testnet-smoke.json`.
- Passkeys in the app: `node e2e/passkey.cjs` plays set-up, a payment, the scam pause and block, a reload and an undo with a passkey wallet on testnet (7 passkey signatures, counted by the authenticator). The earlier standalone test: `deployments/testnet-passkey.json`.
- `cargo test`: 81 contract tests. They include property-based tests: 256 random sequences of up to 80 steps by owners, guardians, strangers and the clock. After every step they check the token ledger: the vault owes exactly what it holds; only the owner spends; only the current, settled-in guardian lets money through; pauses never end early; settings wait the delay. Nine bugs planted on purpose were each caught by these tests alone, and 41 safety rules broken one at a time were each caught by the suite.
- An independent review, a security audit (contracts, web app, keys and CI) and a soak test with bots on testnet: every finding, fix and test is in `docs/review.md`. Money moves only with the owner's signature; the web app checks every transaction before signing and trusts contract code only if it matches pinned hashes.
- The app has end-to-end tests on testnet:
  - the main story;
  - undo, approve, reload (also mid-set-up and mid-call), offline, keyboard only, and the pause running out (also while offline);
  - screens from 320 px to 1440 px.
- Performance at phone CPU speed: taps paint in under 40 ms, and fewer than 0.3% of frames are slow.

### Run it

```sh
cd apps/family && npm ci && npm run dev    # open http://localhost:5200
```

**Live app:** https://modemola.github.io/Stellar/ (and what another wallet sees: https://modemola.github.io/Stellar/partner.html). Built from `main` by `.github/workflows/pages.yml`; the end-to-end tests pass against it.

### Who would use it, and why they'd pay

**Families** use it for free. An older parent keeps their own money, and a grown-up child is their guardian.

**Wallets and payment apps on Stellar are the buyers.** When their customer is scammed, they pay for it in refunds, support costs and lost trust. The UK refund rule above already splits each scam refund 50:50 between the sending and the receiving firm. That rule covers bank transfers, not crypto, but it shows where the cost is heading: onto the firms that could have seen the scam coming. A sending firm that sees a flagged account before the money leaves avoids the loss. A receiving firm that sees one of its own accounts being flagged can act before the money is cashed out.

**Adopting it is cheap.** Reading a verdict is one contract call, run as a free simulation, with no fee and no signature. The [partner page](https://modemola.github.io/Stellar/partner.html) shows the ~10 lines a wallet needs, and AI agents can use `check-recipient`. A wallet that also runs vaults for its users adds their blocks to the shared signal, so each wallet that joins makes the warnings better for every other wallet.

**Not proven yet:** no wallet or payment firm has integrated Pause, and no one outside the team has tested it yet.

### How it was built

Built with the help of an AI coding assistant (Claude Code); each commit it helped write says so in its message. Licensed under Apache-2.0. Check everything with one command: `./check.sh` (add `--chain` to compare the deployed contracts with this code).
