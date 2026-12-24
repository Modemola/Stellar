# Pause: stop a scammer once, warn every wallet that checks

**"Do it now, while I'm on the line. And don't tell your family."** A fake bank has talked Ada into sending $900, and she presses Send. Normally that money is gone for good. With Pause it waits, her daughter Tolu taps **Block** on her own phone, and the money comes back. **That one tap also warns any other wallet that checks our shared scam list, a contract on Stellar, before it pays the same account.** [Play it yourself in about a minute](https://stellar-pause.vercel.app/): no wallet, no sign-up, and every payment is a real Stellar testnet transaction. Or [watch the one-minute film](https://stellar-pause.vercel.app/pause.mp4); it also works with the sound off.

One family can't smear a business: a shop that families already pay needs blocks from two of them. Two separately written wallets share the list today, both ours ([proof](#proof)).

![Left: Tolu's phone after she blocks a $900 "Bank Security Team" scam: "You stopped a $900 scam. Your block joins 32+ families on Stellar", with a red "Share the warning" button. Right: the picture it shares: "DANGER. Don't pay Bank Security Team. Blocked by 32+ families on Stellar. Check it live: stellar-pause.vercel.app/warn.html".](docs/img/block.png)

*Real screens from the live app. Tolu blocks a $900 "bank" scam from her own phone, the money goes back to her mother Ada, and the account is flagged for every wallet that checks the shared firewall. Then she shares the warning: a link that asks the firewall live when anyone opens it. Almost all of the 32+ families in this picture are our own test runs, and so are most of the ones in the live count.*

**The 60-second tour**

1. Open **https://stellar-pause.vercel.app/**. Within about 2 seconds a card reads the shared firewall live and shows the verdict, **DANGER**: "Bank Security Team" is flagged by every family that has blocked it (almost all of them from our own test runs).
2. Play Ada's story (under a minute): press **Send** for the pharmacy (already filled in; it goes at once), answer the fake bank's call, send $900 (it pauses), then tap **Go to Tolu's phone** and **Block**.
3. Tap **Share the warning**. You get a link and a picture for any chat. Whoever opens the link sees the network's live answer, not the sender's word: [open one now](https://stellar-pause.vercel.app/warn.html?a=GC42GCN2BPSPWHKE2GQBXXPQYD2VCKVS2PI4H52U7HVVHHWQKMX5JGNG).
4. Tap **What another wallet sees**: a wallet that never met Ada checks the same account and gets the warning, and sees which wallets the blocks came through: Pause, and Pocket, our second wallet.

Contract IDs and transactions are in [What's on testnet](#whats-on-testnet). `./check.sh --chain` runs the contract and unit tests and confirms the deployed contracts are this code.

> Built for Stellar Hacks: Full Orbit. Every claim below links to a transaction, a contract or a command you can run.

## Try it

**Live app: https://stellar-pause.vercel.app/** (open it on your phone; nothing to install). Your browser makes two throwaway testnet accounts, Ada and her daughter Tolu, so there's no wallet and no sign-up. Every payment, undo and block is a real testnet transaction with an explorer link. **If it doesn't open, or you use automated tools, take the same app at https://modemola.github.io/Stellar/**: the first address's host can refuse automated visits. Both are published from `main` on every merge, and `npm run health` checks that they serve the same files.

- **Passkeys:** during set-up, tap **"Or let Ada sign with a passkey"**. Her vault is then owned by a passkey smart account (Face ID, fingerprint or a security key), and every one of her actions asks for it.
- **Your own Stellar wallet:** tap **"Use my own wallet"** and connect a browser-extension wallet (on a computer) or a web wallet (works on phones). Your account then owns the vault, and your wallet approves each of Ada's payments. Test money only.
- **AI agents:** the partner page's **"An AI agent asks first"** shows an agent checking each recipient before it pays (clear: pay; caution: ask its human; danger: refuse). Agents can run the same check from the command line ([below](#for-ai-agents)).
- **Locally:** `cd apps/family && npm ci && npm run dev`, then open http://localhost:5200.

The full walkthrough, step by step: [`docs/how-it-works.md`](docs/how-it-works.md).

## Who would use it, and why they'd pay

- **Families** use it for free. An older parent keeps their own money, and a grown-up child is their guardian.
- **Wallets and payment apps on Stellar are the buyers.** When a customer is scammed, the firm pays in refunds, support and lost trust, and regulators are moving that cost onto firms: since 7 October 2024, UK firms must refund bank-transfer scam victims up to £85,000, **split 50:50 between the sending and receiving firm** ([Payment Systems Regulator](https://www.psr.org.uk/news-and-updates/latest-news/news/psr-confirms-its-decision-on-app-scams-reimbursement/)). That rule covers bank transfers, not crypto, but it shows where the cost is heading.
- **Adopting it is cheap.** Reading a verdict is one free, read-only contract call: the [partner page](https://stellar-pause.vercel.app/partner.html) shows the ~10 lines a wallet needs. A wallet that also writes its users' blocks makes the warnings better for every other wallet.
- **On testnet by choice, until a grant pays for a safe launch.** Uploading to mainnet is cheap (about 68 XLM; once the contracts are built, `npm run mainnet-cost` asks it live). The outside audit a vault for family savings needs is not. The plan, the costs, the funding route and the risks: [`docs/mainnet.md`](docs/mainnet.md).
- **Not proven yet:** no wallet or payment firm has integrated Pause, and only one person outside the team, someone close to us, has tried it so far: on Dec 23 they played the whole story on their Android phone ([paused](https://stellar.expert/explorer/testnet/tx/f8f89734366e6407c196d1aa118dab98959af41dd29fe7d06cfa710addf1db03), [blocked](https://stellar.expert/explorer/testnet/tx/b0eec89428d836d2bdbf7e5c8379eefbf8c9673bbdba5be7fd235a8146149f09)) and shared the warning. "I almost got scammed, but the app helped me secure my funds," they told us; they'd trust it with real money 3.5 out of 5 ([notes](docs/user-tests.md#results)).

## How Pause uses Stellar

The money, the rules and the shared warnings are all on Stellar. Pause has no server: the app is a web page that talks to the network, and any other app can use the same contracts.

| Stellar feature | What it does in Pause | See it |
|---|---|---|
| **Contracts that call contracts** | Every payment from a vault asks the firewall *inside the payment itself*, so no app can skip the check. A guardian's block gives the money back and records the warning in one transaction; if the firewall refuses the warning, the money still goes back. | `judge` and `block` in [`contracts/vault`](contracts/vault/src/lib.rs), [a block](https://stellar.expert/explorer/testnet/tx/6a8ef2787eeee92f3a652ebbf0bea55a6f1962d212183328821317cf9a5f174d) |
| **Free reads** | Any wallet can ask about an account by simulating `check`: no fee, no signature, no account. | [Partner page](https://stellar-pause.vercel.app/partner.html) |
| **Passkey accounts** | A contract account can own Ada's vault, and a contract checks each signature she makes with Face ID or a fingerprint. | [A $900 payment approved on an iPhone](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6) |
| **Ordinary Stellar tokens** | The vault moves money through the standard token interface. On testnet that is our test dollar; on mainnet it would be USDC, with the same code. | [`docs/mainnet.md`](docs/mainnet.md) |
| **Multisig accounts** | The firewall's admin is a normal Stellar account that needs 2 of 3 keys. We hold all three on testnet; partner wallets should hold them on mainnet. | `npm run verify` |
| **Fee-bump transactions** | When a call costs more than an ordinary transaction's fee field can hold, a second throwaway account pays, never the visitor's own wallet. | [`fees.js`](apps/family/src/fees.js) |

**Why it belongs here:** a warning is only useful if every wallet can read it before paying, for free, from a record no single company can quietly edit. **What it can't do:** stop an ordinary Stellar payment. It protects money in a vault, or in any wallet that checks the firewall.

## What's on testnet

| Piece | What it does | Contract |
|---|---|---|
| `firewall` | Shared scam-signal registry. `check(recipient, amount, typical, balance)` returns **clear / caution / danger**, and the strongest signal wins. The signals: distinct families who blocked payments to that recipient (last 30 days; one is enough for a stranger, but an account families already pay needs two), "new to the network" (fewer than 3 established families have paid it), and "unusual amount for you". Only registered wallets can add flags. | [`CA753T5R…HA2SONLJ`](https://stellar.expert/explorer/testnet/contract/CA753T5RGICWS6BAS4X7XXU2KHXRY7CXZZAIDFL5HZGSVIYUHA2SONLJ) |
| `vault` | Holds money. Clear payments go at once; risky ones wait. The owner can undo; the guardian can block (money returns, recipient is flagged) or approve early. If nobody acts, anyone can send the payment on once the timer ends (the app does it while it is open). No admin; its rules are fixed at deploy. | [`CDT64T6F…SYB2ILZX`](https://stellar.expert/explorer/testnet/contract/CDT64T6FRVMOTJB4XAZHKM56LKAOHKPG4FXTB235P3IOQG3ASYB2ILZX) |
| `pocket` | **A second wallet on the same firewall.** A separately written, one-person wallet (no guardian) that stands in for another wallet company. It calls only the firewall's public `check` and `record_block`, with its own rules: it can only report an account the network already doubted, so it can't smear a clean shop. The council registered it like any partner wallet. | [`CCMRGES2…NNAAKD7M`](https://stellar.expert/explorer/testnet/contract/CCMRGES2TNKYUQHYAQXN5SXQWCVSKOAIKJWM2WLQFWTRRRKANNAAKD7M) |
| `faucet` | Test dollars (USDP) for anyone. `fund_vault` puts them straight into a vault in one transaction. It is the token's only minter: the issuer account is locked. | [`CCD4C6A2…7A22CY6E`](https://stellar.expert/explorer/testnet/contract/CCD4C6A22Y4XF3C2LCV5GMZSMFW64USNO3MUBCWOKOPWFI467A22CY6E) |

`stellar contract build && cd scripts && npm ci && npm run verify` reads the chain and confirms that each contract runs exactly the code built from this repo, the firewall admin is a 2-of-3 multisig, the token issuer is locked, both wallets are registered, and storage rent is prepaid. (No Rust? Leave out the build: everything but the comparison with your own build still runs.) All IDs are in [`deployments/testnet.json`](deployments/testnet.json).

### Proof

The highlights, each with its transactions (all of them are in [`docs/proof.md`](docs/proof.md)):

- **The story, replayed by a script** (`npm run smoke`): a $900 scam payment [paused as danger](https://stellar.expert/explorer/testnet/tx/f2e01c0bfc4ee695e56c28d24c3bb245471e6692943c8f75b9220e2caf785815), the guardian's [block flags the scammer](https://stellar.expert/explorer/testnet/tx/a27dc885d4a9ebb5ef27e4d2ba936f32a1e818fbf705d156c94f96c604f6887a), and a brand-new sock-puppet account [fails to flag](https://stellar.expert/explorer/testnet/tx/6eddb79003ec19ecff69741fd68546f9e8ad17a5f69db1fdacb7ea61c24ad72e) the pharmacy.
- **Two wallets, one firewall** (`npm run pocket`): Pocket, a second wallet written separately from the vault, was [registered by the council](https://stellar.expert/explorer/testnet/tx/5cda0c777e9bdcd61ed023ec660b188dcfe26f8b12e51a0e91f6d9bb8c148b45). Its user's $900 to the scam account was [paused](https://stellar.expert/explorer/testnet/tx/ba77d5f7a7ed12781fea2fccaca93b6ecc10255c6f82adb678b61a0a6cdad54d) because of blocks made in Pause, and her [report](https://stellar.expert/explorer/testnet/tx/cc71dd67d64030aafce911997503c2095d44a30fa0bcfa5ed078a53d875313a4) joined the same record, so the live warning says "through Pause and Pocket". We wrote Pocket and registered it ourselves: it proves a differently designed wallet can plug in, not that another company has.
- **One family can't smear a business** (`npm run rule`): after one family [blocks](https://stellar.expert/explorer/testnet/tx/1ea3166279df4944e4bc07fba3e2ed4201f730b19e8cac89f4c5813f1916cfe3) a payment to a shop families already pay, a $30 payment [still goes through](https://stellar.expert/explorer/testnet/tx/d0bf3f556ec060dc0c2b6d511d127fea641938dd14721e32332a04ca9a3a2a75); after a second family's block it [pauses](https://stellar.expert/explorer/testnet/tx/d324d3b3ec7af81e3e0680e26a85f4558aea0f760f24996b085693340d3fa55c).
- **The demo's pharmacy and scam account** are testnet accounts our own deploy script created; their keys were thrown away. The pharmacy earned its good standing the normal way (`npm run seed`); every flag on the scam account comes from a real block, almost all from our own test runs and scripts.

**Testnet clocks:** every rule is on; only the clocks and a few amounts are scaled down so the story fits in minutes (a 2-minute pause instead of 1 hour, 10 minutes instead of 24 hours). The contract tests use the realistic values. [Full table](docs/proof.md#testnet-clocks).

## Run it

Requirements: Rust through [rustup](https://rustup.rs) (it installs the exact version in `rust-toolchain.toml` by itself), the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30+ and Node 22+. On Windows, use WSL or Git Bash. With only Node, the app, its tests and almost every script still run ([which ones](docs/running.md)).

```sh
./check.sh                  # every CI check (10 to 15 minutes the first time), no testnet needed: contract format, lint, 201 tests, wasm build; app install, over 110 unit tests, build
./check.sh --chain          # the same, plus: the deployed contracts run exactly this code

cd scripts && npm ci
npm run smoke               # replays the story on testnet with fresh accounts (~2 min)

cd ../apps/family && npm ci
npm run dev                 # the app, at http://localhost:5200
```

The end-to-end browser tests (the story at phone and desktop sizes, passkeys, your own wallet, odd paths, a soak test), deploying your own copy and every other command: [`docs/running.md`](docs/running.md).

## Why it is hard to game

- **Only real, escrowed, blocked payments create flags,** and only from an *established* family: it has paid before, and has kept its stake in the vault without a break. Brand-new accounts and borrowed money can't flag anyone.
- **One person counts once,** as a family or as a guardian, across both wallets; a couple guarding each other counts once too. Flags fade after 30 days.
- **A warning counts at once; trust has to age.** A family's good word counts only after a public delay without a block (1 minute on testnet, 7 days for real), and a block cancels the ones that haven't aged. So a scammer can't buy a warning off, and victims who paid don't make them look trusted.
- **One family can't smear a business.** One block warns about a new account; an account families already pay needs blocks from two different families, and danger needs three. Smearing ties up real money: each counted block locks the family's stake for 30 days, at most 3 per family per 30 days.
- **Good standing is as hard to fake as a flag:** 3 established families with different guardians must each pay a recipient at least $50.
- **Splitting doesn't help.** Small payments to a stranger add up over a day, and so do large ones.
- **Guardians can't take money.** Only the owner's signature moves funds; a guardian can only send money back to the owner, or let a payment through to the recipient the owner chose.
- **Tested hard:** property-based tests play 160 random action sequences per run (more with `PROPTEST_CASES`) and check the token ledger after every step. While building we also broke safety rules on purpose, one at a time, to see a test fail; that was done by hand, so there is no script here that repeats it.

Every rule and its test: [`docs/how-it-works.md`](docs/how-it-works.md#why-it-is-hard-to-game). What isn't solved yet: [`docs/threat-model.md`](docs/threat-model.md).

## For AI agents

An agent that pays on its own can be talked into paying a scammer. Before it pays, it can run:

```sh
cd scripts && npm ci
npm run -s check-recipient -- GC42GCN2BPSPWHKE2GQBXXPQYD2VCKVS2PI4H52U7HVVHHWQKMX5JGNG 900
# {…,"decision":"refuse","level":"danger","flags":…,"wallets":["Pause",…],"reasons":["Blocked by … families in the last 30 days, through …"],…}   exit code 3
```

It is read-only (no keys, no fees), checks the firewall's code against the hash pinned in this repo before trusting it, and the exit code is the decision: 0 pay, 2 ask a human, 3 refuse, 1 couldn't check (don't pay). The rule is one unit-tested file, [`apps/family/src/agent.js`](apps/family/src/agent.js).

## Security and control

- **Vault and Pocket:** no admin and no upgrade path. Nobody, including us, can change the rules after deploy. Only the owner's signature moves money.
- **Firewall:** its admin is a 2-of-3 multisig that **can't write flags**. A new wallet counts only after a public delay, and removing one voids its flags only after the same delay.
- **The web app assumes the network could lie:** it pins each contract's code hash, checks every transaction before signing, and with a passkey checks exactly what the passkey authorises.
- Separate AI review agents, which hadn't written the code, attacked the contracts and the app; [`docs/review.md`](docs/review.md) lists every finding with its fix and how we checked it, or the reason we kept it, and [`docs/audit-report.md`](docs/audit-report.md) is the last full audit, with before and after. There has been no outside human or professional audit yet ([`SECURITY.md`](SECURITY.md)). Details: [`docs/how-it-works.md`](docs/how-it-works.md#who-controls-what).

**Accessibility and bad networks:** the whole story works with the keyboard alone, and an automatic accessibility scan of 16 states finds nothing. Offline, silent and broken networks each get a plain explanation, never a false "all is well"; so does a page whose own files are refused or lost on the way. Tests: `e2e/a11y.cjs`, `e2e/errors.cjs`. No one has tried it with a real screen reader yet.

**Browsers:** the whole story passes in Chromium and in WebKit, the engine Safari is built on, from iPhone SE to desktop size (`e2e/story.cjs`, `e2e/webkit.cjs`). On Dec 23 a team member also played it in Safari on a real iPhone, with Face ID as Ada's key: [the $900 paused](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6), [Tolu's block](https://stellar.expert/explorer/testnet/tx/6a8ef2787eeee92f3a652ebbf0bea55a6f1962d212183328821317cf9a5f174d). The first one carries the passkey's signature, made for `stellar-pause.vercel.app` and marked "user verified".

**Speed:** measured through the whole story at phone CPU speed; a typical tap paints in under 50 ms and the slowest in under 100 ms. The main animations (network ping, warning wave, pause card, coin) were each measured on their own and drop no frames. [`docs/performance.md`](docs/performance.md).

## Repository

- `contracts/firewall`, `contracts/vault`, `contracts/faucet`, `contracts/pocket` (the second wallet): Soroban contracts (Rust, soroban-sdk 30)
- `apps/family`: the family app and the partner page (Vite, @stellar/stellar-sdk)
- `scripts/`: deploy, on-chain story, deployment verification, `check-recipient` for agents
- `spikes/passkey/`: passkey wallet tests on testnet
- `prototype/`: the original clickable prototype
- `docs/`: [how it works](docs/how-it-works.md), [proof](docs/proof.md), [running](docs/running.md), [performance](docs/performance.md), [full audit](docs/audit-report.md), [path to mainnet](docs/mainnet.md), plan, threat model, review, spike notes
- Font: [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), © The Schibsted-Grotesk Project Authors, under the SIL Open Font License 1.1 ([`apps/family/src/fonts/OFL.txt`](apps/family/src/fonts/OFL.txt)); the built site serves the licence with the font.
- Licence: Apache-2.0 ([`LICENSE`](LICENSE))

Built with the help of an AI coding assistant (Claude Code); each commit it helped write says so in its message.
