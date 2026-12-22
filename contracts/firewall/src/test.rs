#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, BytesN as _, Ledger};

/// A random family or guardian hash.
fn id(env: &Env) -> BytesN<32> {
    BytesN::random(env)
}

struct T<'a> {
    env: Env,
    fw: FirewallContractClient<'a>,
    vault: Address,
}

fn setup() -> T<'static> {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(FirewallContract, (admin, 10i128, 0u64));
    let fw = FirewallContractClient::new(&env, &id);
    let vault = Address::generate(&env);
    fw.set_vault(&vault, &true);
    T { env, fw, vault }
}

/// One established family (with its own guardian) pays the recipient 100.
fn vouch(t: &T, recipient: &Address) -> bool {
    t.fw.record_success(&t.vault, recipient, &id(&t.env), &id(&t.env), &100)
}

/// Enough distinct families paid the recipient for it to be "known".
fn known(t: &T, recipient: &Address) {
    for _ in 0..KNOWN_VOUCHES {
        assert!(vouch(t, recipient));
    }
}

fn block(t: &T, recipient: &Address) -> u32 {
    let family = id(&t.env);
    t.fw.record_block(&t.vault, recipient, &family, &id(&t.env), &100)
}

#[test]
fn unknown_dust_payment_is_clear() {
    let t = setup();
    let r = Address::generate(&t.env);
    // Under the firewall minimum (10 here).
    let v = t.fw.check(&r, &5, &50, &1_000);
    assert_eq!(v.level, Level::Clear);
    assert!(v.new_to_network);
    assert!(!v.unusual);
}

/// Audit: "send half now to this new account" must not skip the pause.
#[test]
fn a_new_recipient_gets_a_short_pause_for_real_amounts() {
    let t = setup();
    let r = Address::generate(&t.env);
    let v = t.fw.check(&r, &30, &50, &1_000);
    assert_eq!(v.level, Level::Caution);
    assert!(!v.unusual);
    // Exactly half the balance is not "unusual", but still paused.
    assert_eq!(t.fw.check(&r, &500, &0, &1_000).level, Level::Caution);
    // Once known, an ordinary payment is clear.
    known(&t, &r);
    assert_eq!(t.fw.check(&r, &30, &50, &1_000).level, Level::Clear);
}

#[test]
fn a_verified_new_recipient_is_clear_for_ordinary_amounts() {
    let t = setup();
    let attester = Address::generate(&t.env);
    t.fw.set_attester(&attester, &true);
    let r = Address::generate(&t.env);
    t.fw.set_verified(&attester, &r, &true);
    assert_eq!(t.fw.check(&r, &30, &50, &1_000).level, Level::Clear);
}

/// Audit: even a captured admin can't silently wipe a scammer's flags in one
/// call. A removed vault can't report any more, but its flags fade out only
/// after the public delay, and it can't be re-added meanwhile.
#[test]
fn removing_a_vault_voids_its_flags_only_after_the_public_delay() {
    let (env, fw, _) = setup_with_delay();
    let vault = Address::generate(&env);
    fw.set_vault(&vault, &true);
    env.ledger().with_mut(|l| l.timestamp += DELAY);
    let scam = Address::generate(&env);
    for _ in 0..3 {
        fw.record_block(&vault, &scam, &id(&env), &id(&env), &100);
    }
    assert_eq!(fw.check(&scam, &10, &0, &0).level, Level::Danger);
    fw.set_vault(&vault, &false);
    assert_eq!(
        fw.try_record_block(&vault, &scam, &id(&env), &id(&env), &100),
        Err(Ok(Error::NotVault))
    );
    assert_eq!(fw.flags(&scam), 3, "flags still count during the delay");
    assert_eq!(
        fw.try_set_vault(&vault, &true),
        Err(Ok(Error::RoleRetiring))
    );
    env.ledger().with_mut(|l| l.timestamp += DELAY);
    assert_eq!(fw.flags(&scam), 0);
    // Added back later: its old flags stay void.
    fw.set_vault(&vault, &true);
    env.ledger().with_mut(|l| l.timestamp += DELAY);
    assert_eq!(fw.flags(&scam), 0);
}

