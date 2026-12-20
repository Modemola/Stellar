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

fn block(t: &T, recipient: &Address) -> u32 {
    let family = id(&t.env);
    t.fw.record_block(&t.vault, recipient, &family, &id(&t.env), &100)
}

#[test]
fn unknown_small_payment_is_clear() {
    let t = setup();
    let r = Address::generate(&t.env);
    let v = t.fw.check(&r, &30, &50, &1_000);
    assert_eq!(v.level, Level::Clear);
    assert!(v.new_to_network);
    assert!(!v.unusual);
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
    t.fw.record_success(&t.vault, &r, &id(&t.env));
    let v = t.fw.check(&r, &900, &0, &1_240);
    assert_eq!(v.level, Level::Caution);
    assert!(!v.new_to_network);
}

#[test]
fn flags_escalate_caution_then_danger() {
    let t = setup();
    let r = Address::generate(&t.env);
    t.fw.record_success(&t.vault, &r, &id(&t.env));
    assert_eq!(block(&t, &r), 1);
    assert_eq!(t.fw.check(&r, &10, &50, &1_000).level, Level::Caution);
    block(&t, &r);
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
        t.fw.try_record_success(&stranger, &r, &id(&t.env)),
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
    for _ in 0..5 {
        t.fw.record_success(&t.vault, &r, &fam);
    }
    assert_eq!(t.fw.recipient(&r).successes, 1);
    t.fw.record_success(&t.vault, &r, &id(&t.env));
    assert_eq!(t.fw.recipient(&r).successes, 2);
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
