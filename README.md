# Pause, the scam firewall for Stellar

A payment pauses only when the network says the recipient is risky. The owner can undo, a guardian can block, and **every real block warns every wallet on Stellar**.

> Work in progress for Stellar Hacks: Full Orbit. This README lists only what is built and can be checked now.

## What works today (testnet)

| Piece | What it does | Proof |
|---|---|---|
| `firewall` contract | Shared scam-signal registry. `check(recipient, amount, typical, balance)` gives **clear / caution / danger** from: distinct families who blocked payments to that recipient (last 30 days), "new to the network" and "unusual amount for you". Only registered vaults can add flags. | [`CDOSVSZ4…22P6X`](https://stellar.expert/explorer/testnet/contract/CDOSVSZ4JC6QXDQQLMNSOUREHTXSADRG2IJ66KJJVEPCYYBSYXI22P6X) |
| `vault` contract | Holds money. Clear payments go at once; caution and danger payments wait; the owner can undo; the guardian can block (money returns, recipient gets flagged) or approve early; nobody acting means it goes through when the timer ends. | [`CCGCI3ZO…MPURY`](https://stellar.expert/explorer/testnet/contract/CCGCI3ZOV35BFTDWAMP2AD2FO65JX6XD23GUOHZURYMEDS2YMNKMPURY) |
| `faucet` contract | Hands out test dollars (USDP) so anyone can try it with no setup. It is the token's admin; no issuer key is kept. | [`CAGNG4RD…HMV7P7`](https://stellar.expert/explorer/testnet/contract/CAGNG4RD6VCFCHPY4BGOBUQEVGVVYBOBQAQOAMYW5IV75G3RA6HMV7P7) |

All contract IDs and deployment transactions: [`deployments/testnet.json`](deployments/testnet.json).

### The scam story, on-chain

[`scripts/smoke.mjs`](scripts/smoke.mjs) replays it with fresh accounts. The latest run is in [`deployments/testnet-smoke.json`](deployments/testnet-smoke.json):

1. Mum claims test dollars, opens a vault, deposits $1,240, and Tolu accepts being her guardian.
2. Mum pays the pharmacy $30, and it is **sent at once** ([tx](https://stellar.expert/explorer/testnet/tx/157364b0e10ca3edfc145784b156079907855e2abefa2cbfc6a65eb03f410a7c)).
3. A caller posing as her bank talks her into sending $900 to "Bank Security Team". The payment is **paused**: danger, because the recipient is new to the network and the amount is unusual ([tx](https://stellar.expert/explorer/testnet/tx/7b40a9aeb3c937df511243b50655c76c5d3af0b33150933b7af3f537f6e58c18)).
4. Tolu **blocks** it. The money is back with Mum and the recipient is flagged on the shared firewall ([tx](https://stellar.expert/explorer/testnet/tx/b69ecd62c4ae16afa99e34ff22bc7f77bdb61a95e1c79f45ceae62fe31a05d3a)).
5. A different wallet, which never saw Mum, calls `check` on that recipient and gets a **caution** verdict with 1 flag.

The testnet deployment uses short timers (2 min / 10 min) so the story fits in minutes. The contract tests use realistic values instead: 1 h / 24 h holds, and a family's block counts only after 2 completed payments and 7 days of history. The admin sets these with `set_config`.

## Run it yourself

Requirements: Rust (stable) with the `wasm32v1-none` target, [Stellar CLI](https://github.com/stellar/stellar-cli) 30+, and Node 22+.

```sh
cargo test                       # 39 contract tests
stellar contract build           # builds the three .wasm files

cd scripts && npm install
npm run smoke                    # replays the story against the deployed contracts
npm run deploy                   # optional: deploy your own copy (writes deployments/testnet.json)
```

## Why it is hard to game

The tests check each of these (`contracts/*/src/test.rs`):

- **Only real, escrowed, blocked payments create flags.** The block must come from a registered vault, be at least $50, and come from an *established* family. Brand-new or too-young accounts can't flag anyone.
- **One family counts once** per recipient, and flags fade after 30 days.
- **Flags only ever pause, never block.** A business flagged unfairly can be *verified* by a registered attester, which caps it at a short caution pause.
- **Guardians can't take money.** Only the owner's signature moves funds. A guardian can't approve a payment to themselves, and blocking only returns money to the owner.
- **Being talked out of protection is slow.** While there is a guardian, removing or replacing them, or trusting a new payee, waits out a delay the guardian can see. Large withdrawals are held too.
- **A trusted payee is still paused if the network flags them.**
- **Money is always accounted for.** A randomized test runs 300 mixed operations and checks after each one that the vault's token balance equals what owners hold plus what is paused.

## Repository

- `contracts/firewall`, `contracts/vault`, `contracts/faucet`: Soroban contracts (Rust, soroban-sdk 30)
- `scripts/`: testnet deploy and on-chain story
- `prototype/`: the clickable feel prototype (single HTML file)
- `spikes/passkey/`: proof that passkey smart-account wallets can sign vault calls on testnet (see `docs/spike.md`)
- `docs/plan.md`: plan and anti-gaming design
