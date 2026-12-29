# AGENTS.md

How to run, check and change this repository, for coding agents and anyone in a hurry. The [README](README.md) explains the product.

**Pause** holds a risky Stellar payment long enough for family to stop it, and records each block on a shared on-chain list that any wallet can check before paying. It runs on **Stellar testnet** with test money only.

## Run the demo

Needs Node 22+. No keys, wallet or `.env` file. From the top folder:

```sh
cd apps/family && npm ci && npm run dev    # http://localhost:5200
```

The page makes its own throwaway testnet accounts, so it needs internet access to `soroban-testnet.stellar.org` and `friendbot.stellar.org`.

Hosted copies, both published from `main`:

- https://stellar-pause.vercel.app/ (main address; its host can refuse automated visits)
- https://modemola.github.io/Stellar/ (the same files; use this one for automated visits)

## Check it

Each line starts from the top folder.

| Command | What it checks | Needs |
|---|---|---|
| `cd apps/family && npm ci && npm test` | The app's unit tests | Node |
| `cd scripts && npm ci && npm run verify` | On testnet: the contracts run the code pinned in `deployments/testnet.json`, the firewall admin is 2-of-3, the token issuer is locked. Also compares them with your own build, if there is one | Node, internet |
| `cd scripts && npm ci && npm run smoke` | Replays the whole story on testnet with fresh accounts (about 2 minutes) | Node, internet |
| `cargo test` | 201 contract tests | Rust through rustup |
| `./check.sh` | Everything the automatic checks run (10 to 15 minutes the first time) | Node, Rust, Stellar CLI 30+ |
| `./check.sh --chain` | The same, then `verify` against the contracts you just built | The same, and internet |

The browser tests, and what they need: [`docs/running.md`](docs/running.md).

## Contracts on testnet

| Contract | ID | Source |
|---|---|---|
| firewall | `CA753T5RGICWS6BAS4X7XXU2KHXRY7CXZZAIDFL5HZGSVIYUHA2SONLJ` | `contracts/firewall` |
| vault | `CDT64T6FRVMOTJB4XAZHKM56LKAOHKPG4FXTB235P3IOQG3ASYB2ILZX` | `contracts/vault` |
| pocket | `CCMRGES2TNKYUQHYAQXN5SXQWCVSKOAIKJWM2WLQFWTRRRKANNAAKD7M` | `contracts/pocket` |
| faucet | `CCD4C6A22Y4XF3C2LCV5GMZSMFW64USNO3MUBCWOKOPWFI467A22CY6E` | `contracts/faucet` |

`deployments/testnet.json` is the source of these. The transactions behind each claim: [`docs/proof.md`](docs/proof.md).

## What is not finished, or not real

- Testnet only. No contract of ours is on mainnet.
- No outside person or firm has audited it. The reviews were by separate AI agents.
- No other company's wallet uses the firewall. Pocket, the second wallet, is ours.
- We hold all three keys of the firewall's 2-of-3 admin.
- Almost all the families in the live count are our own test runs. One person outside the team has tried the app.
- Waiting times are shortened on testnet (2 and 10 minutes, instead of 1 and 24 hours).
- The story's characters, the "bank" and the call are made up. The payments and blocks are real testnet transactions.
- The browser-extension wallet was tested with a stand-in, not the real extension.

More: [`docs/threat-model.md`](docs/threat-model.md).

## Check an account before paying it

```sh
cd scripts && npm ci
npm run -s check-recipient -- GC42GCN2BPSPWHKE2GQBXXPQYD2VCKVS2PI4H52U7HVVHHWQKMX5JGNG 900
```

Read-only; prints one line of JSON. Exit code: 0 pay, 2 ask a human, 3 refuse, 1 couldn't check (don't pay). That address is the demo's scam account, so expect 3.

## When changing something

- Run `./check.sh` first. A contract change also needs a new deployment, or the hash check fails.
- Never commit keys. The scripts keep theirs in `.stellar/`, which git ignores.
- Don't block or flag the demo pharmacies on the shared testnet firewall: every visitor's story uses them.
- Don't run browser tests against the Vercel address.
- Keep every claim checkable, and update the README and `docs/` with the code.

The rest: [`CONTRIBUTING.md`](CONTRIBUTING.md).
