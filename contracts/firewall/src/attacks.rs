//! Attacks found in the December 22 audit, each as a test that passes only
//! while the attack fails. Real-world settings: $50 minimum ($1 = 1 unit),
//! and nothing newly trusted counts for 7 days.
#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{
    storage::Instance as _, storage::Persistent as _, Address as _, BytesN as _, EnvTestConfig,
    Events as _, Ledger, MockAuth, MockAuthInvoke,
};
use soroban_sdk::{Event, IntoVal, Val};
use std::vec::Vec as V;

const DAY: u64 = 24 * 3600;
const DELAY: u64 = 7 * DAY;

struct T {
    env: Env,
    fw: FirewallContractClient<'static>,
    vault: Address,
}

fn setup() -> T {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let admin = Address::generate(&env);
    let id = env.register(FirewallContract, (admin, 50i128, DELAY));
    let fw = FirewallContractClient::new(&env, &id);
    let vault = Address::generate(&env);
    let t = T { env, fw, vault };
    t.fw.set_vault(&t.vault, &true);
    t.skip(DELAY);
    t
}

impl T {
    fn skip(&self, secs: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += secs);
    }
    fn addr(&self) -> Address {
        Address::generate(&self.env)
    }
    fn person(&self) -> BytesN<32> {
        BytesN::random(&self.env)
    }
    /// Another wallet, registered and active.
    fn wallet(&self) -> Address {
        let v = self.addr();
        self.fw.set_vault(&v, &true);
        self.skip(DELAY);
        v
    }
    fn block(&self, to: &Address) -> u32 {
        self.fw
            .record_block(&self.vault, to, &self.person(), &self.person(), &900)
    }
    fn vouch(&self, to: &Address) -> bool {
        self.fw
            .record_success(&self.vault, to, &self.person(), &self.person(), &60)
    }
    /// A business three families paid, a week ago.
    fn known(&self) -> Address {
        let shop = self.addr();
        (0..KNOWN_VOUCHES).for_each(|_| assert!(self.vouch(&shop)));
        self.skip(DELAY);
        assert!(!self.is_new(&shop));
        shop
    }
    fn is_new(&self, to: &Address) -> bool {
        self.fw.check(to, &1, &0, &0).new_to_network
    }
    /// What a wallet that knows nothing about the payer is told.
    fn level(&self, to: &Address) -> Level {
        self.fw.check(to, &60, &0, &0).level
    }
}

// ------------------------------------------------- trust has to age (V3-V5)

#[test]
fn a_vouch_counts_only_after_the_public_delay() {
    let t = setup();
    let shop = t.addr();
    for _ in 0..KNOWN_VOUCHES {
        assert!(t.vouch(&shop));
    }
    assert!(t.is_new(&shop));
    t.skip(DELAY - 1);
    assert!(t.is_new(&shop));
    t.skip(1);
    assert!(!t.is_new(&shop));
}

/// The scammer's friends, or victims, pay after the first family blocked.
#[test]
fn a_warning_cannot_be_bought_off_afterwards() {
    let t = setup();
    let scam = t.addr();
    t.block(&scam);
    for _ in 0..KNOWN_VOUCHES {
        assert!(!t.vouch(&scam), "no standing while flagged");
    }
    t.skip(DELAY);
    assert_eq!(t.level(&scam), Level::Caution, "the warning stands");
    // 30 days later the flag has faded; the payments made meanwhile are worth nothing.
    t.skip(WINDOW_SECS);
    assert_eq!(t.fw.flags(&scam), 0);
    assert!(t.is_new(&scam));
}

/// ...or shortly before it: three victims on Monday, a block on Tuesday.
#[test]
fn standing_that_has_not_aged_is_cancelled_by_a_block() {
    let t = setup();
    let scam = t.addr();
    (0..5).for_each(|_| assert!(t.vouch(&scam)));
    t.skip(DELAY - 1);
    t.block(&scam);
    t.skip(DELAY);
    assert_eq!(t.level(&scam), Level::Caution);
    t.skip(WINDOW_SECS);
    assert!(t.is_new(&scam), "and it doesn't come back");
}

