#![cfg(test)]
extern crate std;

use super::*;
use firewall::{FirewallContract, FirewallContractClient};
use soroban_sdk::testutils::{
    storage::Instance as _, storage::Persistent as _, Address as _, Events as _, Ledger,
};
use soroban_sdk::{token::StellarAssetClient, vec, Event};
use vault::{VaultContract, VaultContractClient};

const HOUR: u64 = 3600;
const DAY: u64 = 24 * HOUR;
const MIN_FLAG: i128 = 50;

struct T<'a> {
    env: Env,
    pocket: PocketContractClient<'a>,
    vault: VaultContractClient<'a>,
    fw: FirewallContractClient<'a>,
    token: token::Client<'a>,
    mint: StellarAssetClient<'a>,
    owners: std::cell::RefCell<std::vec::Vec<Address>>,
}

fn config() -> Config {
    Config {
        hold_short: HOUR,
        hold_long: DAY,
        min_payments: 2,
        min_age: 7 * DAY,
        min_stake: 200,
        max_reports: 3,
        signal_window: 30 * DAY,
    }
}

fn vault_config() -> vault::Config {
    vault::Config {
        hold_short: HOUR,
        hold_long: DAY,
        settings_delay: DAY,
        min_payments: 2,
        min_age: 7 * DAY,
        min_stake: 200,
        max_reports: 3,
        max_vouches: 10,
        signal_window: 30 * DAY,
    }
}

/// One firewall with two registered writers: the Pause vault and Pocket.
fn setup() -> T<'static> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let fw_id = env.register(FirewallContract, (admin.clone(), MIN_FLAG, 0u64));
    let pocket_id = env.register(PocketContract, (fw_id.clone(), sac.address(), config()));
    let vault_id = env.register(
        VaultContract,
        (fw_id.clone(), sac.address(), vault_config()),
    );
    let fw = FirewallContractClient::new(&env, &fw_id);
    fw.set_vault(&pocket_id, &true);
    fw.set_vault(&vault_id, &true);
    T {
        pocket: PocketContractClient::new(&env, &pocket_id),
        vault: VaultContractClient::new(&env, &vault_id),
        fw,
        token: token::Client::new(&env, &sac.address()),
        mint: StellarAssetClient::new(&env, &sac.address()),
        owners: Default::default(),
        env,
    }
}

impl T<'_> {
    fn addr(&self) -> Address {
        Address::generate(&self.env)
    }
    fn skip(&self, secs: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += secs);
    }
    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }
    /// A Pocket owner with `amount` deposited.
    fn owner(&self, amount: i128) -> Address {
        let o = self.addr();
        self.pocket.open(&o);
        self.mint.mint(&o, &amount);
        self.pocket.deposit(&o, &amount);
        self.owners.borrow_mut().push(o.clone());
        o
    }
    /// An owner whose reports count: a week old, two small payments done.
    fn established(&self) -> Address {
        let o = self.owner(2_000);
        let shop = self.addr();
        assert!(self.pocket.pay(&o, &shop, &20).sent);
        assert!(self.pocket.pay(&o, &shop, &20).sent);
        self.skip(7 * DAY);
        o
    }
    /// A Pause family (owner with a guardian) that is established.
    fn pause_family(&self, owner: &Address, guardian: &Address) {
        self.vault.open(owner);
        self.mint.mint(owner, &2_000);
        self.vault.deposit(owner, owner, &2_000);
        self.vault
            .propose(owner, &vault::Change::Guardian(Some(guardian.clone())));
        self.vault.accept_guardian(guardian, owner);
        let shop = self.addr();
        assert!(self.vault.pay(owner, &shop, &20).sent);
        assert!(self.vault.pay(owner, &shop, &20).sent);
        self.skip(7 * DAY);
    }
    /// Three established Pause families pay `shop` 60 each: known.
    fn known(&self, shop: &Address) {
        for _ in 0..3 {
            let o = self.addr();
            self.pause_family(&o, &self.addr());
            let r = self.vault.pay(&o, shop, &60);
            if !r.sent {
                self.skip(self.vault.hold(&r.hold_id).release_at - self.now());
                self.vault.release(&r.hold_id);
            }
        }
        assert!(!self.fw.check(shop, &30, &0, &0).new_to_network);
    }
    /// Pocket holds exactly what its owners have plus what is paused.
    fn assert_solvent(&self) {
        let mut total = 0;
        for o in self.owners.borrow().iter() {
            let a = self.pocket.account(o);
            assert!(a.balance >= 0 && a.held >= 0);
            total += a.balance + a.held;
        }
        assert_eq!(self.token.balance(&self.pocket.address), total);
    }
}