/// Audit: a rogue vault's vouches stop counting once it is removed, like
/// its flags.
#[test]
fn vouches_from_a_removed_vault_stop_counting() {
    let t = setup();
    let rogue = Address::generate(&t.env);
    t.fw.set_vault(&rogue, &true);
    let scam = Address::generate(&t.env);
    for _ in 0..KNOWN_VOUCHES {
        t.fw.record_success(&rogue, &scam, &id(&t.env), &id(&t.env), &100);
    }
    assert!(!t.fw.check(&scam, &10, &0, &0).new_to_network);
    t.fw.set_vault(&rogue, &false);
    t.env.ledger().with_mut(|l| l.timestamp += 1);
    let v = t.fw.check(&scam, &600, &0, &1_000);
    assert!(v.new_to_network);
    assert_eq!(v.level, Level::Danger);
}

#[test]
fn vouches_kept_per_recipient_are_bounded() {
    let t = setup();
    let r = Address::generate(&t.env);
    for _ in 0..MAX_VOUCHES {
        assert!(vouch(&t, &r));
    }
    assert!(!vouch(&t, &r));
    assert_eq!(t.fw.recipient(&r).vouches.len(), MAX_VOUCHES);
}

/// Audit: re-adding a removed attester doesn't revive its old verifications.
#[test]
fn re_adding_an_attester_does_not_revive_its_verifications() {
    let t = setup();
    let attester = Address::generate(&t.env);
    t.fw.set_attester(&attester, &true);
    let r = Address::generate(&t.env);
    t.fw.set_verified(&attester, &r, &true);
    assert!(t.fw.check(&r, &10, &0, &0).verified);
    t.fw.set_attester(&attester, &false);
    t.env.ledger().with_mut(|l| l.timestamp += 1);
    t.fw.set_attester(&attester, &true);
    assert!(!t.fw.check(&r, &10, &0, &0).verified);
    // A fresh verification counts again.
    t.fw.set_verified(&attester, &r, &true);
    assert!(t.fw.check(&r, &10, &0, &0).verified);
}

#[test]
fn new_recipient_with_unusual_amount_is_danger() {
    let t = setup();
    let r = Address::generate(&t.env);
    // Over half the balance.
    assert_eq!(t.fw.check(&r, &900, &0, &1_240).level, Level::Danger);
    // Over 3x typical.
    assert_eq!(t.fw.check(&r, &400, &100, &10_000).level, Level::Danger);
}

#[test]
fn known_recipient_with_unusual_amount_is_caution() {
    let t = setup();
    let r = Address::generate(&t.env);
    known(&t, &r);
    let v = t.fw.check(&r, &900, &0, &1_240);
    assert_eq!(v.level, Level::Caution);
    assert!(!v.new_to_network);
}

#[test]
fn flags_escalate_caution_then_danger() {
    let t = setup();
    let r = Address::generate(&t.env);
    known(&t, &r);
    assert_eq!(block(&t, &r), 1);
    // Known to the network: one family's block alone doesn't pause it.
    let v = t.fw.check(&r, &10, &50, &1_000);
    assert_eq!((v.level, v.flags), (Level::Clear, 1));
    assert_eq!(block(&t, &r), KNOWN_CAUTION_FLAGS);
    assert_eq!(t.fw.check(&r, &10, &50, &1_000).level, Level::Caution);
    assert_eq!(block(&t, &r), 3);
    let v = t.fw.check(&r, &10, &50, &1_000);
    assert_eq!(v.level, Level::Danger);
    assert_eq!(v.flags, 3);
}

#[test]
fn one_family_counts_once() {
    let t = setup();
    let r = Address::generate(&t.env);
    let family = id(&t.env);
    for _ in 0..5 {
        t.fw.record_block(&t.vault, &r, &family, &id(&t.env), &100);
    }
    assert_eq!(t.fw.flags(&r), 1);
}

