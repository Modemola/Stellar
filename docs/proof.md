# Proof on testnet, transaction by transaction

Everything here can be checked on the explorer. The contract IDs and deployment transactions are in [`deployments/testnet.json`](../deployments/testnet.json); `stellar contract build && cd scripts && npm ci && npm run verify` confirms the deployed code is this repo's.

## The runs

- [`scripts/smoke.mjs`](../scripts/smoke.mjs) replays the story with fresh accounts. Latest run: [`deployments/testnet-smoke.json`](../deployments/testnet-smoke.json). It covers:
  - $300 to an account no established family has paid [paused](https://stellar.expert/explorer/testnet/tx/c0ae5a7dab925117600a6ecd69447c2d46f48ec9280c9deee4af57f545e5b070), Tolu (guardian for a few seconds) refused when trying to let it through early, and Mum [undoing it](https://stellar.expert/explorer/testnet/tx/7de3139e705be7e512a7530f3e3589b30f544e3a7b23d5d8427399a146d747e9);
  - a $30 payment [sent at once](https://stellar.expert/explorer/testnet/tx/a274f505187245b9f85146ab1e2731b546dd08df9dd5467e99016ae3c1cf4180);
  - a brand-new sock-puppet account [trying and failing](https://stellar.expert/explorer/testnet/tx/900c674b7556403f6afbdf1b1e5c450bf5e01cf4082eb3256c24efbd1504d096) to flag the pharmacy;
  - the $900 scam payment [paused as danger](https://stellar.expert/explorer/testnet/tx/02ae7cbe64cd0dd54f88033cba3c6618ac70542208a3bdbdf17a1e1ed84daf05);
  - Tolu's [block, which flags the scammer](https://stellar.expert/explorer/testnet/tx/3c340880ee7d6b7b30422a2c29c878c26edb1e24fde68a98593ee8fcf66ef639);
  - a second wallet's `check` seeing the flag.
- **The demo's pharmacy and its "Bank Security Team" scam account are testnet accounts our own deploy script created** ([pharmacy](https://stellar.expert/explorer/testnet/tx/f797003646398b17c737a4ceadbb4d806881dad47ddcac7c145abe5decacf297), [scam account](https://stellar.expert/explorer/testnet/tx/dd1ddc81e232e0d15215fae18080f47b58873ae866a778784e5a1a11547f23fb)). They only receive money, and their keys were thrown away once they were set up, so no one can move money out of them. On Dec 21 our own soak test blocked a payment to the first demo pharmacy, and that one block paused it for every visitor. That led to the two-family rule below.
- **Two wallets, one firewall.** [`scripts/pocket.mjs`](../scripts/pocket.mjs) deploys Pocket ([`contracts/pocket`](../contracts/pocket/src/lib.rs)), a second wallet written separately from the Pause vault, and the council [registers it](https://stellar.expert/explorer/testnet/tx/d6497383ee7e6b95133319bfa29f83c9b1089840e8a7763c933226a234b71a1a) with 2 of its 3 signatures. Then Bola, who has never used Pause:
  - pays the pharmacy $30, [sent at once](https://stellar.expert/explorer/testnet/tx/1dbe983765fd0015495e8450a638b3814dda61c81b3b44e2094cb450d23656cb);
  - sends $900 to "Bank Security Team" and Pocket [pauses it as danger](https://stellar.expert/explorer/testnet/tx/868903fda43a23524b2119ed7879b22bcf7ace616489508ea15e5e349cfe06f7), because of the 3 blocks families had made in Pause;
  - [reports it](https://stellar.expert/explorer/testnet/tx/960b5c14bd3841a16e4534a932db05b3f8358c606aa2d748bebf1842e80acd3d): her money came back, and the firewall's record then held blocks from **both wallets** (4 families by then), so the warning page, the partner page and `check-recipient` say "through Pause and Pocket";
  - sends the pharmacy $1,500, which [pauses](https://stellar.expert/explorer/testnet/tx/39e3405e72805eddb3e7af7a5f81b5b6d7695f95c78ec2381a87d2e25715e0ac) only because it's most of her money, and [reports it anyway](https://stellar.expert/explorer/testnet/tx/e1e5656b1ed844cf5353aa1523b03b126aacfa4e91a39ca7b3b7f8e64aa2b3b3): she gets her money back, but nobody is warned and the pharmacy stays clear.

  We wrote Pocket and our council registered it: it shows that a second, differently designed wallet can plug in using only the firewall's public interface, not that another company has. Every transaction: [`deployments/testnet-pocket.json`](../deployments/testnet-pocket.json). Pocket's 34 tests ([`contracts/pocket/src/test.rs`](../contracts/pocket/src/test.rs)) run it next to the real vault: a block in either wallet pauses payments in the other, the same person counts once across both, removing Pocket voids its flags, and random action sequences always balance the books. Six bugs planted in Pocket one at a time were each caught.
- **One family can't smear a business.** [`scripts/rule.mjs`](../scripts/rule.mjs) shows the rule on testnet with a fresh shop (never the demo pharmacy): three established families pay it, so it is known to the network; one family's guardian [blocks a payment to it](https://stellar.expert/explorer/testnet/tx/8b8013c79d3072772c3f1c58653942fe02d04ef486d070d2185acc7114450021); an ordinary $30 still [goes straight through](https://stellar.expert/explorer/testnet/tx/e590a552059e6b24474ee4d0bc8afb90c856c79dfb5eeceb575959edba97f506) (1 flag, clear); after a second, independent family [blocks too](https://stellar.expert/explorer/testnet/tx/3cb6701c9404459e7972f12bf54a7c890fa35b68cfe966e57cea6b58781054fd), the same $30 [pauses as caution](https://stellar.expert/explorer/testnet/tx/56cfdcda53f1e83916678f16600a3ffb304d10542f9e702b96ae95c6d1029c35). Every transaction: [`deployments/testnet-rule.json`](../deployments/testnet-rule.json).
- [`scripts/seed.mjs`](../scripts/seed.mjs) gives the demo pharmacy its good standing the same way any recipient earns it: three established families with their own guardians each pay it $60 through the vault (each payment first waits the short pause, because the pharmacy is still new) ([`deployments/testnet-seed.json`](../deployments/testnet-seed.json)). The scam account gets no seed: every flag on it comes from a real block, in the app or by `npm run pocket`.
- **Passkeys, in the app itself.** Choose the passkey during set-up and Ada's vault is owned by a passkey smart account (OpenZeppelin's account contract, through smart-account-kit 0.11.1; an earlier version of the contract was audited, this newer one and the kit weren't). [`e2e/passkey.cjs`](../apps/family/e2e/passkey.cjs) plays it in a real Chromium with a virtual authenticator against testnet: set-up, an instant payment, the scam pause and Tolu's block, a reload (the wallet reconnects), and an undo. That is 7 passkey prompts, and the run checks the authenticator's own count. The earlier standalone test (run against the previous deployment, whose contracts are still on testnet), with every transaction, is in [`deployments/testnet-passkey.json`](../deployments/testnet-passkey.json) ([`docs/spike.md`](spike.md)).
- **Your own Stellar wallet.** [`e2e/wallet-real.cjs`](../apps/family/e2e/wallet-real.cjs) makes a throwaway account in the real Albedo web wallet, connects it and plays the story: the pharmacy is [paid at once](https://stellar.expert/explorer/testnet/tx/4b7cfbab92c91431944e4c02acd520ce0c94b1640e247f1baff6949c16c3281c), and the $900 to the scam account is [paused](https://stellar.expert/explorer/testnet/tx/256e639dfc241850ba7ed60a028cb5abcd06c65d56d8847c960a5368a3975770), both signed in the wallet's own tab. [`e2e/wallet.cjs`](../apps/family/e2e/wallet.cjs) covers more, with stand-ins that speak each wallet's protocol: no wallet installed, wrong network, "no", a closed window, a changed transaction, coming back later, and another browser. The real Freighter extension has not been run by us; only its stand-in has.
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
