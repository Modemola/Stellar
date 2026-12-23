# Running everything

Requirements:

- **Rust through [rustup](https://rustup.rs).** The first `cargo` command here installs the exact version named in `rust-toolchain.toml`, with the `wasm32v1-none` target. (Rust from Homebrew or a Linux package ignores that file.)
- **[Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30+.** Version 30.0.1 builds the deployed files byte for byte. A newer one builds the same code with its own version number in a label, which `npm run verify` allows for.
- **Node 22+.**

The commands are written for a Unix shell: on Windows, use WSL or Git Bash.

**Only Node?** The app, its tests and the scripts below all work without Rust, except `deploy` and `mainnet-cost`, which read the built contracts. `verify` then skips only the comparison with your own build.

**One command:** `./check.sh` runs every check CI runs, without touching testnet: the contracts' format, lint, 201 tests and wasm build, then the app's install, over 110 unit tests and build. The first run compiles everything: allow 10 to 15 minutes. `./check.sh --chain` also confirms the deployed contracts run exactly this code. Step by step:

```sh
cargo test                        # 201 contract tests, including the property-based ones
stellar contract build            # the four .wasm files

cd scripts && npm ci
npm run verify                    # the deployed contracts are the code you just built, and are set up as we say
npm run smoke                     # replays the story on testnet (~2 min)
npm run deploy                    # optional: deploy your own copy (see the end of this page)
npm run seed                      # then: give the pharmacy its good standing
npm run pocket                    # a second wallet (Pocket) writes to the same firewall (~2 min); after your own deploy it first deploys and registers one
npm run rule                      # shows on testnet that one family's block can't pause a known shop (~6 min)
npm run new-pharmacy -- "<why>"   # only if the demo pharmacy gets flagged: a fresh one (then seed again)
npm run renew                     # prepays the contracts' storage rent for ~180 days (test XLM; skips what is already paid)
npm run health                    # is the live demo healthy, what does a call cost today, and at the deadline?
npm run mainnet-cost              # read-only: what mainnet would charge for these contracts (see mainnet.md)
npm run -s check-recipient -- <G… or C…> 120   # what an AI agent runs before paying (JSON; exit 0 pay, 2 ask, 3 refuse, 1 couldn't check)

cd ../apps/family && npm ci
npm test                          # over 110 unit tests: error messages, signing checks (key, passkey and your own wallet), the reasons shown, pinned code, saved sessions, the agent rule, share links, the flag rule, dropped connections, address typing, big fees
npm run dev                       # the app, at http://localhost:5200
npm run build && npm run preview  # production build, at http://localhost:5201
npm i --no-save playwright && npx playwright install chromium   # once, for the e2e scripts below (npm ci removes it again)
node e2e/story.cjs                # end-to-end on testnet (needs the preview running)
PERF=1 node e2e/story.cjs http://localhost:5201/ 390 844   # same, at phone CPU speed, with frame and tap timings
node e2e/paths.cjs                # undo, approve, reload, offline, screen sizes
node e2e/passkey.cjs              # Ada signs with a passkey (virtual authenticator): set-up, pay, block, reload, undo
node e2e/wallet.cjs extension     # your own wallet signs for Ada (a stand-in extension; also: web): refusals, pay, block, undo, coming back (~3 min)
node e2e/wallet-real.cjs          # the same story signed by the real Albedo web wallet, with a throwaway account it makes
node e2e/a11y.cjs                 # the whole story with the keyboard only, and an accessibility scan (axe-core) of 16 states
node video/record.cjs /tmp/film && node video/render.cjs /tmp/film   # films the story again and edits the video (docs/video.md)
node e2e/webkit.cjs 390 844       # the whole story in WebKit, Safari's engine (needs: sudo apt install webkit2gtk-driver xvfb; no preview, no Playwright)
node e2e/errors.cjs               # what people see offline, on a silent or broken network, after a testnet wipe, with odd input, no JavaScript, or when one of the app's own files doesn't load
node -r ./e2e/bigfee.cjs e2e/story.cjs   # any test with testnet quoting 600 XLM a call (FEE=6000 for more), as when its rent is very high
node e2e/paths.cjs http://localhost:5201/ release   # the 10-minute pause running out (about 11 min)
node e2e/soak.cjs http://localhost:5201/ 8          # 3 bots use every screen at random for 8 min: errors, stuck buttons, memory
```

## Your own copy

After `stellar contract build`, run `npm run deploy && npm run seed && npm run pocket` in `scripts/`. That puts your own contracts on testnet and writes their addresses to `deployments/testnet.json`, which the app and every script read. If it stops half-way, `testnet.json` still points at the old deployment: just run it again.

**Use Stellar CLI 30.0.1 for this.** Your build is then exactly the code that is already on testnet, so uploading it costs next to nothing. Any other build counts as new code. What uploading that costs swings with how full testnet is: about 13,500 test XLM on the afternoon of Dec 22, and about 25 that evening, after testnet raised its storage target. `npm run health` shows where it stands. The script can gather about 80,000 for one call, and stops with a message when that isn't enough.
