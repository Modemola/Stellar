# Full audit, Dec 22, 2026

A complete pass over the product: map, baseline, correctness, every screen, design, speed, structure, second review. This file is the running log. Each finding says where it was, how it was reproduced, what changed and how the fix was checked. A check that could not be run is listed as such.

Starting point: commit `a3fa954` (live on Dec 22). Work happens on `claude/new-session-jabxrq`.

## 1. The system

```
 Visitor's browser (static site on GitHub Pages, no server of ours)
 ┌───────────────────────────────────────────────────────────────────┐
 │ index.html   Ada's phone + Tolu's phone                app.js     │
 │ partner.html what another wallet sees, agent demo      partner.js │
 │ warn.html    a shared warning, checked live            warn.js    │
 │        └── chain.js ─ fees.js ─ passkey.js ─ wallet.js            │
 │ localStorage: test keys, story stage     IndexedDB: passkey id    │
 └───────┬───────────────────────┬───────────────────────┬───────────┘
   read + simulate + send    test XLM               sign (own wallet)
         ▼                       ▼                       ▼
 soroban-testnet.stellar.org  friendbot.stellar.org   extension / web wallet
         ▼
 ┌──────────┐  record_block / record_success / check   ┌────────────────┐
 │  vault   │ ───────────────────────────────────────► │    firewall    │
 │ Ada's $  │                                          │ shared signals │
 └──────────┘                                          └────────────────┘
 ┌──────────┐  a second, separately written wallet           ▲
 │  pocket  │ ───────────────────────────────────────────────┘
 └──────────┘   faucet: test dollars, once a day per account
```

### Parts

| Part | Where | What it holds |
|---|---|---|
| `firewall` | `contracts/firewall` (708 lines) | Blocks and vouches per recipient, which wallets may write, the radar. `Admin` is a 2-of-3 council. |
| `vault` | `contracts/vault` (1,107 lines) | Ada's money, pauses, her guardian, changes that wait. No admin, no upgrade. |
| `pocket` | `contracts/pocket` (507 lines) | One-person wallet with its own rules; the second independent writer. |
| `faucet` | `contracts/faucet` (158 lines) | Mints test dollars with a daily cap. |
| App | `apps/family/src` (13 modules, 5 style sheets) | The three pages above. |
| Scripts | `scripts/*.mjs` (12) | deploy, seed, verify, renew, health, smoke, rule, pocket, new-pharmacy, check-recipient, mainnet-cost, shared lib. |
| CI | `.github/workflows/ci.yml`, `pages.yml` | Tests on every push; the site is published from `main`. |

### Contract surface

| Contract | Changes state | Reads | Events | Stored keys |
|---|---|---|---|---|
| firewall | `set_vault` `set_attester` `propose_admin` `accept_admin` `record_block` `record_success` `set_verified` | `check` `flags` `recipient` `radar` `is_vault` `is_attester` `vault_active_at` `admin_id` | 5 | Admin, PendingAdmin, MinAmount, RoleDelay, Vault, Attester, Recipient, Vouched, VouchedBy, Radar |
| vault | `open` `deposit` `pay` `withdraw` `cancel` `block` `approve` `release` `propose` `cancel_change` `approve_change` `object_change` `accept_guardian` `apply_change` `untrust` | `account` `hold` `holds_of` `guarding` `pending_change` `get_config` `token_id` `firewall_id` | 6 | Firewall, Token, Config, NextId, Account, Hold, Pending, Guarding |
| pocket | `open` `deposit` `withdraw` `pay` `cancel` `report` `release` | `account` `hold` `get_config` `firewall_id` `token_id` | 2 | Firewall, Token, Config, Account, Hold |
| faucet | `claim` `fund_vault` | `minted` `minted_today` | 0 | Token, Vault, Amount, Cooldown, Cap, Minted, DayStart, MintedToday, Last |

### Screens and states

