#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};

struct T<'a> {
    env: Env,
    fw: FirewallContractClient<'a>,
    vault: Address,
}

fn setup() -> T<'static> {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(FirewallContract, (admin, 10i128));
    let fw = FirewallContractClient::new(&env, &id);
    let vault = Address::generate(&env);
    fw.set_vault(&vault, &true);
    T { env, fw, vault }
}

fn block(t: &T, recipient: &Address) -> u32 {
    let family = Address::generate(&t.env);
    t.fw.record_block(&t.vault, recipient, &family, &100)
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
    t.fw.record_success(&t.vault, &r);
    let v = t.fw.check(&r, &900, &0, &1_240);
    assert_eq!(v.level, Level::Caution);
    assert!(!v.new_to_network);
}

#[test]
fn flags_escalate_caution_then_danger() {
    let t = setup();
    let r = Address::generate(&t.env);
    t.fw.record_success(&t.vault, &r);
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
    let family = Address::generate(&t.env);
    for _ in 0..5 {
        t.fw.record_block(&t.vault, &r, &family, &100);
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
    let fam = Address::generate(&t.env);
    assert_eq!(
        t.fw.try_record_block(&stranger, &r, &fam, &100),
        Err(Ok(Error::NotVault))
    );
    assert_eq!(
        t.fw.try_record_success(&stranger, &r),
        Err(Ok(Error::NotVault))
    );
    // Removing a vault revokes it.
    t.fw.set_vault(&t.vault, &false);
    assert_eq!(
        t.fw.try_record_block(&t.vault, &r, &fam, &100),
        Err(Ok(Error::NotVault))
    );
}

#[test]
fn dust_payments_cannot_flag() {
    let t = setup();
    let r = Address::generate(&t.env);
    let fam = Address::generate(&t.env);
    assert_eq!(
        t.fw.try_record_block(&t.vault, &r, &fam, &9),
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
