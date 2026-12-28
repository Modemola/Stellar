# Submission text (DoraHacks BUIDL)

Keep this in sync with the README. Every claim here links to something a judge can check.

## What goes in the form

Everything under the line is the description. The other fields, as far as we know the form (check it when you open it):

| Field | Paste this |
|---|---|
| Name | Pause |
| Logo | [`docs/img/logo.png`](img/logo.png) (480 × 480) |
| Vision (up to 256 characters) | Scam payments can't be taken back. Pause holds a risky payment long enough for family to stop it. Each scam they stop warns every Stellar wallet that checks our shared list before it pays the same account. |
| Source code | https://github.com/Modemola/Stellar |
| Website | https://stellar-pause.vercel.app/ |
| Demo video | https://stellar-pause.vercel.app/pause.mp4, or a YouTube link if the form wants one ([how it was made](video.md)) |

Before pressing submit: `main` is merged, the live site is healthy (`cd scripts && npm run health`), and the countdown on DoraHacks still has time on it.

---

## Pause: stop a scammer once, warn every wallet that checks

**One line:** Pause holds a risky payment long enough for family to stop it, then warns every Stellar wallet that checks before paying the same account.

**"Do it now, while I'm on the line. And don't tell your family."** A fake bank has talked Ada into sending $900, and she presses Send. Normally that money is gone for good. With Pause it waits, her daughter Tolu taps **Block** on her own phone, and the money comes back. **That one tap also warns any other wallet that checks our shared scam list, a contract on Stellar, before it pays the same account.** [Play it yourself in about a minute](https://stellar-pause.vercel.app/): no wallet, no sign-up, and every payment is a real Stellar testnet transaction. Or [watch the one-minute film](https://stellar-pause.vercel.app/pause.mp4); it also works with the sound off.

![Tolu's phone after she blocks the $900 "Bank Security Team" scam, and the warning picture she can share](https://stellar-pause.vercel.app/og.png)

*Real screens from the live app. Almost all of the 32+ families in this picture are our own test runs, and so are most of the ones in the live count.*

### The problem

Scams don't break cryptography. They talk people into pressing Send. Once a push payment is sent, it is final. Older people are hit hardest: the FBI's Internet Crime Complaint Center counted **$2.8 billion** lost to crypto scams by people over 60 in 2024, more than any other age group ([report coverage](https://www.theblock.co/amp/post/351746/fbi-says-americans-over-60-lost-nearly-3-billion-to-crypto-scams-in-2024)).

Regulators are already moving that loss onto payment firms. Since 7 October 2024, UK payment providers must refund authorised push-payment scam victims up to £85,000, with the **cost split 50:50 between the sending and the receiving firm** ([Payment Systems Regulator](https://www.psr.org.uk/news-and-updates/latest-news/news/psr-confirms-its-decision-on-app-scams-reimbursement/)). A firm that can see a scam account before the money moves saves real money.

### What we built

Four Soroban contracts (the fourth is a faucet for test dollars) and an app, live on testnet:

- **`firewall`**: a shared registry that any wallet can ask about a recipient before a payment. It answers *clear*, *caution* or *danger*; the strongest signal wins. Its signals are hard to fake:
  - how many distinct, established families blocked a real escrowed payment to that account in the last 30 days. One block warns about a stranger; an account families already pay needs blocks from two different families, so one person can't smear a business (shown on testnet: `npm run rule`, `deployments/testnet-rule.json`);
  - whether the account is new to the network (fewer than 3 established families, with different guardians, have paid it at least $50). A real amount to a new account always waits a short, undoable pause, so "send half now to this new account" can't go out instantly;
  - whether the amount is unusual for this payer.
- **`vault`**: holds a family's money. Clear payments go at once. Risky ones wait (2 min / 10 min on testnet; 1 h / 24 h in the realistic settings the tests use). The owner can undo. The guardian can block or let it through. When a guardian blocks, the money comes back and the firewall is told. The vault has no admin and no upgrade path.
- **`pocket`**: a second wallet on the same firewall. It's a separately written, one-person wallet that stands in for another wallet company and uses only the firewall's public interface. The council registered it like any partner wallet. Its payment to the scam account was paused because of blocks made in Pause, and its user's [report](https://stellar.expert/explorer/testnet/tx/cc71dd67d64030aafce911997503c2095d44a30fa0bcfa5ed078a53d875313a4) was added to the same record, so the live warning says "through Pause and Pocket". Its own rule: it can only report an account the network already doubted, so it can't smear a clean shop. We wrote it and registered it ourselves; it shows that a differently designed wallet can plug in, not that another company has (`npm run pocket`, `deployments/testnet-pocket.json`).
- **The family app**: the full story with zero setup, in your browser.
  - While it sets up, a live card reads the shared firewall: the scam account in the story is already flagged, and any wallet that asks is told *Danger*.
  - Ada pays her pharmacy; it goes straight through.
  - A fake "bank" calls and gets her to send $900; it pauses.
  - Her daughter Tolu blocks it on her own phone.
  - She shares the warning: a link anyone can open, which asks the firewall live, so the warning can't be faked or go stale, plus a picture for chats.
  - A different wallet now sees the warning.
  - Optional: Ada signs with a **passkey** (Face ID, fingerprint or a security key) instead of a browser key. Her vault is then owned by a passkey smart account, and every one of her actions asks for the passkey.
  - Optional: connect **your own Stellar wallet** (a browser extension or a web wallet). Your account owns the vault, and your wallet approves each of Ada's payments.

  The count of families shown is real: each is a block on the shared firewall. Most come from our own automated test runs, and every visitor's block adds to it.

### How it uses Stellar

The money, the rules and the shared warnings are all on Stellar. There is no server of ours in between.

- **Contracts that call contracts:** every payment from a vault asks the firewall inside the payment itself, so no app can skip the check. A guardian's block gives the money back and records the warning in [one transaction](https://stellar.expert/explorer/testnet/tx/6a8ef2787eeee92f3a652ebbf0bea55a6f1962d212183328821317cf9a5f174d).
- **Free reads:** any wallet can ask about an account with no fee, no signature and no account of its own.
- **Passkey accounts:** a contract checks each signature Ada makes with Face ID or a fingerprint ([a $900 payment approved on an iPhone](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6)).
- **New in 2026: address-bound signatures** ([CAP-71](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0071-02.md), Protocol 27, July): when Ada signs with a passkey, her approval is tied to her own account, so it can't be reused for another. [This Face ID payment](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6) carries one, and the app checks it before sending. We don't use the other half of CAP-71, delegated signing.
- **New in 2026: Protocol 30** (November): all four contracts are built with its SDK, soroban-sdk 30.1, and run on it.
- **Ordinary Stellar tokens:** a test dollar on testnet, USDC on mainnet, with the same contract code.
- **Multisig accounts:** the firewall's admin needs 2 of 3 keys. We hold all three on testnet; partner wallets should hold them on mainnet.

It can't stop an ordinary Stellar payment: it protects money in a vault, or in any wallet that checks the firewall.

### What's new

Holds and guardians alone are not the idea. The idea is the **network signal**: a block in one family's vault becomes a warning in every wallet that asks, and it is built so a scammer can't cheaply fake it or wash it away.

- Only real, escrowed, blocked payments create flags, and only from established families with money at stake.
- One person counts once, as a family or as a guardian, even one who guards many sock-puppet families.
- A warning counts at once, but trust has to age: a block cancels good words that haven't aged, so a scammer can't buy a warning off, and people who were tricked into paying don't make them look trusted.
- Splitting doesn't help: payments to one stranger add up over a day.
- Faking costs real money and is limited: a family can warn the network about at most 3 accounts a month, and each counted block locks its stake for 30 days. Making a scam account look "known" takes 3 established families, not a dust payment.
- Flags only ever pause a payment, never block it. A wrongly flagged business can be verified, which caps it at a short caution pause.
- The shared registry stores hashes of families and guardians, not addresses.
- The firewall admin is a 2-of-3 multisig. It can't write flags. A new vault only counts after a public delay. Removing a vault voids every flag it wrote, after the same public delay, so even a captured admin can't silently clear a scammer.
- Phishing-resistant settings: trusting a payee always waits a delay, a guardian can object once to their own removal, and a scammer who talks their way into becoming the guardian can't let anything through early.

Any Stellar wallet can enforce the signal with about 10 lines of code. The partner page in the app shows them.

**AI agents too.** An agent that pays on its own can be talked into paying a scammer by a web page or a message. `npm run -s check-recipient -- <address> <amount>` gives it the same signal: read-only, one line of JSON, and the exit code is the decision (pay, ask its human, or refuse). The partner page runs the same rule live.

### Proof (all checkable)

- **The demo's pharmacy and its "Bank Security Team" scam account are testnet accounts our own deploy script created** ([pharmacy](https://stellar.expert/explorer/testnet/tx/b2642a92c45ad5951c938be0d64c372f2cffdfe71ac643982a1ca65bb4a40e58), [scam account](https://stellar.expert/explorer/testnet/tx/53441318a929457bc3307e69bd651b4236b4c9440ca5cebb312d1dbae1994770)). They only receive money, and their keys were thrown away once they were set up, so no one can move money out of them. On Dec 21 our own soak test blocked a payment to the first demo pharmacy, and that one block paused it for every visitor. That led to the two-family rule above and a fresh deployment on Dec 22.

- Contract IDs: firewall `CA753T5RGICWS6BAS4X7XXU2KHXRY7CXZZAIDFL5HZGSVIYUHA2SONLJ`, vault `CDT64T6FRVMOTJB4XAZHKM56LKAOHKPG4FXTB235P3IOQG3ASYB2ILZX`, faucet `CCD4C6A22Y4XF3C2LCV5GMZSMFW64USNO3MUBCWOKOPWFI467A22CY6E`, pocket (the second wallet) `CCMRGES2TNKYUQHYAQXN5SXQWCVSKOAIKJWM2WLQFWTRRRKANNAAKD7M`. Explorer links and deployment transactions are in the README and `deployments/testnet.json`.
- `npm run verify` (after `stellar contract build`) reads the chain and confirms:
  - the deployed wasm matches this repo;
  - the admin is a 2-of-3 multisig;
  - the token issuer is locked;
  - both wallets are registered, and storage rent is prepaid.
- `npm run smoke` replays the whole story with fresh accounts. Its transactions are in `deployments/testnet-smoke.json`.
- Passkeys in the app: `node e2e/passkey.cjs` plays set-up, a payment, the scam pause and block, a reload and an undo with a passkey wallet on testnet (7 passkey prompts, counted by the authenticator). A standalone test: `deployments/testnet-passkey.json`.
- Your own wallet in the app: `node e2e/wallet-real.cjs` plays the story signed by a real, independent web wallet on testnet (transactions in `docs/proof.md`). The extension wallet was tested with a stand-in that speaks its protocol, not with the real extension.
- `cargo test`: 201 contract tests. They include property-based tests: 160 random sequences of up to 80 steps by owners, guardians, strangers and the clock. After every step they check the token ledger: the vault owes exactly what it holds; only the owner spends; only the current, settled-in guardian lets money through; pauses never end early; what leaves at once stays under the limits; settings wait the delay. Nine bugs planted on purpose, listed in `docs/how-it-works.md`, were each caught by these tests alone. (Planted by hand: there is no script that repeats it.)
- A review and a security pass (contracts, web app, keys and CI) by separate AI agents that hadn't written the code, and a soak test with bots on testnet: every finding is in `docs/review.md` and `docs/audit-report.md`, with its fix and how we checked it, or the reason we kept it. There has been no outside human or professional audit yet. Money moves only with the owner's signature; the web app checks every transaction before signing and trusts contract code only if it matches pinned hashes.
- The app has end-to-end tests on testnet:
  - the main story, in Chromium and in WebKit, the engine Safari is built on (`e2e/webkit.cjs`), and once by hand in Safari on a real iPhone with Face ID ([the $900 paused](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6), [Tolu's block](https://stellar.expert/explorer/testnet/tx/6a8ef2787eeee92f3a652ebbf0bea55a6f1962d212183328821317cf9a5f174d));
  - undo, approve, reload (also mid-set-up and mid-call), offline, keyboard only, and the pause running out (also while offline);
  - every screen and state on nine sizes, from 320 to 1920 px (`e2e/screens.cjs`), and 26 situations testnet can't be told to produce, on a stand-in network (`e2e/states.cjs`);
  - accessibility: the story with the keyboard alone and an automatic scan of 16 states (`e2e/a11y.cjs`);
  - broken networks, a wiped testnet, odd input, no JavaScript, and the app's own files refused or late (`e2e/errors.cjs`).
- Performance at phone CPU speed: a typical tap paints in under 50 ms, the slowest in under 100 ms, and fewer than 1% of frames are slow (`docs/performance.md`).

### Run it

```sh
cd apps/family && npm ci && npm run dev    # open http://localhost:5200
```

**Live app:** https://stellar-pause.vercel.app/ (and what another wallet sees: https://stellar-pause.vercel.app/partner.html). **If it doesn't open, or you use automated tools, take the same app at [modemola.github.io/Stellar](https://modemola.github.io/Stellar/)**: the first address's host can refuse automated visits. Both are published from `main` on every merge (the second in the open, by `.github/workflows/pages.yml`), and `npm run health` checks that they serve the same files. Every end-to-end test can play that live copy too (`node e2e/story.cjs https://modemola.github.io/Stellar/`).

### Who would use it, and why they'd pay

**Families** use it for free. An older parent keeps their own money, and a grown-up child is their guardian.

**Wallets and payment apps on Stellar are the buyers.** When their customer is scammed, they pay for it in refunds, support costs and lost trust. The UK refund rule above already splits each scam refund 50:50 between the sending and the receiving firm. That rule covers bank transfers, not crypto, but it shows where the cost is heading: onto the firms that could have seen the scam coming. A sending firm that sees a flagged account before the money leaves avoids the loss. A receiving firm that sees one of its own accounts being flagged can act before the money is cashed out.

**Adopting it is cheap.** Reading a verdict is one contract call, run as a free simulation, with no fee and no signature. The [partner page](https://stellar-pause.vercel.app/partner.html) shows the ~10 lines a wallet needs, and AI agents can use `check-recipient`. A wallet that also runs vaults for its users adds their blocks to the shared signal, so each wallet that joins makes the warnings better for every other wallet.

**Path to mainnet.** We're on testnet by choice for now. Uploading is cheap: mainnet itself quotes about 68 XLM for the firewall and vault, and about 208 XLM a year in storage rent (`npm run mainnet-cost`, read-only). A safe launch isn't: the vault would hold family savings, so it needs an outside audit first, and we have no funding for one yet. We plan to apply to the Stellar Community Fund, whose funded projects can also apply for a subsidised audit; we haven't applied yet. The contracts stay the same; the money becomes USDC and the clocks become the realistic ones the tests already use. The firewall holds no money, so it goes first with a council of three organisations; the vault goes last, after an outside audit. `docs/mainnet.md` also lists what could go wrong, including the empty registry on day one.

**Not proven yet:** no wallet or payment firm has integrated Pause, and only one person outside the team, someone close to us, has tried it so far: on Dec 23 they played the whole story on their Android phone ([paused](https://stellar.expert/explorer/testnet/tx/f8f89734366e6407c196d1aa118dab98959af41dd29fe7d06cfa710addf1db03), [blocked](https://stellar.expert/explorer/testnet/tx/b0eec89428d836d2bdbf7e5c8379eefbf8c9673bbdba5be7fd235a8146149f09)) and shared the warning. "I almost got scammed, but the app helped me secure my funds," they told us; they'd trust it with real money 3.5 out of 5 ([notes](https://github.com/Modemola/Stellar/blob/main/docs/user-tests.md#results)).

### How it was built

Built with the help of an AI coding assistant. Licensed under Apache-2.0. Check everything with one command: `./check.sh` (add `--chain` to compare the deployed contracts with this code).
