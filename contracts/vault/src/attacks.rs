//! Attacks found in the December 22 audit, each as a test that passes only
//! while the attack fails. Real-world settings ($1 = 1 unit): 1 h and 24 h
//! pauses, a $50 minimum, a $200 stake kept for 7 days, and nothing newly
//! trusted counts for 7 days.
#![cfg(test)]
extern crate std;

use super::*;
use firewall::{FirewallContract, FirewallContractClient};
use soroban_sdk::testutils::{
    storage::Instance as _, storage::Persistent as _, storage::Temporary as _, Address as _,
    EnvTestConfig, Events as _, Ledger, MockAuth, MockAuthInvoke,
};
use soroban_sdk::{token::StellarAssetClient, vec, Event, IntoVal, Val};
use std::vec::Vec as V;

const HOUR: u64 = 3600;
const DAY: u64 = 24 * HOUR;
const WEEK: u64 = 7 * DAY;

struct T {
    env: Env,
    vault: VaultContractClient<'static>,
    fw: FirewallContractClient<'static>,
    token: token::Client<'static>,
    mint: StellarAssetClient<'static>,
}

fn config() -> Config {
    Config {
        hold_short: HOUR,
        hold_long: DAY,
        settings_delay: DAY,
        min_payments: 2,
        min_age: WEEK,
        min_stake: 200,
        max_reports: 3,
        max_vouches: 10,
        signal_window: 30 * DAY,
    }
}

fn setup() -> T {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let fw_id = env.register(FirewallContract, (admin, 50i128, WEEK));
    let vault_id = env.register(VaultContract, (fw_id.clone(), sac.address(), config()));
    let t = T {
        vault: VaultContractClient::new(&env, &vault_id),
        fw: FirewallContractClient::new(&env, &fw_id),
        token: token::Client::new(&env, &sac.address()),
        mint: StellarAssetClient::new(&env, &sac.address()),
        env,
    };
    t.fw.set_vault(&vault_id, &true);
    t.skip(WEEK);
    t
}

impl T {
    fn addr(&self) -> Address {
        Address::generate(&self.env)
    }
    fn skip(&self, secs: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += secs);
    }
    fn guard(&self, o: &Address, g: &Address) {
        self.vault.propose(o, &Change::Guardian(Some(g.clone())));
        self.vault.accept_guardian(g, o);
    }
    fn owner(&self, amount: i128, guardian: &Address) -> Address {
        let o = self.addr();
        self.vault.open(&o);
        self.mint.mint(&o, &amount);
        self.vault.deposit(&o, &o, &amount);
        self.guard(&o, guardian);
        o
    }
    /// `n` honest families, each with its guardian: two $20 payments and
    /// $1,960 kept for a week.
    fn families(&self, n: usize) -> V<(Address, Address)> {
        let all: V<_> = (0..n)
            .map(|_| {
                let g = self.addr();
                let o = self.owner(2_000, &g);
                for _ in 0..2 {
                    assert!(self.vault.pay(&o, &self.addr(), &20).sent);
                }
                (o, g)
            })
            .collect();
        self.skip(WEEK);
        all
    }
    fn family(&self) -> (Address, Address) {
        self.families(1).remove(0)
    }
    fn bal(&self, o: &Address) -> i128 {
        self.vault.account(o).balance
    }
    /// What a wallet that knows nothing about the payer is told, as 0, 1 or 2.
    fn level(&self, to: &Address, amount: i128) -> u32 {
        self.fw.check(to, &amount, &0, &0).level as u32
    }
    fn is_new(&self, to: &Address) -> bool {
        self.fw.check(to, &1, &0, &0).new_to_network
    }
    fn wait_out(&self, hold: u64) {
        let h = self.vault.hold(&hold);
        self.skip(h.release_at - self.env.ledger().timestamp());
    }
}

// ----------------------------------------------- skipping the pause (V1, V2)

/// The caller asks for twenty payments of $49 instead of one of $980.
#[test]
fn many_small_payments_to_a_stranger_add_up() {
    let t = setup();
    let (mum, _) = t.family();
    let scammer = t.addr();
    assert!(t.vault.pay(&mum, &scammer, &49).sent);
    let r = t.vault.pay(&mum, &scammer, &49);
    assert_eq!((r.sent, r.verdict.level), (false, Level::Caution));
    // Undoing it doesn't make room, and waiting makes room only slowly.
    t.vault.cancel(&mum, &r.hold_id);
    assert!(!t.vault.pay(&mum, &scammer, &2).sent);
    t.skip(12 * HOUR);
    assert!(!t.vault.pay(&mum, &scammer, &26).sent);
    assert!(t.vault.pay(&mum, &scammer, &24).sent);
}

/// ...but a few dollars a day at the baker's never pile up into a pause.
#[test]
fn small_daily_shopping_is_never_paused() {
    let t = setup();
    let (mum, _) = t.family();
    let baker = t.addr();
    for _ in 0..30 {
        for _ in 0..2 {
            assert!(t.vault.pay(&mum, &baker, &8).sent);
        }
        t.skip(DAY - HOUR);
    }
}

/// Half just before midnight, half of the rest just after: "a day" used to
/// be a window with an edge, and three quarters could leave in one second.
#[test]
fn no_edge_lets_three_quarters_leave_at_once() {
    let t = setup();
    let mum = t.owner(10_000, &t.addr());
    assert!(t.vault.withdraw(&mum, &1).sent);
    t.skip(DAY - 1);
    assert!(t.vault.withdraw(&mum, &4_999).sent);
    t.skip(1);
    for amount in [2_500, 1_000, 10] {
        let r = t.vault.withdraw(&mum, &amount);
        assert_eq!((r.sent, r.verdict.level), (false, Level::Danger));
        t.vault.cancel(&mum, &r.hold_id);
    }
    // Half a day later half of it still counts, and after a day nothing.
    t.skip(12 * HOUR);
    let r = t.vault.withdraw(&mum, &1_300);
    assert!(!r.sent);
    t.vault.cancel(&mum, &r.hold_id);
    assert!(t.vault.withdraw(&mum, &1_200).sent);
    t.skip(DAY);
    assert_eq!(
        t.vault.account(&mum).out.left(t.env.ledger().timestamp()),
        0
    );
    assert!(t.vault.withdraw(&mum, &1_900).sent);
}

