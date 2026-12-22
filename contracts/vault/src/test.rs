#![cfg(test)]
extern crate std;

use super::*;
use firewall::{FirewallContract, FirewallContractClient};
use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::{token::StellarAssetClient, IntoVal};

const HOUR: u64 = 3600;
const DAY: u64 = 24 * HOUR;
/// Firewall minimum for a block to count as a flag.
const MIN_FLAG: i128 = 50;

struct T<'a> {
    env: Env,
    vault: VaultContractClient<'a>,
    fw: FirewallContractClient<'a>,
    token: token::Client<'a>,
    mint: StellarAssetClient<'a>,
}

fn config() -> Config {
    Config {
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

fn setup() -> T<'static> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let fw_id = env.register(FirewallContract, (admin.clone(), MIN_FLAG, 0u64));
    let vault_id = env.register(VaultContract, (fw_id.clone(), sac.address(), config()));
    let fw = FirewallContractClient::new(&env, &fw_id);
    fw.set_vault(&vault_id, &true);
    T {
        vault: VaultContractClient::new(&env, &vault_id),
        fw,
        token: token::Client::new(&env, &sac.address()),
        mint: StellarAssetClient::new(&env, &sac.address()),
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

    /// An owner with `amount` in the vault and the given guardian.
    fn owner(&self, amount: i128, guardian: Option<&Address>) -> Address {
        let o = self.addr();
        self.vault.open(&o);
        self.mint.mint(&o, &amount);
        self.vault.deposit(&o, &o, &amount);
        if let Some(g) = guardian {
            self.vault.propose(&o, &Change::Guardian(Some(g.clone())));
            self.vault.accept_guardian(g, &o);
        }
        o
    }

    /// An owner whose guardian's blocks count on the network: a week old,
    /// with two completed small payments.
    fn family(&self, guardian: &Address) -> Address {
        let o = self.owner(2_000, Some(guardian));
        let shop = self.addr();
        assert!(self.vault.pay(&o, &shop, &20).sent);
        assert!(self.vault.pay(&o, &shop, &20).sent);
        self.skip(7 * DAY);
        o
    }

    /// Three established families (distinct guardians) each pay `shop` 60,
    /// over the firewall minimum: the shop is now known to the network.
    /// While the shop is new, each payment waits the short pause first.
    fn known(&self, shop: &Address) -> std::vec::Vec<Address> {
        let fams: std::vec::Vec<Address> = (0..3).map(|_| self.family(&self.addr())).collect();
        for fam in fams.iter() {
            self.pay_through(fam, shop, 60);
        }
        fams
    }

    /// Pay and, if it is paused, let the pause run out.
    fn pay_through(&self, o: &Address, to: &Address, amount: i128) {
        let r = self.vault.pay(o, to, &amount);
        if !r.sent {
            self.skip(self.vault.hold(&r.hold_id).release_at - self.env.ledger().timestamp());
            self.vault.release(&r.hold_id);
        }
    }

    fn balance(&self, o: &Address) -> i128 {
        self.vault.account(o).balance
    }

    fn assert_solvent(&self, owners: &[Address]) {
        let mut total = 0;
        for o in owners {
            let a = self.vault.account(o);
            assert!(a.balance >= 0 && a.held >= 0);
            total += a.balance + a.held;
        }
        assert_eq!(self.token.balance(&self.vault.address), total);
    }
}

// --------------------------------------------------------------- the story

#[test]
fn scam_call_story_guardian_blocks_and_network_is_warned() {
    let t = setup();
    let tolu = t.addr();
    let mum = t.family(&tolu);
    let scammer = t.addr();

    // 900 of ~1,960 to a recipient nobody has paid: danger, 24h hold.
    let r = t.vault.pay(&mum, &scammer, &900);
    assert!(!r.sent);
    assert_eq!(r.verdict.level, Level::Danger);
    assert!(r.verdict.new_to_network && r.verdict.unusual);
    let h = t.vault.hold(&r.hold_id);
    assert_eq!(h.release_at - h.created_at, DAY);
    assert_eq!(t.token.balance(&scammer), 0);

    // Tolu blocks: money is back, and the scammer now carries a flag.
    assert_eq!(t.vault.block(&tolu, &r.hold_id), 1);
    assert_eq!(t.balance(&mum), 1_960);
    assert_eq!(t.fw.flags(&scammer), 1);
    assert_eq!(t.token.balance(&scammer), 0);
    assert!(t.vault.holds_of(&mum).is_empty());
    t.assert_solvent(&[mum]);
}

#[test]
fn three_families_make_a_recipient_dangerous_for_everyone() {
    let t = setup();
    let scammer = t.addr();
    for _ in 0..3 {
        let g = t.addr();
        let o = t.family(&g);
        let id = t.vault.pay(&o, &scammer, &900).hold_id;
        t.vault.block(&g, &id);
    }
    assert_eq!(t.fw.flags(&scammer), 3);
    // A fourth family sending a small, ordinary amount is still paused long.
    let o = t.owner(2_000, None);
    let r = t.vault.pay(&o, &scammer, &20);
    assert!(!r.sent);
    assert_eq!(r.verdict.level, Level::Danger);
    assert_eq!(r.verdict.flags, 3);
}

#[test]
fn ordinary_payment_goes_straight_through() {
    let t = setup();
    let o = t.owner(2_000, None);
    let shop = t.addr();
    let r = t.vault.pay(&o, &shop, &30);
    assert!(r.sent);
    assert_eq!(r.verdict.level, Level::Clear);
    assert_eq!(t.token.balance(&shop), 30);
    assert_eq!(t.balance(&o), 1_970);
    t.assert_solvent(&[o]);
}

#[test]
fn caution_waits_an_hour_and_owner_can_undo() {
    let t = setup();
    let o = t.owner(2_000, None);
    let shop = t.addr();
    t.vault.pay(&o, &shop, &100);
    // Three established families have paid the shop: known to the network.
    let fams = t.known(&shop);
    // 1,000 is over 3x this owner's typical payment (100): unusual, so caution.
    let r = t.vault.pay(&o, &shop, &1_000);
    assert_eq!(r.verdict.level, Level::Caution);
    assert!(r.verdict.unusual && !r.verdict.new_to_network);
    let h = t.vault.hold(&r.hold_id);
    assert_eq!(h.release_at - h.created_at, HOUR);
    t.vault.cancel(&o, &r.hold_id);
    assert_eq!(t.balance(&o), 1_900);
    assert_eq!(t.vault.try_hold(&r.hold_id), Err(Ok(Error::NoHold)));
    let mut all = fams.clone();
    all.push(o);
    t.assert_solvent(&all);
}

#[test]
fn nobody_acting_means_it_goes_through_after_the_timer() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    let to = t.addr();
    let id = t.vault.pay(&o, &to, &1_500).hold_id;
    assert_eq!(t.vault.try_release(&id), Err(Ok(Error::NotYet)));
    t.skip(DAY - 1);
    assert_eq!(t.vault.try_release(&id), Err(Ok(Error::NotYet)));
    t.skip(1);
    t.vault.release(&id); // anyone may call
    assert_eq!(t.token.balance(&to), 1_500);
    assert_eq!(t.vault.account(&o).held, 0);
    // Already done: can't be released, cancelled or blocked twice.
    assert_eq!(t.vault.try_release(&id), Err(Ok(Error::NoHold)));
    assert_eq!(t.vault.try_block(&g, &id), Err(Ok(Error::NoHold)));
    t.assert_solvent(&[o]);
}

#[test]
fn guardian_can_approve_early() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    t.skip(DAY);
    let landlord = t.addr();
    let id = t.vault.pay(&o, &landlord, &1_500).hold_id;
    t.vault.approve(&g, &id);
    assert_eq!(t.token.balance(&landlord), 1_500);
}

