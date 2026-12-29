# Pause: stop a scammer once, warn every wallet that checks

[![Tests](https://github.com/Modemola/Stellar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Modemola/Stellar/actions/workflows/ci.yml) [![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue)](LICENSE)

**[Play it (about a minute)](https://stellar-pause.vercel.app/)** · **[Watch the film](https://stellar-pause.vercel.app/pause.mp4)** · [Run it](#run-it) · [How it works](#how-it-works) · [Proof](#proof) · [Documents](docs/README.md)

**"Do it now, while I'm on the line. And don't tell your family."** A fake bank has talked Ada into sending $900, and she presses Send. Normally that money is gone for good.

With Pause the payment waits. Her daughter Tolu taps **Block** on her own phone, and the money comes back. **That one tap also warns any other wallet that checks our shared scam list, a contract on Stellar, before it pays the same account.**

**Who it's for:** families where someone could be talked into a payment, and the wallets that serve them.

![Left: Tolu's phone after she blocks a $900 "Bank Security Team" scam: "You stopped a $900 scam. Your block joins 32+ families on Stellar", with a red "Share the warning" button. Right: the picture it shares: "DANGER. Don't pay Bank Security Team. Blocked by 32+ families on Stellar. Check it live: stellar-pause.vercel.app/warn.html".](docs/img/block.png)

*Real screens from the live app. Almost all of the 32+ families are our own test runs, and so are most of the ones in the live count.*

## The 60-second tour

No wallet, no sign-up, test money only. Every payment is a real Stellar testnet transaction.

1. Open **https://stellar-pause.vercel.app/**. While it sets up, a card shows what the shared list says right now about the scam account: **DANGER**.
2. Pay Ada's pharmacy (it goes at once), answer the fake bank's call, and send $900. It pauses.
3. Tap **Go to Tolu's phone**, then **Block**. The money comes back.
4. Tap **Share the warning**. Whoever opens the link sees the network's live answer, not the sender's word: [open one now](https://stellar-pause.vercel.app/warn.html?a=GC42GCN2BPSPWHKE2GQBXXPQYD2VCKVS2PI4H52U7HVVHHWQKMX5JGNG).
5. Tap **What another wallet sees**. A wallet that never met Ada gets the same warning.

Ada can also sign with a **passkey** (Face ID or a fingerprint) or with **your own Stellar wallet**; both choices are in the app.

*Doesn't open, or using automated tools? The same app is at https://modemola.github.io/Stellar/.*

## Run it

**The app** needs only Node 22+ and takes about a minute:

```sh
git clone https://github.com/Modemola/Stellar.git && cd Stellar/apps/family
npm ci && npm run dev       # open http://localhost:5200
npm test                    # over 110 unit tests, in a second terminal
```

**Everything** also needs Rust through [rustup](https://rustup.rs) and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30+. On Windows, use WSL or Git Bash. From the top folder:

```sh
./check.sh                  # every check, 201 contract tests included (10 to 15 minutes the first time)
./check.sh --chain          # the same, and the deployed contracts are exactly this code
```

Browser tests, replaying the story from a script and deploying your own copy: [`docs/running.md`](docs/running.md).

## How it works

```mermaid
flowchart LR
  A[Ada pays from her vault] --> F{Firewall:<br/>is this account risky?}
  F -- clear --> S[Sent at once]
  F -- caution or danger --> P[Payment waits]
  P -- Ada undoes it --> R[Money returns]
  P -- Tolu blocks it --> R
  P -- Tolu lets it through,<br/>or time runs out --> S
  P -- a block is recorded --> F
  W[Any other wallet] -- free check --> F
```

There is no server of ours: the money, the rules and the warnings are all on Stellar. Four contracts are live on testnet:

| Contract | What it does | On testnet |
|---|---|---|
| [`firewall`](contracts/firewall/src/lib.rs) | The shared scam list. Any wallet can ask about an account for free, and gets **clear**, **caution** or **danger**. | [`CA753T5R…`](https://stellar.expert/explorer/testnet/contract/CA753T5RGICWS6BAS4X7XXU2KHXRY7CXZZAIDFL5HZGSVIYUHA2SONLJ) |
| [`vault`](contracts/vault/src/lib.rs) | Holds a family's money and asks the firewall inside every payment, so no app can skip the check. | [`CDT64T6F…`](https://stellar.expert/explorer/testnet/contract/CDT64T6FRVMOTJB4XAZHKM56LKAOHKPG4FXTB235P3IOQG3ASYB2ILZX) |
| [`pocket`](contracts/pocket/src/lib.rs) | A second, separately written wallet on the same list. It is ours too: it shows another wallet can plug in, not that one has. | [`CCMRGES2…`](https://stellar.expert/explorer/testnet/contract/CCMRGES2TNKYUQHYAQXN5SXQWCVSKOAIKJWM2WLQFWTRRRKANNAAKD7M) |
| [`faucet`](contracts/faucet/src/lib.rs) | Gives out the test dollars. | [`CCD4C6A2…`](https://stellar.expert/explorer/testnet/contract/CCD4C6A22Y4XF3C2LCV5GMZSMFW64USNO3MUBCWOKOPWFI467A22CY6E) |

**Why the list is hard to fake**

- **Only real blocked payments count,** and only from families with a payment history and money at stake.
- **One person counts once,** however many accounts they guard.
- **One family can't smear a business.** One block warns about a stranger; a shop that families already pay needs blocks from two of them.
- **A warning only ever pauses a payment.** It never takes money, and a guardian can't either.

**What it uses from Stellar in 2026**

- **Address-bound signatures** ([CAP-71](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0071-02.md), Protocol 27, July): when Ada signs with a passkey, her approval is tied to her own account, so it can't be reused for another. [This Face ID payment](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6) carries one, and the app checks it before sending. We don't use the other half of CAP-71, delegated signing.
- **Protocol 30** (November): all four contracts are built with its SDK, soroban-sdk 30.1, and run on it.

Every rule and its test, and how Pause uses Stellar: [`docs/how-it-works.md`](docs/how-it-works.md). What it can't do yet: [`docs/threat-model.md`](docs/threat-model.md).

## Proof

| Claim | Check it |
|---|---|
| A $900 scam payment pauses, and one block returns it and records the warning | [Paused](https://stellar.expert/explorer/testnet/tx/f2e01c0bfc4ee695e56c28d24c3bb245471e6692943c8f75b9220e2caf785815), [blocked](https://stellar.expert/explorer/testnet/tx/a27dc885d4a9ebb5ef27e4d2ba936f32a1e818fbf705d156c94f96c604f6887a) |
| Blocks made in Pause protect a user of the second wallet | [Paused in Pocket](https://stellar.expert/explorer/testnet/tx/ba77d5f7a7ed12781fea2fccaca93b6ecc10255c6f82adb678b61a0a6cdad54d) |
| One family's block doesn't stop a known shop; a second family's does | [Still paid](https://stellar.expert/explorer/testnet/tx/d0bf3f556ec060dc0c2b6d511d127fea641938dd14721e32332a04ca9a3a2a75), [then paused](https://stellar.expert/explorer/testnet/tx/d324d3b3ec7af81e3e0680e26a85f4558aea0f760f24996b085693340d3fa55c) |
| It works with Face ID on a real iPhone | [$900 paused](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6) |
| The deployed contracts are this code | `./check.sh --chain` |

Every transaction, and the shorter waiting times used on testnet: [`docs/proof.md`](docs/proof.md).

## For AI agents

An agent that pays on its own can be talked into paying a scammer. Before it pays, it can run:

```sh
cd scripts && npm ci
npm run -s check-recipient -- GC42GCN2BPSPWHKE2GQBXXPQYD2VCKVS2PI4H52U7HVVHHWQKMX5JGNG 900
```

It needs no keys and costs nothing. The exit code is the decision: 0 pay, 2 ask a human, 3 refuse, 1 couldn't check (don't pay).

## Where it stands

- **Who would pay:** families use it free; wallets and payment apps are the buyers, because scams cost them refunds and trust. [The case, and the path to mainnet](docs/mainnet.md).
- **Testnet only, by choice.** A vault for family savings needs an outside audit first, and we have no funding for one yet.
- **Not proven yet:** no wallet company has integrated Pause, and [one person outside the team](docs/user-tests.md#results), someone close to us, has tried it.
- **Security:** nobody, including us, can change the vault's rules after it is deployed. The firewall has an admin that needs 2 of 3 keys and can't write warnings; on testnet we hold all three. [Separate AI agents](docs/review.md) that hadn't written the code reviewed it; no outside person or firm has. [Report a problem](SECURITY.md).

## What's in here

| Folder | What it holds |
|---|---|
| [`apps/family`](apps/family) | The app, the partner page and the warning page (Vite), with their browser tests in `e2e/` |
| [`contracts`](contracts) | The four Soroban contracts and their tests (Rust) |
| [`scripts`](scripts) | Deploy, verify, replay the story, `check-recipient` for agents |
| [`deployments`](deployments) | Contract IDs, code hashes and the transactions of each proof run |
| [`docs`](docs/README.md) | All the documents, with an index |
| [`film`](film) | The source of the demo film |
| [`prototype`](prototype), [`spikes`](spikes) | Early experiments, kept for the record; the app doesn't use them |
| [`check.sh`](check.sh) | Every check in one command |

Want to help? [`CONTRIBUTING.md`](CONTRIBUTING.md). Using a coding agent? [`AGENTS.md`](AGENTS.md).

Built for Stellar Hacks: Full Orbit, with the help of an AI coding assistant. Licensed under [Apache-2.0](LICENSE). The font is [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), © The Schibsted-Grotesk Project Authors, under the [SIL Open Font License 1.1](apps/family/src/fonts/OFL.txt).