#[test]
fn flags_fade_after_window() {
    let t = setup();
    let r = Address::generate(&t.env);
    block(&t, &r);
    block(&t, &r);
    block(&t, &r);
    assert_eq!(t.fw.flags(&r), 3);
    t.env.ledger().with_mut(|l| l.timestamp += WINDOW_SECS + 1);
    assert_eq!(t.fw.flags(&r), 0);
    assert!(t.fw.radar().is_empty());
}

#[test]
fn only_registered_vaults_can_flag() {
    let t = setup();
    let r = Address::generate(&t.env);
    let stranger = Address::generate(&t.env);
    let fam = id(&t.env);
    assert_eq!(
        t.fw.try_record_block(&stranger, &r, &fam, &id(&t.env), &100),
        Err(Ok(Error::NotVault))
    );
    assert_eq!(
        t.fw.try_record_success(&stranger, &r, &id(&t.env), &id(&t.env), &100),
        Err(Ok(Error::NotVault))
    );
    // Removing a vault revokes it.
    t.fw.set_vault(&t.vault, &false);
    assert_eq!(
        t.fw.try_record_block(&t.vault, &r, &fam, &id(&t.env), &100),
        Err(Ok(Error::NotVault))
    );
}

#[test]
fn dust_payments_cannot_flag() {
    let t = setup();
    let r = Address::generate(&t.env);
    let fam = id(&t.env);
    assert_eq!(
        t.fw.try_record_block(&t.vault, &r, &fam, &id(&t.env), &9),
        Err(Ok(Error::AmountTooSmall))
    );
}

#[test]
fn verified_recipients_are_capped_at_caution() {
    let t = setup();
    let r = Address::generate(&t.env);
    let attester = Address::generate(&t.env);
    t.fw.set_attester(&attester, &true);
    for _ in 0..5 {
        block(&t, &r);
    }
    assert_eq!(t.fw.check(&r, &10, &0, &0).level, Level::Danger);
    t.fw.set_verified(&attester, &r, &true);
    let v = t.fw.check(&r, &10, &0, &0);
    assert_eq!(v.level, Level::Caution);
    assert!(v.verified);
    let impostor = Address::generate(&t.env);
    assert_eq!(
        t.fw.try_set_verified(&impostor, &r, &true),
        Err(Ok(Error::NotAttester))
    );
}

#[test]
fn radar_lists_newest_first_with_counts() {
    let t = setup();
    let a = Address::generate(&t.env);
    let b = Address::generate(&t.env);
    block(&t, &a);
    block(&t, &a);
    t.env.ledger().with_mut(|l| l.timestamp += 60);
    block(&t, &b);
    let radar = t.fw.radar();
    assert_eq!(radar.len(), 2);
    assert_eq!(radar.get(0).unwrap().recipient, b);
    assert_eq!(radar.get(1).unwrap().flags, 2);
}

#[test]
fn block_list_is_bounded() {
    let t = setup();
    let r = Address::generate(&t.env);
    for _ in 0..(MAX_BLOCKS + 5) {
        block(&t, &r);
    }
    assert_eq!(t.fw.flags(&r), MAX_BLOCKS);
}

// ------------------------------------------------------------ admin limits

const DELAY: u64 = 7 * 24 * 3600;

fn setup_with_delay() -> (Env, FirewallContractClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let admin = Address::generate(&env);
    let id = env.register(FirewallContract, (admin.clone(), 10i128, DELAY));
    (env.clone(), FirewallContractClient::new(&env, &id), admin)
}

#[test]
fn a_new_vault_only_counts_after_the_public_delay() {
    let (env, fw, _) = setup_with_delay();
    let vault = Address::generate(&env);
    let r = Address::generate(&env);
    let fam = id(&env);
    fw.set_vault(&vault, &true);
    assert_eq!(fw.vault_active_at(&vault), Some(1_000_000 + DELAY));
    assert!(!fw.is_vault(&vault));
    assert_eq!(
        fw.try_record_block(&vault, &r, &fam, &id(&env), &100),
        Err(Ok(Error::NotVault))
    );
    // Re-adding doesn't restart or skip the clock.
    env.ledger().with_mut(|l| l.timestamp += DELAY - 1);
    fw.set_vault(&vault, &true);
    assert!(!fw.is_vault(&vault));
    env.ledger().with_mut(|l| l.timestamp += 1);
    assert!(fw.is_vault(&vault));
    assert_eq!(fw.record_block(&vault, &r, &fam, &id(&env), &100), 1);
}

