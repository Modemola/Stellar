# Pause: one family's block warns every wallet on Stellar

When a scammer talks someone into sending money, Pause holds the payment, a family member blocks it, and **that one block warns every Stellar wallet** about the scammer. A shop that families already pay needs blocks from two families, so no one can smear a business alone. It runs on Stellar testnet today, and two separately written wallets already write to the same shared firewall ([proof](#proof-transaction-by-transaction)).

![Left: Tolu's phone after she blocks a $900 "Bank Security Team" scam: "You stopped a $900 scam. Now flagged by 19 families on Stellar", with a red "Share the warning" button. Right: the picture it shares: "DANGER. Don't pay Bank Security Team. Blocked by 19 families on Stellar. Check it live: modemola.github.io/Stellar/warn".](docs/img/block.png)

*Real screens from the live app. Tolu blocks a $900 "bank" scam from her own phone, the money goes back to her mother Ada, and the account is flagged for every wallet that checks the shared firewall. Then she shares the warning: a link that asks the firewall live when anyone opens it.*

**The 60-second tour**

1. Open **https://modemola.github.io/Stellar/**. Within about 2 seconds a card reads the shared firewall live and shows the verdict, **DANGER**: "Bank Security Team" is flagged by every family that has blocked it, about 20 on Dec 22, all from our own test runs (the count grows with each run).
2. Play Ada's story (under a minute): press **Send** for the pharmacy (already filled in; it goes at once), answer the fake bank's call, send $900 (it pauses), then tap **Go to Tolu's phone** and **Block**.
3. Tap **Share the warning**. You get a link and a picture for any chat. Whoever opens the link sees the network's live answer, not the sender's word: [open one now](https://modemola.github.io/Stellar/warn.html?a=GAPKNLWFTBV2525RKHC67MLNZAADNQ3RBNQK4JI3UDPBRHNYOJ3YEJ22).
4. Tap **What another wallet sees**: a wallet that never met Ada checks the same account and gets the warning, and sees that the blocks came through two wallets, Pause and Pocket.

Contract IDs and transactions are in [What's on testnet](#whats-on-testnet). `./check.sh --chain` runs every test and confirms the deployed contracts are this code.

> Built for Stellar Hacks: Full Orbit. Every claim below links to a transaction, a contract or a command you can run.

## Try it

**Live app: https://modemola.github.io/Stellar/** (open it on your phone; nothing to install).

The family app runs the whole story on **Stellar testnet** with zero setup. Your browser makes two throwaway test accounts (Ada and her daughter Tolu), so there's no wallet and no sign-up.

```sh
cd apps/family && npm ci && npm run dev     # then open http://localhost:5200
```

1. Ada's vault is opened and funded on testnet (~15 s, each step linked to the explorer). Meanwhile a card shows what the shared firewall tells every wallet, right now, about the scam account she is about to meet.
2. **Ada pays her pharmacy $30.** The payment is already filled in; press **Send**. The network says *clear*, and it's sent at once.
3. **The phone rings.** "Your bank" tells her to move $900 to a "safe account". She sends it. The network says *danger* (the account is new to the network and the amount is unusual), so the payment **pauses**.
4. **Tolu's phone** (on a phone, the paused card has a **Go to Tolu's phone** button) reads the pause from the chain. She taps **Block**: the money goes back to Ada, and the scam account is **flagged for every wallet**. The count shown is the real number of families who blocked it on the shared firewall (shown as "32+" once it reaches the cap below). Most of those families come from our own automated test runs (the end-to-end and soak tests play the story with fresh accounts each time); judges' and visitors' blocks add to the same count. The radar also lists accounts blocked outside the story, such as the one each `npm run smoke` run flags; the app marks those as unnamed and says so.
5. **Share the warning.** Tolu's card offers a link and a picture to send to anyone who might get the same call. The link (`warn.html?a=<address>`) carries only the address; the page asks the firewall live when it's opened. So a forwarded warning can't be faked (it shows *Danger* only if real families blocked the account), and it can't go stale (if the network stops warning, the page says so, and never calls an account "safe"). On phones the share sheet opens with the picture; on desktop a panel offers copy link and save picture.
6. **"What another wallet sees"** plays a different wallet that never saw Ada. One tap checks the scam account, the pharmacy, or a brand-new random account against the shared firewall, live. It shows the ~10 lines of code any wallet needs.
7. **An AI agent asks first** (same page): an agent asked to make three payments checks each recipient and follows one rule: clear, pay; caution, ask its human; danger, refuse. See [For AI agents](#for-ai-agents).

**With a passkey:** during set-up, tap **"Or let Ada sign with a passkey"**. Ada's vault is then owned by a passkey smart account (Face ID, fingerprint or a security key), and every one of her actions (opening the vault, inviting Tolu, each payment, undo) asks for the passkey. Her browser's test key only pays the fees. The quick demo stays the default because it needs no prompts.

A three-step strip at the top ("The network checks", "Risky payments pause", "One block warns every wallet") lights up as the story reaches each step.

## Who would use it, and why they'd pay

**Families** use it for free. An older parent keeps their own money, and a grown-up child is their guardian.

**Wallets and payment apps on Stellar are the buyers.** When their customer is scammed, they pay for it in refunds, support costs and lost trust. Regulators are already moving that cost onto payment firms: since 7 October 2024, UK firms must refund bank-transfer scam victims up to £85,000, **split 50:50 between the sending and the receiving firm** ([Payment Systems Regulator](https://www.psr.org.uk/news-and-updates/latest-news/news/psr-confirms-its-decision-on-app-scams-reimbursement/)). That rule covers bank transfers, not crypto, but it shows where the cost is heading: onto the firms that could have seen the scam coming. A sending firm that sees a flagged account before the money leaves avoids the loss. A receiving firm that sees one of its own accounts being flagged can act before the money is cashed out.

**Adopting it is cheap.** Reading a verdict is one contract call, run as a free simulation, with no fee and no signature. The [partner page](https://modemola.github.io/Stellar/partner.html) shows the ~10 lines a wallet needs, and [AI agents](#for-ai-agents) can use `check-recipient`. A wallet that also runs vaults for its users adds their blocks to the shared signal, so each wallet that joins makes the warnings better for every other wallet.

**Every block can spread it.** Families already forward scam warnings in group chats, but a forwarded screenshot can be faked and never updates. A Pause warning link is checked live by whoever opens it, and it shows them Pause. We haven't measured how often people share yet; that's a question for the user tests.

**Not proven yet:** no wallet or payment firm has integrated Pause, and no one outside the team has tested it yet.

## What's on testnet

| Piece | What it does | Contract |
|---|---|---|
| `firewall` | Shared scam-signal registry. `check(recipient, amount, typical, balance)` returns **clear / caution / danger**, and the strongest signal wins. The signals: distinct families who blocked payments to that recipient (last 30 days; one is enough for a stranger, but an account families already pay needs two), "new to the network" (fewer than 3 established families have paid it), and "unusual amount for you". Only registered vaults can add flags. | [`CC54KJDQ…CKAF4XMN`](https://stellar.expert/explorer/testnet/contract/CC54KJDQYPTRLTI3DXWBROGSOK6N775A4ENOPT7XN3XGWHXOCKAF4XMN) |
| `vault` | Holds money. Clear payments go at once; risky ones wait. The owner can undo; the guardian can block (money returns, recipient is flagged) or approve early; if nobody acts, the payment goes through when the timer ends. No admin, and its rules are fixed at deploy. | [`CCXUJAH2…IN2BVM3S`](https://stellar.expert/explorer/testnet/contract/CCXUJAH2AG5QIZSFHOXZQT44QQNRKOPEJRKODGENQ6OBCNQ7IN2BVM3S) |
| `pocket` | **A second wallet on the same firewall.** A separately written, one-person wallet (no guardian) that stands in for another wallet company. It calls only the firewall's public `check` and `record_block`, with its own rules: it can only report an account the network already doubted, so it can't smear a clean shop. The council registered it like any partner wallet. | [`CDY6U2R5…VMPLBLZ7`](https://stellar.expert/explorer/testnet/contract/CDY6U2R52FGFDQRK7B4TXCKXLWLR7TNCKUEJKNFWRHCOUXU5VMPLBLZ7) |
| `faucet` | Test dollars (USDP) for anyone. `fund_vault` puts them straight into a vault in one transaction. It is the token's only minter: the issuer account is locked. | [`CDSEC5F2…IIQJ5JVZ`](https://stellar.expert/explorer/testnet/contract/CDSEC5F2R4HQ3QMTZONP4DYMC6O2R6MK5AF4JSS6JOZX7C53IIQJ5JVZ) |

All IDs and deployment transactions are in [`deployments/testnet.json`](deployments/testnet.json).

**If testnet is reset.** Stellar resets testnet 2–4 times a year, announces each reset at least two weeks ahead, and has no more resets scheduled for 2026 ([Stellar docs](https://developers.stellar.org/docs/networks)). A reset would erase these contracts. To rebuild everything with no keys from us: `stellar contract build`, then `npm run deploy && npm run seed` in `scripts/`. That writes the new contract IDs and code hashes to `deployments/testnet.json`, which the app reads, so `npm run dev` in `apps/family` works again with no other change.

**Check the deployment yourself:** `stellar contract build && cd scripts && npm ci && npm run verify`. It reads the chain and confirms that:
- each deployed contract runs exactly the wasm built from this repo;
- the firewall admin is a **2-of-3 multisig** account;
- the token issuer is **locked**;
- the vault, and Pocket (the second wallet), are registered with the firewall.

### Proof, transaction by transaction

- [`scripts/smoke.mjs`](scripts/smoke.mjs) replays the story with fresh accounts. Latest run: [`deployments/testnet-smoke.json`](deployments/testnet-smoke.json). It covers:
  - $300 to an account no established family has paid [paused](https://stellar.expert/explorer/testnet/tx/f8c51622934435bad7efbd7dc89a39b6bef31c520deb87329cfec7ee56f158c5), Tolu (guardian for a few seconds) refused when trying to let it through early, and Mum [undoing it](https://stellar.expert/explorer/testnet/tx/7fab4b13fe531b5c83037d6674f4fcba6c3d8698cf58bd74056e4d0a829dda37);
  - a $30 payment [sent at once](https://stellar.expert/explorer/testnet/tx/6d07597a05d2211e2a23ad64a57af0520fa9be1f1adc1f7a0693953e15029a3f);
  - a brand-new sock-puppet account [trying and failing](https://stellar.expert/explorer/testnet/tx/385313955fdb402d598dbfa941d85c00427f9ec9602e6ab5af3183676b2fc47f) to flag the pharmacy;
  - the $900 scam payment [paused as danger](https://stellar.expert/explorer/testnet/tx/226b990c7fa26242de83992a1d0dd0d60a3d5c3ad303f971add344e8a80bbf99);
  - Tolu's [block, which flags the scammer](https://stellar.expert/explorer/testnet/tx/4dd32d537398f7616811424878e840c038115fe882f5d1b69c91dca3f78135b1);
  - a second wallet's `check` seeing the flag.
- **The demo's pharmacy and its "Bank Security Team" scam account are testnet accounts our own deploy script created** ([pharmacy](https://stellar.expert/explorer/testnet/tx/764b7b5b5cac645a7aad9a01d5d28e750c7c434a8335f888e95c8034d0af91a8), [scam account](https://stellar.expert/explorer/testnet/tx/b07e77e32719efca24d10ffea6299c927d2d33355a3d0bc979c0e5deb6cc1eae)). They only receive money, and their keys were thrown away once they were set up, so no one can move money out of them. On Dec 21 our own soak test blocked a payment to the first demo pharmacy, and that one block paused it for every visitor. That led to the two-family rule below and a fresh deployment on Dec 22.
- **Two wallets, one firewall.** [`scripts/pocket.mjs`](scripts/pocket.mjs) deploys Pocket ([`contracts/pocket`](contracts/pocket/src/lib.rs)), a second wallet written separately from the Pause vault, and the council [registers it](https://stellar.expert/explorer/testnet/tx/e7406d7cc852bdffbc097c6fe06485d6c8b91367c947ad74e140217a9f3e3ade) with 2 of its 3 signatures. Then Bola, who has never used Pause:
  - pays the pharmacy $30, [sent at once](https://stellar.expert/explorer/testnet/tx/fc08b9a8a0cf42c3854e6063fffe5460a6ccd7d734e986c1a2ada7d56d3a6f88);
  - sends $900 to "Bank Security Team" and Pocket [pauses it as danger](https://stellar.expert/explorer/testnet/tx/69bc73c4c69ef37114efe7504862b46326c17670af88663f08642f636a2317dc), because of 20 blocks families made in Pause;
  - [reports it](https://stellar.expert/explorer/testnet/tx/94d5a9acb28d54ad4d3b92fea206ab41b0835ba9ef063e01bfe9c771d1a02ee2): her money comes back, and the firewall now lists blocks from **both wallets** (21 families). The warning page, the partner page and `check-recipient` now say "through Pause and Pocket";
  - sends the pharmacy $1,500, which [pauses](https://stellar.expert/explorer/testnet/tx/bf06d321585d9c8d2840d0598360ad57a15904dd2e09eff25ea3060e73958f64) only because it's most of her money, and [reports it anyway](https://stellar.expert/explorer/testnet/tx/c1c0b670905b51a2637ecf5c600bc70d50d6aa1cd8da142d51527629252209a2): she gets her money back, but nobody is warned and the pharmacy stays clear.

  We wrote Pocket and our council registered it: it shows that a second, differently designed wallet can plug in using only the firewall's public interface, not that another company has. Every transaction: [`deployments/testnet-pocket.json`](deployments/testnet-pocket.json). Pocket's 20 tests ([`contracts/pocket/src/test.rs`](contracts/pocket/src/test.rs)) run it next to the real vault: a block in either wallet pauses payments in the other, the same person counts once across both, removing Pocket voids its flags, and random action sequences always balance the books. Six bugs planted in Pocket one at a time were each caught.
- **One family can't smear a business.** [`scripts/rule.mjs`](scripts/rule.mjs) shows the rule on testnet with a fresh shop (never the demo pharmacy): three established families pay it, so it is known to the network; one family's guardian [blocks a payment to it](https://stellar.expert/explorer/testnet/tx/4563c03d53151cd5f2fb561cc1178b71dc50b6ed3431c45c10cdeb9ec1d2a4bf); an ordinary $30 still [goes straight through](https://stellar.expert/explorer/testnet/tx/ba5a98b6da4d455fb9185f234a59f4720d0a51d57465fd2230cc8d47cf92b36c) (1 flag, clear); after a second, independent family [blocks too](https://stellar.expert/explorer/testnet/tx/96aae27cc6adc323b643cbbdffb6772dee1f53a19ba5557586d6c1d53d9b1155), the same $30 [pauses as caution](https://stellar.expert/explorer/testnet/tx/e43a8b336aafe8becf1e7589c140ccd90cca73f114081ef146be988a7d3a3632). Every transaction: [`deployments/testnet-rule.json`](deployments/testnet-rule.json).
- [`scripts/seed.mjs`](scripts/seed.mjs) gives the demo pharmacy its good standing the same way any recipient earns it: three established families with their own guardians each pay it $60 through the vault (each payment first waits the short pause, because the pharmacy is still new) ([`deployments/testnet-seed.json`](deployments/testnet-seed.json)). The scam account gets no seed: every flag on it comes from a real block in the app.
- **Passkeys, in the app itself.** Choose the passkey during set-up and Ada's vault is owned by a passkey smart account (OpenZeppelin's audited account contract, through smart-account-kit). [`e2e/passkey.cjs`](apps/family/e2e/passkey.cjs) plays it in a real Chromium with a virtual authenticator against testnet: set-up, an instant payment, the scam pause and Tolu's block, a reload (the wallet reconnects), and an undo. That is 7 passkey signatures, and the run checks the authenticator's count. The earlier standalone test (run against the previous deployment, whose contracts are still on testnet), with every transaction, is in [`deployments/testnet-passkey.json`](deployments/testnet-passkey.json) ([`docs/spike.md`](docs/spike.md)).
- **The app's end-to-end test** ([`apps/family/e2e/story.cjs`](apps/family/e2e/story.cjs)) plays the story as a first-time visitor against testnet, at phone and desktop sizes. [`e2e/paths.cjs`](apps/family/e2e/paths.cjs) covers the other paths a real user hits: undo, guardian lets it through, reload mid-pause, going offline during set-up, the pause running out on its own, and screens from 320 px to 1440 px.

### Testnet clocks

**Every rule is on in the testnet deployment**; only the clocks and amounts are scaled down so the story fits in minutes:

| Rule | Testnet | Realistic (used in the contract tests) |
|---|---|---|
| Caution pause / danger pause | 2 min / 10 min | 1 h / 24 h |
| Settings-change delay, trusting a new payee, and a new guardian's settling-in time | 1 min | 24 h |
| A family's block counts after | 1 payment, 10 s, $100 kept in the vault | 2 payments, 7 days, $200 kept |
| A new vault or attester counts after | 1 min | 7 days |

## Run everything

Requirements: Rust (stable) with the `wasm32v1-none` target, [Stellar CLI](https://github.com/stellar/stellar-cli) 30+, Node 22+.

**One command:** `./check.sh` runs every check CI runs, without touching testnet: the contracts' format, lint, 106 tests and wasm build, then the app's install, 49 unit tests and build. `./check.sh --chain` also confirms the deployed contracts run exactly this code. Step by step:

```sh
cargo test                        # 106 contract tests, including the property-based ones
stellar contract build            # the three .wasm files

cd scripts && npm ci
npm run verify                    # the deployment matches this repo (see above)
npm run smoke                     # replays the story on testnet (~1 min)
npm run deploy                    # optional: deploy your own copy
npm run seed                      # then: give the pharmacy its good standing
npm run pocket                    # a second wallet (Pocket) registered by the council writes to the same firewall (~2 min)
npm run rule                      # shows on testnet that one family's block can't pause a known shop (~4 min)
npm run new-pharmacy -- "<why>"   # only if the demo pharmacy gets flagged: a fresh one (then seed again)
npm run check-recipient -- <G… or C…> 120   # what an AI agent runs before paying (JSON; exit 0 pay, 2 ask, 3 refuse)

cd ../apps/family && npm ci
npm test                          # 49 unit tests: error messages, signing checks (key and passkey), pinned code, saved sessions, the agent rule, share links, the flag rule
npm run dev                       # the app, at http://localhost:5200
npm run build && npm run preview  # production build, at http://localhost:5201
npm i -g playwright && npx playwright install chromium   # once, for the e2e scripts below
node e2e/story.cjs                # end-to-end on testnet (needs the preview running)
PERF=1 node e2e/story.cjs http://localhost:5201/ 390 844   # same, at phone CPU speed, with frame and tap timings
node e2e/paths.cjs                # undo, approve, reload, offline, screen sizes
node e2e/passkey.cjs              # Ada signs with a passkey (virtual authenticator): set-up, pay, block, reload, undo
node e2e/paths.cjs http://localhost:5201/ release   # the 10-minute pause running out (about 11 min)
node e2e/soak.cjs http://localhost:5201/ 8          # 3 bots use every screen at random for 8 min: errors, stuck buttons, memory
```

## Why it is hard to game

The tests check each of these (`contracts/*/src/test.rs`):

- **Only real, escrowed, blocked payments create flags.** The block must come from a registered vault, be at least $50, and come from an *established* family: one with payment history, account age, and money kept in its vault. Brand-new accounts can't flag anyone.
- **One family counts once, and so does one guardian.** A person guarding many sock-puppet families adds one flag, not many. Flags fade after 30 days.
- **New accounts get a short pause.** A payment of $50 or more to an account no established family has paid yet waits the short, undoable pause (1 hour for real). "Send half your savings to this new account now" can't go out instantly. Verified businesses and known shops aren't slowed.
- **The strongest signal wins.** A flag can never make a risky payment look safer.
- **Storage is bounded.** The firewall keeps the 32 newest blocks per account and drops older ones, so the app shows "32+" from there on. Danger needs only 3.
- **One family can't smear a business.** One family's block puts a stranger (an account still new to the network) under caution, but an account that 3 established families already pay is paused only once **2 different families** have blocked it. Danger still needs 3. A scam account that buys good standing first gains little: it needs 3 established families with their own guardians, each paying it $50 or more, and is then paused after 2 blocks instead of 1. Shown on testnet by `npm run rule` (above).
- **Flags only ever pause, never block.** A business flagged unfairly can be *verified* by a registered attester, which caps it at a short caution pause.
- **Good standing is as hard to fake as a flag.** A recipient stops being "new to the network" only after **3** established families, with 3 different guardians, have each paid it at least $50. Dust payments count for nothing, and a family vouches for at most 10 new recipients per 30 days.
- **Smearing costs real money, and is limited.** A family's block warns the network at most 3 times per 30 days, and after each counted block the family's stake ($100 on testnet) is locked in its vault for 30 days. Pausing an honest shop that families already pay takes 2 established families and pushing it to danger takes 3; one family can't smear an unlimited number of shops with the same stake.
- **Guardians can't take money.** Only the owner's signature moves funds. A guardian can't approve a payment to themselves, and blocking only returns money to the owner.
- **Being talked out of protection is slow.** While there is a guardian, removing or replacing them waits out a delay the guardian can see, and the guardian can object once to add one more delay (time to call the owner; never a veto). Trusting a new payee always waits the delay, guardian or not, and a trusted payee still waits the short pause when the payment is a danger. Large withdrawals are held too, and "large" counts everything sent out in the last 24 hours, so splitting it into halves doesn't help.
- **A scammer can't gain by becoming the guardian.** A new guardian can block at once (that only returns money), but can't let anything through early or approve a settings change until they have held the role for the settings delay. By then the pause has done its job.
- **Money moves only by the rules, under random attack.** Property-based tests ([`contracts/vault/src/props.rs`](contracts/vault/src/props.rs)) play 256 random sequences of up to 80 steps by two owners, their guardians, strangers and the clock. Every call carries only its caller's signature. After **every step** they check the token ledger itself:
  - the vault holds exactly what owners have plus what is paused;
  - only the owner spends, withdraws or undoes;
  - only the current guardian blocks or lets through: never to themselves, and never while brand new;
  - a pause never releases early, and a danger payment never goes out at once;
  - a refused call changes nothing;
  - a guardian is replaced or a payee trusted only after the public delay, or early with the current guardian's agreement.

  A fixed-seed test proves the random runs reach blocks, approvals, objections and guardian swaps, not only refusals. Nine bugs were planted in the vault one at a time (no signature, early release, a brand-new guardian approving, anyone blocking, danger paid at once, an undo losing money, settings skipping the delay, anyone undoing, a guardian paying themselves), and these tests alone caught every one. More runs: `PROPTEST_CASES=5000 cargo test -p vault props`.
- **The tests catch real mistakes.** 41 safety rules were each broken on purpose, one at a time, and a test failed every time: 16 earlier, 12 from the review fixes and 13 from the security audit (see [`docs/review.md`](docs/review.md)). The property-based tests above caught their 9 planted bugs on their own too.

## For AI agents

An agent that pays on its own can be talked into paying a scammer by a web page, an email or another agent. A family has a guardian for that moment; an agent can have the same network signal. Before it pays, it runs:

```sh
cd scripts && npm ci
npm run -s check-recipient -- GAPKNLWFTBV2525RKHC67MLNZAADNQ3RBNQK4JI3UDPBRHNYOJ3YEJ22 900
# {"decision":"refuse","level":"danger","flags":…,"wallets":["Pause","Pocket"],"reasons":["Blocked by … families in the last 30 days, through Pause and Pocket"],…}   exit code 3
```

- **Read-only:** no keys, no fees. It checks that the firewall's code on testnet matches the hash pinned in this repo before it trusts the answer.
- **The exit code is the decision:** 0 pay, 2 ask a human (caution), 3 refuse (danger), 1 couldn't check (don't pay). An answer it can't read counts as "ask", never "pay".
- **One rule everywhere:** the rule is [`apps/family/src/agent.js`](apps/family/src/agent.js), unit-tested. The partner page's "An AI agent asks first" runs the same file live.

## Who controls what

- **Vault and Pocket:** no admin and no upgrade path. Nobody, including us, can shorten the pauses or change the rules after deploy.
- **Firewall:** its admin is a **2-of-3 multisig** account (see `npm run verify`), meant to be partner wallets. The contract limits that admin:
  - it **can't write flags**;
  - a new vault or attester only counts **after a public delay**. Each writer answers for its own rules, so the council decides which wallets to trust: today that is the Pause vault and Pocket;
  - **removing a vault** stops its reports at once, and **voids every flag and vouch it wrote after the same public delay**, so even a captured admin can't silently clear a scammer's flags in one call (it can't be re-added meanwhile, and re-adding never revives old signals);
  - an attester can only change **its own** verifications, and a removed attester's verifications stay void even if it is added back;
  - handing over the admin role takes two steps, both announced by event;
  - the code can't be upgraded.
- **Token:** the classic issuer account is locked, so only the faucet contract can mint, up to a daily cap (draining it with fresh addresses stops it until the next day, never for good).
- **Privacy:** the shared firewall stores **hashes** of families and guardians, not their addresses.

## Security

Money moves only with the owner's signature: no admin, guardian, partner or RPC server can move it anywhere else. The contracts were attacked by an independent reviewer (phishing, a rogue guardian, a captured admin, sock puppets); every finding is fixed and has a test. See [`docs/review.md`](docs/review.md) and [`SECURITY.md`](SECURITY.md).

The web app also assumes the network could lie to it:
- it trusts a contract's interface only if the code's SHA-256 matches the hash pinned in `deployments/testnet.json`;
- before signing, it checks the transaction is exactly one call to the pinned contract and method, authorised only by the signer, for a bounded fee;
- with a passkey, before the prompt it checks that every authorisation the passkey would sign is for Ada's wallet, for exactly this call with exactly these arguments, with nothing nested inside (no hidden token transfer). The passkey signs only that; the app then re-simulates, adds its resource margin and checks the call and fee again before sending;
- it computes transaction hashes itself, and only a 64-hex hash ever becomes a link;
- a Content-Security-Policy allows only the app's own scripts and connections only to the testnet RPC and Friendbot;
- it refuses to run inside another site's frame, and "Start over" asks first.

The quick demo's test keys live in the browser (they are throwaway testnet keys, made per visitor). With the passkey option, Ada's money answers only to her passkey; her browser key only pays fees.

What is still not solved, and why, is in [`docs/threat-model.md`](docs/threat-model.md). An independent review of the contracts and the app, what it found and how each finding was fixed and tested, is in [`docs/review.md`](docs/review.md).

## Performance

Measured with Playwright through the whole story on testnet, CPU throttled 4× to phone speed. Single runs vary a lot (testnet replies land at different moments), so these are medians of several runs, alternating with the previous build to compare fairly (`PERF=1 node e2e/story.cjs`):

| | Phone 390×844 (3 runs) | Desktop 1280×900 (3 runs) |
|---|---|---|
| Frames over 33 ms | 0.29% (previous build 0.21%) | 0.29% (previous build 0.26%) |
| Tap to next paint (incl. Share) | 17–37 ms | 17–39 ms |
| Layout shift (CLS) | 0.000 | 0.000 |
| Long tasks | ~250 ms SDK start-up at page load (before any input) | same |

The security build (Dec 21: pinned contract code, pre-signing checks, CSP, frame guard) was measured against the build before it: on the phone it drops fewer slow frames (1–3 per run against 3–5), on desktop about one more (6 against 4–5, out of roughly 2,300). Both differences are within the run-to-run spread; checking the contract code's hash costs nothing visible, because it happens once per contract at start-up. Both builds show rare taps of ~100 ms when a tap lands while the Stellar SDK is decoding a reply. Each animation was also measured on its own, with no testnet, 5 times each at 4× CPU: the network ping, the warning wave, the pause card and the coin each drop **0 frames**. All motion uses transform and opacity only, and nothing animates while idle. The frosted phone tabs were measured too: scrolling under them at 4× CPU, 6 runs with the blur and 6 without, missed 0 frames either way (the blur is drawn by the compositor, which this test only partly sees, so it is kept to that one bar).

The share build (Dec 21) costs one or two more slow frames per phone run than the build before it (table above): the warning picture is drawn once, in idle time after the block (19–43 ms at 4× CPU), so the Share tap itself paints in 22–36 ms.

The passkey and agent build (Dec 21) was measured the same way against the build before it: phone medians 0.17% against 0.17%, desktop about 0.39% against 0.35% over 6 runs each, inside the previous build's own spread (0.26–0.69%). The passkey code loads only when someone chooses it.

The live firewall card on the set-up screen (Dec 21) was measured the same way: phone frames 0.17% against 0.18% for the build before it (median of 3 alternating runs), desktop 0.26% against 0.27%, taps 16–38 ms on both, layout shift 0.000 at 320, 390, 768 and 1280 px. Its one cost is about 20 ms more in the start-up task at page load, before any input.

Each testnet transaction takes 3–6 s to reach a ledger. The app shows Ada's own actions at once and confirms them when the ledger closes. Each confirmed step links to the explorer. The app checks for the result every second (the SDK's default checks back at 1, 2.5, 4.75 and 8.1 s, so a payment that landed at 5 s showed at 8). Each transaction also declares a small resource margin (+1 KB written, +10% CPU, paid for in its fee): without it, about half of the test payments were rejected with "byte-write resources exceeds amount specified" and had to be sent twice. With both, 6 of 6 test payments confirmed on the first try in 4.9–6.4 s, where about half had needed two rounds and around 11 s.

Browsers: the build targets Safari/iOS 15.4+, Chrome 100+ and Firefox 100+. Newer CSS (`light-dark()`, `color-mix()`) is lowered at build time by Lightning CSS, with plain fallbacks where it can't be, and switching that on changed no computed colour, size or spacing on any of the 792 elements checked on both pages (light and dark, phone and desktop). Tested in Chromium only: Safari is checked by build targets, not by running it.

The app has also been run end to end with Playwright's Pixel 7, Galaxy S9+, iPhone SE and iPhone 14 Pro Max profiles (screen size, pixel density, touch taps; Chromium engine, not Safari): `DEVICE="Pixel 7" node e2e/story.cjs`.

## Repository

- `contracts/firewall`, `contracts/vault`, `contracts/faucet`, `contracts/pocket` (the second wallet): Soroban contracts (Rust, soroban-sdk 30)
- `apps/family`: the family app and the partner page (Vite, @stellar/stellar-sdk)
- `scripts/`: deploy, on-chain story, deployment verification, `check-recipient` for agents
- `spikes/passkey/`: passkey wallet tests on testnet
- `prototype/`: the original clickable prototype
- `docs/`: plan, threat model, spike notes
- Font: [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), © The Schibsted-Grotesk Project Authors, under the SIL Open Font License 1.1 ([`apps/family/src/fonts/OFL.txt`](apps/family/src/fonts/OFL.txt)); the built site serves the licence with the font.
- Licence: Apache-2.0 ([`LICENSE`](LICENSE))

Built with the help of an AI coding assistant (Claude Code); each commit it helped write says so in its message.