#[test]
fn a_clear_payment_goes_at_once() {
    let t = setup();
    let shop = t.addr();
    t.known(&shop);
    let o = t.owner(1_000);
    let r = t.pocket.pay(&o, &shop, &100);
    assert!(r.sent);
    assert_eq!(r.verdict.level, Level::Clear);
    assert_eq!(t.token.balance(&shop), 100 + 180);
    assert_eq!(t.pocket.account(&o).payments, 1);
    t.assert_solvent();
}

#[test]
fn a_new_account_pauses_and_cancel_brings_the_money_back() {
    let t = setup();
    let o = t.owner(1_000);
    let stranger = t.addr();
    let r = t.pocket.pay(&o, &stranger, &300);
    assert!(!r.sent);
    assert_eq!((r.hold, r.verdict.level), (1, Level::Caution));
    assert_eq!(t.pocket.account(&o).held, 300);
    t.pocket.cancel(&o, &1);
    let a = t.pocket.account(&o);
    assert_eq!((a.balance, a.held, a.holds.len()), (1_000, 0, 0));
    assert_eq!(t.token.balance(&stranger), 0);
    assert_eq!(t.fw.flags(&stranger), 0, "cancelling warns nobody");
    assert_eq!(t.pocket.try_cancel(&o, &1), Err(Ok(Error::NoHold)));
    t.assert_solvent();
}

#[test]
fn release_only_after_the_wait_and_only_to_the_chosen_recipient() {
    let t = setup();
    let o = t.owner(1_000);
    let to = t.addr();
    let r = t.pocket.pay(&o, &to, &300);
    assert_eq!(t.pocket.try_release(&o, &r.hold), Err(Ok(Error::NotYet)));
    t.skip(HOUR - 1);
    assert_eq!(t.pocket.try_release(&o, &r.hold), Err(Ok(Error::NotYet)));
    t.skip(1);
    t.pocket.release(&o, &r.hold);
    assert_eq!(t.token.balance(&to), 300);
    let a = t.pocket.account(&o);
    assert_eq!((a.balance, a.held, a.payments), (700, 0, 1));
    assert_eq!(t.pocket.try_release(&o, &r.hold), Err(Ok(Error::NoHold)));
    t.assert_solvent();
}

#[test]
fn an_established_owners_report_warns_the_network() {
    let t = setup();
    let o = t.established();
    let scam = t.addr();
    let r = t.pocket.pay(&o, &scam, &900);
    assert!(!r.sent);
    assert_eq!(t.pocket.report(&o, &r.hold), 1);
    assert_eq!(t.fw.flags(&scam), 1);
    // The block is on record as Pocket's.
    let rec = t.fw.recipient(&scam);
    assert_eq!(rec.blocks.get(0).unwrap().vault, t.pocket.address);
    let a = t.pocket.account(&o);
    assert_eq!((a.balance, a.held), (2_000 - 40, 0), "the money is back");
    assert_eq!(a.reports.len(), 1);
    assert_eq!(a.stake_until, t.now() + 30 * DAY);
    t.assert_solvent();
}