/// A known business loses nothing: its standing had aged before the block,
/// and later blocks by the same family don't chip away at it.
#[test]
fn one_family_cannot_take_away_a_known_shops_standing() {
    let t = setup();
    let shop = t.known();
    let (family, guardian) = (t.person(), t.person());
    for _ in 0..5 {
        t.fw.record_block(&t.vault, &shop, &family, &guardian, &900);
        assert_eq!(t.level(&shop), Level::Clear);
        t.skip(DAY);
    }
    // Families it lost to a mistaken block can vouch again once it faded.
    let fresh = t.addr();
    let fams: V<_> = (0..3).map(|_| (t.person(), t.person())).collect();
    let vouch =
        |(f, g): &(BytesN<32>, BytesN<32>)| t.fw.record_success(&t.vault, &fresh, f, g, &60);
    assert!(fams.iter().all(vouch));
    t.block(&fresh);
    t.skip(WINDOW_SECS);
    assert!(fams.iter().all(vouch));
    t.skip(DELAY);
    assert!(!t.is_new(&fresh));
}

// ------------------------------------------ one person counts once (V6, F3)

/// A couple guarding each other is one household, not two.
#[test]
fn people_who_guard_each_other_count_once() {
    let t = setup();
    let shop = t.known();
    let (mum, tolu, wale) = (t.person(), t.person(), t.person());
    let block = |f, g| t.fw.record_block(&t.vault, &shop, f, g, &900);
    assert_eq!(block(&mum, &tolu), 1);
    assert_eq!(block(&tolu, &mum), 1);
    // A ring of three: Tolu guards Mum, Wale guards Tolu, Mum guards Wale.
    assert_eq!(block(&tolu, &wale), 1);
    assert_eq!(block(&wale, &mum), 1);
    assert_eq!(t.level(&shop), Level::Clear, "still one household's word");
    // The same for good standing.
    let mate = t.addr();
    let vouch = |f, g| t.fw.record_success(&t.vault, &mate, f, g, &60);
    assert!(vouch(&mum, &tolu));
    assert!(!vouch(&tolu, &mum) && !vouch(&tolu, &wale) && !vouch(&wale, &mum));
}

/// Ada (guarded by Tolu) and Bola (guarded by Kemi) blocked. Then Ada, now
/// guarded by Kemi, blocks again: that can't weaken what is already known.
#[test]
fn one_more_honest_block_never_lowers_the_count() {
    let t = setup();
    let scam = t.addr();
    let (ada, tolu, bola, kemi) = (t.person(), t.person(), t.person(), t.person());
    t.fw.record_block(&t.vault, &scam, &ada, &tolu, &900);
    t.fw.record_block(&t.vault, &scam, &bola, &kemi, &900);
    assert_eq!(t.block(&scam), 3);
    assert_eq!(
        t.fw.record_block(&t.vault, &scam, &ada, &kemi, &900),
        3,
        "still danger"
    );
}

/// 500 random blocks among small groups of people, in two wallets.
#[test]
fn counts_never_fall_and_never_exceed_the_people() {
    let t = setup();
    let wallets = [t.vault.clone(), t.wallet()];
    let mut x = 0x2545_F491_4F6C_DD1Du64;
    let mut next = |n: u64| {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        (x % n) as usize
    };
    for _ in 0..20 {
        let people: V<BytesN<32>> = (0..8).map(|_| t.person()).collect();
        let scam = t.addr();
        let mut before = 0;
        for _ in 0..25 {
            let (f, g, w) = (next(8), next(8), next(2));
            let n =
                t.fw.record_block(&wallets[w], &scam, &people[f], &people[g], &900);
            assert!(n >= before, "one more block lowered the count");
            assert!(n <= 8);
            before = n;
        }
    }
}