#[test]
fn a_scammer_made_guardian_cannot_rush_their_own_payment() {
    // Phishing: "make me your guardian, then pay this account". The new
    // guardian can block, but can't wave anything through until they have
    // held the role for the settings delay; by then the pause has done its job.
    let t = setup();
    let o = t.owner(2_000, None);
    let scammer = t.addr();
    let mule = t.addr();
    t.vault
        .propose(&o, &Change::Guardian(Some(scammer.clone())));
    t.vault.accept_guardian(&scammer, &o);
    let id = t.vault.pay(&o, &mule, &1_500).hold_id;
    assert_eq!(
        t.vault.try_approve(&scammer, &id),
        Err(Ok(Error::GuardianTooNew))
    );
    // Nor can they rush a settings change, such as trusting the mule.
    t.vault.propose(&o, &Change::Trust(mule.clone()));
    assert_eq!(
        t.vault
            .try_approve_change(&scammer, &o, &Change::Trust(mule.clone())),
        Err(Ok(Error::GuardianTooNew))
    );
    // The owner still has the whole pause to undo it.
    t.vault.cancel(&o, &id);
    assert_eq!(t.token.balance(&mule), 0);
    assert_eq!(t.balance(&o), 2_000);
    // A new guardian can still block straight away.
    let id = t.vault.pay(&o, &mule, &1_500).hold_id;
    t.vault.block(&scammer, &id);
    assert_eq!(t.balance(&o), 2_000);
}