#[test]
fn a_new_owners_report_returns_the_money_but_warns_nobody() {
    let t = setup();
    let o = t.owner(2_000);
    let scam = t.addr();
    let r = t.pocket.pay(&o, &scam, &900);
    assert_eq!(t.pocket.report(&o, &r.hold), 0);
    assert_eq!(t.fw.flags(&scam), 0);
    assert_eq!(t.pocket.account(&o).balance, 2_000);
    assert_eq!(t.pocket.account(&o).stake_until, 0, "nothing to lock");
    t.assert_solvent();
}

#[test]
fn reports_need_the_stake_kept_in_pocket() {
    let t = setup();
    let o = t.established();
    t.pocket.withdraw(&o, &(2_000 - 40 - 150));
    let scam = t.addr();
    let r = t.pocket.pay(&o, &scam, &100);
    assert!(!r.sent);
    // Balance without the payment is 50, under the 200 stake.
    assert_eq!(t.pocket.report(&o, &r.hold), 0);
    assert_eq!(t.fw.flags(&scam), 0);
    t.assert_solvent();
}

/// "Send everything to the safe account" is the scam that most needs a
/// warning: the paused money never left, so the stake counts.
#[test]
fn reporting_a_send_everything_scam_warns_everyone() {
    let t = setup();
    let o = t.established();
    let scam = t.addr();
    let r = t.pocket.pay(&o, &scam, &t.pocket.account(&o).balance);
    assert_eq!(t.pocket.report(&o, &r.hold), 1);
    assert!(t.pocket.try_withdraw(&o, &1_900).is_err(), "stake locked");
}

/// Money that only passes through can't warn (or smear) anyone.
#[test]
fn a_borrowed_stake_warns_nobody() {
    let t = setup();
    let o = t.established();
    t.pocket.withdraw(&o, &(t.pocket.account(&o).balance - 100));
    t.skip(30 * DAY);
    t.pocket.deposit(&o, &1_000);
    let scam = t.addr();
    let report = || t.pocket.report(&o, &t.pocket.pay(&o, &scam, &500).hold);
    assert_eq!(report(), 0);
    t.skip(7 * DAY);
    assert_eq!(report(), 1);
}

#[test]
fn pocket_cannot_smear_a_clean_known_shop() {
    let t = setup();
    let shop = t.addr();
    t.known(&shop);
    let o = t.established();
    // An ordinary amount to a clean, known shop is never paused, so there
    // is nothing to report.
    assert!(t.pocket.pay(&o, &shop, &100).sent);
    // "Send most of it" is paused for the owner's sake (unusual)...
    let r = t.pocket.pay(&o, &shop, &1_500);
    assert!(!r.sent);
    assert!(r.verdict.unusual && !r.verdict.new_to_network && r.verdict.flags == 0);
    // ...but reporting it warns nobody: the network had no doubt about it.
    assert_eq!(t.pocket.report(&o, &r.hold), 0);
    assert_eq!(t.fw.flags(&shop), 0);
    assert_eq!(t.pocket.account(&o).reports.len(), 0);
    t.assert_solvent();
}

/// A pause made while a shop was new, kept until families know the shop, is
/// no way around the rule above.
#[test]
fn an_old_pause_cannot_smear_a_shop_that_is_known_by_now() {
    let t = setup();
    let shop = t.addr();
    let (a, b) = (t.established(), t.established());
    let old = [&a, &b].map(|o| (o.clone(), t.pocket.pay(o, &shop, &50).hold));
    t.known(&shop);
    for (o, hold) in old {
        assert_eq!(t.pocket.report(&o, &hold), 0, "nobody is warned");
    }
    assert_eq!(t.fw.check(&shop, &30, &0, &0).level, firewall::Level::Clear);
    t.assert_solvent();
}