#[test]
fn removing_a_vault_voids_its_flags() {
    let t = setup();
    let good = t.vault.clone();
    let rogue = Address::generate(&t.env);
    t.fw.set_vault(&rogue, &true);
    let shop = Address::generate(&t.env);
    for _ in 0..3 {
        let fam = id(&t.env);
        t.fw.record_block(&rogue, &shop, &fam, &id(&t.env), &100);
    }
    let fam = id(&t.env);
    t.fw.record_block(&good, &shop, &fam, &id(&t.env), &100);
    assert_eq!(t.fw.flags(&shop), 4);
    assert_eq!(t.fw.check(&shop, &10, &0, &0).level, Level::Danger);
    t.fw.set_vault(&rogue, &false);
    assert_eq!(t.fw.flags(&shop), 1);
    assert_eq!(t.fw.check(&shop, &10, &0, &0).level, Level::Caution);
    assert_eq!(t.fw.radar().get(0).unwrap().flags, 1);
}

#[test]
fn removing_an_attester_voids_its_verifications() {
    let t = setup();
    let attester = Address::generate(&t.env);
    t.fw.set_attester(&attester, &true);
    let r = Address::generate(&t.env);
    t.fw.set_verified(&attester, &r, &true);
    assert!(t.fw.check(&r, &10, &0, &0).verified);
    t.fw.set_attester(&attester, &false);
    assert!(!t.fw.check(&r, &10, &0, &0).verified);
}

#[test]
fn the_admin_cannot_write_flags_itself() {
    let (env, fw, admin) = setup_with_delay();
    let r = Address::generate(&env);
    assert_eq!(
        fw.try_record_block(&admin, &r, &id(&env), &id(&env), &100),
        Err(Ok(Error::NotVault))
    );
}

#[test]
fn admin_handover_takes_two_steps() {
    let (env, fw, admin) = setup_with_delay();
    let next = Address::generate(&env);
    let stranger = Address::generate(&env);
    fw.propose_admin(&next);
    assert_eq!(fw.admin_id(), admin);
    assert_eq!(
        fw.try_accept_admin(&stranger),
        Err(Ok(Error::NotPendingAdmin))
    );
    fw.accept_admin(&next);
    assert_eq!(fw.admin_id(), next);
}

// --------------------------------------------------------- sybil limits

#[test]
fn one_guardian_counts_once_across_many_families() {
    let t = setup();
    let r = Address::generate(&t.env);
    let one_guardian = id(&t.env);
    for _ in 0..5 {
        t.fw.record_block(&t.vault, &r, &id(&t.env), &one_guardian, &100);
    }
    assert_eq!(t.fw.flags(&r), 1);
}

#[test]
fn each_family_vouches_once() {
    let t = setup();
    let r = Address::generate(&t.env);
    let fam = id(&t.env);
    assert!(t.fw.record_success(&t.vault, &r, &fam, &id(&t.env), &100));
    for _ in 0..4 {
        assert!(!t.fw.record_success(&t.vault, &r, &fam, &id(&t.env), &100));
    }
    assert_eq!(t.fw.recipient(&r).vouches.len(), 1);
    assert!(vouch(&t, &r));
    assert_eq!(t.fw.recipient(&r).vouches.len(), 2);
}

#[test]
fn one_flag_never_makes_a_risky_payment_look_safer() {
    let t = setup();
    let r = Address::generate(&t.env);
    block(&t, &r);
    // New recipient + over half the balance is danger, flag or no flag.
    let v = t.fw.check(&r, &900, &0, &1_240);
    assert_eq!(v.flags, 1);
    assert_eq!(v.level, Level::Danger);
}

// ------------------------------------------- fixes from the independent review

