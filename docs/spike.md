# Spike: technical route (Dec 20)

## Decision: our own Pause vault contract holds the money
Users' funds sit **inside the Pause contract**, keyed by owner. Money can leave only by Pause's rules: instant to trusted payees under the daily limit, otherwise a cooling-off hold that the owner can undo and a guardian can block.

**Why not a Smart Account Kit policy?** OpenZeppelin smart-account policies can only **allow or deny** an authorization. They cannot *hold* funds for 24 hours, auto-release them, or let a guardian claw a payment back. A policy-only design would also let a scammer talk the owner into editing the account's own rules. Keeping every rule in one Rust contract means:
- it can't be bypassed (the money is in the vault, not in a wallet that can sign around it);
- judges can read and verify every rule in one file, with tests;
- it works with **any** Stellar address as owner or guardian: a passkey smart account, a normal wallet, or a browser key in demo mode.

## Sign-in and fees
- **Real mode:** passkey (Face ID / fingerprint) smart account via `smart-account-kit` 0.11.1. The owner is the smart account's `C…` address, and calls to Pause are signed with `kit.signAndSubmit`.
- **Fees:** SDF's public testnet fee sponsor (relayer proxy) only accepts requests from the kit's own demo site (CORS) and only allowlisted wallet calls, so **we can't use it**. Instead, each browser generates its own throwaway testnet key, funds it with Friendbot and uses it as the fee payer / kit `deployerSecret`. The user never sees or pays a fee, and **no key is ever committed**, as the rules require.
- **Demo mode:** both personas (Grandma and Daughter) use browser-generated keys, so judges can try everything on one screen in seconds with no passkey prompts.

## Muxed deposit addresses (Protocol 30, CAP-84): optional
A transfer to a `W…` address credits the contract **without calling it**; the user ID appears only in events. Crediting it on-chain would need a trusted indexer, a weak point in a money-safety product. **Deposits go through `deposit()`**; muxed addresses are future work, documented with that trust assumption.

## Stellar Registry: feasible, later
Publish via `stellar-registry-cli` to the `unverified` namespace (testnet.rgstry.xyz). Scheduled for Dec 27–28 if time allows.

## Toolchain verified
- Rust 1.97 + `wasm32v1-none`, `soroban-sdk` 30.1.0: builds.
- Stellar CLI 30.0.1: builds Wasm. *(In this cloud session only, the CLI can't use the HTTPS proxy, so deploys run through a Node script with `@stellar/stellar-sdk` 17.4.0. That doesn't affect judges.)*
- **Testnet round trip proven:** upload tx `93d4042abd19b750cad09c3b33fcafe3b8a93d1a53e680b7f9b21097d53d4442`, deploy tx `ce53b5bd2765800f199706e0d935dd55bdc43f0ce94b2ef161cbd45daefb4811` (spike contract, to be replaced).

## Still to prove (Dec 21)
- A passkey smart account calling the Pause contract end to end in a real browser (Playwright virtual authenticator). Fallback if it fights us for more than half a day: ship demo mode + a normal Stellar wallet (Varial via Stellar Wallets Kit) and list passkeys as future work.
