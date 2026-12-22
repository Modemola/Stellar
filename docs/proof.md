# Proof on testnet, transaction by transaction

Everything here can be checked on the explorer. The contract IDs and deployment transactions are in [`deployments/testnet.json`](../deployments/testnet.json); `stellar contract build && cd scripts && npm ci && npm run verify` confirms the deployed code is this repo's.

## The runs

- [`scripts/smoke.mjs`](../scripts/smoke.mjs) replays the story with fresh accounts. Latest run: [`deployments/testnet-smoke.json`](../deployments/testnet-smoke.json). It covers:
  - $300 to an account no established family has paid [paused](https://stellar.expert/explorer/testnet/tx/f8c51622934435bad7efbd7dc89a39b6bef31c520deb87329cfec7ee56f158c5), Tolu (guardian for a few seconds) refused when trying to let it through early, and Mum [undoing it](https://stellar.expert/explorer/testnet/tx/7fab4b13fe531b5c83037d6674f4fcba6c3d8698cf58bd74056e4d0a829dda37);
  - a $30 payment [sent at once](https://stellar.expert/explorer/testnet/tx/6d07597a05d2211e2a23ad64a57af0520fa9be1f1adc1f7a0693953e15029a3f);
  - a brand-new sock-puppet account [trying and failing](https://stellar.expert/explorer/testnet/tx/385313955fdb402d598dbfa941d85c00427f9ec9602e6ab5af3183676b2fc47f) to flag the pharmacy;
  - the $900 scam payment [paused as danger](https://stellar.expert/explorer/testnet/tx/226b990c7fa26242de83992a1d0dd0d60a3d5c3ad303f971add344e8a80bbf99);
  - Tolu's [block, which flags the scammer](https://stellar.expert/explorer/testnet/tx/4dd32d537398f7616811424878e840c038115fe882f5d1b69c91dca3f78135b1);
  - a second wallet's `check` seeing the flag.
- **The demo's pharmacy and its "Bank Security Team" scam account are testnet accounts our own deploy script created** ([pharmacy](https://stellar.expert/explorer/testnet/tx/764b7b5b5cac645a7aad9a01d5d28e750c7c434a8335f888e95c8034d0af91a8), [scam account](https://stellar.expert/explorer/testnet/tx/b07e77e32719efca24d10ffea6299c927d2d33355a3d0bc979c0e5deb6cc1eae)). They only receive money, and their keys were thrown away once they were set up, so no one can move money out of them. On Dec 21 our own soak test blocked a payment to the first demo pharmacy, and that one block paused it for every visitor. That led to the two-family rule below.
- **Two wallets, one firewall.** [`scripts/pocket.mjs`](../scripts/pocket.mjs) deploys Pocket ([`contracts/pocket`](../contracts/pocket/src/lib.rs)), a second wallet written separately from the Pause vault, and the council [registers it](https://stellar.expert/explorer/testnet/tx/e7406d7cc852bdffbc097c6fe06485d6c8b91367c947ad74e140217a9f3e3ade) with 2 of its 3 signatures. Then Bola, who has never used Pause:
  - pays the pharmacy $30, [sent at once](https://stellar.expert/explorer/testnet/tx/fc08b9a8a0cf42c3854e6063fffe5460a6ccd7d734e986c1a2ada7d56d3a6f88);
  - sends $900 to "Bank Security Team" and Pocket [pauses it as danger](https://stellar.expert/explorer/testnet/tx/69bc73c4c69ef37114efe7504862b46326c17670af88663f08642f636a2317dc), because of 20 blocks families made in Pause;
  - [reports it](https://stellar.expert/explorer/testnet/tx/94d5a9acb28d54ad4d3b92fea206ab41b0835ba9ef063e01bfe9c771d1a02ee2): her money came back, and the firewall's record then held blocks from **both wallets** (21 families), so the warning page, the partner page and `check-recipient` say "through Pause and Pocket";
  - sends the pharmacy $1,500, which [pauses](https://stellar.expert/explorer/testnet/tx/bf06d321585d9c8d2840d0598360ad57a15904dd2e09eff25ea3060e73958f64) only because it's most of her money, and [reports it anyway](https://stellar.expert/explorer/testnet/tx/c1c0b670905b51a2637ecf5c600bc70d50d6aa1cd8da142d51527629252209a2): she gets her money back, but nobody is warned and the pharmacy stays clear.

  We wrote Pocket and our council registered it: it shows that a second, differently designed wallet can plug in using only the firewall's public interface, not that another company has. Every transaction: [`deployments/testnet-pocket.json`](../deployments/testnet-pocket.json). Pocket's 34 tests ([`contracts/pocket/src/test.rs`](../contracts/pocket/src/test.rs)) run it next to the real vault: a block in either wallet pauses payments in the other, the same person counts once across both, removing Pocket voids its flags, and random action sequences always balance the books. Six bugs planted in Pocket one at a time were each caught.
- **One family can't smear a business.** [`scripts/rule.mjs`](../scripts/rule.mjs) shows the rule on testnet with a fresh shop (never the demo pharmacy): three established families pay it, so it is known to the network; one family's guardian [blocks a payment to it](https://stellar.expert/explorer/testnet/tx/4563c03d53151cd5f2fb561cc1178b71dc50b6ed3431c45c10cdeb9ec1d2a4bf); an ordinary $30 still [goes straight through](https://stellar.expert/explorer/testnet/tx/ba5a98b6da4d455fb9185f234a59f4720d0a51d57465fd2230cc8d47cf92b36c) (1 flag, clear); after a second, independent family [blocks too](https://stellar.expert/explorer/testnet/tx/96aae27cc6adc323b643cbbdffb6772dee1f53a19ba5557586d6c1d53d9b1155), the same $30 [pauses as caution](https://stellar.expert/explorer/testnet/tx/e43a8b336aafe8becf1e7589c140ccd90cca73f114081ef146be988a7d3a3632). Every transaction: [`deployments/testnet-rule.json`](../deployments/testnet-rule.json).
- [`scripts/seed.mjs`](../scripts/seed.mjs) gives the demo pharmacy its good standing the same way any recipient earns it: three established families with their own guardians each pay it $60 through the vault (each payment first waits the short pause, because the pharmacy is still new) ([`deployments/testnet-seed.json`](../deployments/testnet-seed.json)). The scam account gets no seed: every flag on it comes from a real block, in the app or by `npm run pocket`.
- **Passkeys, in the app itself.** Choose the passkey during set-up and Ada's vault is owned by a passkey smart account (OpenZeppelin's account contract, through smart-account-kit 0.11.1; an earlier version of the contract was audited, this newer one and the kit weren't). [`e2e/passkey.cjs`](../apps/family/e2e/passkey.cjs) plays it in a real Chromium with a virtual authenticator against testnet: set-up, an instant payment, the scam pause and Tolu's block, a reload (the wallet reconnects), and an undo. That is 7 passkey prompts, and the run checks the authenticator's own count. The earlier standalone test (run against the previous deployment, whose contracts are still on testnet), with every transaction, is in [`deployments/testnet-passkey.json`](../deployments/testnet-passkey.json) ([`docs/spike.md`](spike.md)).
- **Your own Stellar wallet.** [`e2e/wallet-real.cjs`](../apps/family/e2e/wallet-real.cjs) makes a throwaway account in the real Albedo web wallet, connects it and plays the story: the pharmacy is [paid at once](https://stellar.expert/explorer/testnet/tx/0a3ec991fe207d163e3680cac65e4d0c049e1286c22578416fdd7c730e8ed2a6), and the $900 to the scam account is [paused](https://stellar.expert/explorer/testnet/tx/50b6830561f265bb36bac335cb9e95d92780443949f2970a18811bb1c643d4d3), both signed in the wallet's own tab. [`e2e/wallet.cjs`](../apps/family/e2e/wallet.cjs) covers more, with stand-ins that speak each wallet's protocol: no wallet installed, wrong network, "no", a closed window, a changed transaction, coming back later, and another browser. The real Freighter extension has not been run by us; only its stand-in has.
- **The app's end-to-end test** ([`apps/family/e2e/story.cjs`](../apps/family/e2e/story.cjs)) plays the story as a first-time visitor against testnet, at phone and desktop sizes. [`e2e/paths.cjs`](../apps/family/e2e/paths.cjs) covers the other paths a real user hits: undo, guardian lets it through, reload mid-pause, going offline during set-up, the pause running out on its own, and screens from 320 px to 1440 px.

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