/// Review R2: one family's payment no longer makes a recipient "known".
#[test]
fn a_recipient_is_known_only_after_three_families_paid_it() {
    let t = setup();
    let r = Address::generate(&t.env);
    for n in 0..KNOWN_VOUCHES {
        let v = t.fw.check(&r, &900, &0, &1_240);
        assert!(v.new_to_network, "known after only {n} vouches");
        assert_eq!(v.level, Level::Danger);
        assert!(vouch(&t, &r));
    }
    let v = t.fw.check(&r, &900, &0, &1_240);
    assert!(!v.new_to_network);
    assert_eq!(v.level, Level::Caution);
}

/// Review R2: dust payments vouch for nothing (the minimum here is 10).
#[test]
fn dust_payments_do_not_vouch() {
    let t = setup();
    let r = Address::generate(&t.env);
    for _ in 0..5 {
        assert!(!t
            .fw
            .record_success(&t.vault, &r, &id(&t.env), &id(&t.env), &9));
    }
    assert_eq!(t.fw.recipient(&r).vouches.len(), 0);
    assert!(t
        .fw
        .record_success(&t.vault, &r, &id(&t.env), &id(&t.env), &10));
}

/// Review R2: one guardian behind many sock families vouches once.
#[test]
fn one_guardian_vouches_once() {
    let t = setup();
    let r = Address::generate(&t.env);
    let g = id(&t.env);
    assert!(t.fw.record_success(&t.vault, &r, &id(&t.env), &g, &100));
    for _ in 0..5 {
        assert!(!t.fw.record_success(&t.vault, &r, &id(&t.env), &g, &100));
    }
    assert_eq!(t.fw.recipient(&r).vouches.len(), 1);
}

/// Review R4: an attester can't undo or take over another's verification.
#[test]
fn an_attester_can_only_change_its_own_verification() {
    let t = setup();
    let a = Address::generate(&t.env);
    let b = Address::generate(&t.env);
    t.fw.set_attester(&a, &true);
    t.fw.set_attester(&b, &true);
    let shop = Address::generate(&t.env);
    t.fw.set_verified(&a, &shop, &true);
    assert_eq!(
        t.fw.try_set_verified(&b, &shop, &false),
        Err(Ok(Error::VerifiedByOther))
    );
    assert_eq!(
        t.fw.try_set_verified(&b, &shop, &true),
        Err(Ok(Error::VerifiedByOther))
    );
    assert!(t.fw.check(&shop, &10, &0, &0).verified);
    assert_eq!(t.fw.recipient(&shop).verified_by, Some(a.clone()));
    // A can withdraw its own; once A is removed, B may verify instead.
    t.fw.set_verified(&a, &shop, &false);
    assert!(!t.fw.check(&shop, &10, &0, &0).verified);
    t.fw.set_verified(&a, &shop, &true);
    t.fw.set_attester(&a, &false);
    t.fw.set_verified(&b, &shop, &true);
    assert_eq!(t.fw.recipient(&shop).verified_by, Some(b));
}

/// Review R5: removing a vault voids its flags for good.
#[test]
fn re_adding_a_removed_vault_does_not_revive_its_flags() {
    let t = setup();
    let rogue = Address::generate(&t.env);
    t.fw.set_vault(&rogue, &true);
    let shop = Address::generate(&t.env);
    for _ in 0..3 {
        t.fw.record_block(&rogue, &shop, &id(&t.env), &id(&t.env), &100);
    }
    assert_eq!(t.fw.flags(&shop), 3);
    t.fw.set_vault(&rogue, &false);
    assert_eq!(t.fw.flags(&shop), 0);
    t.env.ledger().with_mut(|l| l.timestamp += 1);
    t.fw.set_vault(&rogue, &true);
    assert_eq!(t.fw.flags(&shop), 0);
    assert!(t.fw.radar().is_empty());
    // New blocks after re-adding count as usual.
    t.fw.record_block(&rogue, &shop, &id(&t.env), &id(&t.env), &100);
    assert_eq!(t.fw.flags(&shop), 1);
}

