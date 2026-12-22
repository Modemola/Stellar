//! Attacks found in the December 22 audit, each as a test that passes only
//! while the attack fails. Real-world settings ($1 = 1 unit): 1 h and 24 h
//! pauses, a $50 minimum, a $200 stake kept for 7 days, and nothing newly
//! trusted counts for 7 days.
#![cfg(test)]
extern crate std;

use super::*;
use firewall::{FirewallContract, FirewallContractClient};
use soroban_sdk::testutils::{Address as _, EnvTestConfig, Events as _, Ledger};
use soroban_sdk::token::StellarAssetClient;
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
