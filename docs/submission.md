# Submission text (DoraHacks BUIDL)

Keep this in sync with the README. Every claim here links to something a judge can check.

---

## Pause, the scam firewall for Stellar

**One line:** A payment pauses only when the network says the recipient is risky. The owner can undo it, a guardian can block it, and every real block warns every wallet on Stellar.

### The problem

Scams don't break cryptography. They talk people into pressing Send. Once a push payment is sent, it is final. Older people are hit hardest: the FBI's Internet Crime Complaint Center counted **$2.8 billion** lost to crypto scams by people over 60 in 2024, more than any other age group ([report coverage](https://www.theblock.co/amp/post/351746/fbi-says-americans-over-60-lost-nearly-3-billion-to-crypto-scams-in-2024)).

Regulators are already moving that loss onto payment firms. Since 7 October 2024, UK payment providers must refund authorised push-payment scam victims up to £85,000, with the **cost split 50:50 between the sending and the receiving firm** ([Payment Systems Regulator](https://www.psr.org.uk/news-and-updates/latest-news/news/psr-confirms-its-decision-on-app-scams-reimbursement/)). A firm that can see a scam account before the money moves saves real money.

### What we built

Two Soroban contracts and an app, live on testnet:

- **`firewall`**: a shared registry that any wallet can ask about a recipient before a payment. It answers *clear*, *caution* or *danger*; the strongest signal wins. Its signals are hard to fake:
  - how many distinct, established families blocked a real escrowed payment to that account in the last 30 days;
  - whether the account is new to the network;
  - whether the amount is unusual for this payer.
- **`vault`**: holds a family's money. Clear payments go at once. Risky ones wait (2 min / 10 min on testnet; 1 h / 24 h in the realistic settings the tests use). The owner can undo. The guardian can block or let it through. When a guardian blocks, the money comes back and the firewall is told. The vault has no admin and no upgrade path.
- **The family app**: the full story with zero setup, in your browser.
  - Ada pays her pharmacy; it goes straight through.
  - A fake "bank" calls and gets her to send $900; it pauses.
  - Her daughter Tolu blocks it on her own phone.
  - A different wallet now sees the warning.

  The count of families shown is real, across everyone who has tried it.

### What's new

Holds and guardians alone are not the idea. The idea is the **network signal**: a block in one family's vault becomes a warning in every wallet, and it is built so a scammer can't cheaply fake it or wash it away.

- Only real, escrowed, blocked payments create flags, and only from established families with money at stake.
- One family counts once. So does one guardian, even one who guards many sock-puppet families.
- Flags only ever pause a payment, never block it. A wrongly flagged business can be verified, which caps it at a short caution pause.
- The shared registry stores hashes of families and guardians, not addresses.
- The firewall admin is a 2-of-3 multisig. It can't write flags. A new vault only counts after a public delay. Removing a vault voids every flag it wrote.

Any Stellar wallet can enforce the signal with about 10 lines of code. The partner page in the app shows them.

### Proof (all checkable)

- Contract IDs: firewall `CBYDLGXX66ZDXRQ5PUPNZFLGBBUR4NSTSGLKNKPCT2N64PRETXLIA5AS`, vault `CDYPTX3D7RLBVUNHUPIQGXAUZWLE2G75ID4AXP4KMBIIGLBH5J5TS754`, faucet `CAW4G3RYLJLWHAEXQHY7MJTNPFEON4ZRGOWI5CSJEU4J7UJUFT7ZHZON`. Explorer links and deployment transactions are in the README and `deployments/testnet.json`.
- `npm run verify` reads the chain and confirms:
  - the deployed wasm matches this repo;
  - the admin is a 2-of-3 multisig;
  - the token issuer is locked.
- `npm run smoke` replays the whole story with fresh accounts. Its transactions are in `deployments/testnet-smoke.json`.
- Passkey smart-account wallets work with the vault: `deployments/testnet-passkey.json`.
- `cargo test`: 51 contract tests, including a randomized test that checks the vault never loses or invents money. We broke 16 safety rules on purpose, one at a time, and a test failed for each.
- The app has end-to-end tests on testnet:
  - the main story;
  - undo, approve, reload, offline, and the pause running out;
  - screens from 320 px to 1440 px.
- Performance at phone CPU speed: taps paint in under 40 ms, and fewer than 0.3% of frames are slow.

### Run it

```sh
cd apps/family && npm ci && npm run dev    # open http://localhost:5200
```

**Live app:** https://modemola.github.io/Stellar/ (and what another wallet sees: https://modemola.github.io/Stellar/partner.html). Built from `main` by `.github/workflows/pages.yml`; the end-to-end tests pass against it.

### Who would use it

Wallets and payment apps that hold customers' money and carry the cost when those customers are scammed. They don't have to adopt our vault: any wallet can call `check` before sending, and add its own vault to the network to contribute blocks.