#[test]
fn a_replacement_guardian_also_has_to_settle_in() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    let g2 = t.addr();
    t.vault.propose(&o, &Change::Guardian(Some(g2.clone())));
    t.skip(DAY);
    t.vault.accept_guardian(&g2, &o);
    let id = t.vault.pay(&o, &t.addr(), &1_500).hold_id;
    assert_eq!(
        t.vault.try_approve(&g2, &id),
        Err(Ok(Error::GuardianTooNew))
    );
    t.skip(DAY);
    t.vault.approve(&g2, &id);
}

// ------------------------------------------------------------ anti-gaming

#[test]
fn new_families_cannot_create_flags() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g)); // no history, opened just now
    let rival_shop = t.addr();
    let id = t.vault.pay(&o, &rival_shop, &1_500).hold_id;
    assert_eq!(t.vault.block(&g, &id), 0);
    assert_eq!(t.fw.flags(&rival_shop), 0);
    assert_eq!(t.balance(&o), 2_000);
}

#[test]
fn established_but_too_young_cannot_create_flags() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    let shop = t.addr();
    t.vault.pay(&o, &shop, &20);
    t.vault.pay(&o, &shop, &20);
    t.skip(7 * DAY - 1);
    let target = t.addr();
    let id = t.vault.pay(&o, &target, &1_500).hold_id;
    assert_eq!(t.vault.block(&g, &id), 0);
}

#[test]
fn dust_blocks_do_not_flag_but_still_refund() {
    let t = setup();
    let g = t.addr();
    let o = t.family(&g);
    let target = t.addr();
    // Make a dust payment risky by trusting nothing and pausing via a flag.
    let g2 = t.addr();
    let o2 = t.family(&g2);
    let id = t.vault.pay(&o2, &target, &900).hold_id;
    t.vault.block(&g2, &id);
    let id = t.vault.pay(&o, &target, &(MIN_FLAG - 1)).hold_id;
    assert_ne!(id, 0);
    assert_eq!(t.vault.block(&g, &id), 0);
    assert_eq!(t.fw.flags(&target), 1);
    assert_eq!(t.balance(&o), 1_960);
}

#[test]
fn families_without_money_at_stake_cannot_flag() {
    let t = setup();
    let g = t.addr();
    // Two payments and a week old, but only 190 in the vault, under the 200 stake.
    let o = t.owner(230, Some(&g));
    t.vault.pay(&o, &t.addr(), &20);
    t.vault.pay(&o, &t.addr(), &20);
    t.skip(7 * DAY);
    let target = t.addr();
    let id = t.vault.pay(&o, &target, &100).hold_id;
    assert_eq!(t.vault.block(&g, &id), 0);
    assert_eq!(t.fw.flags(&target), 0);
    assert_eq!(t.balance(&o), 190);
}

#[test]
fn one_guardian_for_many_families_counts_once() {
    let t = setup();
    let g = t.addr();
    let target = t.addr();
    for _ in 0..4 {
        let o = t.family(&g);
        let id = t.vault.pay(&o, &target, &900).hold_id;
        t.vault.block(&g, &id);
    }
    assert_eq!(t.fw.flags(&target), 1);
}

#[test]
fn one_family_blocking_again_still_counts_once() {
    let t = setup();
    let g = t.addr();
    let o = t.family(&g);
    let target = t.addr();
    for _ in 0..3 {
        let id = t.vault.pay(&o, &target, &900).hold_id;
        t.vault.block(&g, &id);
    }
    assert_eq!(t.fw.flags(&target), 1);
}

#[test]
fn blocking_a_withdrawal_never_flags_the_owner() {
    let t = setup();
    let g = t.addr();
    let o = t.family(&g);
    let r = t.vault.withdraw(&o, &1_500);
    assert!(!r.sent);
    t.vault.block(&g, &r.hold_id);
    assert_eq!(t.fw.flags(&o), 0);
    assert_eq!(t.balance(&o), 1_960);
}

#[test]
fn trusting_a_payee_always_waits_even_without_a_guardian() {
    // Phishing: "add me as a trusted payee, then pay me" must not skip the pause.
    let t = setup();
    let o = t.owner(2_000, None);
    let scammer = t.addr();
    t.vault.propose(&o, &Change::Trust(scammer.clone()));
    assert!(!t.vault.account(&o).trusted.contains(&scammer));
    assert_eq!(t.vault.try_apply_change(&o), Err(Ok(Error::NotYet)));
    let r = t.vault.pay(&o, &scammer, &1_500);
    assert!(!r.sent, "a fresh, untrusted recipient is paused");
    t.vault.cancel(&o, &r.hold_id);
    t.vault.cancel_change(&o);
    assert!(t.vault.pending_change(&o).is_none());
}

