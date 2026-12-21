# Pause, the scam firewall for Stellar

A payment pauses only when the network says the recipient is risky. The owner can undo, a guardian can block, and **every real block warns every wallet on Stellar**.

> Work in progress for Stellar Hacks: Full Orbit. This README lists only what is built and can be checked now.

## Try it

**Live app: https://modemola.github.io/Stellar/** (open it on your phone; nothing to install).

The family app runs the whole story on **Stellar testnet** with zero setup. Your browser makes two throwaway test accounts (Ada and her daughter Tolu), so there's no wallet and no sign-up.

```sh
cd apps/family && npm ci && npm run dev     # then open http://localhost:5200
```

1. Ada's vault is opened and funded on testnet (~15 s, each step linked to the explorer).
2. **Ada pays her pharmacy $30.** The network says *clear*, and it's sent at once.
3. **The phone rings.** "Your bank" tells her to move $900 to a "safe account". She sends it. The network says *danger* (the account is new to the network and the amount is unusual), so the payment **pauses**.
4. **Tolu's phone** reads the pause from the chain. She taps **Block**: the money goes back to Ada, and the scam account is **flagged for every wallet**. The count shown is the real number of families who blocked it, across everyone who has tried the app (shown as "32+" once it reaches the cap below).
5. **"What another wallet sees"** plays a different wallet that never saw Ada. One tap checks the scam account, the pharmacy, or a brand-new random account against the shared firewall, live. It shows the ~10 lines of code any wallet needs.

A three-step strip at the top ("The network checks", "Risky payments pause", "One block warns every wallet") lights up as the story reaches each step.

## What's on testnet