#[test]
fn what_left_fades_evenly_and_never_overflows() {
    let gone = |total: i128, hours: u64| Recent { total, at: 100 }.left(100 + hours * HOUR);
    assert_eq!(gone(240, 0), 240);
    assert_eq!(gone(240, 6), 180);
    assert_eq!(gone(240, 23), 10);
    assert_eq!(gone(240, 24), 0);
    assert_eq!(gone(240, 1_000), 0);
    assert_eq!(gone(1, 23), 1, "rounded up");
    assert_eq!(gone(i128::MAX, 0) / 1_000_000, i128::MAX / 1_000_000);
    assert!(gone(i128::MAX, 12) / 1_000 <= i128::MAX / 2_000);
    // A clock can't run backwards, but it wouldn't matter.
    assert_eq!(Recent { total: 5, at: 100 }.left(1), 5);
}

// --------------------------------------------- buying good standing (V3-V5)

/// One $260 float used to visit three sock families in turn and make any
/// number of accounts "known" in seconds. Now the stake has to have stayed.
#[test]
fn a_borrowed_stake_buys_no_good_standing() {
    let t = setup();
    let crook = t.addr();
    t.mint.mint(&crook, &300);
    let socks: V<_> = (0..3)
        .map(|_| {
            let (o, g) = (t.addr(), t.addr());
            t.vault.open(&o);
            t.guard(&o, &g);
            t.vault.deposit(&crook, &o, &4);
            assert!(t.vault.pay(&o, &crook, &1).sent);
            assert!(t.vault.pay(&o, &crook, &1).sent);
            (o, g)
        })
        .collect();
    t.skip(30 * DAY);
    let scam = t.addr();
    for (o, g) in &socks {
        t.vault.deposit(&crook, o, &250);
        let r = t.vault.pay(o, &scam, &50);
        if !r.sent {
            t.vault.approve(g, &r.hold_id);
        }
        let w = t.vault.withdraw(o, &t.bal(o));
        t.vault.approve(g, &w.hold_id);
        t.token.transfer(o, &crook, &t.token.balance(o));
        t.token.transfer(&scam, &crook, &50);
    }
    assert_eq!(t.fw.recipient(&scam).vouches.len(), 0);
    t.skip(30 * DAY);
    assert!(t.is_new(&scam));
    // Nor does it make a flag: $250 for one minute can't smear a shop.
    let (o, g) = &socks[0];
    t.vault.deposit(&crook, o, &250);
    let r = t.vault.pay(o, &t.addr(), &60);
    assert_eq!(t.vault.block(g, &r.hold_id), 0);
}

/// A stake that leaves, even for a moment, starts its week again.
#[test]
fn the_stake_has_to_stay_without_a_break() {
    let t = setup();
    let (o, g) = t.family();
    let since = t.vault.account(&o).staked_since;
    assert!(since.is_some());
    // Paused money is still in the vault.
    let r = t.vault.pay(&o, &t.addr(), &1_900);
    assert_eq!(t.vault.account(&o).staked_since, since);
    t.vault.cancel(&o, &r.hold_id);
    // Below the stake: the week starts again when it is back.
    let w = t.vault.withdraw(&o, &1_800);
    t.vault.approve(&g, &w.hold_id);
    assert_eq!(t.vault.account(&o).staked_since, None);
    t.vault.deposit(&o, &o, &1_800);
    t.skip(WEEK - 1);
    let scam = t.addr();
    let block = || t.vault.block(&g, &t.vault.pay(&o, &scam, &900).hold_id);
    assert_eq!(block(), 0);
    t.skip(1);
    assert_eq!(block(), 1);
}

/// Two overlapping pauses can't let a family warn with less than the stake.
#[test]
fn the_stake_must_be_there_after_the_refund() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(240, &g);
    t.vault.pay(&o, &t.addr(), &20);
    t.vault.pay(&o, &t.addr(), &20);
    t.skip(WEEK);
    let shop = t.addr();
    let a = t.vault.pay(&o, &t.addr(), &100); // stays paused
    let b = t.vault.pay(&o, &shop, &60);
    assert_eq!(t.vault.block(&g, &b.hold_id), 0, "only 100 would be locked");
    t.vault.cancel(&o, &a.hold_id);
    let b = t.vault.pay(&o, &shop, &60);
    assert_eq!(t.vault.block(&g, &b.hold_id), 1);
}

/// The headline: one block warns every wallet, and stays.
#[test]
fn a_first_block_cannot_be_washed_off() {
    let t = setup();
    let fams = t.families(4);
    let scam = t.addr();
    let (ada, tolu) = &fams[0];
    let r = t.vault.pay(ada, &scam, &900);
    assert_eq!(t.vault.block(tolu, &r.hold_id), 1);
    for (o, g) in &fams[1..] {
        let r = t.vault.pay(o, &scam, &50);
        t.vault.approve(g, &r.hold_id); // three "friends" pay and approve at once
    }
    for _ in 0..4 {
        assert_eq!(t.level(&scam, 20), 1, "every wallet is still warned");
        t.skip(WEEK);
    }
}

/// Three victims lose $900 each and nobody acts in time. That says nothing
/// good about the scammer: the fourth family gets the full pause, and its
/// block warns everyone.
#[test]
fn victims_do_not_vouch_for_the_scammer() {
    let t = setup();
    let fams = t.families(7);
    let scam = t.addr();
    for (o, _) in &fams[..3] {
        let r = t.vault.pay(o, &scam, &900);
        t.wait_out(r.hold_id);
        assert!(t.vault.release(&r.hold_id));
    }
    // Three more lose $60, a short pause each: those do count, in a week...
    for (o, _) in &fams[3..6] {
        let r = t.vault.pay(o, &scam, &60);
        t.wait_out(r.hold_id);
        assert!(t.vault.release(&r.hold_id));
    }
    assert_eq!(t.fw.recipient(&scam).vouches.len(), 3);
    // ...unless someone blocks first.
    let (ada, tolu) = &fams[6];
    let r = t.vault.pay(ada, &scam, &900);
    assert_eq!(r.verdict.level, Level::Danger);
    assert_eq!(t.vault.block(tolu, &r.hold_id), 1);
    t.skip(WEEK);
    assert_eq!(t.level(&scam, 20), 1);
    assert!(t.is_new(&scam));
}

/// A family with small habits can still vouch: $60 is danger for it, but
/// its guardian looked and said yes.
#[test]
fn a_payment_the_guardian_approved_counts_as_good_standing() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, &g);
    t.vault.pay(&o, &t.addr(), &5);
    t.vault.pay(&o, &t.addr(), &5);
    t.skip(WEEK);
    let shop = t.addr();
    let r = t.vault.pay(&o, &shop, &60);
    assert_eq!(r.verdict.level, Level::Danger);
    t.vault.approve(&g, &r.hold_id);
    assert_eq!(t.fw.recipient(&shop).vouches.len(), 1);
    // The same family doesn't vouch twice, or use up a second vouch.
    let r = t.vault.pay(&o, &shop, &60);
    t.vault.approve(&g, &r.hold_id);
    assert_eq!(t.fw.recipient(&shop).vouches.len(), 1);
    assert_eq!(t.vault.account(&o).vouches.len(), 1);
}