#[test]
fn a_flagged_account_can_be_reported_again_by_another_owner() {
    let t = setup();
    let scam = t.addr();
    for expected in 1..=3u32 {
        let o = t.established();
        let r = t.pocket.pay(&o, &scam, &500);
        assert!(!r.sent);
        assert_eq!(t.pocket.report(&o, &r.hold), expected);
    }
    assert_eq!(
        t.fw.check(&scam, &100, &0, &0).level,
        firewall::Level::Danger
    );
    t.assert_solvent();
}

#[test]
fn one_owner_counts_once_and_has_a_report_limit() {
    let t = setup();
    let o = t.established();
    let scam = t.addr();
    for _ in 0..4 {
        let r = t.pocket.pay(&o, &scam, &500);
        assert_eq!(
            t.pocket.report(&o, &r.hold),
            1,
            "the same person counts once"
        );
    }
    // That scammer used up one report, however often they tried. Two more
    // accounts, then the limit stops it.
    for _ in 0..2 {
        let r = t.pocket.pay(&o, &t.addr(), &500);
        assert_eq!(t.pocket.report(&o, &r.hold), 1);
    }
    let fourth = t.addr();
    let r = t.pocket.pay(&o, &fourth, &500);
    assert_eq!(t.pocket.report(&o, &r.hold), 0, "max_reports per window");
    assert_eq!(t.fw.flags(&fourth), 0);
    // A window later, it can warn again.
    t.skip(30 * DAY);
    let r = t.pocket.pay(&o, &fourth, &500);
    assert_eq!(t.pocket.report(&o, &r.hold), 1);
    t.assert_solvent();
}

#[test]
fn the_stake_stays_locked_after_a_counted_report() {
    let t = setup();
    let o = t.established();
    let r = t.pocket.pay(&o, &t.addr(), &500);
    t.pocket.report(&o, &r.hold);
    let bal = t.pocket.account(&o).balance;
    assert_eq!(
        t.pocket.try_withdraw(&o, &(bal - 199)),
        Err(Ok(Error::StakeLocked))
    );
    assert_eq!(
        t.pocket.try_pay(&o, &t.addr(), &(bal - 199)),
        Err(Ok(Error::StakeLocked))
    );
    t.pocket.withdraw(&o, &(bal - 200));
    t.skip(30 * DAY);
    t.pocket.withdraw(&o, &200);
    assert_eq!(t.pocket.account(&o).balance, 0);
    t.assert_solvent();
}

#[test]
fn small_reports_follow_the_firewall_minimum_and_still_refund() {
    let t = setup();
    let o = t.established();
    let scam = t.addr();
    // 40 is under the firewall's minimum: no warning, money still back.
    let r = t.pocket.pay(&o, &scam, &40);
    // Under the minimum a new account isn't paused at all.
    assert!(r.sent);
    let flagged = t.addr();
    let r = t.pocket.pay(&o, &flagged, &60);
    t.pocket.report(&o, &r.hold);
    let o2 = t.established();
    let r = t.pocket.pay(&o2, &flagged, &40);
    assert!(!r.sent, "already flagged: paused at any amount");
    assert_eq!(t.pocket.report(&o2, &r.hold), 0, "under the minimum");
    assert_eq!(t.fw.flags(&flagged), 1);
    assert_eq!(t.pocket.account(&o2).balance, 2_000 - 40);
    t.assert_solvent();
}

#[test]
fn bad_inputs_are_refused() {
    let t = setup();
    let o = t.owner(100);
    assert_eq!(t.pocket.try_open(&o), Err(Ok(Error::AccountExists)));
    assert_eq!(t.pocket.try_deposit(&o, &0), Err(Ok(Error::BadAmount)));
    assert_eq!(
        t.pocket.try_pay(&o, &t.addr(), &0),
        Err(Ok(Error::BadAmount))
    );
    assert_eq!(
        t.pocket.try_pay(&o, &t.addr(), &101),
        Err(Ok(Error::InsufficientFunds))
    );
    assert_eq!(t.pocket.try_pay(&o, &o, &10), Err(Ok(Error::BadRecipient)));
    assert_eq!(
        t.pocket.try_pay(&o, &t.pocket.address, &10),
        Err(Ok(Error::BadRecipient))
    );
    assert_eq!(
        t.pocket.try_withdraw(&o, &101),
        Err(Ok(Error::InsufficientFunds))
    );
    assert_eq!(
        t.pocket.try_pay(&t.addr(), &t.addr(), &10),
        Err(Ok(Error::NoAccount))
    );
    t.assert_solvent();
}

