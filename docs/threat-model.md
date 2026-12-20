# Threat model

What Pause defends against, how, where it is tested, and what is **not** solved yet.

## Attacks and defences

| # | Attack | Defence | Tested in |
|---|---|---|---|
| 1 | A scammer uses a fresh account every time | "New to the network" is a signal in itself: a large or unusual payment to a never-paid recipient is **danger** | `firewall` `new_recipient_with_unusual_amount_is_danger` |
| 2 | A rival smears an honest shop with fake families | A flag needs a registered vault, a real escrowed payment of at least the minimum, and an **established** family (payments + account age). Each family counts once, and flags fade after 30 days | `vault` `new_families_cannot_create_flags`, `established_but_too_young_cannot_create_flags`, `dust_blocks_do_not_flag_but_still_refund`, `one_family_blocking_again_still_counts_once`; on testnet: the sock-puppet step in `scripts/smoke.mjs` |
| 3 | A flag storm against a business | Flags only ever **pause**, never block. A verified business is capped at a short caution | `firewall` `verified_recipients_are_capped_at_caution`; `vault` `verified_business_is_only_ever_paused_briefly` |
| 4 | Mum is talked into removing her guardian or trusting the scammer | While there is a guardian, these changes wait out a delay the guardian sees. The guardian can approve early but can't veto forever | `vault` `removing_the_guardian_waits_and_alerts`, `a_new_guardian_must_accept`, `owner_can_cancel_a_change_and_guardian_can_approve_early` |
| 5 | Mum is told to "move it to a safe account" | A withdrawal over half the balance is held like a danger payment | `vault` `small_withdrawal_is_instant_large_one_is_held_with_a_guardian` |
| 6 | The scammer poses as a trusted payee whose account was taken over | A trusted payee is still paused if the network has flagged them | `vault` `trusted_payee_is_instant_unless_the_network_flags_them` |
| 7 | The guardian turns malicious | Only the owner's signature moves money. A guardian can't approve a payment to themselves, a block only refunds the owner, and the owner can replace the guardian (with the delay) | `vault` `only_the_owner_can_move_their_money`, `guardian_cannot_approve_payment_to_themselves`, `strangers_cannot_block_or_approve` |
| 8 | A firewall failure locks people's money | The vault reports blocks and successes with calls that can't fail the refund or payment | `vault` `dust_blocks_do_not_flag_but_still_refund` (the firewall refuses the report, and the refund still happens) |
| 9 | Accounting bugs lose or create money | Token balance = owners' balances + paused amounts, checked after each of 300 random operations | `vault` `money_is_always_accounted_for` |
| 10 | The firewall admin abuses power | The admin can't write flags. New vaults and attesters wait out a public delay. Removing a vault voids its flags, and removing an attester voids its verifications. Admin handover takes two steps. Nothing can be upgraded | `firewall` `the_admin_cannot_write_flags_itself`, `a_new_vault_only_counts_after_the_public_delay`, `removing_a_vault_voids_its_flags`, `removing_an_attester_voids_its_verifications`, `admin_handover_takes_two_steps` |
| 11 | Pause's own team weakens the vault later | The vault has no admin and no upgrade path, so its rules are fixed at deploy | No admin functions exist in `contracts/vault/src/lib.rs` |
| 12 | Unbounded storage makes calls too expensive | Blocks per recipient, radar entries, open holds and trusted payees are all capped | `firewall` `block_list_is_bounded`; `vault` `open_holds_are_bounded` |
| 13 | One person runs many sock-puppet families | Each family must keep money in its vault (`min_stake`) and have payment history and age. Each *guardian* also counts once per recipient, so one person guarding many families adds one flag | `vault` `families_without_money_at_stake_cannot_flag`, `one_guardian_for_many_families_counts_once`; `firewall` `one_guardian_counts_once_across_many_families` |
| 14 | A ring of accounts pre-pays a scam account to make it look "known" | "Known" counts *distinct established* families, once each, so it costs as much to fake as a flag. A flagged account is paused whatever its history, and the strongest signal wins | `firewall` `each_family_vouches_once`, `one_flag_never_makes_a_risky_payment_look_safer` |
| 15 | A time-based rule flips between a transaction's simulation and its execution, so the ledger rejects it | The app re-simulates and retries once. Funds are never at risk: a rejected transaction changes nothing | Seen and fixed in the app's end-to-end run (`apps/family/src/chain.js`, `write`) |


## What is left, and why

Each item below was open on Dec 20. Here is what we did about it, and what remains.

- **Patient sybils: reduced, not eliminated.** A fake family now needs money kept in its vault (testnet $100; realistic $200), payment history, account age, and its own distinct guardian. Faking *N* flags therefore ties up *N* stakes for days. A determined attacker with capital can still do it. The damage is capped: flags only pause, verified businesses are capped at caution, and removing an abused vault voids its flags. A mainnet version could add per-vault reputation weighting.
- **Single admin key: done.** The firewall admin is a 2-of-3 multisig account (`npm run verify` checks the signers and thresholds on-chain), and the contract limits what that admin can do (rows 10–11). Today the three member keys are throwaway testnet keys held by the deployer. On mainnet they would be independent partner wallets.
- **Pumped "good standing": done.** Distinct established families only, one vouch each (row 14).
- **Fixed rules: kept on purpose.** No one can weaken a live vault. To change the rules, deploy a new vault, have the firewall council register it (after the public delay), and let owners move their money. Their old vault keeps working until they leave it.
- **Privacy: partly done.** The firewall stores sha256 hashes of family and guardian addresses, so the shared registry isn't a list of victims. This is not strong privacy: anyone can hash a known address and compare, and the vault's own events show owners and recipients, as every payment on a public chain does. Real privacy would need a different design, such as zero-knowledge membership proofs.
- **Testnet scaling.** Clocks and amounts are scaled down (see the README table) so judges can see the story in minutes. The rules themselves are all on.