/// Promised in the README, and no test noticed when it was taken out.
#[test]
fn brand_new_families_vouch_for_nobody() {
    let t = setup();
    let shop = t.addr();
    for _ in 0..5 {
        let g = t.addr();
        let o = t.owner(2_000, &g);
        let r = t.vault.pay(&o, &shop, &60);
        t.wait_out(r.hold_id);
        t.vault.release(&r.hold_id);
    }
    assert_eq!(t.fw.recipient(&shop).vouches.len(), 0);
}

// ----------------------------------------------- warnings that count (V6-V8)

/// Mum guards Tolu and Tolu guards Mum: one household, one flag.
#[test]
fn a_couple_guarding_each_other_is_one_household() {
    let t = setup();
    let pharmacy = t.addr();
    for (o, _) in t.families(3) {
        let r = t.vault.pay(&o, &pharmacy, &60);
        t.wait_out(r.hold_id);
        t.vault.release(&r.hold_id);
    }
    t.skip(WEEK);
    assert!(!t.is_new(&pharmacy));
    let nobody = t.addr();
    let (mum, tolu) = (t.owner(2_000, &nobody), t.owner(2_000, &nobody));
    for (o, g) in [(&mum, &tolu), (&tolu, &mum)] {
        t.vault.pay(o, &t.addr(), &20);
        t.vault.pay(o, &t.addr(), &20);
        t.vault.propose(o, &Change::Guardian(Some(g.clone())));
    }
    t.skip(WEEK);
    t.vault.accept_guardian(&tolu, &mum);
    t.vault.accept_guardian(&mum, &tolu);
    for (o, g) in [(&mum, &tolu), (&tolu, &mum)] {
        let r = t.vault.pay(o, &pharmacy, &900);
        assert_eq!(t.vault.block(g, &r.hold_id), 1);
    }
    assert_eq!(t.level(&pharmacy, 30), 0, "the pharmacy isn't paused");
}

/// "Move everything to the safe account" is the worst scam of all.
#[test]
fn blocking_a_send_everything_scam_warns_everyone() {
    let t = setup();
    let (ada, tolu) = t.family();
    let scam = t.addr();
    let all = t.bal(&ada);
    let r = t.vault.pay(&ada, &scam, &all);
    assert_eq!(r.verdict.level, Level::Danger);
    assert_eq!(t.vault.block(&tolu, &r.hold_id), 1);
    assert_eq!(t.level(&scam, 20), 1);
    // The price is the same as for any other block: the stake is locked.
    assert_eq!(t.bal(&ada), all);
    assert_eq!(
        t.vault.try_pay(&ada, &t.addr(), &(all - 199)),
        Err(Ok(Error::StakeLocked))
    );
}

/// The same scammer trying again and again uses up one warning, not three.
#[test]
fn a_persistent_scammer_does_not_use_up_the_familys_warnings() {
    let t = setup();
    let (ada, tolu) = t.family();
    let block = |to: &Address| {
        let r = t.vault.pay(&ada, to, &900);
        t.vault.block(&tolu, &r.hold_id)
    };
    let scam = t.addr();
    for _ in 0..5 {
        assert_eq!(block(&scam), 1);
    }
    assert_eq!(block(&t.addr()), 1);
    assert_eq!(block(&t.addr()), 1);
    assert_eq!(block(&t.addr()), 0, "three different accounts a month");
    assert_eq!(block(&scam), 1, "one of the three can still be renewed");
    // A month later there are three again.
    t.skip(30 * DAY);
    assert_eq!(t.vault.account(&ada).reports.len(), 3);
    assert_eq!(block(&t.addr()), 1);
    assert_eq!(t.vault.account(&ada).reports.len(), 1);
}

// ------------------------------------ warnings during the pause (V12, V18)

/// The network's warning also reaches payments that are already waiting.
#[test]
fn a_block_protects_payments_that_are_already_waiting() {
    let t = setup();
    let fams = t.families(5);
    let scam = t.addr();
    let mum = &fams[0].0;
    let r = t.vault.pay(mum, &scam, &60);
    assert_eq!(r.verdict.level, Level::Caution);
    let block = |i: usize| {
        let (o, g) = &fams[i];
        t.vault.block(g, &t.vault.pay(o, &scam, &900).hold_id);
    };
    block(1);
    t.wait_out(r.hold_id);
    assert!(!t.vault.release(&r.hold_id), "waits again instead");
    let told = std::format!("{:?}", t.env.events().all().events());
    assert!(told.contains("held"), "and the guardian is told");
    assert_eq!(t.token.balance(&scam), 0);
    let h = t.vault.hold(&r.hold_id);
    assert_eq!((h.flags, h.level), (1, Level::Caution));
    assert_eq!(h.release_at, t.env.ledger().timestamp() + HOUR);
    // Two more families, and it is danger: a day, once.
    block(2);
    t.wait_out(r.hold_id);
    block(3);
    assert!(!t.vault.release(&r.hold_id));
    assert_eq!(t.vault.hold(&r.hold_id).level, Level::Danger);
    block(4);
    t.wait_out(r.hold_id);
    // Nobody acted: the owner stays in charge of their own money.
    assert!(t.vault.release(&r.hold_id));
    assert_eq!(t.token.balance(&scam), 60);
    assert_eq!(t.fw.recipient(&scam).vouches.len(), 0);
}

/// News never makes a danger look smaller: $900 to a stranger stays a danger
/// when the first block, by itself only a caution, comes in while it waits.
#[test]
fn a_first_block_never_turns_a_waiting_danger_into_a_caution() {
    let t = setup();
    let fams = t.families(2);
    let scam = t.addr();
    let r = t.vault.pay(&fams[0].0, &scam, &900);
    assert_eq!((r.verdict.level, r.verdict.flags), (Level::Danger, 0));
    let (o, g) = &fams[1];
    t.vault.block(g, &t.vault.pay(o, &scam, &900).hold_id);
    assert_eq!(
        t.fw.check(&scam, &900, &0, &0).level,
        firewall::Level::Caution
    );
    t.wait_out(r.hold_id);
    assert!(!t.vault.release(&r.hold_id), "waits again instead");
    let h = t.vault.hold(&r.hold_id);
    assert_eq!((h.flags, h.level), (1, Level::Danger));
    assert_eq!(h.release_at, t.env.ledger().timestamp() + DAY);
    // A danger nobody stopped in time speaks for nobody.
    t.wait_out(r.hold_id);
    assert!(t.vault.release(&r.hold_id));
    assert_eq!(t.fw.recipient(&scam).vouches.len(), 0);
}