#[test]
fn pauses_are_numbered_per_owner() {
    let t = setup();
    let a = t.owner(1_000);
    let b = t.owner(1_000);
    let x = t.addr();
    assert_eq!(t.pocket.pay(&a, &x, &100).hold, 1);
    assert_eq!(t.pocket.pay(&b, &x, &100).hold, 1);
    assert_eq!(t.pocket.pay(&a, &x, &100).hold, 2);
    // One owner's number never reaches another owner's pause.
    t.pocket.cancel(&b, &1);
    assert_eq!(t.pocket.account(&a).held, 200);
    assert_eq!(t.pocket.try_cancel(&b, &2), Err(Ok(Error::NoHold)));
    t.assert_solvent();
}

#[test]
fn only_the_owner_can_cancel_report_withdraw_or_pay() {
    let t = setup();
    let o = t.owner(1_000);
    let r = t.pocket.pay(&o, &t.addr(), &300);
    t.env.set_auths(&[]);
    assert!(t.pocket.try_cancel(&o, &r.hold).is_err());
    assert!(t.pocket.try_report(&o, &r.hold).is_err());
    assert!(t.pocket.try_withdraw(&o, &1).is_err());
    assert!(t.pocket.try_pay(&o, &t.addr(), &1).is_err());
    assert!(t.pocket.try_deposit(&o, &1).is_err());
    // Release needs no signature, and still goes only to the recipient.
    t.skip(HOUR);
    t.pocket.release(&o, &r.hold);
    assert_eq!(t.pocket.account(&o).balance, 700);
}

#[test]
fn a_flag_from_pocket_pauses_payments_in_the_pause_vault() {
    let t = setup();
    let scam = t.addr();
    let p = t.established();
    let r = t.pocket.pay(&p, &scam, &500);
    assert_eq!(t.pocket.report(&p, &r.hold), 1);
    // A Pause family that never used Pocket is now told about it.
    let mum = t.addr();
    t.pause_family(&mum, &t.addr());
    let r = t.vault.pay(&mum, &scam, &40);
    assert!(!r.sent, "paused because of Pocket's report");
    assert_eq!(r.verdict.flags, 1);
}

#[test]
fn a_block_in_the_pause_vault_pauses_payments_in_pocket() {
    let t = setup();
    let scam = t.addr();
    let mum = t.addr();
    let tolu = t.addr();
    t.pause_family(&mum, &tolu);
    let r = t.vault.pay(&mum, &scam, &900);
    assert_eq!(t.vault.block(&tolu, &r.hold_id), 1);
    let o = t.owner(1_000);
    let r = t.pocket.pay(&o, &scam, &40);
    assert!(!r.sent, "paused because of Tolu's block");
    assert_eq!(r.verdict.flags, 1);
}