/// Review S1: ordinary checks keep the firewall's own storage alive, so it
/// can't expire in a quiet period with no blocks.
#[test]
fn checks_keep_the_firewall_storage_alive() {
    use soroban_sdk::testutils::storage::Instance as _;
    let t = setup();
    let ttl = || {
        t.env
            .as_contract(&t.fw.address, || t.env.storage().instance().get_ttl())
    };
    assert!(ttl() >= TTL_THRESHOLD, "constructor extends it");
    for _ in 0..5 {
        t.env
            .ledger()
            .with_mut(|l| l.sequence_number += 2 * DAY_LEDGERS);
        t.fw.check(&Address::generate(&t.env), &10, &0, &0);
        assert!(ttl() >= TTL_THRESHOLD);
    }
}

/// A removed rogue vault that filled the vouch list can't stop honest
/// families vouching later: its dead vouches are cleared first.
#[test]
fn dead_vouches_make_room_for_honest_ones() {
    let t = setup();
    let rogue = Address::generate(&t.env);
    t.fw.set_vault(&rogue, &true);
    let shop = Address::generate(&t.env);
    for _ in 0..MAX_VOUCHES {
        t.fw.record_success(&rogue, &shop, &id(&t.env), &id(&t.env), &100);
    }
    t.fw.set_vault(&rogue, &false);
    t.env.ledger().with_mut(|l| l.timestamp += 1);
    known(&t, &shop);
    assert!(!t.fw.check(&shop, &10, &0, &0).new_to_network);
}

// ------------------------------------- one family can't smear a known business

/// A stranger (new to the network) is put under caution by one block.
#[test]
fn one_block_warns_about_a_stranger() {
    let t = setup();
    let r = Address::generate(&t.env);
    assert_eq!(block(&t, &r), 1);
    let v = t.fw.check(&r, &10, &0, &0); // under the minimum: only the flag speaks
    assert_eq!(
        (v.level, v.flags, v.new_to_network),
        (Level::Caution, 1, true)
    );
}

/// A business many families already pay is not paused by one family's block
/// (a smear, or a mistake), but is by a second, independent family.
#[test]
fn a_known_business_needs_two_families_to_be_paused() {
    let t = setup();
    let shop = Address::generate(&t.env);
    known(&t, &shop);
    block(&t, &shop);
    let v = t.fw.check(&shop, &30, &30, &2_000);
    assert_eq!(
        (v.level, v.flags, v.new_to_network),
        (Level::Clear, 1, false)
    );
    // The same family (or the same guardian) blocking again still counts once.
    let family = id(&t.env);
    t.fw.record_block(&t.vault, &shop, &family, &id(&t.env), &100);
    t.fw.record_block(&t.vault, &shop, &family, &id(&t.env), &100);
    assert_eq!(t.fw.flags(&shop), 2);
    assert_eq!(t.fw.check(&shop, &30, &30, &2_000).level, Level::Caution);
}

/// The second family's rule never makes a risky payment look safer: an
/// unusual amount to a known business with one flag is still caution.
#[test]
fn one_flag_on_a_known_business_never_hides_an_unusual_amount() {
    let t = setup();
    let shop = Address::generate(&t.env);
    known(&t, &shop);
    block(&t, &shop);
    let v = t.fw.check(&shop, &900, &30, &2_000);
    assert!(v.unusual);
    assert_eq!(v.level, Level::Caution);
}

/// Good standing bought through a vault that is later removed stops
/// counting, and then one family's block is enough again.
#[test]
fn standing_from_a_removed_vault_no_longer_shields_from_one_block() {
    let t = setup();
    let rogue = Address::generate(&t.env);
    t.fw.set_vault(&rogue, &true);
    let scam = Address::generate(&t.env);
    for _ in 0..KNOWN_VOUCHES {
        assert!(t
            .fw
            .record_success(&rogue, &scam, &id(&t.env), &id(&t.env), &100));
    }
    block(&t, &scam);
    assert_eq!(t.fw.check(&scam, &10, &0, &0).level, Level::Clear);
    t.fw.set_vault(&rogue, &false);
    let v = t.fw.check(&scam, &10, &0, &0);
    assert_eq!((v.level, v.new_to_network), (Level::Caution, true));
}