/// ...but one family's block doesn't hold up payments to a known business.
#[test]
fn one_block_does_not_delay_payments_waiting_for_a_known_shop() {
    let t = setup();
    let fams = t.families(5);
    let shop = t.addr();
    for (o, _) in &fams[..3] {
        let r = t.vault.pay(o, &shop, &60);
        t.wait_out(r.hold_id);
        t.vault.release(&r.hold_id);
    }
    t.skip(WEEK);
    let r = t.vault.pay(&fams[3].0, &shop, &1_000); // unusual: a short pause
    assert_eq!(r.verdict.level, Level::Caution);
    let b = t.vault.pay(&fams[4].0, &shop, &1_000);
    assert_eq!(t.vault.block(&fams[4].1, &b.hold_id), 1);
    t.wait_out(r.hold_id);
    assert!(t.vault.release(&r.hold_id));
}

/// ...and the block that turns a known business into a warning does, even if
/// one family had already blocked it when the payment was made.
#[test]
fn the_block_that_starts_a_warning_protects_payments_already_waiting() {
    let t = setup();
    let fams = t.families(6);
    let shop = t.addr();
    for (o, _) in &fams[..3] {
        let r = t.vault.pay(o, &shop, &60);
        t.wait_out(r.hold_id);
        t.vault.release(&r.hold_id);
    }
    t.skip(WEEK);
    let block = |i: usize| {
        let (o, g) = &fams[i];
        t.vault.block(g, &t.vault.pay(o, &shop, &1_000).hold_id)
    };
    assert_eq!(block(4), 1);
    let r = t.vault.pay(&fams[3].0, &shop, &1_000); // paused as unusual only
    assert_eq!((r.verdict.level, r.verdict.flags), (Level::Caution, 1));
    assert_eq!(block(5), 2); // now the network itself warns
    t.wait_out(r.hold_id);
    assert!(!t.vault.release(&r.hold_id), "waits again instead");
    let told = std::format!("{:?}", t.env.events().all().events());
    assert!(told.contains("held"), "and the guardian is told");
    t.wait_out(r.hold_id);
    assert!(t.vault.release(&r.hold_id), "once: nothing new since");

    // A payment made after the warning has already waited for it.
    let r = t.vault.pay(&fams[3].0, &shop, &60);
    assert_eq!((r.verdict.level, r.verdict.flags), (Level::Caution, 2));
    t.wait_out(r.hold_id);
    assert!(t.vault.release(&r.hold_id));
}

/// A dead or broken firewall stops new payments, never money: everything
/// that is paused can still be finished, undone or withdrawn.
#[test]
fn a_broken_firewall_never_locks_money() {
    let t = setup();
    // The same vault code with no contract behind its firewall address.
    let args = (t.addr(), t.token.address.clone(), config());
    let v = VaultContractClient::new(&t.env, &t.env.register(VaultContract, args));
    let (o, g) = (t.addr(), t.addr());
    v.open(&o);
    v.propose(&o, &Change::Guardian(Some(g.clone())));
    v.accept_guardian(&g, &o);
    t.mint.mint(&o, &10_000);
    v.deposit(&o, &o, &10_000);
    assert!(v.try_pay(&o, &t.addr(), &10).is_err());
    t.skip(DAY);
    // A payment paused before the firewall broke.
    let to = t.addr();
    t.env.as_contract(&v.address, || {
        let mut acct = VaultContract::load(&t.env, &o).unwrap();
        acct.balance -= 1_000;
        let verdict = Verdict {
            level: Level::Caution,
            flags: 0,
            new_to_network: true,
            unusual: false,
            verified: false,
        };
        for _ in 0..2 {
            let kind = HoldKind::Payment;
            VaultContract::new_hold(&t.env, &o, &mut acct, &to, 500, kind, &verdict, HOUR).unwrap();
        }
    });
    t.skip(HOUR);
    let holds = v.account(&o).holds;
    assert!(v.release(&holds.get(0).unwrap()));
    assert_eq!(t.token.balance(&to), 500);
    assert_eq!(v.block(&g, &holds.get(1).unwrap()), 0);
    let w = v.withdraw(&o, &9_500);
    t.skip(DAY);
    assert!(v.release(&w.hold_id));
    assert_eq!(t.token.balance(&o), 9_500);
}

// --------------------------------------------------- the guardian (V9, V10)

/// "Add me as a trusted payee, I'll approve it": no.
#[test]
fn a_guardian_cannot_approve_trusting_themselves() {
    let t = setup();
    let g = t.addr();
    let mum = t.owner(2_000, &g);
    t.skip(DAY);
    let me = Change::Trust(g.clone());
    t.vault.propose(&mum, &me);
    assert_eq!(
        t.vault.try_approve_change(&g, &mum, &me),
        Err(Ok(Error::GuardianIsRecipient))
    );
    assert!(!t.vault.pay(&mum, &g, &1_000).sent);
}

/// The guardian says yes to "trust my son"; meanwhile the change is swapped.
#[test]
fn a_guardians_yes_is_only_for_the_change_they_saw() {
    let t = setup();
    let g = t.addr();
    let mum = t.owner(2_000, &g);
    t.skip(DAY);
    let (son, scammer) = (t.addr(), t.addr());
    t.vault.propose(&mum, &Change::Trust(scammer.clone()));
    assert_eq!(
        t.vault.try_approve_change(&g, &mum, &Change::Trust(son)),
        Err(Ok(Error::ChangeDiffers))
    );
    assert!(t.vault.account(&mum).trusted.is_empty());
}

// ------------------------------------------------------ odd conditions

