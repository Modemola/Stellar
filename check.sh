#!/usr/bin/env bash
# Every check CI runs, in one command (none of them touch testnet):
#   ./check.sh           contracts (format, lint, tests, wasm build) and the app (install, unit tests, build)
#   ./check.sh --chain   also reads testnet and confirms the deployed contracts run exactly this code
#                        (CI compares the built files' hashes with deployments/testnet.json instead)
# Needs Rust (through rustup, which picks the right version by itself), the Stellar CLI 30+ and
# Node 22+ (see the README). The first run builds everything: allow 10 to 15 minutes.
set -euo pipefail
cd "$(dirname "$0")"

step() { printf '\n== %s\n' "$*"; }

for tool in cargo stellar node; do
  command -v "$tool" > /dev/null || { echo "Missing: $tool. The README says how to install it."; exit 1; }
done

step "Contracts: format, lint, tests"
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test

step "Contracts: build the .wasm files"
stellar contract build

step "App: install, unit tests, production build"
(cd apps/family && npm ci --no-audit --no-fund && npm test && npm run build)
for f in apps/family/e2e/*.cjs; do node --check "$f"; done

step "Scripts: install, parse, unit tests"
(cd scripts && npm ci --no-audit --no-fund && for f in *.mjs; do node --check "$f"; done && npm test)

if [ "${1:-}" = "--chain" ]; then
  step "Testnet: the deployment matches this repo"
  (cd scripts && npm run verify)
fi

printf '\nAll checks passed.\n'
