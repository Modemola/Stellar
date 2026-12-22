# Running everything


Requirements: Rust (stable) with the `wasm32v1-none` target, [Stellar CLI](https://github.com/stellar/stellar-cli) 30+, Node 22+.

**One command:** `./check.sh` runs every check CI runs, without touching testnet: the contracts' format, lint, 106 tests and wasm build, then the app's install, 85 unit tests and build. `./check.sh --chain` also confirms the deployed contracts run exactly this code. Step by step:

```sh
cargo test                        # 106 contract tests, including the property-based ones
stellar contract build            # the four .wasm files

cd scripts && npm ci
npm run verify                    # the deployment matches this repo (see above)
npm run smoke                     # replays the story on testnet (~1 min)
npm run deploy                    # optional: deploy your own copy
npm run seed                      # then: give the pharmacy its good standing
npm run pocket                    # a second wallet (Pocket) registered by the council writes to the same firewall (~2 min)
npm run rule                      # shows on testnet that one family's block can't pause a known shop (~4 min)
npm run new-pharmacy -- "<why>"   # only if the demo pharmacy gets flagged: a fresh one (then seed again)
npm run renew                     # prepays the contracts' storage rent for ~180 days (test XLM; skips what is already paid)
npm run health                    # is the live demo healthy, what does a call cost today, and at the deadline?
npm run mainnet-cost              # read-only: what mainnet would charge for these contracts (see mainnet.md)
npm run check-recipient -- <G… or C…> 120   # what an AI agent runs before paying (JSON; exit 0 pay, 2 ask, 3 refuse)

cd ../apps/family && npm ci
npm test                          # 85 unit tests: error messages, signing checks (key, passkey and your own wallet), pause numbers, pinned code, saved sessions, the agent rule, share links, the flag rule, dropped connections, address typing, big fees
npm run dev                       # the app, at http://localhost:5200
npm run build && npm run preview  # production build, at http://localhost:5201
npm i -g playwright && npx playwright install chromium   # once, for the e2e scripts below
node e2e/story.cjs                # end-to-end on testnet (needs the preview running)
PERF=1 node e2e/story.cjs http://localhost:5201/ 390 844   # same, at phone CPU speed, with frame and tap timings
node e2e/paths.cjs                # undo, approve, reload, offline, screen sizes
node e2e/passkey.cjs              # Ada signs with a passkey (virtual authenticator): set-up, pay, block, reload, undo
node e2e/wallet.cjs extension     # your own wallet signs for Ada (a stand-in extension; also: web): refusals, pay, block, undo, coming back (~3 min)
node e2e/wallet-real.cjs          # the same story signed by the real Albedo web wallet, with a throwaway account it makes
node e2e/a11y.cjs                 # the whole story with the keyboard only, and an accessibility scan (axe-core) of 16 states
node e2e/errors.cjs               # what people see offline, on a silent or broken network, after a testnet wipe, with odd input or no JavaScript
node -r ./e2e/bigfee.cjs e2e/story.cjs   # any test with testnet quoting 600 XLM a call (FEE=6000 for more), as when its rent is very high
node e2e/paths.cjs http://localhost:5201/ release   # the 10-minute pause running out (about 11 min)
node e2e/soak.cjs http://localhost:5201/ 8          # 3 bots use every screen at random for 8 min: errors, stuck buttons, memory
```