/// Refused, never wrapped, even next to the largest possible balance.
#[test]
fn extreme_amounts_are_refused() {
    let t = setup();
    let o = t.owner(1_000, &t.addr());
    let to = t.addr();
    for a in [i128::MIN, -1, 0] {
        assert_eq!(t.vault.try_pay(&o, &to, &a), Err(Ok(Error::BadAmount)));
        assert_eq!(t.vault.try_withdraw(&o, &a), Err(Ok(Error::BadAmount)));
        assert_eq!(t.vault.try_deposit(&o, &o, &a), Err(Ok(Error::BadAmount)));
    }
    for a in [i128::MAX, 1_001] {
        let short = Error::InsufficientFunds;
        assert_eq!(t.vault.try_pay(&o, &to, &a), Err(Ok(short)));
        assert_eq!(t.vault.try_withdraw(&o, &a), Err(Ok(short)));
    }
    let whale = t.addr();
    let huge = i128::MAX - 2_000;
    t.mint.mint(&whale, &huge);
    t.vault.deposit(&whale, &o, &huge);
    let r = t.vault.pay(&o, &to, &huge);
    assert!(!r.sent);
    t.skip(HOUR);
    t.vault.cancel(&o, &r.hold_id);
    assert_eq!(t.bal(&o), huge + 1_000);
}

/// Seventy idle days, longer than any stored entry's 60-day life.
#[test]
fn a_long_quiet_spell_loses_nothing() {
    let t = setup();
    let (mum, g) = t.family();
    let scam = t.addr();
    let holds: V<u64> = (0..3)
        .map(|_| t.vault.pay(&mum, &scam, &300).hold_id)
        .collect();
    t.vault.propose(&mum, &Change::Trust(t.addr()));
    t.env.ledger().with_mut(|l| {
        l.sequence_number += 70 * DAY_LEDGERS;
        l.timestamp += 70 * DAY;
    });
    t.vault.cancel(&mum, &holds[0]);
    assert!(t.vault.release(&holds[1]));
    assert_eq!(t.vault.block(&g, &holds[2]), 1);
    t.vault.apply_change(&mum);
    assert_eq!(t.vault.guarding(&g).len(), 1);
    assert!(t.vault.withdraw(&mum, &10).sent);
}

/// A recipient that can't receive (an account that doesn't exist): release
/// fails and changes nothing; undo and block return every dollar.
#[test]
fn a_payment_that_cannot_be_received_can_always_be_undone() {
    let t = setup();
    let (mum, g) = t.family();
    let ghost = Address::from_str(
        &t.env,
        "GAPKNLWFTBV2525RKHC67MLNZAADNQ3RBNQK4JI3UDPBRHNYOJ3YEJ22",
    );
    let (a, b) = (
        t.vault.pay(&mum, &ghost, &900).hold_id,
        t.vault.pay(&mum, &ghost, &60).hold_id,
    );
    t.skip(DAY);
    assert!(t.vault.try_release(&a).is_err());
    assert!(t.vault.try_approve(&g, &a).is_err());
    t.vault.cancel(&mum, &a);
    t.vault.block(&g, &b);
    assert_eq!(t.bal(&mum), 1_960);
}

/// Nobody can get in the way of somebody else's payment: the records it
/// touches depend on its own family only, not on what others do meanwhile.
#[test]
fn others_pauses_dont_change_the_record_a_payment_needs() {
    let run = |others: u32| {
        let t = setup();
        let (guardian, to) = (t.addr(), t.addr());
        let (ada, sock) = (t.owner(2_000, &guardian), t.owner(2_000, &guardian));
        for _ in 0..others {
            let r = t.vault.pay(&sock, &to, &900);
            t.vault.cancel(&sock, &r.hold_id);
        }
        let r = t.vault.pay(&ada, &to, &900);
        let s = t.vault.pay(&sock, &to, &900);
        assert_ne!(r.hold_id, s.hold_id);
        r.hold_id
    };
    assert_eq!(run(0), run(40));
}

/// Every pause gets its own id, also when one finishes and the next starts.
#[test]
fn pause_ids_are_never_used_twice() {
    let t = setup();
    let to = t.addr();
    let o = t.owner(100_000, &t.addr());
    let mut seen = std::collections::BTreeSet::new();
    for _ in 0..60 {
        let r = t.vault.pay(&o, &to, &1_000);
        assert!(seen.insert(r.hold_id) && r.hold_id != 0);
        t.vault.cancel(&o, &r.hold_id);
    }
}

// ------------------------- rules no test noticed when they were taken out

/// The other tests sign for everyone, so on their own they wouldn't notice
/// a missing signature check.
#[test]
fn every_action_needs_its_own_signature() {
    let t = setup();
    let (crook, son, next, g) = (t.addr(), t.addr(), t.addr(), t.addr());
    // Mum has a pause and a pending change, Ada a new guardian to come.
    let (mum, ada, bola) = (t.owner(2_000, &g), t.owner(2_000, &g), t.owner(2_000, &g));
    t.vault.propose(&mum, &Change::Trust(son.clone()));
    t.vault.propose(&ada, &Change::Guardian(Some(next.clone())));
    t.skip(DAY);
    t.vault.apply_change(&mum);
    let hold = t.vault.pay(&mum, &t.addr(), &900).hold_id;
    let change = Change::Trust(t.addr());
    t.vault.propose(&mum, &change);
    let (v, e) = (&t.vault, &t.env);
    let before = [v.account(&mum), v.account(&ada), v.account(&bola)];
    // The crook signs exactly this call, but as themselves; then nobody signs.
    let refused = |fn_name: &str, args: Vec<Val>, works: &dyn Fn() -> bool| {
        let invoke = MockAuthInvoke {
            contract: &v.address,
            fn_name,
            args,
            sub_invokes: &[],
        };
        e.mock_auths(&[MockAuth {
            address: &crook,
            invoke: &invoke,
        }]);
        assert!(!works(), "{fn_name} worked with the wrong signature");
        e.set_auths(&[]);
        assert!(!works(), "{fn_name} worked without a signature");
    };
    refused("open", (&son,).into_val(e), &|| v.try_open(&son).is_ok());
    refused("deposit", (&mum, &mum, 1i128).into_val(e), &|| {
        v.try_deposit(&mum, &mum, &1).is_ok()
    });
    refused("pay", (&mum, &son, 1i128).into_val(e), &|| {
        v.try_pay(&mum, &son, &1).is_ok()
    });
    refused("withdraw", (&mum, 1i128).into_val(e), &|| {
        v.try_withdraw(&mum, &1).is_ok()
    });
    refused("cancel", (&mum, hold).into_val(e), &|| {
        v.try_cancel(&mum, &hold).is_ok()
    });
    refused("block", (&g, hold).into_val(e), &|| {
        v.try_block(&g, &hold).is_ok()
    });
    refused("approve", (&g, hold).into_val(e), &|| {
        v.try_approve(&g, &hold).is_ok()
    });
    let remove = Change::Guardian(None);
    refused("propose", (&bola, remove.clone()).into_val(e), &|| {
        v.try_propose(&bola, &remove).is_ok()
    });
    refused("cancel_change", (&mum,).into_val(e), &|| {
        v.try_cancel_change(&mum).is_ok()
    });
    refused(
        "approve_change",
        (&g, &mum, change.clone()).into_val(e),
        &|| v.try_approve_change(&g, &mum, &change).is_ok(),
    );
    refused("object_change", (&g, &mum).into_val(e), &|| {
        v.try_object_change(&g, &mum).is_ok()
    });
    refused("accept_guardian", (&next, &ada).into_val(e), &|| {
        v.try_accept_guardian(&next, &ada).is_ok()
    });
    refused("untrust", (&mum, &son).into_val(e), &|| {
        v.try_untrust(&mum, &son).is_ok()
    });
    assert_eq!(before, [v.account(&mum), v.account(&ada), v.account(&bola)]);
    assert_eq!(v.pending_change(&mum).map(|p| p.objected), Some(false));
}