// ------------------------------------------- a rogue wallet (F1, F2)

#[test]
fn a_rogue_wallet_cannot_erase_what_others_wrote() {
    let t = setup();
    let rogue = t.wallet();
    let scam = t.addr();
    (0..10).for_each(|_| {
        t.block(&scam);
    });
    let honest = t.fw.recipient(&scam).blocks;
    // Cross the public hashes, then flood it with made-up families.
    let first = honest.get(0).unwrap().family;
    for b in honest.iter() {
        t.fw.record_block(&rogue, &scam, &first, &b.guardian, &900);
        t.fw.record_block(&rogue, &scam, &b.family, &b.guardian, &900);
    }
    for _ in 0..MAX_BLOCKS {
        t.fw.record_block(&rogue, &scam, &t.person(), &t.person(), &900);
    }
    assert_eq!(t.level(&scam), Level::Danger);
    // Once the council removes it, exactly the honest flags are left.
    t.fw.set_vault(&rogue, &false);
    t.skip(DELAY);
    assert_eq!(t.fw.flags(&scam), 10);
    let left: V<_> = t.fw.recipient(&scam).blocks.iter().collect();
    assert!(honest.iter().all(|b| left.contains(&b)));
}

#[test]
fn a_rogue_wallet_cannot_use_up_a_familys_word() {
    let t = setup();
    let rogue = t.wallet();
    let shop = t.addr();
    let fams: V<_> = (0..3).map(|_| (t.person(), t.person())).collect();
    for (f, g) in &fams {
        assert!(t.fw.record_success(&rogue, &shop, f, g, &60));
    }
    (0..MAX_VOUCHES).for_each(|_| {
        t.fw.record_success(&rogue, &shop, &t.person(), &t.person(), &60);
    });
    for (f, g) in &fams {
        assert!(t.fw.record_success(&t.vault, &shop, f, g, &60));
    }
    t.fw.set_vault(&rogue, &false);
    t.skip(DELAY);
    assert!(!t.is_new(&shop), "the honest vouches count on their own");
}

/// Moving to a new vault (how the rules can change) and retiring the old
/// one: the shop's regular customers restore its standing.
#[test]
fn a_shop_earns_its_standing_again_after_a_vault_is_retired() {
    let t = setup();
    let shop = t.addr();
    let fams: V<_> = (0..3).map(|_| (t.person(), t.person())).collect();
    for (f, g) in &fams {
        t.fw.record_success(&t.vault, &shop, f, g, &60);
    }
    let v2 = t.wallet();
    assert!(!t.is_new(&shop));
    t.fw.set_vault(&t.vault, &false);
    t.skip(DELAY);
    assert!(t.is_new(&shop), "the old vouches are void");
    for (f, g) in &fams {
        assert!(t.fw.record_success(&v2, &shop, f, g, &60));
    }
    t.skip(DELAY);
    assert!(!t.is_new(&shop));
}

// --------------------------------------------------------- smaller ones

/// "Send $1 first to test it" must not turn the next $4 into danger.
#[test]
fn a_tiny_habit_makes_no_payment_unusual() {
    let t = setup();
    let cleaner = t.addr();
    assert_eq!(t.fw.check(&cleaner, &4, &1, &2_000).level, Level::Clear);
    assert!(!t.fw.check(&cleaner, &49, &1, &2_000).unusual);
    // From the minimum up, the habit counts; and half the money always does.
    assert_eq!(t.fw.check(&cleaner, &50, &1, &2_000).level, Level::Danger);
    assert_eq!(t.fw.check(&cleaner, &4, &1, &7).level, Level::Danger);
}

