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

## Not solved yet (honest list)

- **Patient sybils.** Someone willing to run many accounts for 7 days each, with real payments and real escrowed money, can still add flags. They can only cause *pauses*, though: a flagged business can be verified, and removing a misbehaving vault voids its flags. A mainnet version would add a cost per family, such as a minimum deposit, or weighting by the vault's own reputation.
- **The admin is one key today.** The delays and the "removing a vault voids its flags" rule limit the damage, but the admin should be a multisig of partners before mainnet.
- **"Good standing" can be pumped.** Completed payments from established families make a recipient "known", which turns *danger* into *caution* for unusual amounts. A ring of established accounts could pre-pay a scam account. Flags still apply, and a flagged account is paused whatever its history.
- **Fixed rules cut both ways.** No admin means nobody can tune the timers or thresholds on a live vault; that takes a new vault and moving the money. We chose this on purpose: safety over convenience.
- **Privacy.** Flags, blocks and the radar are public on-chain. They show *which* recipients were blocked, and by which owner addresses. A production version should consider hiding the family address (for example, a salted hash per vault).