/// Somebody else's signature is no use either: only this owner's guardian
/// can say yes to a change, or ask for more time.
#[test]
fn a_stranger_has_no_say_over_a_change() {
    let t = setup();
    let mum = t.owner(2_000, &t.addr());
    let other = t.addr();
    t.owner(2_000, &other); // a guardian, but not Mum's
    t.skip(DAY);
    let remove = Change::Guardian(None);
    t.vault.propose(&mum, &remove);
    let no = Err(Ok(Error::NotGuardian));
    assert_eq!(t.vault.try_approve_change(&other, &mum, &remove), no);
    assert_eq!(t.vault.try_object_change(&other, &mum), no);
    assert_eq!(t.vault.pending_change(&mum).unwrap().change, remove);
}

/// Nothing is given away at the start: no payments, no trust, no lock.
#[test]
fn a_new_account_starts_empty() {
    let t = setup();
    let o = t.addr();
    t.vault.open(&o);
    let empty = Account {
        guardian: None,
        balance: 0,
        held: 0,
        typical: 0,
        payments: 0,
        opened_at: t.env.ledger().timestamp(),
        trusted: vec![&t.env],
        holds: vec![&t.env],
        pauses: 0,
        reports: Map::new(&t.env),
        vouches: Map::new(&t.env),
        staked_since: None,
        stake_until: 0,
        out: Recent { total: 0, at: 0 },
        guardian_since: 0,
    };
    assert_eq!(t.vault.account(&o), empty);
}

/// The smallest amount works everywhere. The vault itself is no recipient:
/// nobody could ever take that money out.
#[test]
fn the_smallest_amount_works_and_the_vault_is_no_recipient() {
    let t = setup();
    let o = t.addr();
    t.vault.open(&o);
    t.mint.mint(&o, &5);
    t.vault.deposit(&o, &o, &1);
    t.vault.deposit(&o, &o, &4);
    let r = t.vault.pay(&o, &t.addr(), &1);
    assert_eq!((r.sent, r.hold_id), (true, 0));
    let verdict = Verdict {
        level: Level::Clear,
        flags: 0,
        new_to_network: false,
        unusual: false,
        verified: false,
    };
    let sent = PayResult {
        sent: true,
        hold_id: 0,
        verdict,
    };
    assert_eq!(t.vault.withdraw(&o, &1), sent);
    let own = t.vault.try_pay(&o, &t.vault.address, &1);
    assert_eq!(own, Err(Ok(Error::BadRecipient)));
}

/// One change at a time, and none that changes nothing.
#[test]
fn pointless_changes_are_refused() {
    let t = setup();
    let g = t.addr();
    let mum = t.owner(2_000, &g);
    let refused = |c: Change, why: Error| assert_eq!(t.vault.try_propose(&mum, &c), Err(Ok(why)));
    refused(Change::Guardian(Some(g)), Error::NoChange);
    refused(Change::Trust(mum.clone()), Error::BadRecipient);
    for _ in 0..MAX_TRUSTED {
        t.vault.propose(&mum, &Change::Trust(t.addr()));
        t.skip(DAY);
        t.vault.apply_change(&mum);
    }
    let friend = t.vault.account(&mum).trusted.get(3).unwrap();
    refused(Change::Trust(friend), Error::NoChange);
    refused(Change::Trust(t.addr()), Error::TooManyTrusted);
    let nothing = Err(Ok(Error::NoChange));
    assert_eq!(t.vault.try_cancel_change(&mum), nothing);
    let remove = Change::Guardian(None);
    t.vault.propose(&mum, &remove);
    refused(Change::Guardian(Some(t.addr())), Error::ChangePending);
    assert_eq!(t.vault.pending_change(&mum).unwrap().change, remove);
    t.vault.cancel_change(&mum);
    assert_eq!(t.vault.pending_change(&mum), None);
}

/// A change waits a whole day, an objection adds a whole day, and a new
/// guardian's yes counts after a whole day.
#[test]
fn the_waits_are_whole_days() {
    let t = setup();
    let g = t.addr();
    let mum = t.owner(2_000, &g);
    let hold = t.vault.pay(&mum, &t.addr(), &900).hold_id;
    t.skip(DAY - 1);
    let early = t.vault.try_approve(&g, &hold);
    assert_eq!(early, Err(Ok(Error::GuardianTooNew)));
    t.skip(1);
    t.vault.approve(&g, &hold);
    for objected in [false, true] {
        t.vault.propose(&mum, &Change::Trust(t.addr()));
        if objected {
            t.vault.object_change(&g, &mum);
            t.skip(DAY);
        }
        t.skip(DAY - 1);
        let early = t.vault.try_apply_change(&mum);
        assert_eq!(early, Err(Ok(Error::NotYet)));
        t.skip(1);
        t.vault.apply_change(&mum);
    }
}

/// The guardian said yes to their successor, who hasn't accepted yet, and
/// then has second thoughts.
#[test]
fn an_objection_takes_back_an_early_yes() {
    let t = setup();
    let (g, next) = (t.addr(), t.addr());
    let mum = t.owner(2_000, &g);
    t.skip(DAY);
    let change = Change::Guardian(Some(next.clone()));
    t.vault.propose(&mum, &change);
    t.vault.approve_change(&g, &mum, &change);
    t.vault.object_change(&g, &mum);
    let early = t.vault.try_accept_guardian(&next, &mum);
    assert_eq!(early, Err(Ok(Error::NotYet)));
    t.skip(2 * DAY);
    t.vault.accept_guardian(&next, &mum);
}