#[test]
fn both_wallets_add_up_and_one_person_counts_once_across_them() {
    let t = setup();
    let scam = t.addr();
    // Tolu blocks in Pause...
    let mum = t.addr();
    let tolu = t.addr();
    t.pause_family(&mum, &tolu);
    let r = t.vault.pay(&mum, &scam, &900);
    assert_eq!(t.vault.block(&tolu, &r.hold_id), 1);
    // ...a different person reports in Pocket: two families, two wallets.
    let p = t.established();
    let r = t.pocket.pay(&p, &scam, &500);
    assert_eq!(t.pocket.report(&p, &r.hold), 2);
    let rec = t.fw.recipient(&scam);
    let writers: std::vec::Vec<Address> = rec.blocks.iter().map(|b| b.vault).collect();
    assert!(writers.contains(&t.vault.address) && writers.contains(&t.pocket.address));
    // Mum herself opens a Pocket and reports it there too: still the same
    // person, so the count doesn't grow.
    t.pocket.open(&mum);
    t.mint.mint(&mum, &2_000);
    t.pocket.deposit(&mum, &2_000);
    t.owners.borrow_mut().push(mum.clone());
    let shop = t.addr();
    t.pocket.pay(&mum, &shop, &20);
    t.pocket.pay(&mum, &shop, &20);
    t.skip(7 * DAY);
    let r = t.pocket.pay(&mum, &scam, &500);
    assert_eq!(
        t.pocket.report(&mum, &r.hold),
        2,
        "Mum counts once across both wallets"
    );
    t.assert_solvent();
}

#[test]
fn a_guardian_who_also_uses_pocket_counts_once() {
    let t = setup();
    let scam = t.addr();
    let mum = t.addr();
    let tolu = t.addr();
    t.pause_family(&mum, &tolu);
    let r = t.vault.pay(&mum, &scam, &900);
    assert_eq!(t.vault.block(&tolu, &r.hold_id), 1);
    // Tolu decided that block; reporting the same account from his own
    // Pocket replaces it instead of adding a second flag.
    t.pocket.open(&tolu);
    t.mint.mint(&tolu, &2_000);
    t.pocket.deposit(&tolu, &2_000);
    t.owners.borrow_mut().push(tolu.clone());
    let shop = t.addr();
    t.pocket.pay(&tolu, &shop, &20);
    t.pocket.pay(&tolu, &shop, &20);
    t.skip(7 * DAY);
    let r = t.pocket.pay(&tolu, &scam, &500);
    assert_eq!(t.pocket.report(&tolu, &r.hold), 1);
    t.assert_solvent();
}

#[test]
fn removing_pocket_voids_its_flags_after_the_delay() {
    let t = setup();
    let scam = t.addr();
    let p = t.established();
    let r = t.pocket.pay(&p, &scam, &500);
    assert_eq!(t.pocket.report(&p, &r.hold), 1);
    t.fw.set_vault(&t.pocket.address, &false);
    // Role delay is 0 in these tests: its flags no longer count, and it
    // can't write new ones.
    t.skip(1);
    assert_eq!(t.fw.flags(&scam), 0);
    let p2 = t.established();
    let r = t.pocket.pay(&p2, &t.addr(), &500);
    assert_eq!(
        t.pocket.report(&p2, &r.hold),
        0,
        "the money still comes back"
    );
    assert_eq!(t.pocket.account(&p2).balance, 2_000 - 40);
    t.assert_solvent();
}

