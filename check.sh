#!/usr/bin/env bash
# Every check CI runs, in one command (none of them touch testnet):
#   ./check.sh           contracts (format, lint, tests, wasm build) and the app (install, unit tests, build)
#   ./check.sh --chain   also reads testnet and confirms the deployed contracts run exactly this code
# Needs Rust with the wasm32v1-none target, the Stellar CLI 30+ and Node 22+ (see the README).
set -euo pipefail
cd "$(dirname "$0")"

step() { printf '\n== %s\n' "$*"; }

step "Contracts: format, lint, tests"
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test

step "Contracts: build the .wasm files"
stellar contract build

step "App: install, unit tests, production build"
(cd apps/family && npm ci --no-audit --no-fund && npm test && npm run build)
for f in apps/family/e2e/*.cjs; do node --check "$f"; done

step "Scripts: install and parse"
(cd scripts && npm ci --no-audit --no-fund && for f in *.mjs; do node --check "$f"; done)

if [ "${1:-}" = "--chain" ]; then
  step "Testnet: the deployment matches this repo"
  (cd scripts && npm run verify)
fi

printf '\nAll checks passed.\n'
