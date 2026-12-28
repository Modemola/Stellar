# Contributing

Thanks for looking. Pause runs on Stellar testnet, with test money only.

**Found a security problem?** Please don't open an issue: [`SECURITY.md`](SECURITY.md) says how to report it privately.

**Found a bug, or have an idea?** Open an issue. Say what you did, what you expected and what happened. For the app, add your phone or browser.

**Changing something?**

1. Fork the repository and make a branch.
2. Set up: [`docs/running.md`](docs/running.md). The app needs only Node; the contracts need Rust and the Stellar CLI.
3. Keep the change small, with a test that fails without it.
4. Run `./check.sh`. It is what the automatic checks run.
5. Open a pull request that says why.

**Three rules**

- **A contract change needs a new deployment.** The checks compare the built contracts with the hashes in [`deployments/testnet.json`](deployments/testnet.json), so they stay red until it is redeployed.
- **Claims must be checkable.** Anything the README says needs a transaction, a test or a command behind it.
- **No keys in the repository,** testnet keys included. The scripts keep theirs in `.stellar/`, which git ignores.

By contributing you agree that your work is under the [Apache-2.0 licence](LICENSE).