/// A week-old stake isn't enough: the family must have paid twice.
#[test]
fn a_familys_word_counts_after_two_payments() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, &g);
    t.skip(WEEK);
    let scam = t.addr();
    for flags in [0, 0, 1] {
        let r = t.vault.pay(&o, &scam, &900);
        assert_eq!(t.vault.block(&g, &r.hold_id), flags);
        t.vault.pay(&o, &t.addr(), &20);
    }
}

/// Three accounts a month, not a week, and the stake stays as long.
#[test]
fn warnings_are_limited_and_paid_for_over_a_whole_month() {
    let t = setup();
    let (ada, tolu) = t.family();
    let block = || {
        let r = t.vault.pay(&ada, &t.addr(), &900);
        t.vault.block(&tolu, &r.hold_id)
    };
    (0..3).for_each(|_| assert_eq!(block(), 1));
    t.skip(30 * DAY - 1);
    assert_eq!(block(), 0);
    let most = t.bal(&ada) - 199;
    let locked = t.vault.try_withdraw(&ada, &most);
    assert_eq!(locked, Err(Ok(Error::StakeLocked)));
    t.skip(1);
    let r = t.vault.withdraw(&ada, &most);
    t.vault.cancel(&ada, &r.hold_id);
    assert_eq!(block(), 1);
}

/// Ten new accounts a month get a family's good word.
#[test]
fn good_standing_is_limited_over_a_whole_month() {
    let t = setup();
    let (o, g) = t.family();
    let vouches = || {
        let shop = t.addr();
        let r = t.vault.pay(&o, &shop, &60);
        t.vault.approve(&g, &r.hold_id);
        t.fw.recipient(&shop).vouches.len()
    };
    (0..10).for_each(|_| assert_eq!(vouches(), 1));
    assert_eq!(vouches(), 0);
    t.skip(30 * DAY - 1);
    assert_eq!(vouches(), 0);
    t.skip(1);
    assert_eq!(vouches(), 1);
}

/// A payment that wasn't paused counts too (here: a payee the owner trusts).
#[test]
fn a_payment_sent_at_once_counts_as_good_standing() {
    let t = setup();
    let (mum, _) = t.family();
    let shop = t.addr();
    t.vault.propose(&mum, &Change::Trust(shop.clone()));
    t.skip(DAY);
    t.vault.apply_change(&mum);
    assert!(t.vault.pay(&mum, &shop, &60).sent);
    assert_eq!(t.fw.recipient(&shop).vouches.len(), 1);
}

/// Splitting a large payment to a known or verified shop gets the short
/// pause, as one large payment would. Only a stranger means danger.
#[test]
fn halves_to_a_known_or_verified_shop_get_the_short_pause() {
    let t = setup();
    let (known, verified, attester) = (t.addr(), t.addr(), t.addr());
    for (o, g) in t.families(3) {
        let r = t.vault.pay(&o, &known, &60);
        t.vault.approve(&g, &r.hold_id);
    }
    t.fw.set_attester(&attester, &true);
    t.skip(WEEK);
    t.fw.set_verified(&attester, &verified, &true);
    for (to, level) in [
        (&known, Level::Caution),
        (&verified, Level::Caution),
        (&t.addr(), Level::Danger),
    ] {
        let mum = t.owner(2_000, &t.addr());
        assert!(t.vault.pay(&mum, &known, &900).sent);
        let r = t.vault.pay(&mum, to, &500);
        assert_eq!((r.verdict.level, r.verdict.unusual), (level, true));
    }
}

/// Mum herself gets flagged, by mistake or on purpose: she still gets her
/// own money out on time.
#[test]
fn a_warning_about_the_owner_never_delays_their_own_money() {
    let t = setup();
    let fams = t.families(4);
    let mum = &fams[0].0;
    let w = t.vault.withdraw(mum, &1_900);
    for (o, g) in &fams[1..] {
        let r = t.vault.pay(o, mum, &900);
        t.vault.block(g, &r.hold_id);
    }
    assert_eq!(t.level(mum, 20), 2);
    t.wait_out(w.hold_id);
    assert!(t.vault.release(&w.hold_id));
    assert_eq!(t.token.balance(mum), 1_900);
}

/// The habit starts with the first payment, and each new one moves it a
/// quarter of the way.
#[test]
fn the_habit_follows_the_payments() {
    let t = setup();
    let o = t.owner(2_000, &t.addr());
    for (amount, habit) in [(40, 40), (20, 35), (47, 38)] {
        assert!(t.vault.pay(&o, &t.addr(), &amount).sent);
        assert_eq!(t.vault.account(&o).typical, habit);
    }
}

/// Undoing takes off what still counts of that payment, not all of it.
#[test]
fn undoing_a_pause_makes_no_extra_room() {
    let t = setup();
    let o = t.owner(10_000, &t.addr());
    assert!(t.vault.withdraw(&o, &4_000).sent);
    let r = t.vault.pay(&o, &t.addr(), &600);
    t.skip(12 * HOUR);
    t.vault.cancel(&o, &r.hold_id);
    let at = t.env.ledger().timestamp();
    assert_eq!(t.vault.account(&o).out, Recent { total: 2_000, at });
    // Down to the last second of the day, a fraction counts as one.
    assert_eq!(Recent { total: 1, at }.left(at + DAY - 1), 1);
}

/// Two pauses can't share an id: as good as impossible, but it must never
/// cost anybody their paused money.
#[test]
fn a_clash_of_ids_never_replaces_a_pause() {
    let t = setup();
    let (ada, bola) = (t.owner(2_000, &t.addr()), t.owner(2_000, &t.addr()));
    let adas = t.vault.hold(&t.vault.pay(&ada, &t.addr(), &900).hold_id);
    // Ada's pause sits exactly where Bola's first one would go.
    let first = t.env.as_contract(&t.vault.address, || {
        let mut acct = VaultContract::load(&t.env, &bola).unwrap();
        let id = VaultContract::next_hold_id(&t.env, &bola, &mut acct);
        t.env.storage().persistent().set(&Key::Hold(id), &adas);
        id
    });
    assert_ne!(t.vault.pay(&bola, &t.addr(), &900).hold_id, first);
    assert_eq!(t.vault.hold(&first), adas);
}