/// Random sequences of every action by three owners; after each step the
/// token ledger must match the books and every rule above must hold.
#[test]
fn money_always_adds_up_under_random_actions() {
    for seed in 1..=40u64 {
        let t = setup();
        let owners: std::vec::Vec<Address> = (0..3).map(|_| t.owner(1_000)).collect();
        let payees: std::vec::Vec<Address> = (0..3).map(|_| t.addr()).collect();
        let mut s = seed;
        let mut rnd = |n: u64| {
            s = s
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (s >> 33) % n
        };
        for _ in 0..60 {
            let o = &owners[rnd(3) as usize];
            let to = &payees[rnd(3) as usize];
            let open: std::vec::Vec<u32> = t.pocket.account(o).holds.iter().collect();
            let pick = |r: u64| {
                open.get(r as usize % open.len().max(1))
                    .copied()
                    .unwrap_or(99)
            };
            let paid_before: std::vec::Vec<i128> =
                payees.iter().map(|p| t.token.balance(p)).collect();
            match rnd(7) {
                0 => {
                    let _ = t.pocket.try_pay(o, to, &((rnd(600) + 1) as i128));
                }
                1 => {
                    let _ = t.pocket.try_cancel(o, &pick(rnd(20)));
                }
                2 => {
                    let _ = t.pocket.try_report(o, &pick(rnd(20)));
                }
                3 => {
                    let n = pick(rnd(20));
                    let early = t
                        .pocket
                        .try_hold(o, &n)
                        .map(|h| h.unwrap().release_at > t.now())
                        .unwrap_or(false);
                    let res = t.pocket.try_release(o, &n);
                    assert!(!(early && res.is_ok()), "released early");
                }
                4 => {
                    let _ = t.pocket.try_withdraw(o, &((rnd(400) + 1) as i128));
                }
                5 => {
                    let _ = t.pocket.try_deposit(o, &((rnd(100) + 1) as i128));
                }
                _ => t.skip(rnd(2 * HOUR)),
            }
            t.assert_solvent();
            // Payees only ever gain.
            for (p, before) in payees.iter().zip(paid_before) {
                assert!(t.token.balance(p) >= before);
            }
        }
    }
}

// ------------------------- rules no test noticed when they were taken out

#[test]
fn nobody_can_open_a_pocket_in_someone_elses_name() {
    let t = setup();
    t.env.set_auths(&[]);
    assert!(t.pocket.try_open(&t.addr()).is_err());
}

#[test]
fn the_smallest_amount_works() {
    let t = setup();
    let o = t.owner(1);
    t.mint.mint(&o, &4);
    t.pocket.deposit(&o, &4);
    let r = t.pocket.pay(&o, &t.addr(), &1);
    assert_eq!((r.sent, r.hold), (true, 0));
    t.pocket.withdraw(&o, &1);
    assert_eq!(t.pocket.account(&o).balance, 3);
    t.assert_solvent();
}

#[test]
fn danger_waits_a_day_and_caution_an_hour() {
    let t = setup();
    let o = t.owner(2_000);
    let waits = |amount: i128| {
        let r = t.pocket.pay(&o, &t.addr(), &amount);
        let h = t.pocket.hold(&o, &r.hold);
        (r.verdict.level, h.release_at - h.created_at)
    };
    assert_eq!(waits(300), (Level::Caution, HOUR));
    assert_eq!(waits(1_500), (Level::Danger, DAY));
    assert_eq!(t.pocket.account(&o).holds, vec![&t.env, 1, 2]);
}

#[test]
fn open_pauses_are_bounded() {
    let t = setup();
    let o = t.owner(10_000);
    let pay = || t.pocket.try_pay(&o, &t.addr(), &60);
    (0..MAX_HOLDS).for_each(|_| assert!(pay().is_ok()));
    assert_eq!(pay(), Err(Ok(Error::TooManyHolds)));
    t.pocket.cancel(&o, &7);
    assert!(pay().is_ok());
    assert_eq!(pay(), Err(Ok(Error::TooManyHolds)));
    t.assert_solvent();
}

/// Three accounts a month, not a week.
#[test]
fn reports_are_limited_over_a_whole_month() {
    let t = setup();
    let o = t.established();
    let report = |to: &Address| t.pocket.report(&o, &t.pocket.pay(&o, to, &500).hold);
    let scams = [t.addr(), t.addr(), t.addr()];
    scams.iter().for_each(|s| assert_eq!(report(s), 1));
    t.skip(30 * DAY - 1);
    assert_eq!(report(&t.addr()), 0);
    assert_eq!(report(&scams[1]), 1, "one of the three can be renewed");
}