#[test]
fn trusted_payee_is_instant_unless_the_network_flags_them() {
    let t = setup();
    let o = t.owner(2_000, None);
    let son = t.addr();
    t.vault.propose(&o, &Change::Trust(son.clone()));
    t.skip(DAY);
    t.vault.apply_change(&o);
    assert!(t.vault.pay(&o, &son, &900).sent);
    // Most of what's left at once is still a danger verdict: even a trusted
    // payee then waits the short pause.
    let r = t.vault.pay(&o, &son, &1_000);
    assert!(!r.sent);
    assert_eq!(r.verdict.level, Level::Danger);
    let h = t.vault.hold(&r.hold_id);
    assert_eq!(h.release_at - h.created_at, HOUR);

    let o = t.owner(2_000, None);
    let fake_son = t.addr();
    t.vault.propose(&o, &Change::Trust(fake_son.clone()));
    t.skip(DAY);
    t.vault.apply_change(&o);
    let g = t.addr();
    let fam = t.family(&g);
    let id = t.vault.pay(&fam, &fake_son, &900).hold_id;
    t.vault.block(&g, &id);
    let r = t.vault.pay(&o, &fake_son, &10);
    assert!(!r.sent, "a flagged payee is paused even when trusted");
}

/// What happened to the demo pharmacy on Dec 21: one family sent the known
/// pharmacy an unusual amount and its guardian blocked it. That one block
/// must not pause everyone else's ordinary payments; a second, independent
/// family's block does.
#[test]
fn one_familys_block_cannot_pause_a_known_pharmacy() {
    let t = setup();
    let pharmacy = t.addr();
    let mut everyone = t.known(&pharmacy);

    let g1 = t.addr();
    let f1 = t.family(&g1);
    let r = t.vault.pay(&f1, &pharmacy, &900);
    assert!(!r.sent, "an unusual amount still waits");
    assert_eq!(t.vault.block(&g1, &r.hold_id), 1);

    let visitor = t.family(&t.addr());
    let r = t.vault.pay(&visitor, &pharmacy, &30);
    assert!(
        r.sent,
        "one block doesn't pause a business families already pay"
    );
    assert_eq!((r.verdict.level, r.verdict.flags), (Level::Clear, 1));

    let g2 = t.addr();
    let f2 = t.family(&g2);
    let id = t.vault.pay(&f2, &pharmacy, &900).hold_id;
    assert_eq!(t.vault.block(&g2, &id), 2);
    let r = t.vault.pay(&visitor, &pharmacy, &30);
    assert!(!r.sent, "two independent families do pause it");
    assert_eq!(r.verdict.level, Level::Caution);
    everyone.extend([f1, f2, visitor]);
    t.assert_solvent(&everyone);
}

#[test]
fn verified_business_is_only_ever_paused_briefly() {
    let t = setup();
    let shop = t.addr();
    let attester = t.addr();
    for _ in 0..3 {
        let g = t.addr();
        let o = t.family(&g);
        let id = t.vault.pay(&o, &shop, &900).hold_id;
        t.vault.block(&g, &id);
    }
    t.fw.set_attester(&attester, &true);
    t.fw.set_verified(&attester, &shop, &true);
    let o = t.owner(2_000, None);
    let r = t.vault.pay(&o, &shop, &20);
    assert_eq!(r.verdict.level, Level::Caution);
    let h = t.vault.hold(&r.hold_id);
    assert_eq!(h.release_at - h.created_at, HOUR);
}

// ------------------------------------------------------- guardian limits

#[test]
fn guardian_cannot_approve_payment_to_themselves() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    let id = t.vault.pay(&o, &g, &1_500).hold_id;
    assert_eq!(
        t.vault.try_approve(&g, &id),
        Err(Ok(Error::GuardianIsRecipient))
    );
}

#[test]
fn strangers_cannot_block_or_approve() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    let id = t.vault.pay(&o, &t.addr(), &1_500).hold_id;
    let stranger = t.addr();
    assert_eq!(
        t.vault.try_block(&stranger, &id),
        Err(Ok(Error::NotGuardian))
    );
    assert_eq!(
        t.vault.try_approve(&stranger, &id),
        Err(Ok(Error::NotGuardian))
    );
    assert_eq!(t.vault.try_cancel(&stranger, &id), Err(Ok(Error::NoHold)));
}

