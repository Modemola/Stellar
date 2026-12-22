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

## Passkey test: PASSED (Dec 20)
`spikes/passkey/`: a real Chromium with a virtual WebAuthn authenticator (`node run.cjs` with `npm run dev` running).
1. Browser makes a throwaway fee key and funds it via Friendbot (no secrets in code).
2. `smart-account-kit` 0.11.1 creates a passkey smart account (stellar-accounts v0.8.0): deploy tx `77aee00b00fe7426d479f032e3576c22354ec99fe203b85129d2f01fe0ce8cb0`, wallet `CDM4BUHLKE6XLAFJP3SF3IBX5F4VOS6LJT4YLZUEW6MN7GFL5BKVCHI4`.
3. The passkey signs a call to our contract that requires the wallet's auth (`create_circle(creator = wallet)`), via `kit.signAndSubmit` with the fee key as source: tx `b40ea142b5dc07cbb76c0b9954fae09e52125effe17ea2b601a117d46e479b0d`. The authenticator's sign count went to 2 (register + sign).

**Settings that matter:** `deployerSecret` = the browser's funded fee key, `forceMethod: "rpc"`, `indexerUrl: false`, `horizonUrl: false` (Horizon isn't needed), served from `localhost` (WebAuthn rejects IP addresses).
**Timing:** wallet creation ~6 s; a passkey-signed contract call ~7 s end to end (sign, re-simulate, submit, wait for ledger). The app needs a designed "sending…" state.
**Decision:** passkeys are in for real mode; demo mode keeps browser keys for one-screen speed.

## Passkey wallet x vault: PASSED (Dec 20, again on the final contracts Dec 22)
`spikes/passkey/vault.html` (`node run.cjs vault.html`): a passkey smart account uses the real deployed vault (see `deployments/testnet-passkey.json` for every tx).
- The faucet fills the vault itself, so the wallet needs no trustline and no second prompt. (On Dec 20 the passkey also signed a deposit with its nested token transfer; that worked too.)
- The passkey signs **open, invite guardian, pay, withdraw**; the authenticator's sign count went to 5 (register + 4).
- The $900 payment to a stranger was held at danger, the guardian (a plain key) blocked it, and the money came back: 1,900 = 2,000 - 100 withdrawn.
- Each passkey action took 4-5 s end to end. The app must show the result optimistically and confirm when the ledger closes.
