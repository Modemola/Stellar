# How Pause works, in full

The [README](../README.md) has the short version. This page has the whole story step by step, every rule that makes the signal hard to game, who controls what, and how the web app protects its users.

## The story, step by step

**Live app: https://stellar-pause.vercel.app/** (open it on your phone; nothing to install).

The family app runs the whole story on **Stellar testnet** with zero setup. Your browser makes two throwaway test accounts (Ada and her daughter Tolu), so there's no wallet and no sign-up.

```sh
cd apps/family && npm ci && npm run dev     # then open http://localhost:5200
```

1. Ada's vault is opened and funded on testnet (~15 s, with explorer links). Meanwhile a card shows what the shared firewall tells every wallet, right now, about the scam account she is about to meet.
2. **Ada pays her pharmacy $30.** The payment is already filled in; press **Send**. The network says *clear*, and it's sent at once.
3. **The phone rings.** "Your bank" tells her to move $900 to a "safe account". She sends it. The network says *danger* (families have already blocked this account, and the amount is unusual for her), so the payment **pauses**.
4. **Tolu's phone** (on a phone, the paused card has a **Go to Tolu's phone** button) reads the pause from the chain. She taps **Block**: the money goes back to Ada, and the scam account is **flagged for every wallet**. The count shown is the real number of families who blocked it on the shared firewall (shown as "32+" once it reaches the cap below). Most of those families come from our own automated test runs (the end-to-end and soak tests play the story with fresh accounts each time); judges' and visitors' blocks add to the same count. The radar also lists accounts blocked outside the story, such as the one each `npm run smoke` run flags; the app marks those as unnamed and says so.
5. **Share the warning.** Tolu's card offers a link and a picture to send to anyone who might get the same call. The link (`warn.html?a=<address>`) carries only the address; the page asks the firewall live when it's opened. So a forwarded warning can't be faked (it shows *Danger* only if real families blocked the account), and it can't go stale (if the network stops warning, the page says so, and never calls an account "safe"). On phones the share sheet opens with the picture; on desktop a panel offers copy link and save picture.
6. **"What another wallet sees"** plays a different wallet that never saw Ada. One tap checks the scam account, the pharmacy, or a brand-new random account against the shared firewall, live. It shows the ~10 lines of code any wallet needs.
7. **An AI agent asks first** (same page): an agent asked to make three payments checks each recipient and follows one rule: clear, pay; caution, ask its human; danger, refuse. See [For AI agents](../README.md#for-ai-agents).

**With a passkey:** during set-up, tap **"Or let Ada sign with a passkey"**. Ada's vault is then owned by a passkey smart account (Face ID, fingerprint or a security key), and every one of her actions (opening the vault, inviting Tolu, each payment, undo) asks for the passkey. Her browser's test key only pays the fees. The quick demo stays the default because it needs no prompts.

**With your own Stellar wallet:** tap **"Use my own wallet"** at the top ("My wallet" on a phone) and choose:

| Wallet | Kind | Where |
|---|---|---|
| Freighter | Browser extension, set to Test Net | A computer |
| Albedo | Web wallet, opens in its own tab | A computer or a phone |

You play Ada, and your account owns the vault. The app asks your wallet to approve opening the vault, inviting Tolu, each payment and each undo. If your account isn't on testnet yet, the app fills it with test XLM. Tolu stays a test account in this browser, so you can play both sides. The app never sees your secret key, and a signature made for testnet isn't valid on mainnet. Come back later with the same wallet and the app picks up the vault you already have. From another browser, the new Tolu takes over as guardian after the vault's normal waiting time.

A three-step strip at the top ("The network checks", "Risky payments pause", "Other wallets are warned") lights up as the story reaches each step.

## How Pause uses Stellar

The money, the rules and the shared warnings are all on Stellar. Pause has no server: the app is a web page that talks to the network, and any other app can use the same contracts.

| Stellar feature | What it does in Pause | See it |
|---|---|---|
| **Contracts that call contracts** | Every payment from a vault asks the firewall *inside the payment itself*, so no app can skip the check. A guardian's block gives the money back and records the warning in one transaction; if the firewall refuses the warning, the money still goes back. | `judge` and `block` in [`contracts/vault`](../contracts/vault/src/lib.rs), [a block](https://stellar.expert/explorer/testnet/tx/6a8ef2787eeee92f3a652ebbf0bea55a6f1962d212183328821317cf9a5f174d) |
| **Free reads** | Any wallet can ask about an account by simulating `check`: no fee, no signature, no account. | [Partner page](https://stellar-pause.vercel.app/partner.html) |
| **Passkey accounts** | A contract account can own Ada's vault, and a contract checks each signature she makes with Face ID or a fingerprint. | [A $900 payment approved on an iPhone](https://stellar.expert/explorer/testnet/tx/e9a606667f71293c7e03acaed86fb2242caed2a4859323524da567b4a5a9e6d6) |
| **Ordinary Stellar tokens** | The vault moves money through the standard token interface. On testnet that is our test dollar; on mainnet it would be USDC, with the same code. | [`mainnet.md`](mainnet.md) |
| **Multisig accounts** | The firewall's admin is a normal Stellar account that needs 2 of 3 keys. We hold all three on testnet; partner wallets should hold them on mainnet. | `npm run verify` |
| **Fee-bump transactions** | When a call costs more than an ordinary transaction's fee field can hold, a second throwaway account pays, never the visitor's own wallet. | [`fees.js`](../apps/family/src/fees.js) |

**Why it belongs here:** a warning is only useful if every wallet can read it before paying, for free, from a record no single company can quietly edit. **What it can't do:** stop an ordinary Stellar payment. It protects money in a vault, or in any wallet that checks the firewall.

## Why it is hard to game

The tests check each of these (`contracts/*/src/test.rs` and `attacks.rs`):

- **Only real, escrowed, blocked payments create flags.** The block must come from a registered vault, be at least $50, and come from an *established* family: one that has paid before and has kept its stake ($100 on testnet) in the vault without a break. Brand-new accounts can't flag anyone, and neither can money borrowed for a few minutes. A family that is tricked into sending everything still counts: paused money hasn't left.
- **One person counts once,** as a family or as a guardian, in either wallet. Someone guarding many sock-puppet families adds one flag, not many, and a couple guarding each other adds one, not two. Flags fade after 30 days.
- **A warning counts at once; trust has to age.** A family that pays someone gives them a good word, but it counts only after a public delay without a block (1 minute on testnet, 7 days in the realistic settings). A block cancels the good words that haven't aged, a flagged account earns no new ones, and a danger payment that simply ran out gives none. So a scammer can't buy a warning off after it was given, and their own victims don't make them look trusted.
- **A warning also protects money that is already waiting.** If the network starts warning about a recipient while other people's payments to them are paused, those wait once more under what the network knows now (twice at most, so nothing waits for ever).
- **New accounts get a short pause.** A payment of $50 or more to an account that fewer than 3 established families have paid waits the short, undoable pause (1 hour for real). "Send half your savings to this new account now" can't go out instantly, and neither can the same sum in small pieces: payments to one stranger add up over a day. Verified businesses and known shops aren't slowed.
- **The strongest signal wins.** A flag can never make a risky payment look safer.
- **Storage is bounded.** The firewall keeps the 32 newest blocks per account from each wallet and drops that wallet's older ones, so the app shows "32+" from there on, and one wallet can't crowd out another. Danger needs only 3.
- **One family can't smear a business.** One family's block puts a stranger (an account still new to the network) under caution, but an account that 3 established families already pay is paused only once **2 different families** have blocked it. Danger still needs 3. A scam account that buys good standing first gains little: it needs 3 established families with their own guardians, each paying it $50 or more, and is then paused after 2 blocks instead of 1. Shown on testnet by `npm run rule` ([proof](proof.md)).
- **Flags only ever pause, never block.** A business flagged unfairly can be *verified* by a registered attester, which caps it at a short caution pause.
- **Good standing is as hard to fake as a flag.** A recipient stops being "new to the network" only after **3** established families, with 3 different guardians, have each paid it at least $50. Dust payments count for nothing, and a family vouches for at most 10 new recipients per 30 days.
- **Smearing costs real money, and is limited.** A family's blocks warn the network about at most 3 accounts per 30 days, and after each counted block the family's stake ($100 on testnet) is locked in its vault for 30 days. Pausing an honest shop that families already pay takes 2 established families and pushing it to danger takes 3; one family can't smear an unlimited number of shops with the same stake.
- **Guardians can't take money.** Only the owner's signature moves funds. A guardian can't approve a payment to themselves, and blocking only returns money to the owner.
- **Being talked out of protection is slow.** While there is a guardian, removing or replacing them waits out a delay the guardian can see, and the guardian can object once to add one more delay (time to call the owner; never a veto). A guardian who agrees early agrees to the exact change on their screen, and never to trusting themselves. Trusting a new payee always waits the delay, guardian or not, and a trusted payee still waits the short pause when the payment is a danger. Large withdrawals are held too, and "large" also counts what went out lately (it fades evenly over 24 hours, so there is no right minute to wait for), so splitting it into halves doesn't help.
- **A scammer can't gain by becoming the guardian.** A new guardian can block at once (that only returns money), but can't let anything through early or approve a settings change until they have held the role for the settings delay. By then the pause has done its job.
- **Money moves only by the rules, under random attack.** Property-based tests ([`contracts/vault/src/props.rs`](../contracts/vault/src/props.rs)) play 160 random sequences of up to 80 steps by two owners, their guardians, strangers and the clock. Every call carries only its caller's signature. After **every step** they check the token ledger itself:
  - the vault holds exactly what owners have plus what is paused;
  - only the owner spends, withdraws or undoes;
  - only the current guardian blocks or lets through: never to themselves, and never while brand new;
  - a pause never releases early, and a danger payment never goes out at once;
  - what leaves at once stays under the limits, by a second set of books the test keeps for itself;
  - a refused call changes nothing;
  - a guardian is replaced or a payee trusted only after the public delay, or early with the current guardian's agreement.

  A fixed-seed test proves the random runs reach blocks, approvals, objections and guardian swaps, not only refusals. Nine bugs were planted in the vault one at a time (no signature, early release, a brand-new guardian approving, anyone blocking, danger paid at once, an undo losing money, settings skipping the delay, anyone undoing, a guardian paying themselves), and these tests alone caught every one. More runs: `PROPTEST_CASES=5000 cargo test -p vault props`.
- **We checked that the tests catch mistakes.** While building we broke safety rules on purpose, one at a time, and looked for a failing test (see [`docs/review.md`](review.md)). It was done by hand, so there is no script here that repeats it.

## Who controls what

- **Vault and Pocket:** no admin and no upgrade path. Nobody, including us, can shorten the pauses or change the rules after deploy.
- **Firewall:** its admin is a **2-of-3 multisig** account (see `npm run verify`), meant to be partner wallets. The contract limits that admin:
  - it **can't write flags**;
  - a new vault or attester only counts **after a public delay**, and a vault can add or renew only its own signals, never erase another's. Each writer answers for its own rules, so the council decides which wallets to trust: today that is the Pause vault and Pocket;
  - **removing a vault** stops its reports at once, and **voids every flag and vouch it wrote after the same public delay**, so even a captured admin can't silently clear a scammer's flags in one call (it can't be re-added meanwhile, and re-adding never revives old signals);
  - an attester can only change **its own** verifications, and a removed attester's verifications stay void even if it is added back;
  - handing over the admin role takes two steps, both announced by event;
  - the code can't be upgraded.
- **Token:** the classic issuer account is locked, so only the faucet contract can mint, up to a daily cap set far above what one person can use up.
- **Privacy:** the shared firewall stores **hashes** of families and guardians, not their addresses.

## Security in the contracts and the app

Money moves only with the owner's signature: no admin, guardian, partner or RPC server can move it anywhere else. The contracts were attacked by a separate AI review agent (phishing, a rogue guardian, a captured admin, sock puppets); [`docs/review.md`](review.md) lists every finding with its fix and how we checked it, or the reason we kept it. See also [`SECURITY.md`](../SECURITY.md).

The web app also assumes the network could lie to it:
- it trusts a contract's interface only if the code's SHA-256 matches the hash pinned in `deployments/testnet.json`;
- before signing, it checks the transaction is exactly one call to the pinned contract and method, authorised only by the signer, for a bounded fee;
- with a passkey, before the prompt it checks that every authorisation the passkey would sign is for Ada's wallet, for exactly this call with exactly these arguments, with nothing nested inside (no hidden token transfer). The passkey signs only that; the app then re-simulates, adds its resource margin and checks the call and fee again before sending;
- with your own wallet, it checks the transaction before asking, and checks that what comes back is that same transaction, now signed. Anything else isn't sent. It listens only to the web wallet's own address and its own window;
- it computes transaction hashes itself, and only a 64-hex hash ever becomes a link;
- a Content-Security-Policy allows only the app's own scripts (one short one is written into the page and allowed by its hash: it reports files that didn't load) and connections only to the testnet RPC and Friendbot;
- it refuses to run inside another site's frame, and "Start over" asks first.

The quick demo's test keys live in the browser (they are throwaway testnet keys, made per visitor). With the passkey option, Ada's money answers only to her passkey; her browser key only pays fees. With your own wallet, only your wallet can move Ada's money, and it pays its own fees, except when testnet's storage rent is so high that one call costs more than 150 test XLM: then the browser's throwaway key pays.

What is still not solved, and why, is in [`docs/threat-model.md`](threat-model.md). A review of the contracts and the app by separate AI agents, what it found and how each finding was fixed and tested, is in [`docs/review.md`](review.md).