#[test]
fn only_the_owner_can_move_their_money() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    let thief = t.addr();
    // Only the guardian signs: paying or withdrawing from the owner fails.
    t.env.set_auths(&[]);
    let pay_args = (o.clone(), thief.clone(), 100i128).into_val(&t.env);
    let res = t
        .vault
        .mock_auths(&[MockAuth {
            address: &g,
            invoke: &MockAuthInvoke {
                contract: &t.vault.address,
                fn_name: "pay",
                args: pay_args,
                sub_invokes: &[],
            },
        }])
        .try_pay(&o, &thief, &100);
    assert!(res.is_err());
    let wd_args = (o.clone(), 100i128).into_val(&t.env);
    let res = t
        .vault
        .mock_auths(&[MockAuth {
            address: &g,
            invoke: &MockAuthInvoke {
                contract: &t.vault.address,
                fn_name: "withdraw",
                args: wd_args,
                sub_invokes: &[],
            },
        }])
        .try_withdraw(&o, &100);
    assert!(res.is_err());
    assert_eq!(t.balance(&o), 2_000);
}

#[test]
fn pay_requires_the_owner_signature() {
    let t = setup();
    let o = t.owner(2_000, None);
    let to = t.addr();
    t.vault.pay(&o, &to, &10);
    let auths = t.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, o);
}

// ------------------------------------------------------------ withdrawals

#[test]
fn small_withdrawal_is_instant_large_one_is_held_with_a_guardian() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    assert!(t.vault.withdraw(&o, &500).sent);
    assert_eq!(t.token.balance(&o), 500);
    let r = t.vault.withdraw(&o, &1_000);
    assert!(!r.sent);
    assert_eq!(t.vault.hold(&r.hold_id).kind, HoldKind::Withdrawal);
    t.skip(DAY);
    t.vault.release(&r.hold_id);
    assert_eq!(t.token.balance(&o), 1_500);
    t.assert_solvent(&[o]);
}

#[test]
fn without_a_guardian_withdrawal_is_instant() {
    let t = setup();
    let o = t.owner(2_000, None);
    assert!(t.vault.withdraw(&o, &2_000).sent);
    assert_eq!(t.token.balance(&o), 2_000);
}

// --------------------------------------------------------------- settings

#[test]
fn removing_the_guardian_waits_and_alerts() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    t.vault.propose(&o, &Change::Guardian(None));
    assert_eq!(t.vault.account(&o).guardian, Some(g.clone()));
    assert_eq!(t.vault.try_apply_change(&o), Err(Ok(Error::NotYet)));
    t.skip(DAY);
    t.vault.apply_change(&o);
    assert_eq!(t.vault.account(&o).guardian, None);
    assert!(t.vault.guarding(&g).is_empty());
}

#[test]
fn owner_can_cancel_a_change_and_guardian_can_approve_early() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    t.skip(DAY);
    let p = t.addr();
    t.vault.propose(&o, &Change::Trust(p.clone()));
    t.vault.cancel_change(&o);
    assert!(t.vault.pending_change(&o).is_none());
    t.vault.propose(&o, &Change::Trust(p.clone()));
    assert!(!t.vault.account(&o).trusted.contains(&p));
    t.vault.approve_change(&g, &o, &Change::Trust(p.clone()));
    assert!(t.vault.account(&o).trusted.contains(&p));
}

#[test]
fn a_new_guardian_must_accept() {
    let t = setup();
    let o = t.owner(2_000, None);
    let g = t.addr();
    t.vault.propose(&o, &Change::Guardian(Some(g.clone())));
    assert_eq!(t.vault.account(&o).guardian, None);
    let impostor = t.addr();
    assert_eq!(
        t.vault.try_accept_guardian(&impostor, &o),
        Err(Ok(Error::NotGuardian))
    );
    t.vault.accept_guardian(&g, &o);
    assert_eq!(t.vault.account(&o).guardian, Some(g.clone()));
    assert_eq!(t.vault.guarding(&g).len(), 1);
    // Replacing them later waits out the delay.
    let g2 = t.addr();
    t.vault.propose(&o, &Change::Guardian(Some(g2.clone())));
    assert_eq!(t.vault.try_accept_guardian(&g2, &o), Err(Ok(Error::NotYet)));
    t.skip(DAY);
    t.vault.accept_guardian(&g2, &o);
    assert!(t.vault.guarding(&g).is_empty());
    assert_eq!(t.vault.guarding(&g2).len(), 1);
}

#[test]
fn untrusting_is_instant() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    t.skip(DAY);
    let p = t.addr();
    t.vault.propose(&o, &Change::Trust(p.clone()));
    t.vault.approve_change(&g, &o, &Change::Trust(p.clone()));
    t.vault.untrust(&o, &p);
    assert!(t.vault.account(&o).trusted.is_empty());
}

// ------------------------------------------------------------- input rules

