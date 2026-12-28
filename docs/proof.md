# Proof on testnet, transaction by transaction

Everything here can be checked on the explorer. The contract IDs and deployment transactions are in [`deployments/testnet.json`](../deployments/testnet.json); `stellar contract build && cd scripts && npm ci && npm run verify` confirms the deployed code is this repo's.

## The runs

- [`scripts/smoke.mjs`](../scripts/smoke.mjs) replays the story with fresh accounts. Latest run: [`deployments/testnet-smoke.json`](../deployments/testnet-smoke.json). It covers:
  - $300 to an account no established family has paid [paused](https://stellar.expert/explorer/testnet/tx/82b2d3df6c7178e5e64b2cd01750fa70245dced9689eb3354ea3014c40a55c1d), Tolu (guardian for a few seconds) refused when trying to let it through early, and Mum [undoing it](https://stellar.expert/explorer/testnet/tx/28927710adf1ee0e21316180e700aee87b2d1c7436774987787bdb07046d829d);
  - a $30 payment [sent at once](https://stellar.expert/explorer/testnet/tx/8a635a1f46fb568cd668accadfaa263fabe23f5853d6cdef0bd228b42e797b99);
  - a brand-new sock-puppet account [trying and failing](https://stellar.expert/explorer/testnet/tx/6eddb79003ec19ecff69741fd68546f9e8ad17a5f69db1fdacb7ea61c24ad72e) to flag the pharmacy;
  - the $900 scam payment [paused as danger](https://stellar.expert/explorer/testnet/tx/f2e01c0bfc4ee695e56c28d24c3bb245471e6692943c8f75b9220e2caf785815);
  - Tolu's [block, which flags the scammer](https://stellar.expert/explorer/testnet/tx/a27dc885d4a9ebb5ef27e4d2ba936f32a1e818fbf705d156c94f96c604f6887a);
  - a second wallet's `check` seeing the flag.
- **The demo's pharmacy and its "Bank Security Team" scam account are testnet accounts our own deploy script created** ([pharmacy](https://stellar.expert/explorer/testnet/tx/b2642a92c45ad5951c938be0d64c372f2cffdfe71ac643982a1ca65bb4a40e58), [scam account](https://stellar.expert/explorer/testnet/tx/53441318a929457bc3307e69bd651b4236b4c9440ca5cebb312d1dbae1994770)). They only receive money, and their keys were thrown away once they were set up, so no one can move money out of them. On Dec 21 our own soak test blocked a payment to the first demo pharmacy, and that one block paused it for every visitor. That led to the two-family rule below.
- **Two wallets, one firewall.** [`scripts/pocket.mjs`](../scripts/pocket.mjs) deploys Pocket ([`contracts/pocket`](../contracts/pocket/src/lib.rs)), a second wallet written separately from the Pause vault, and the council [registers it](https://stellar.expert/explorer/testnet/tx/5cda0c777e9bdcd61ed023ec660b188dcfe26f8b12e51a0e91f6d9bb8c148b45) with 2 of its 3 signatures. Then Bola, who has never used Pause:
  - pays the pharmacy $30, [sent at once](https://stellar.expert/explorer/testnet/tx/66877a5dd57e7e24fdd1a578541baee36114a9dbfe34b37e20e97721db1c5567);
  - sends $900 to "Bank Security Team" and Pocket [pauses it as danger](https://stellar.expert/explorer/testnet/tx/ba77d5f7a7ed12781fea2fccaca93b6ecc10255c6f82adb678b61a0a6cdad54d), because of the 6 blocks families had made in Pause;
  - [reports it](https://stellar.expert/explorer/testnet/tx/cc71dd67d64030aafce911997503c2095d44a30fa0bcfa5ed078a53d875313a4): her money came back, and the firewall's record then held blocks from **both wallets** (7 families by then), so the warning page, the partner page and `check-recipient` say "through Pause and Pocket";
  - sends the pharmacy $1,500, which [pauses](https://stellar.expert/explorer/testnet/tx/87aae1870289e9b2e34bb25c4769d5baaa7ef5a580ffe70a8a4aab01984ac020) only because it's most of her money, and [reports it anyway](https://stellar.expert/explorer/testnet/tx/c655c74032d88f972216ab588b710f63554bd3e9178c90d2d6f2b78c78cbf0cd): she gets her money back, but nobody is warned and the pharmacy stays clear.

  We wrote Pocket and our council registered it: it shows that a second, differently designed wallet can plug in using only the firewall's public interface, not that another company has. Every transaction: [`deployments/testnet-pocket.json`](../deployments/testnet-pocket.json). Pocket's 34 tests ([`contracts/pocket/src/test.rs`](../contracts/pocket/src/test.rs)) run it next to the real vault: a block in either wallet pauses payments in the other, the same person counts once across both, removing Pocket voids its flags, and random action sequences always balance the books. Six bugs planted in Pocket one at a time were each caught.
- **One family can't smear a business.** [`scripts/rule.mjs`](../scripts/rule.mjs) shows the rule on testnet with a fresh shop (never the demo pharmacy): three established families pay it, so it is known to the network; one family's guardian [blocks a payment to it](https://stellar.expert/explorer/testnet/tx/1ea3166279df4944e4bc07fba3e2ed4201f730b19e8cac89f4c5813f1916cfe3); an ordinary $30 still [goes straight through](https://stellar.expert/explorer/testnet/tx/d0bf3f556ec060dc0c2b6d511d127fea641938dd14721e32332a04ca9a3a2a75) (1 flag, clear); after a second, independent family [blocks too](https://stellar.expert/explorer/testnet/tx/008e3e1a95139df7e5284c5cacc2e584004f26adbdb5555599befd12fd59ee25), the same $30 [pauses as caution](https://stellar.expert/explorer/testnet/tx/d324d3b3ec7af81e3e0680e26a85f4558aea0f760f24996b085693340d3fa55c). Every transaction: [`deployments/testnet-rule.json`](../deployments/testnet-rule.json).
- [`scripts/seed.mjs`](../scripts/seed.mjs) gives the demo pharmacy its good standing the same way any recipient earns it: three established families with their own guardians each pay it $60 through the vault (each payment first waits the short pause, because the pharmacy is still new) ([`deployments/testnet-seed.json`](../deployments/testnet-seed.json)). The scam account gets no seed: every flag on it comes from a real block, in the app or by `npm run pocket`.
- **Passkeys, in the app itself.** Choose the passkey during set-up and Ada's vault is owned by a passkey smart account (OpenZeppelin's account contract, through smart-account-kit 0.11.1; an earlier version of the contract was audited, this newer one and the kit weren't). [`e2e/passkey.cjs`](../apps/family/e2e/passkey.cjs) plays it in a real Chromium with a virtual authenticator against testnet: set-up, an instant payment, the scam pause and Tolu's block, a reload (the wallet reconnects), and an undo. That is 7 passkey prompts, and the run checks the authenticator's own count. A standalone test, with every transaction, is in [`deployments/testnet-passkey.json`](../deployments/testnet-passkey.json) ([`docs/history/spike.md`](history/spike.md)).
- **Your own Stellar wallet.** [`e2e/wallet-real.cjs`](../apps/family/e2e/wallet-real.cjs) makes a throwaway account in the real Albedo web wallet, connects it and plays the story: the pharmacy is [paid at once](https://stellar.expert/explorer/testnet/tx/9279eacf49296991b6ea153f8b05a0b3bb6a97468d16c69b4cb039cd23d018a5), and the $900 to the scam account is [paused](https://stellar.expert/explorer/testnet/tx/e3c66bd11d55b76c808715865cdaa467ae69f5250a8aa7373dac30d27f88cc3a), both signed in the wallet's own tab. [`e2e/wallet.cjs`](../apps/family/e2e/wallet.cjs) covers more, with stand-ins that speak each wallet's protocol: no wallet installed, wrong network, "no", a closed window, a changed transaction, coming back later, and another browser. The real Freighter extension has not been run by us; only its stand-in has.
- **The app's end-to-end test** ([`apps/family/e2e/story.cjs`](../apps/family/e2e/story.cjs)) plays the story as a first-time visitor against testnet, at phone and desktop sizes. [`e2e/paths.cjs`](../apps/family/e2e/paths.cjs) covers the other paths a real user hits: undo, guardian lets it through, reload mid-pause, going offline during set-up, the pause running out on its own, and screens from 320 px to 1440 px. [`e2e/screens.cjs`](../apps/family/e2e/screens.cjs) checks every screen and state on nine sizes, [`e2e/states.cjs`](../apps/family/e2e/states.cjs) plays 26 situations testnet can't be told to produce.

## Browsers, accessibility and speed

**Accessibility and bad networks:** the whole story works with the keyboard alone, and an automatic accessibility scan of 16 states finds nothing. Offline, silent and broken networks each get a plain explanation, never a false "all is well"; so does a page whose own files are refused or lost on the way. Tests: `e2e/a11y.cjs`, `e2e/errors.cjs`. No one has tried it with a real screen reader yet.

**Browsers:** the whole story passes in Chromium and in WebKit, the engine Safari is built on, from iPhone SE to desktop size (`e2e/story.cjs`, `e2e/webkit.cjs`). On Dec 23 a team member also played it in Safari on a real iPhone, with Face ID as Ada's key: [the $900 paused](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6), [Tolu's block](https://stellar.expert/explorer/testnet/tx/6a8ef2787eeee92f3a652ebbf0bea55a6f1962d212183328821317cf9a5f174d). The first one carries the passkey's signature, made for `stellar-pause.vercel.app` and marked "user verified".

**Speed:** measured through the whole story at phone CPU speed; a typical tap paints in under 50 ms and the slowest in under 100 ms. The main animations (network ping, warning wave, pause card, coin) were each measured on their own and drop no frames. [`performance.md`](performance.md).

## Testnet clocks

**Every rule is on in the testnet deployment**; only the clocks and amounts are scaled down so the story fits in minutes:

| Rule | Testnet | Realistic (used in the contract tests) |
|---|---|---|
| Caution pause / danger pause | 2 min / 10 min | 1 h / 24 h |
| Settings-change delay, trusting a new payee, and a new guardian's settling-in time | 1 min | 24 h |
| A family's block counts after | 1 payment, 10 s, $100 kept in the vault | 2 payments, 7 days, $200 kept |
| A new vault or attester counts, and a family's good word for a recipient, after | 1 min | 7 days |

## Checking and rebuilding the deployment

**If testnet is reset.** Stellar resets testnet 2–4 times a year, announces each reset at least two weeks ahead, and has no more resets scheduled for 2026 ([Stellar docs](https://developers.stellar.org/docs/networks)). A reset would erase these contracts. To rebuild everything with no keys from us: `stellar contract build`, then `npm run deploy && npm run seed && npm run pocket` in `scripts/` ([details](running.md#your-own-copy)). That writes the new contract IDs and code hashes to `deployments/testnet.json`, which the app reads, so `npm run dev` in `apps/family` works again with no other change.

**Check the deployment yourself:** `stellar contract build && cd scripts && npm ci && npm run verify`. It reads the chain and confirms that:
- each deployed contract runs exactly the code built from this repo;
- the firewall admin is a **2-of-3 multisig** account;
- the token issuer is **locked**;
- the vault, and Pocket (the second wallet), are registered with the firewall;
- storage rent is prepaid.
