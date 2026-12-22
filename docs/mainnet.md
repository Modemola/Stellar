# Path to mainnet

Pause runs on testnet. Nothing of ours is on mainnet yet. This page says what would change, what it would cost, in what order we'd do it, and what could still go wrong.

## What it costs

`cd scripts && npm run mainnet-cost` asks mainnet itself: it simulates uploading this repo's exact contract code and reads the live rent settings. It signs and sends nothing. Its answer on Dec 22, 2026:

| Contract | Upload, with the first 120 days of rent | Rent per year after that |
|---|---|---|
| `firewall` | 22.3 XLM | about 68 XLM |
| `vault` | 38.8 XLM | about 118 XLM |
| **Together** | **61.1 XLM** | **about 186 XLM** |

These are the network's quotes, which include a safety margin (on testnet, the firewall upload was quoted at 12.9 XLM and [charged 10.8](https://stellar.expert/explorer/testnet/tx/6c259986bd2bb5921ca1dfe8999a31d9d1fce745cdbeeb2bc7688135970a8847)). Creating the contracts, the council account and the roles adds a few XLM.

- **Asking for a verdict is free.** `check` runs as a simulation: no fee, no signature. That is all a wallet needs to warn its users.
- **Storage rent has to be prepaid by someone.** A contract's code pays rent, and ours top it up when called, at the caller's expense. On testnet we found that a quiet spell lands on the next visitor: a vault left idle for a day and a half would have charged 4.6 XLM to open instead of 0.4. Now `npm run renew` prepays everything to the network's maximum of 180 days, and `npm run verify` fails if it runs low. On mainnet that is one scheduled job.
- **The rate can rise.** Mainnet charges the minimum rent today because its stored data (1.6 GB) is well under its target (3 GB). Testnet is close to its own target and charges about ten times as much, which is what mainnet would cost if it filled up.

## What stays the same, and what changes

The contracts don't change: the token, clocks and amounts are set when they are deployed, and the contract tests already run with the realistic values.

| | Testnet today | Mainnet |
|---|---|---|
| Money | A test dollar from our faucet | USDC, contract `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` (issuer domain circle.com; 7 decimals, like our test dollar). No faucet |
| Pauses | 2 min / 10 min | 1 h / 24 h |
| A family's block counts after | 1 payment, 10 s, $100 kept in the vault | 2 payments, 7 days, $200 kept |
| A new wallet's blocks count after | 1 min | 7 days, in public |
| Firewall council (2 of 3 keys) | Three keys, one operator (us) | Three keys held by three separate organisations |
| Who signs | A throwaway key in the browser, or a passkey | Passkey only, on Pause's own domain |
| Network connection | Stellar's free testnet server | A paid provider; Stellar runs no public one for mainnet ([docs](https://developers.stellar.org/docs/networks)) |
| Contract review | Our own tests, and a review by separate AI agents ([review.md](review.md)) | An outside audit before any real money |

## The order we'd do it in

The firewall holds no money, so it can go first. The vault holds people's savings, so it goes last.

1. **Firewall, warnings only.** Deploy the firewall with the realistic settings and a council of three organisations. Wallets read it. No user money is involved.
2. **First partner wallet writes to it.** The council registers the wallet, and its users' blocks start to count after 7 public days. Pocket has done these exact steps on testnet (`npm run pocket`).
3. **Outside audit** of the vault and firewall, and a fix for everything it finds.
4. **Vault with a small group.** Invited families and low balances first, then open.

**What a wallet has to do:** to *read*, make one free contract call before each payment (the ~10 lines on the [partner page](https://modemola.github.io/Stellar/partner.html), with the mainnet address). To *write*, hold the payment in its own contract, call `record_block` when a user stops a scam, and be registered by the council.

## What could still go wrong

- **On day one the firewall is empty.** It has no warnings, and every recipient counts as "new to the network", so in the vault every payment of $50 or more would pause for an hour until recipients build a history. Two things help, and both are already in the contracts: a registered attester can verify known businesses and exchanges, which lifts that pause; and the verdict lists each signal separately, so a wallet can treat "new" as a note and pause only on real blocks. It still means the first wallets give more than they get. That is why we'd start with one wallet that has many users.
- **The USDC issuer can freeze a balance** (`npm run mainnet-cost` shows the flag). All families' money sits in one vault contract, so a freeze would stop everyone at once. One vault per partner wallet would limit that.
- **No upgrade path, on purpose.** A bug found after launch means deploying a new vault and asking families to move. That protects them from us, and it is why the audit comes before the vault.
- **Pause numbers are shared by the whole vault,** so two payments paused in the same few seconds can collide. The app retries today. At mainnet volume the vault should number pauses per family, as Pocket already does. That is a contract change to make before the audit.
- **Nobody has asked for it yet.** No wallet has agreed to integrate Pause and no organisation has agreed to join the council. Those two conversations come before any deployment.