#[test]
fn bad_inputs_are_refused() {
    let t = setup();
    let o = t.owner(1_000, None);
    let to = t.addr();
    assert_eq!(t.vault.try_pay(&o, &to, &0), Err(Ok(Error::BadAmount)));
    assert_eq!(t.vault.try_pay(&o, &to, &-5), Err(Ok(Error::BadAmount)));
    assert_eq!(
        t.vault.try_pay(&o, &to, &1_001),
        Err(Ok(Error::InsufficientFunds))
    );
    assert_eq!(t.vault.try_pay(&o, &o, &10), Err(Ok(Error::BadRecipient)));
    assert_eq!(t.vault.try_open(&o), Err(Ok(Error::AccountExists)));
    assert_eq!(t.vault.try_pay(&to, &o, &10), Err(Ok(Error::NoAccount)));
    assert_eq!(
        t.vault.try_withdraw(&o, &1_001),
        Err(Ok(Error::InsufficientFunds))
    );
    assert_eq!(
        t.vault.try_propose(&o, &Change::Guardian(Some(o.clone()))),
        Err(Ok(Error::BadGuardian))
    );
}

#[test]
fn open_holds_are_bounded() {
    let t = setup();
    let o = t.owner(100_000, None);
    let to = t.addr();
    // Flag the recipient so even 1-unit payments are held.
    let g = t.addr();
    let fam = t.family(&g);
    let id = t.vault.pay(&fam, &to, &900).hold_id;
    t.vault.block(&g, &id);
    for _ in 0..MAX_HOLDS {
        assert!(!t.vault.pay(&o, &to, &1).sent);
    }
    assert_eq!(t.vault.try_pay(&o, &to, &1), Err(Ok(Error::TooManyHolds)));
}

// -------------------------------------------------------------- invariant

#[test]
fn money_is_always_accounted_for() {
    let t = setup();
    let gs: std::vec::Vec<Address> = (0..3).map(|_| t.addr()).collect();
    let owners: std::vec::Vec<Address> = gs.iter().map(|g| t.family(g)).collect();
    let payees: std::vec::Vec<Address> = (0..4).map(|_| t.addr()).collect();
    let mut seed: u64 = 42;
    let mut next = |n: u64| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) % n
    };
    let (mut held, mut blocked, mut cancelled, mut released, mut sent) = (0, 0, 0, 0, 0);
    for _ in 0..300 {
        let i = next(3) as usize;
        let o = &owners[i];
        let g = &gs[i];
        let bal = t.balance(o);
        match next(7) {
            0 | 1 if bal > 0 => {
                // Half everyday amounts, half anything up to the balance.
                let cap = if next(2) == 0 { bal.min(40) } else { bal };
                let amt = 1 + next(cap as u64) as i128;
                let to = &payees[next(4) as usize];
                match t.vault.try_pay(o, to, &amt) {
                    Ok(Ok(r)) if r.sent => sent += 1,
                    Ok(Ok(_)) => held += 1,
                    _ => {}
                }
            }
            2 if bal > 0 => {
                let _ = t.vault.try_withdraw(o, &(1 + next(bal as u64) as i128));
            }
            3 => {
                if let Some(h) = t.vault.holds_of(o).first() {
                    if t.vault.try_block(g, &h.id).is_ok() {
                        blocked += 1;
                    }
                }
            }
            4 => {
                if let Some(h) = t.vault.holds_of(o).first() {
                    if t.vault.try_cancel(o, &h.id).is_ok() {
                        cancelled += 1;
                    }
                }
            }
            5 => {
                t.skip(next(2 * DAY));
                for h in t.vault.holds_of(o).iter() {
                    if t.vault.try_release(&h.id).is_ok() {
                        released += 1;
                    }
                }
            }
            _ => {
                let amt = 1 + next(500) as i128;
                t.mint.mint(o, &amt);
                t.vault.deposit(o, o, &amt);
            }
        }
        t.assert_solvent(&owners);
    }
    // The run really exercised every path, not just the easy one.
    std::println!(
        "sent {sent} held {held} blocked {blocked} cancelled {cancelled} released {released}"
    );
    assert!(sent > 5 && held > 20 && blocked > 5 && cancelled > 5 && released > 5);
}

// ------------------------------------------- fixes from the independent review