Set-up (running, failed, passkey steps, own-wallet steps), wallet chooser, wiped testnet, Ada (loading, ready, sending, paused, two paused, receipt, unreachable, free play), the call (ringing, missed, talking), Tolu (calm, alert, blocked, share panel, radar empty or failed), partner page (clear, caution, danger, invalid, no answer, agent run), warning page (danger, caution, clear, broken link, no address, no answer).

### Settings and outside services

- Contract IDs, limits and demo accounts: `deployments/testnet.json`, read by the app and the scripts. No copies elsewhere.
- Secrets: only `.stellar/` (never committed): the deployer and three council keys.
- Environment variables: `RPC_URL`, `LIVE_URL`, `DEADLINE`, `MAINNET_RPC_URL` (scripts), `PERF`, `SHOTS`, `SCHEME`, `DEVICE`, `DETAIL`, `MIN`, `MEM`, `FEE`, `ONLY`, `SET` (browser tests). All optional.
- Services: testnet RPC (required), Friendbot (only to make accounts), an own wallet (optional), stellar.expert (links only).

## 2. Baseline, before any change

| Check | Result |
|---|---|
| Contract tests (`cargo test`) | 106 pass |
| App unit tests | 85 pass |
| Format, lint, wasm build, app build | pass |
| Story, phone and desktop | pass |
| Passkey · extension wallet · web wallet · web wallet's own code | pass |
| Eight paths (undo, approve, reload, offline, …) | 8 of 8 pass |
| Error and empty states | pass |
| Accessibility scan, 16 states, three set-ups | no violations |
| Deployed contracts equal this code (`npm run verify`) | pass |

Speed on a 390×844 phone with the CPU slowed 4×, three runs: 0.77 to 1.00% of frames over 33 ms, 95th percentile 16.8 ms, longest single task 340, 346 and 642 ms (at start-up), no layout shift. Desktop at the same slowdown: 8% of frames over 33 ms, longest task 440 ms.

## 3. Found and fixed

### Screens and journeys

New test `apps/family/e2e/screens.cjs` walks the real story and checks every state on nine sizes (320×568 to 1920×1080) for sideways scrolling, cut-off text, text printed over text, targets under 44 px and covered controls. It found 49 problems on the baseline; now 0 on 261 screens, light and dark.

| # | Problem | Where | Fix | Commit |
|---|---|---|---|---|
| S1 | On wide screens the warning page printed "SCAM WARNING" over the word "Pause". This is the page a shared link opens. Seen on the live site at 1280 and 1920 px. | `v5.css` two-column header rule also matched `warn.html` | The warning page keeps its one-column header | `warn.css` |
| S2 | On phones the incoming call sat inside the page: the caller's name was half hidden by the tabs at 390 px and not visible at all at 320 px. | `app.js` `callState`, `v5.css` | The call takes the whole screen, as a real one does; the rest of the page is out of reach meanwhile | |
| S3 | On a 390×844 phone a message covered the red Send $900 button for about 3 seconds after hanging up. | `app.js` `hangUp` | The step card says it instead; no message there | |
| S4 | When set-up ended on a phone, the first Send button was 220 px below the screen. | `app.js` `setup` | The page moves up until the step and Send both show, unless the visitor already scrolled | |
| S5 | Share panel buttons were 40 px, "view on explorer" 20 px and feed arrows 16 px high. | `app.css`, `v5.css` | All 44 px to tap | |
| S6 | The radar cut "you blocked this" to "you blocked …". | `app.css` | Moved to its own line, as real text | |
| S7 | A balance of $987,654,321 printed over the next column on Tolu's card. | `app.js` `renderSlot` | Short form ($988M) from $100,000 | |
| S8 | "Tolu is accepting…" flipped to "No guardian yet" while her acceptance was in flight. | `app.js` `refresh` | Keeps saying she is accepting | |
| S9 | The "Live on Stellar testnet" pill stretched across the column on desktop. | `v5.css` | Hugs its text | |