/// Removing an attester works at once, and the public event says so.
#[test]
fn the_event_for_a_removed_role_tells_when_it_stops_counting() {
    let t = setup();
    let (attester, vault) = (t.addr(), t.wallet());
    t.fw.set_attester(&attester, &true);
    t.skip(DELAY);
    let now = t.env.ledger().timestamp();
    let says = |at: u64| {
        std::format!("{:?}", t.env.events().all().events()).contains(&std::format!("U64({at})"))
    };
    t.fw.set_attester(&attester, &false);
    assert!(says(now));
    t.fw.set_vault(&vault, &false);
    assert!(says(now + DELAY));
}

#[test]
fn check_never_fails_on_extreme_numbers() {
    let t = setup();
    let r = t.addr();
    let xs = [i128::MIN, -1, 0, 1, 50, i128::MAX / 3, i128::MAX];
    for a in xs {
        for typical in xs {
            for balance in xs {
                t.fw.check(&r, &a, &typical, &balance);
            }
        }
    }
}

/// Every mix of flags, standing, verification, amount, habit and balance:
/// more risk never gives a softer answer.
#[test]
fn more_risk_never_gives_a_softer_verdict() {
    let t = setup();
    let attester = t.addr();
    t.fw.set_attester(&attester, &true);
    t.skip(DELAY);
    let make = |vouches: u32, verified: bool, flags: u32| {
        let r = t.addr();
        (0..vouches).for_each(|_| assert!(t.vouch(&r)));
        t.skip(DELAY);
        (0..flags).for_each(|_| {
            t.block(&r);
        });
        if verified {
            t.fw.set_verified(&attester, &r, &true);
        }
        r
    };
    for vouches in [0, 2, 3, 8] {
        for flags in 0..=3 {
            let plain = make(vouches, false, flags);
            let verified = make(vouches, true, flags);
            let more = make(vouches, false, flags + 1);
            let known = make(8, false, flags);
            for typical in [0, 1, 20] {
                for balance in [0, 100, 1_000] {
                    let mut last = Level::Clear;
                    for amount in [1, 49, 50, 51, 501] {
                        let level = |r: &Address| t.fw.check(r, &amount, &typical, &balance).level;
                        let l = level(&plain);
                        assert!(l >= last, "a larger amount was softer");
                        last = l;
                        assert!(level(&more) >= l, "one more flag was softer");
                        assert!(level(&known) <= l, "a known account was harsher");
                        assert!(level(&verified) <= l.min(Level::Caution));
                        assert!(flags < DANGER_FLAGS || l == Level::Danger);
                    }
                }
            }
        }
    }
}