/// Review R1: a ring of three sock families can no longer smear an unlimited
/// number of honest shops. Each family warns the network at most
/// `max_reports` times per window, and its stake stays locked meanwhile.
#[test]
fn a_sybil_ring_can_smear_only_a_few_shops_and_its_stake_is_locked() {
    let t = setup();
    let ring: std::vec::Vec<(Address, Address)> = (0..3)
        .map(|_| {
            let g = t.addr();
            (t.family(&g), g)
        })
        .collect();
    let mut smeared = 0;
    for _ in 0..10 {
        let shop = t.addr();
        for (o, g) in ring.iter() {
            let r = t.vault.pay(o, &shop, &100);
            assert!(!r.sent);
            t.vault.block(g, &r.hold_id);
        }
        if t.fw.flags(&shop) >= 3 {
            smeared += 1;
        }
    }
    assert_eq!(smeared, 3, "max_reports per family per window");
    // The stake can't leave the vault while it backs those warnings...
    let (o, _) = &ring[0];
    let all = t.balance(o);
    assert_eq!(
        t.vault.try_withdraw(o, &(all - 199)),
        Err(Ok(Error::StakeLocked))
    );
    assert_eq!(
        t.vault.try_pay(o, &t.addr(), &(all - 199)),
        Err(Ok(Error::StakeLocked))
    );
    // ...but money above it can.
    assert!(t.vault.try_withdraw(o, &(all - 200)).is_ok());
    // After the window, the family can report again and the stake is free.
    t.skip(30 * DAY);
    let shop = t.addr();
    let (o, g) = &ring[1];
    let r = t.vault.pay(o, &shop, &100);
    assert_eq!(t.vault.block(g, &r.hold_id), 1);
    assert!(t
        .vault
        .try_withdraw(&ring[2].0, &t.balance(&ring[2].0))
        .is_ok());
}

/// Review R1: an honest family over its report limit still gets its money
/// back; only the network warning is skipped.
#[test]
fn blocking_still_refunds_after_the_report_limit() {
    let t = setup();
    let g = t.addr();
    let o = t.family(&g);
    for i in 0..4 {
        let before = t.balance(&o);
        let r = t.vault.pay(&o, &t.addr(), &300);
        assert!(!r.sent);
        let flags = t.vault.block(&g, &r.hold_id);
        assert_eq!(flags, if i < 3 { 1 } else { 0 });
        assert_eq!(t.balance(&o), before);
    }
    t.assert_solvent(&[o]);
}

/// Review R2: a dust payment from one sock family doesn't launder a fresh
/// scam account: the victim's payment is still danger, 24h.
#[test]
fn a_dust_payment_does_not_make_a_scammer_look_known() {
    let t = setup();
    let sock = t.family(&t.addr());
    let scammer = t.addr();
    assert!(t.vault.pay(&sock, &scammer, &1).sent);
    assert_eq!(t.fw.recipient(&scammer).vouches.len(), 0);
    // Even a real amount from one family isn't enough on its own.
    t.pay_through(&t.family(&t.addr()), &scammer, 60);
    assert_eq!(t.fw.recipient(&scammer).vouches.len(), 1);
    let tolu = t.addr();
    let mum = t.family(&tolu);
    let r = t.vault.pay(&mum, &scammer, &900);
    assert_eq!(r.verdict.level, Level::Danger);
    assert!(r.verdict.new_to_network);
    let h = t.vault.hold(&r.hold_id);
    assert_eq!(h.release_at - h.created_at, DAY);
}

/// Review R2: one family vouches for at most `max_vouches` new recipients
/// per window.
#[test]
fn a_family_vouches_for_a_limited_number_of_new_recipients() {
    let t = setup();
    let o = t.family(&t.addr());
    let shops: std::vec::Vec<Address> = (0..12).map(|_| t.addr()).collect();
    for s in shops.iter() {
        t.pay_through(&o, s, 60);
    }
    let vouched = shops
        .iter()
        .filter(|s| t.fw.recipient(s).vouches.len() == 1)
        .count();
    assert_eq!(vouched, 10);
    assert_eq!(t.vault.account(&o).vouches.len(), 10);
}

/// Review R3: withdrawing in halves no longer skips the guardian's pause.
#[test]
fn splitting_a_large_withdrawal_into_halves_is_still_held() {
    let t = setup();
    let g = t.addr();
    let mum = t.owner(10_000, Some(&g));
    let r1 = t.vault.withdraw(&mum, &5_000); // exactly half: not over it
    assert!(r1.sent);
    let r2 = t.vault.withdraw(&mum, &2_500);
    assert!(!r2.sent, "over half of what there was, in total");
    assert_eq!(r2.verdict.level, Level::Danger);
    let h = t.vault.hold(&r2.hold_id);
    assert_eq!(h.release_at - h.created_at, DAY);
    // A day later, what left has faded.
    t.vault.cancel(&mum, &r2.hold_id);
    t.skip(DAY);
    assert!(t.vault.withdraw(&mum, &1_000).sent);
}

