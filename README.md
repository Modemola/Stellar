# Pause, the scam firewall for Stellar

A payment pauses only when the network says the recipient is risky. The owner can undo, a guardian can block, and **every real block warns every wallet on Stellar**.

> Work in progress for Stellar Hacks: Full Orbit. This README lists only what is built and can be checked now.

## What works today (testnet)

| Piece | What it does | Contract |
|---|---|---|
| `firewall` | Shared scam-signal registry. `check(recipient, amount, typical, balance)` gives **clear / caution / danger** from: distinct families who blocked payments to that recipient (last 30 days), "new to the network" and "unusual amount for you". Only registered vaults can add flags. | [`CBCKM7CO…S7AYGE`](https://stellar.expert/explorer/testnet/contract/CBCKM7COY54324MRS2U3LF67QUFJESWKGJS4NBD2YWWXJUSKCJS7AYGE) |
| `vault` | Holds money. Clear payments go at once; caution and danger payments wait; the owner can undo; the guardian can block (money returns, recipient gets flagged) or approve early; nobody acting means it goes through when the timer ends. Its rules are fixed at deploy. | [`CAUPQBEV…G7F7TWQ`](https://stellar.expert/explorer/testnet/contract/CAUPQBEVKH6ZG5DDQXLW5VO5AQ3RHHEBQQI7EUUFVMAMXDK3YG7F7TWQ) |
| `faucet` | Hands out test dollars (USDP) so anyone can try it with no setup. It is the token's admin; no issuer key can mint. | [`CDIG2DEW…ZMSHNPH`](https://stellar.expert/explorer/testnet/contract/CDIG2DEWOFU56DKDOU3UESPWPTH5BE3OVBI4H5JSAJ4Z5PRO5ZMSHNPH) |

All contract IDs and deployment transactions are in [`deployments/testnet.json`](deployments/testnet.json).

### The scam story, on-chain

[`scripts/smoke.mjs`](scripts/smoke.mjs) replays it with fresh accounts. The latest run is in [`deployments/testnet-smoke.json`](deployments/testnet-smoke.json):

1. Mum claims test dollars, opens a vault, deposits $1,240, and Tolu accepts being her guardian.
2. Mum pays the pharmacy $30, and it is **sent at once** ([tx](https://stellar.expert/explorer/testnet/tx/730b550f68f2c01be93edb36118f04d27a82016359cf6704777c95f7603076f8)).
3. A rival makes a **brand-new account** and has its "guardian" block a $900 payment to the pharmacy, trying to smear it. The block is **ignored**: the pharmacy gets 0 flags, because a family with no history can't flag anyone ([tx](https://stellar.expert/explorer/testnet/tx/68d1fd0c6d6632dd6f53b590af2271e58b24aa1aff93f477034b5ab0e92c4858)).
4. A caller posing as her bank talks Mum into sending $900 to "Bank Security Team". The payment is **paused**: danger, because the recipient is new to the network and the amount is unusual ([tx](https://stellar.expert/explorer/testnet/tx/16bb5dc1cf4fb489649ebadb1cd4489613f70989109b449aee04025d547cda09)).
5. Tolu **blocks** it. The money is back with Mum, and since her family now has history, the recipient is flagged on the shared firewall ([tx](https://stellar.expert/explorer/testnet/tx/788d7520ee7fdd005f7d3642964cac895e234ee979676b7611ef42ec41a0e750)).
6. A different wallet, which never saw Mum, calls `check` on that recipient and gets a **caution** verdict with 1 flag.

### Passkey wallets work with the vault

A passkey smart-account wallet signs open, deposit, invite guardian, pay and withdraw against the deployed vault, in a real browser with a virtual authenticator. Every transaction is in [`deployments/testnet-passkey.json`](deployments/testnet-passkey.json); how to rerun it is in [`docs/spike.md`](docs/spike.md).

### Testnet clocks

**Every rule is switched on in the testnet deployment.** Only the clocks are scaled down so the story fits in minutes:

| Rule | Testnet | Realistic (used in the contract tests) |
|---|---|---|
| Caution pause / danger pause | 2 min / 10 min | 1 h / 24 h |
| Settings-change delay (with a guardian) | 10 min | 24 h |
| A family's block counts after | 1 payment + 1 min | 2 payments + 7 days |
| A new vault or attester counts after | 1 min | 7 days |

## Run it yourself

Requirements: Rust (stable) with the `wasm32v1-none` target, [Stellar CLI](https://github.com/stellar/stellar-cli) 30+, and Node 22+.

```sh
cargo test                       # 44 contract tests
stellar contract build           # builds the three .wasm files

cd scripts && npm install
npm run smoke                    # replays the story against the deployed contracts (~1.5 min)
npm run deploy                   # optional: deploy your own copy (writes deployments/testnet.json)
```

To check that the deployed contracts are this code, compare `sha256sum target/wasm32v1-none/release/*.wasm` with `wasmHashes` in `deployments/testnet.json`. They match, and each contract's wasm hash is also shown on its explorer page.

## Why it is hard to game

The tests check each of these (`contracts/*/src/test.rs`):

- **Only real, escrowed, blocked payments create flags.** The block must come from a registered vault, be at least $50, and come from an *established* family. Brand-new or too-young accounts can't flag anyone.
- **One family counts once** per recipient, and flags fade after 30 days.
- **Flags only ever pause, never block.** A business flagged unfairly can be *verified* by a registered attester, which caps it at a short caution pause.
- **Guardians can't take money.** Only the owner's signature moves funds. A guardian can't approve a payment to themselves, and blocking only returns money to the owner.
- **Being talked out of protection is slow.** While there is a guardian, removing or replacing them, or trusting a new payee, waits out a delay the guardian can see. Large withdrawals are held too.
- **A trusted payee is still paused if the network flags them.**
- **Money is always accounted for.** A randomized test runs 300 mixed operations and checks after each one that the vault's token balance equals what owners hold plus what is paused.
- **The tests can catch real mistakes.** Eleven safety rules were each broken on purpose, one at a time, and a test failed every time.

## What the admin can and can't do

The firewall has one admin key, which today is the deployer's. It is meant to become a multisig of partner wallets. The contract limits that power:

- The admin **can't write flags**. Only registered vaults can.
- A **new vault or attester becomes active only after a public delay**, announced by an on-chain event, so everyone can see it coming.
- **Removing a vault cancels every flag it wrote**, and removing an attester cancels its verifications. One bad partner can be cut out cleanly.
- **Handing over the admin role takes two steps**: the current admin proposes, and the new one accepts.
- **The vault has no admin at all**, and **no contract can be upgraded**. Nobody, including us, can shorten the pauses or change the rules after deploy.

The full list of attacks and what still isn't solved is in [`docs/threat-model.md`](docs/threat-model.md).

## Repository

- `contracts/firewall`, `contracts/vault`, `contracts/faucet`: Soroban contracts (Rust, soroban-sdk 30)
- `scripts/`: testnet deploy and on-chain story
- `prototype/`: the clickable feel prototype (single HTML file)
- `spikes/passkey/`: passkey wallet tests on testnet (see `docs/spike.md`)
- `docs/plan.md`: plan and anti-gaming design