/// Nothing is written without the right signature. (The other tests sign
/// for everyone, so on their own they wouldn't notice a missing check.)
#[test]
fn every_change_needs_the_right_signature() {
    let t = setup();
    let (crook, to, h) = (t.addr(), t.addr(), t.person());
    let attester = t.addr();
    t.fw.set_attester(&attester, &true);
    t.skip(DELAY);
    let e = &t.env;
    // The crook signs exactly this call, but as themselves; then nobody signs.
    let refused = |fn_name: &str, args: Vec<Val>, works: &dyn Fn() -> bool| {
        let invoke = MockAuthInvoke {
            contract: &t.fw.address,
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
    let v = &t.vault;
    let signal = || (v.clone(), to.clone(), h.clone(), h.clone(), 900i128).into_val(e);
    refused("record_block", signal(), &|| {
        t.fw.try_record_block(v, &to, &h, &h, &900).is_ok()
    });
    refused("record_success", signal(), &|| {
        t.fw.try_record_success(v, &to, &h, &h, &900).is_ok()
    });
    let args = (attester.clone(), to.clone(), true).into_val(e);
    refused("set_verified", args, &|| {
        t.fw.try_set_verified(&attester, &to, &true).is_ok()
    });
    let role = || (crook.clone(), true).into_val(e);
    refused("set_vault", role(), &|| {
        t.fw.try_set_vault(&crook, &true).is_ok()
    });
    refused("set_attester", role(), &|| {
        t.fw.try_set_attester(&crook, &true).is_ok()
    });
    refused("propose_admin", (crook.clone(),).into_val(e), &|| {
        t.fw.try_propose_admin(&crook).is_ok()
    });
    assert_eq!(t.fw.flags(&to), 0);
}

/// The numbers the documents promise, written out: 1 family warns about a
/// stranger, 3 mean danger, 3 make a business known, and then it takes 2.
#[test]
fn the_promised_numbers() {
    let t = setup();
    let scam = t.addr();
    assert_eq!(t.fw.check(&scam, &49, &0, &0).level, Level::Clear);
    assert_eq!(t.fw.check(&scam, &50, &0, &0).level, Level::Caution);
    let small = |r: &Address| t.fw.check(r, &1, &0, &0).level;
    for expected in [Level::Caution, Level::Caution, Level::Danger] {
        t.block(&scam);
        assert_eq!(small(&scam), expected);
    }
    t.skip(30 * DAY);
    assert_eq!(small(&scam), Level::Clear, "warnings fade after 30 days");

    let shop = t.addr();
    for still_new in [true, true, false] {
        t.vouch(&shop);
        t.skip(DELAY);
        assert_eq!(t.is_new(&shop), still_new);
    }
    for expected in [Level::Clear, Level::Caution, Level::Danger] {
        t.block(&shop);
        assert_eq!(small(&shop), expected);
    }
}

/// The fullest list possible: 20 accounts, each blocked by 32 families in
/// each of three wallets. Every call stays far inside the network's limit of
/// 400 M instructions. (Two accounts are filled; the list costs that times 10.)
#[test]
fn the_fullest_registry_stays_inside_the_limits() {
    let t = setup();
    t.env.cost_estimate().budget().reset_unlimited();
    let wallets = [t.vault.clone(), t.wallet(), t.wallet()];
    let scams = [t.addr(), t.addr()];
    for s in &scams {
        for w in &wallets {
            for _ in 0..MAX_BLOCKS {
                t.fw.record_block(w, s, &t.person(), &t.person(), &900);
            }
        }
    }
    let used = |what: &str| {
        let i = t.env.cost_estimate().resources().instructions;
        std::println!("{what}: {:.1} M instructions", i as f64 / 1e6);
        i
    };
    t.block(&scams[0]);
    assert!(used("record_block") < 40_000_000);
    assert_eq!(t.fw.check(&scams[0], &60, &0, &0).flags, 96);
    assert!(used("check") < 40_000_000);
    assert_eq!(t.fw.radar().len(), 2);
    assert!(used("radar of 2") * 10 < 300_000_000);
}

// ------------------------- rules no test noticed when they were taken out

/// Step two of a handover is the new admin's own signature, and works once.
#[test]
fn a_handover_needs_the_new_admins_signature_and_works_once() {
    let t = setup();
    let (next, later) = (t.addr(), t.addr());
    t.fw.propose_admin(&next);
    t.env.set_auths(&[]);
    assert!(t.fw.try_accept_admin(&next).is_err(), "nobody signed");
    t.env.mock_all_auths();
    t.fw.accept_admin(&next);
    assert_eq!(t.fw.admin_id(), next);
    let again = |who| t.fw.try_accept_admin(who);
    assert_eq!(again(&next), Err(Ok(Error::NotPendingAdmin)));
    // A later choice replaces an earlier one that nobody accepted.
    t.fw.propose_admin(&later);
    t.fw.propose_admin(&next);
    assert_eq!(again(&later), Err(Ok(Error::NotPendingAdmin)));
}

/// Followers of the registry (apps, other wallets) see every change.
#[test]
fn every_change_is_announced() {
    let t = setup();
    let (a, b, to) = (t.addr(), t.addr(), t.addr());
    let said = |event: &dyn Event| {
        let all = t.env.events().all().filter_by_contract(&t.fw.address);
        assert_eq!(all.events(), &[event.to_xdr(&t.env, &t.fw.address)]);
    };
    let now = t.env.ledger().timestamp();
    let role = |who: &Address, role, added, active_at| RoleChanged {
        who: who.clone(),
        role,
        added,
        active_at,
    };
    t.fw.set_attester(&a, &true);
    said(&role(&a, Role::Attester, true, now + DELAY));
    t.fw.set_vault(&b, &true);
    said(&role(&b, Role::Vault, true, now + DELAY));
    t.fw.set_vault(&b, &false);
    said(&role(&b, Role::Vault, false, now + DELAY));
    t.skip(DELAY);
    t.fw.set_verified(&a, &to, &true);
    said(&Verified {
        recipient: to.clone(),
        attester: a,
        verified: true,
    });
    t.block(&to);
    let flags = t.block(&to);
    said(&Flagged {
        recipient: to,
        vault: t.vault.clone(),
        flags,
    });
    t.fw.propose_admin(&b);
    said(&AdminProposed { admin: b.clone() });
    t.fw.accept_admin(&b);
    said(&AdminChanged { admin: b });
}

/// The limits are "from this amount up" and "more than", to the dollar.
#[test]
fn the_limits_are_exact() {
    let t = setup();
    let to = t.addr();
    let write = |amount: i128| {
        let (f, g) = (t.person(), t.person());
        let vouched = t.fw.record_success(&t.vault, &t.addr(), &f, &g, &amount);
        let blocked = t.fw.try_record_block(&t.vault, &to, &f, &g, &amount);
        (vouched, blocked.is_ok())
    };
    assert_eq!(write(49), (false, false));
    assert_eq!(write(50), (true, true), "the minimum itself counts");
    // Exactly half the money, or three times the habit, isn't unusual yet.
    let odd = |amount, typical, balance| t.fw.check(&to, &amount, &typical, &balance).unusual;
    assert!(!odd(500, 0, 1_000) && odd(501, 0, 1_000));
    assert!(!odd(300, 100, 0) && odd(301, 100, 0));
    assert!(!odd(50, 0, 0), "nothing is known about the payer");
    assert!(odd(1, 0, 1), "the very last cent");
}

/// Old blocks, and those of a removed wallet, don't inflate the next count.
#[test]
fn a_new_block_counts_only_what_still_counts() {
    let t = setup();
    let (scam, rogue) = (t.addr(), t.wallet());
    t.fw.record_block(&rogue, &scam, &t.person(), &t.person(), &900);
    t.fw.set_vault(&rogue, &false);
    t.block(&scam);
    t.skip(DELAY);
    assert_eq!(t.block(&scam), 2, "without the removed wallet's");
    t.skip(WINDOW_SECS - DELAY);
    assert_eq!(t.block(&scam), 2, "without the one from 30 days ago");
    assert_eq!(t.fw.recipient(&scam).blocks.len(), 2);
}

/// The public list: the 20 accounts blocked last, newest first, each once.
#[test]
fn the_radar_keeps_the_twenty_newest() {
    let t = setup();
    let scams: V<_> = (0..RADAR_MAX + 2).map(|_| t.addr()).collect();
    for s in &scams {
        t.block(s);
        t.skip(1);
    }
    t.block(&scams[5]);
    let now = t.env.ledger().timestamp();
    let list: V<_> = t.fw.radar().iter().collect();
    let mut expected: V<_> = scams[2..].iter().rev().cloned().collect();
    expected.retain(|a| *a != scams[5]);
    expected.insert(0, scams[5].clone());
    let shown: V<_> = list.iter().map(|e| e.recipient.clone()).collect();
    assert_eq!(shown, expected);
    assert_eq!((list[0].flags, list[0].last_at), (2, now));
    assert_eq!((list[1].flags, list[1].last_at), (1, now - 1));
    // An account whose warnings have faded isn't shown.
    t.skip(WINDOW_SECS - 1);
    assert_eq!(t.fw.radar().len(), 1);
}

/// Adding, removing and adding back: when each one starts to count.
#[test]
fn a_role_starts_stops_and_comes_back_on_time() {
    let t = setup();
    let v = t.addr();
    let now = || t.env.ledger().timestamp();
    assert_eq!(t.fw.vault_active_at(&v), None);
    // Removing somebody unknown changes nothing.
    t.fw.set_vault(&v, &false);
    assert_eq!(t.fw.vault_active_at(&v), None);
    let start = now() + DELAY;
    t.fw.set_vault(&v, &true);
    t.skip(DELAY - 1);
    t.fw.set_vault(&v, &true); // asking twice doesn't start the wait again
    assert!(!t.fw.is_vault(&v));
    t.skip(1);
    assert!(t.fw.is_vault(&v));
    assert_eq!(t.fw.vault_active_at(&v), Some(start));
    let scam = t.addr();
    t.fw.record_block(&v, &scam, &t.person(), &t.person(), &900);
    // Out at once; what it wrote fades after the delay, however often the
    // council says so.
    t.fw.set_vault(&v, &false);
    assert!(!t.fw.is_vault(&v));
    assert_eq!(t.fw.vault_active_at(&v), None);
    t.skip(DELAY - 1);
    t.fw.set_vault(&v, &false);
    assert_eq!(t.fw.flags(&scam), 1);
    let back = t.fw.try_set_vault(&v, &true);
    assert_eq!(back, Err(Ok(Error::RoleRetiring)));
    t.skip(1);
    assert_eq!(t.fw.flags(&scam), 0);
    t.fw.set_vault(&v, &true);
    assert_eq!(t.fw.vault_active_at(&v), Some(now() + DELAY));
    t.skip(DELAY);
    assert_eq!(t.fw.flags(&scam), 0, "old signals don't come back");
}

/// Storage on the network runs out unless a contract keeps extending it.
#[test]
fn everything_the_network_knows_is_kept_for_sixty_days() {
    let t = setup();
    let (attester, scam, shop, firm) = (t.addr(), t.addr(), t.addr(), t.addr());
    let left = |key: &Key| {
        let read = || t.env.storage().persistent().get_ttl(key);
        t.env.as_contract(&t.fw.address, read)
    };
    let own = || {
        let read = || t.env.storage().instance().get_ttl();
        t.env.as_contract(&t.fw.address, read)
    };
    let wait = |ledgers: u32| t.env.ledger().with_mut(|l| l.sequence_number += ledgers);
    // From the first day, before the council has done anything.
    let new = t.env.register(FirewallContract, (t.addr(), 50i128, DELAY));
    let read = || t.env.storage().instance().get_ttl();
    assert_eq!(t.env.as_contract(&new, read), 60 * DAY_LEDGERS);
    t.fw.set_attester(&attester, &true);
    t.skip(DELAY);
    t.block(&scam);
    t.vouch(&shop);
    t.fw.set_verified(&attester, &firm, &true);
    let keys = [
        Key::Vault(t.vault.clone()),
        Key::Attester(attester.clone()),
        Key::Recipient(scam.clone()),
        Key::Recipient(shop.clone()),
        Key::Recipient(firm.clone()),
    ];
    assert!(keys.iter().all(|k| left(k) == TTL));
    // Every use of the firewall keeps its own settings alive.
    let uses: [&dyn Fn(); 5] = [
        &|| t.fw.set_attester(&attester, &true),
        &|| {
            t.fw.check(&shop, &1, &0, &0);
        },
        &|| {
            t.block(&scam);
        },
        &|| {
            t.vouch(&shop);
        },
        &|| {
            t.fw.record_success(&t.vault, &shop, &t.person(), &t.person(), &1);
        },
    ];
    for u in uses {
        wait(2 * DAY_LEDGERS);
        assert!(own() < TTL);
        u();
        assert_eq!(own(), TTL);
    }
    assert_eq!(left(&Key::Attester(attester)), TTL - 8 * DAY_LEDGERS);
    assert_eq!(left(&Key::Recipient(scam)), TTL - 4 * DAY_LEDGERS);
    assert_eq!(left(&Key::Recipient(shop)), TTL - 2 * DAY_LEDGERS);
}

/// The same family blocking the same account again renews its warning. It
/// takes no more room, so it can't push out what other families said.
#[test]
fn blocking_again_renews_the_warning_and_takes_no_more_room() {
    let t = setup();
    let scam = t.addr();
    let (family, guardian) = (t.person(), t.person());
    let again = || t.fw.record_block(&t.vault, &scam, &family, &guardian, &900);
    t.block(&scam);
    t.block(&scam);
    for _ in 0..=MAX_BLOCKS {
        assert_eq!(again(), 3);
    }
    assert_eq!(t.fw.recipient(&scam).blocks.len(), 3);
    t.skip(WINDOW_SECS - 1);
    assert_eq!(again(), 3);
    t.skip(1);
    assert_eq!(t.fw.flags(&scam), 1, "the renewed one stays");
}

/// When a wallet's list is full, its oldest warning goes, not one that a
/// family has just renewed: that would make the account look safe too early.
#[test]
fn a_full_list_loses_its_oldest_warning_never_a_renewed_one() {
    let t = setup();
    let scam = t.addr();
    let first = (t.person(), t.person());
    let block = |(f, g): &(BytesN<32>, BytesN<32>)| {
        t.fw.record_block(&t.vault, &scam, f, g, &900);
    };
    block(&first);
    for _ in 1..MAX_BLOCKS {
        t.skip(1);
        block(&(t.person(), t.person()));
    }
    t.skip(WINDOW_SECS - 3_600);
    block(&first);
    block(&(t.person(), t.person())); // one too many
    assert_eq!(t.fw.recipient(&scam).blocks.len(), MAX_BLOCKS);
    t.skip(3_600);
    assert_eq!(t.fw.flags(&scam), 2, "the renewed one and the new one stay");
}

/// A wallet that was removed and added back starts from nothing: its old
/// vouches are void, and they don't stop its families from vouching again.
#[test]
fn a_wallet_that_comes_back_can_vouch_again() {
    let t = setup();
    let shop = t.addr();
    let fams: V<_> = (0..3).map(|_| (t.person(), t.person())).collect();
    let all_vouch = || {
        fams.iter()
            .all(|(f, g)| t.fw.record_success(&t.vault, &shop, f, g, &60))
    };
    assert!(all_vouch() && !all_vouch());
    t.fw.set_vault(&t.vault, &false);
    t.skip(DELAY);
    t.fw.set_vault(&t.vault, &true);
    t.skip(DELAY);
    assert!(t.is_new(&shop));
    assert!(all_vouch());
    t.skip(DELAY);
    assert!(!t.is_new(&shop));
}

/// Three households vouched for a shop. More vouches that link those people
/// to each other add nothing, and never take any standing away.
#[test]
fn one_more_vouch_never_lowers_a_shops_standing() {
    let t = setup();
    let other = t.wallet();
    let shop = t.addr();
    let p: V<_> = (0..6).map(|_| t.person()).collect();
    let vouch = |w: &Address, f: usize, g: usize| t.fw.record_success(w, &shop, &p[f], &p[g], &60);
    assert!(vouch(&t.vault, 0, 1) && vouch(&t.vault, 2, 3) && vouch(&t.vault, 4, 5));
    for (f, g) in [(1, 2), (3, 4)] {
        assert!(!vouch(&t.vault, f, g), "they vouched before");
        vouch(&other, f, g);
    }
    t.skip(DELAY);
    assert!(!t.is_new(&shop));
}