/// A shop everyone knows that one family has blocked: the network is in
/// doubt, so a second person's report counts, and now every wallet is warned.
#[test]
fn a_known_shop_with_a_warning_can_be_reported() {
    let t = setup();
    let (shop, mum, tolu) = (t.addr(), t.addr(), t.addr());
    t.known(&shop);
    t.pause_family(&mum, &tolu);
    let r = t.vault.pay(&mum, &shop, &1_500);
    assert_eq!(t.vault.block(&tolu, &r.hold_id), 1);
    let o = t.established();
    let r = t.pocket.pay(&o, &shop, &1_500);
    assert_eq!((r.verdict.new_to_network, r.verdict.flags), (false, 1));
    assert_eq!(t.pocket.report(&o, &r.hold), 2);
}

/// A week-old stake isn't enough: the owner must have paid twice.
#[test]
fn an_owners_word_counts_after_two_payments() {
    let t = setup();
    let o = t.owner(2_000);
    t.skip(7 * DAY);
    let scam = t.addr();
    for flags in [0, 0, 1] {
        let r = t.pocket.pay(&o, &scam, &500);
        assert_eq!(t.pocket.report(&o, &r.hold), flags);
        t.pocket.pay(&o, &t.addr(), &20);
    }
}

/// Exactly the stake is enough, but it can't be locked twice: money in
/// another pause may still leave.
#[test]
fn the_stake_must_be_there_after_the_refund() {
    let t = setup();
    let o = t.owner(240);
    t.pocket.pay(&o, &t.addr(), &20);
    t.pocket.pay(&o, &t.addr(), &20);
    t.skip(7 * DAY);
    let scam = t.addr();
    let other = t.pocket.pay(&o, &t.addr(), &60).hold; // stays paused
    let report = || t.pocket.report(&o, &t.pocket.pay(&o, &scam, &60).hold);
    assert_eq!(report(), 0, "only 140 would be locked");
    t.pocket.cancel(&o, &other);
    assert_eq!(report(), 1);
}

/// Apps learn about a pause and about a warning from these events.
#[test]
fn pauses_and_reports_are_announced() {
    let t = setup();
    let o = t.established();
    let to = t.addr();
    let said = |event: &dyn Event| {
        let all = t.env.events().all().filter_by_contract(&t.pocket.address);
        assert_eq!(all.events(), &[event.to_xdr(&t.env, &t.pocket.address)]);
    };
    let hold = t.pocket.pay(&o, &to, &500).hold;
    said(&Held {
        owner: o.clone(),
        hold,
        to: to.clone(),
        amount: 500,
        level: Level::Caution,
        release_at: t.now() + HOUR,
    });
    let flags = t.pocket.report(&o, &hold);
    said(&Reported {
        owner: o,
        to,
        hold,
        flags,
    });
    assert_eq!(flags, 1);
}

/// Storage on the network runs out unless a contract keeps extending it.
#[test]
fn everything_in_pocket_is_kept_for_sixty_days() {
    let t = setup();
    let o = t.owner(2_000);
    let left = |key: Key| {
        let read = || t.env.storage().persistent().get_ttl(&key);
        t.env.as_contract(&t.pocket.address, read)
    };
    let own = || {
        let read = || t.env.storage().instance().get_ttl();
        t.env.as_contract(&t.pocket.address, read)
    };
    let both = || (own(), left(Key::Account(o.clone())));
    assert_eq!(both(), (60 * DAY_LEDGERS, TTL));
    t.env
        .ledger()
        .with_mut(|l| l.sequence_number += 2 * DAY_LEDGERS);
    assert_eq!(both(), (TTL - 2 * DAY_LEDGERS, TTL - 2 * DAY_LEDGERS));
    let hold = t.pocket.pay(&o, &t.addr(), &300).hold;
    assert_eq!(both(), (TTL, TTL));
    assert_eq!(left(Key::Hold(o.clone(), hold)), TTL);
}

#[test]
fn the_public_settings_are_the_real_ones() {
    let t = setup();
    assert_eq!(t.pocket.get_config(), config());
}