/// What the screens show: oldest first.
#[test]
fn lists_keep_the_order_things_happened() {
    let t = setup();
    let g = t.addr();
    let owners: V<_> = (0..3).map(|_| t.owner(2_000, &g)).collect();
    assert!(t.vault.guarding(&g).iter().eq(owners.iter().cloned()));
    let mum = &owners[0];
    let ids: V<_> = (0..3)
        .map(|_| t.vault.pay(mum, &t.addr(), &60).hold_id)
        .collect();
    assert!(t.vault.account(mum).holds.iter().eq(ids.iter().copied()));
    assert!(t.vault.holds_of(mum).iter().map(|h| h.id).eq(ids));
    assert_eq!(t.vault.account(mum).pauses, 3);
    let friends: V<_> = (0..3).map(|_| t.addr()).collect();
    for f in &friends {
        t.vault.propose(mum, &Change::Trust(f.clone()));
        t.skip(DAY);
        t.vault.apply_change(mum);
    }
    assert!(t.vault.account(mum).trusted.iter().eq(friends));
}

/// Guardians' phones and other apps learn everything from these events.
#[test]
fn every_step_is_announced() {
    let t = setup();
    let (mum, g) = t.family();
    let to = t.addr();
    let said = |events: &[&dyn Event]| {
        let all = t.env.events().all().filter_by_contract(&t.vault.address);
        let expected: V<_> = events
            .iter()
            .map(|e| e.to_xdr(&t.env, &t.vault.address))
            .collect();
        assert_eq!(all.events(), &expected[..]);
    };
    let now = t.env.ledger().timestamp();
    let owner = mum.clone();
    let change = Change::Trust(t.addr());
    let proposed = |ready_at| ChangeProposed {
        owner: mum.clone(),
        change: change.clone(),
        ready_at,
    };
    let updated = |cancelled| ChangeUpdated {
        owner: mum.clone(),
        cancelled,
        approved: !cancelled,
    };
    t.vault.propose(&mum, &change);
    said(&[&proposed(now + DAY)]);
    t.vault.object_change(&g, &mum);
    said(&[&proposed(now + 2 * DAY)]);
    t.vault.cancel_change(&mum);
    said(&[&updated(true)]);
    t.vault.propose(&mum, &change);
    t.vault.approve_change(&g, &mum, &change);
    let applied = ChangeApplied {
        owner,
        change: change.clone(),
    };
    said(&[&updated(false), &applied]);

    let paid = |to: &Address, amount, hold_id| Paid {
        owner: mum.clone(),
        to: to.clone(),
        amount,
        hold_id,
    };
    t.vault.pay(&mum, &to, &20);
    said(&[&paid(&to, 20, 0)]);
    t.vault.withdraw(&mum, &20);
    said(&[&paid(&mum, 20, 0)]);

    let held = |to: &Address, amount, hold_id| Held {
        owner: mum.clone(),
        guardian: Some(g.clone()),
        hold_id,
        to: to.clone(),
        amount,
        level: Level::Danger,
        release_at: now + DAY,
    };
    let stopped = |hold_id, by_guardian, flags| Stopped {
        owner: mum.clone(),
        hold_id,
        by_guardian,
        flags,
    };
    let id = t.vault.pay(&mum, &to, &900).hold_id;
    said(&[&held(&to, 900, id)]);
    t.vault.cancel(&mum, &id);
    said(&[&stopped(id, false, 0)]);
    let id = t.vault.pay(&mum, &to, &900).hold_id;
    t.vault.block(&g, &id);
    said(&[&stopped(id, true, 1)]);
    let id = t.vault.pay(&mum, &to, &900).hold_id;
    t.vault.approve(&g, &id);
    said(&[&paid(&to, 900, id)]);
    let id = t.vault.withdraw(&mum, &800).hold_id;
    said(&[&held(&mum, 800, id)]);
    t.vault.approve(&g, &id);
    said(&[&paid(&mum, 800, id)]);
}

/// Storage on the network runs out unless a contract keeps extending it.
#[test]
fn everything_in_the_vault_is_kept_for_sixty_days() {
    let t = setup();
    let (mum, g) = t.family();
    let left = |key: Key| {
        let read = || t.env.storage().persistent().get_ttl(&key);
        t.env.as_contract(&t.vault.address, read)
    };
    let own = || {
        let read = || t.env.storage().instance().get_ttl();
        t.env.as_contract(&t.vault.address, read)
    };
    let wait = |days: u32| {
        t.env
            .ledger()
            .with_mut(|l| l.sequence_number += days * DAY_LEDGERS)
    };
    wait(2);
    assert_eq!(own(), 58 * DAY_LEDGERS);
    assert_eq!(left(Key::Account(mum.clone())), TTL - 2 * DAY_LEDGERS);
    // Every action by the owner keeps their account, and the vault, alive.
    let hold = t.vault.pay(&mum, &t.addr(), &900).hold_id;
    assert_eq!((own(), left(Key::Account(mum.clone()))), (TTL, TTL));
    assert_eq!(left(Key::Hold(hold)), TTL);
    t.vault.propose(&mum, &Change::Trust(t.addr()));
    assert_eq!(left(Key::Pending(mum.clone())), TTL);
    // One more person to look after keeps the guardian's list alive.
    assert_eq!(left(Key::Guarding(g.clone())), TTL - 2 * DAY_LEDGERS);
    t.owner(100, &g);
    assert_eq!(left(Key::Guarding(g)), TTL);
}

/// Small payments add up only to strangers, and are remembered for the day
/// they count: two days of ledgers, to be safe.
#[test]
fn small_payments_are_remembered_for_strangers_only() {
    let t = setup();
    let fams = t.families(4);
    let (known, friend, stranger) = (t.addr(), t.addr(), t.addr());
    for (o, g) in &fams[1..] {
        let r = t.vault.pay(o, &known, &60);
        t.vault.approve(g, &r.hold_id);
    }
    let mum = &fams[0].0;
    t.vault.propose(mum, &Change::Trust(friend.clone()));
    t.skip(WEEK);
    t.vault.apply_change(mum);
    let left = |to: &Address| {
        assert!(t.vault.pay(mum, to, &10).sent);
        t.env.as_contract(&t.vault.address, || {
            let key = Key::Pieces(mum.clone(), to.clone());
            let s = t.env.storage().temporary();
            s.has(&key).then(|| s.get_ttl(&key))
        })
    };
    assert_eq!((left(&known), left(&friend)), (None, None));
    assert_eq!(left(&stranger), Some(2 * DAY_LEDGERS));
}

/// Anyone can check which rules, dollars and registry the vault runs on.
#[test]
fn the_public_settings_are_the_real_ones() {
    let t = setup();
    assert_eq!(t.vault.get_config(), config());
    assert_eq!(t.vault.token_id(), t.token.address);
    assert_eq!(t.vault.firewall_id(), t.fw.address);
}