/// Review R3: the same for payments to a fresh address.
#[test]
fn splitting_a_large_payment_into_halves_is_still_paused() {
    let t = setup();
    let mum = t.owner(10_000, Some(&t.addr()));
    let thief = t.addr();
    // Even exactly half to a new account waits the short pause now; the
    // owner lets it go, and the next half is judged on the day's total.
    let first = t.vault.pay(&mum, &thief, &5_000);
    assert!(!first.sent);
    assert_eq!(first.verdict.level, Level::Caution);
    t.skip(HOUR);
    t.vault.release(&first.hold_id);
    let r = t.vault.pay(&mum, &thief, &2_500);
    assert!(!r.sent);
    assert!(r.verdict.unusual);
    assert_eq!(r.verdict.level, Level::Danger);
}

/// Review R3: a cancelled or blocked payment doesn't count as money out.
#[test]
fn refunded_payments_do_not_count_toward_the_daily_outflow() {
    let t = setup();
    let g = t.addr();
    let mum = t.owner(10_000, Some(&g));
    for _ in 0..3 {
        let r = t.vault.withdraw(&mum, &6_000);
        assert!(!r.sent);
        t.vault.cancel(&mum, &r.hold_id);
    }
    assert_eq!(t.vault.account(&mum).out.total, 0);
    assert!(t.vault.withdraw(&mum, &4_000).sent);
}

// ------------------------------------------------ security audit (Dec 21)

/// Audit 1: "send half now to this new account" used to go out at once,
/// unseen by the guardian. Now any real amount to a new account waits.
#[test]
fn half_the_balance_to_a_new_account_waits_and_the_guardian_sees_it() {
    let t = setup();
    let g = t.addr();
    let mum = t.owner(10_000, Some(&g));
    let scammer = t.addr();
    let r = t.vault.pay(&mum, &scammer, &5_000);
    assert!(!r.sent);
    assert!(r.verdict.new_to_network);
    assert_eq!(r.verdict.level, Level::Caution);
    // Mum (or a call from her guardian) can still undo it.
    t.vault.cancel(&mum, &r.hold_id);
    assert_eq!(t.balance(&mum), 10_000);
    // Dust below the firewall minimum isn't held.
    assert!(t.vault.pay(&mum, &scammer, &(MIN_FLAG - 1)).sent);
}

/// Audit 3: the guardian can object to their own removal once, which buys
/// one more delay to talk to the owner. Never a veto.
#[test]
fn the_guardian_can_object_once_but_never_veto() {
    let t = setup();
    let g = t.addr();
    let o = t.owner(2_000, Some(&g));
    t.vault.propose(&o, &Change::Guardian(None));
    t.vault.object_change(&g, &o);
    assert_eq!(t.vault.try_object_change(&g, &o), Err(Ok(Error::NoChange)));
    t.skip(DAY);
    assert_eq!(t.vault.try_apply_change(&o), Err(Ok(Error::NotYet)));
    t.skip(DAY);
    t.vault.apply_change(&o);
    assert_eq!(t.vault.account(&o).guardian, None);
    // Only the guardian can object.
    let g2 = t.addr();
    let o2 = t.owner(2_000, Some(&g2));
    t.vault.propose(&o2, &Change::Guardian(None));
    assert_eq!(
        t.vault.try_object_change(&t.addr(), &o2),
        Err(Ok(Error::NotGuardian))
    );
}

/// A brand-new guardian can block straight away: blocking only ever returns
/// money, and a family's first real block must be able to warn the network.
#[test]
fn a_brand_new_guardian_can_block_at_once() {
    let t = setup();
    let o = t.family(&t.addr());
    let shop = t.addr();
    let g2 = t.addr();
    t.vault.propose(&o, &Change::Guardian(Some(g2.clone())));
    t.skip(DAY);
    t.vault.accept_guardian(&g2, &o);
    let id = t.vault.pay(&o, &shop, &900).hold_id;
    assert_eq!(t.vault.block(&g2, &id), 1);
    assert_eq!(t.balance(&o), t.vault.account(&o).balance);
}

/// Audit 6: families without a guardian count as one voucher in total, so
/// three guardianless sock families can't make a scam account "known".
#[test]
fn guardianless_families_vouch_only_once_together() {
    let t = setup();
    let scam = t.addr();
    for _ in 0..3 {
        let o = t.owner(2_000, None);
        let s = t.addr();
        t.vault.pay(&o, &s, &20);
        t.vault.pay(&o, &s, &20);
        t.skip(7 * DAY);
        t.pay_through(&o, &scam, 60);
    }
    assert_eq!(t.fw.recipient(&scam).vouches.len(), 1);
    assert!(t.fw.check(&scam, &1, &0, &0).new_to_network);
}