| Piece | What it does | Contract |
|---|---|---|
| `firewall` | Shared scam-signal registry. `check(recipient, amount, typical, balance)` returns **clear / caution / danger**, and the strongest signal wins. The signals: distinct families who blocked payments to that recipient (last 30 days), "new to the network", and "unusual amount for you". Only registered vaults can add flags. | [`CBYDLGXX…TXLIA5AS`](https://stellar.expert/explorer/testnet/contract/CBYDLGXX66ZDXRQ5PUPNZFLGBBUR4NSTSGLKNKPCT2N64PRETXLIA5AS) |
| `vault` | Holds money. Clear payments go at once; risky ones wait. The owner can undo; the guardian can block (money returns, recipient is flagged) or approve early; if nobody acts, the payment goes through when the timer ends. No admin, and its rules are fixed at deploy. | [`CDYPTX3D…H5J5TS754`](https://stellar.expert/explorer/testnet/contract/CDYPTX3D7RLBVUNHUPIQGXAUZWLE2G75ID4AXP4KMBIIGLBH5J5TS754) |
| `faucet` | Test dollars (USDP) for anyone. `fund_vault` puts them straight into a vault in one transaction. It is the token's only minter: the issuer account is locked. | [`CAW4G3RY…FT7ZHZON`](https://stellar.expert/explorer/testnet/contract/CAW4G3RYLJLWHAEXQHY7MJTNPFEON4ZRGOWI5CSJEU4J7UJUFT7ZHZON) |

All IDs and deployment transactions are in [`deployments/testnet.json`](deployments/testnet.json).

**Check the deployment yourself:** `stellar contract build && cd scripts && npm ci && npm run verify`. It reads the chain and confirms that:
- each deployed contract runs exactly the wasm built from this repo;
- the firewall admin is a **2-of-3 multisig** account;
- the token issuer is **locked**;
- the vault is registered with the firewall.

### Proof, transaction by transaction

- [`scripts/smoke.mjs`](scripts/smoke.mjs) replays the story with fresh accounts. Latest run: [`deployments/testnet-smoke.json`](deployments/testnet-smoke.json). It covers:
  - a $30 payment [sent at once](https://stellar.expert/explorer/testnet/tx/f594b994d4c7f4f3defdec0c13880f9cb3bf12b4f70f3b6e7fe18bfef437348b);
  - a brand-new sock-puppet account [trying and failing](https://stellar.expert/explorer/testnet/tx/3298eb8d825296f13ad0d854f3b92c9758f67854794007a693c3dbb4b7665ce1) to flag the pharmacy;
  - the $900 scam payment [paused as danger](https://stellar.expert/explorer/testnet/tx/d515b5bbe2ea26c876a914fa22cd4e9aa8a078966a1192185038909bfa373cfa);
  - Tolu's [block, which flags the scammer](https://stellar.expert/explorer/testnet/tx/a7ece3b75f5ad1cfb55b9124b083d7e4096179c1ff57a8626ed145dc24af687b);
  - a second wallet's `check` seeing the flag.
- **Passkey wallets work with the vault.** A passkey smart-account wallet signs open, deposit, invite guardian, pay and withdraw in a real browser. Every transaction is in [`deployments/testnet-passkey.json`](deployments/testnet-passkey.json); see [`docs/spike.md`](docs/spike.md) for how to rerun it.
- **The app's end-to-end test** ([`apps/family/e2e/story.cjs`](apps/family/e2e/story.cjs)) plays the story as a first-time visitor against testnet, at phone and desktop sizes. [`e2e/paths.cjs`](apps/family/e2e/paths.cjs) covers the other paths a real user hits: undo, guardian lets it through, reload mid-pause, going offline during set-up, the pause running out on its own, and screens from 320 px to 1440 px.

### Testnet clocks

**Every rule is on in the testnet deployment**; only the clocks and amounts are scaled down so the story fits in minutes:

| Rule | Testnet | Realistic (used in the contract tests) |
|---|---|---|
| Caution pause / danger pause | 2 min / 10 min | 1 h / 24 h |
| Settings-change delay (with a guardian) | 10 min | 24 h |
| A family's block counts after | 1 payment, 10 s, $100 kept in the vault | 2 payments, 7 days, $200 kept |
| A new vault or attester counts after | 1 min | 7 days |

## Run everything

Requirements: Rust (stable) with the `wasm32v1-none` target, [Stellar CLI](https://github.com/stellar/stellar-cli) 30+, Node 22+.

```sh
cargo test                        # 51 contract tests
stellar contract build            # the three .wasm files

cd scripts && npm ci
npm run verify                    # the deployment matches this repo (see above)
npm run smoke                     # replays the story on testnet (~1 min)
npm run deploy                    # optional: deploy your own copy

cd ../apps/family && npm ci
npm run dev                       # the app, at http://localhost:5200
npm run build && npm run preview  # production build, at http://localhost:5201
node e2e/story.cjs                # end-to-end on testnet (needs Playwright + the preview running)
PERF=1 node e2e/story.cjs http://localhost:5201/ 390 844   # same, at phone CPU speed, with frame and tap timings
node e2e/paths.cjs                # undo, approve, reload, offline, screen sizes
node e2e/paths.cjs http://localhost:5201/ release   # the 10-minute pause running out (about 11 min)
```

## Why it is hard to game

The tests check each of these (`contracts/*/src/test.rs`):

- **Only real, escrowed, blocked payments create flags.** The block must come from a registered vault, be at least $50, and come from an *established* family: one with payment history, account age, and money kept in its vault. Brand-new accounts can't flag anyone.
- **One family counts once, and so does one guardian.** A person guarding many sock-puppet families adds one flag, not many. Flags fade after 30 days.
- **The strongest signal wins.** A flag can never make a risky payment look safer.
- **Storage is bounded.** The firewall keeps the 32 newest blocks per account and drops older ones, so the app shows "32+" from there on. Danger needs only 3.
- **Flags only ever pause, never block.** A business flagged unfairly can be *verified* by a registered attester, which caps it at a short caution pause.
- **Good standing is as hard to fake as a flag.** "Known to the network" counts *distinct established* families who paid the recipient.
- **Guardians can't take money.** Only the owner's signature moves funds. A guardian can't approve a payment to themselves, and blocking only returns money to the owner.
- **Being talked out of protection is slow.** While there is a guardian, removing or replacing them, or trusting a new payee, waits out a delay the guardian can see. Large withdrawals are held too.
- **Money is always accounted for.** A randomized test runs 300 mixed operations and checks after each one that the vault's token balance equals what owners hold plus what is paused.
- **The tests catch real mistakes.** 16 safety rules were each broken on purpose, one at a time, and a test failed every time.

## Who controls what

- **Vault:** no admin and no upgrade path. Nobody, including us, can shorten the pauses or change the rules after deploy.
- **Firewall:** its admin is a **2-of-3 multisig** account (see `npm run verify`), meant to be partner wallets. The contract limits that admin:
  - it **can't write flags**;
  - a new vault or attester only counts **after a public delay**;
  - **removing a vault voids every flag it wrote**;
  - handing over the admin role takes two steps;
  - the code can't be upgraded.
- **Token:** the classic issuer account is locked, so only the faucet contract can mint, up to its cap.
- **Privacy:** the shared firewall stores **hashes** of families and guardians, not their addresses.

What is still not solved, and why, is in [`docs/threat-model.md`](docs/threat-model.md).

## Performance

Measured with Playwright through the whole story on testnet, CPU throttled 4× to phone speed. Single runs vary a lot (testnet replies land at different moments), so these are medians of several runs, alternating with the previous build to compare fairly (`PERF=1 node e2e/story.cjs`):

| | Phone 390×844 (3 runs) | Desktop 1280×900 (3 runs) |
|---|---|---|
| Frames over 33 ms | 0.13% (previous build 0.13%) | 0.21% (previous build 0.17%) |
| Tap to next paint | 17–33 ms | 18–32 ms |
| Layout shift (CLS) | 0.000 | 0.000 |
| Long tasks | ~250 ms SDK start-up at page load (before any input) | same |

On desktop the latest build drops about one more slow frame per run than the one before it (5–6 frames out of roughly 2,500, against 4–5): that is within the run-to-run spread, but it is not an improvement. Both builds show rare taps of ~100 ms when a tap lands while the Stellar SDK is decoding a reply. Each animation was also measured on its own, with no testnet, 5 times each at 4× CPU: the network ping, the warning wave, the pause card and the coin each drop **0 frames**. All motion uses transform and opacity only, and nothing animates while idle. The frosted phone tabs were measured too: scrolling under them at 4× CPU, 6 runs with the blur and 6 without, missed 0 frames either way (the blur is drawn by the compositor, which this test only partly sees, so it is kept to that one bar).

Each testnet transaction takes 3–6 s to reach a ledger. The app shows Ada's own actions at once and confirms them when the ledger closes. Each confirmed step links to the explorer. The app checks for the result every second (the SDK's default checks back at 1, 2.5, 4.75 and 8.1 s, so a payment that landed at 5 s showed at 8). Each transaction also declares a small resource margin (+1 KB written, +10% CPU, paid for in its fee): without it, about half of the test payments were rejected with "byte-write resources exceeds amount specified" and had to be sent twice. With both, 6 of 6 test payments confirmed on the first try in 4.9–6.4 s, where about half had needed two rounds and around 11 s.

Browsers: the build targets Safari/iOS 15.4+, Chrome 100+ and Firefox 100+. Newer CSS (`light-dark()`, `color-mix()`) is lowered at build time by Lightning CSS, with plain fallbacks where it can't be, and switching that on changed no computed colour, size or spacing on any of the 792 elements checked on both pages (light and dark, phone and desktop). Tested in Chromium only: Safari is checked by build targets, not by running it.

The app has also been run end to end with Playwright's Pixel 7, Galaxy S9+, iPhone SE and iPhone 14 Pro Max profiles (screen size, pixel density, touch taps; Chromium engine, not Safari): `DEVICE="Pixel 7" node e2e/story.cjs`.

## Repository

- `contracts/firewall`, `contracts/vault`, `contracts/faucet`: Soroban contracts (Rust, soroban-sdk 30)
- `apps/family`: the family app and the partner page (Vite, @stellar/stellar-sdk)
- `scripts/`: deploy, on-chain story, deployment verification
- `spikes/passkey/`: passkey wallet tests on testnet
- `prototype/`: the original clickable prototype
- `docs/`: plan, threat model, spike notes
