//! Property-based tests: thousands of random sequences of actions by the
//! owners, their guardians, strangers and the clock. After every single step
//! the vault's money rules are checked against what actually happened on the
//! token ledger.
//!
//! Every call is signed only by the person who makes it (no blanket "all
//! signatures pass" mock), so these runs also check who may do what.
//!
//! Run more cases with `PROPTEST_CASES=5000 cargo test -p vault props`.
//! `random_runs_reach_every_kind_of_step` shows the runs reach blocks,
//! approvals, guardian changes and the rest, not just refusals.
#![cfg(test)]
extern crate std;
use std::vec;

use super::*;
use firewall::{FirewallContract, FirewallContractClient};
use proptest::prelude::*;
use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::{token::StellarAssetClient, IntoVal, Val};
use std::collections::BTreeMap;
use std::vec::Vec as StdVec;

const DAY: u64 = 24 * 3600;
const SETTINGS_DELAY: u64 = DAY;
/// People: 0 and 1 own vaults; everyone (owners included) can act, be a
/// guardian, or be paid. Index 5 never signs anything: a pure recipient.
const PEOPLE: usize = 6;
const OWNERS: [usize; 2] = [0, 1];

fn config() -> Config {
    Config {
        hold_short: 3600,
        hold_long: DAY,
        settings_delay: SETTINGS_DELAY,
        min_payments: 2,
        min_age: 7 * DAY,
        min_stake: 200,
        max_reports: 3,
        max_vouches: 10,
        signal_window: 30 * DAY,
    }
}

#[derive(Clone, Debug)]
enum Op {
    Deposit {
        by: usize,
        owner: usize,
        amount: i128,
    },
    Pay {
        by: usize,
        owner: usize,
        to: usize,
        amount: i128,
    },
    Withdraw {
        by: usize,
        owner: usize,
        amount: i128,
    },
    Cancel {
        by: usize,
        owner: usize,
        hold: usize,
    },
    Block {
        by: usize,
        hold: usize,
    },
    Approve {
        by: usize,
        hold: usize,
    },
    Release {
        hold: usize,
    },
    ProposeGuardian {
        by: usize,
        owner: usize,
        who: Option<usize>,
    },
    ProposeTrust {
        by: usize,
        owner: usize,
        who: usize,
    },
    Accept {
        by: usize,
        owner: usize,
    },
    ApproveChange {
        by: usize,
        owner: usize,
    },
    ObjectChange {
        by: usize,
        owner: usize,
    },
    CancelChange {
        by: usize,
        owner: usize,
    },
    ApplyChange {
        owner: usize,
    },
    Untrust {
        by: usize,
        owner: usize,
        who: usize,
    },
    Wait {
        secs: u64,
    },
}

fn person() -> impl Strategy<Value = usize> {
    0..PEOPLE
}
/// Who makes a call. Usually the person whose call it is (the owner, the
/// current guardian, or the guardian being proposed), sometimes anyone at
/// all: a stranger, the other owner, the recipient. Roles are worked out
/// when the step runs (see `World::resolve`).
const ROLE_OWNER: usize = PEOPLE;
const ROLE_GUARDIAN: usize = PEOPLE + 1;
const ROLE_PROPOSED: usize = PEOPLE + 2;
fn actor() -> impl Strategy<Value = usize> {
    prop_oneof![3 => Just(ROLE_OWNER), 3 => Just(ROLE_GUARDIAN), 2 => Just(ROLE_PROPOSED), 3 => person()]
}
/// Who spends: mostly the owner, so runs get somewhere, sometimes anyone.
fn spender() -> impl Strategy<Value = usize> {
    prop_oneof![6 => Just(ROLE_OWNER), 1 => Just(ROLE_GUARDIAN), 1 => person()]
}
/// Who decides about a paused payment: mostly the guardian.
fn decider() -> impl Strategy<Value = usize> {
    prop_oneof![6 => Just(ROLE_GUARDIAN), 1 => Just(ROLE_OWNER), 1 => person()]
}
fn owner() -> impl Strategy<Value = usize> {
    prop_oneof![Just(OWNERS[0]), Just(OWNERS[1])]
}
fn amount() -> impl Strategy<Value = i128> {
    // Dust, everyday, large and "everything", plus the odd invalid one.
    prop_oneof![
        4 => 1i128..50,
        6 => 50i128..400,
        4 => 400i128..2_000,
        1 => Just(0i128),
        1 => Just(-5i128)
    ]
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        2 => (person(), owner(), amount()).prop_map(|(by, owner, amount)| Op::Deposit { by, owner, amount }),
        8 => (spender(), owner(), person(), amount()).prop_map(|(by, owner, to, amount)| Op::Pay { by, owner, to, amount }),
        2 => (spender(), owner(), amount()).prop_map(|(by, owner, amount)| Op::Withdraw { by, owner, amount }),
        2 => (spender(), owner(), any::<usize>()).prop_map(|(by, owner, hold)| Op::Cancel { by, owner, hold }),
        4 => (decider(), any::<usize>()).prop_map(|(by, hold)| Op::Block { by, hold }),
        2 => (decider(), any::<usize>()).prop_map(|(by, hold)| Op::Approve { by, hold }),
        3 => any::<usize>().prop_map(|hold| Op::Release { hold }),
        3 => (actor(), owner(), proptest::option::of(person())).prop_map(|(by, owner, who)| Op::ProposeGuardian { by, owner, who }),
        2 => (actor(), owner(), person()).prop_map(|(by, owner, who)| Op::ProposeTrust { by, owner, who }),
        3 => (actor(), owner()).prop_map(|(by, owner)| Op::Accept { by, owner }),
        2 => (actor(), owner()).prop_map(|(by, owner)| Op::ApproveChange { by, owner }),
        1 => (actor(), owner()).prop_map(|(by, owner)| Op::ObjectChange { by, owner }),
        1 => (actor(), owner()).prop_map(|(by, owner)| Op::CancelChange { by, owner }),
        2 => owner().prop_map(|owner| Op::ApplyChange { owner }),
        1 => (actor(), owner(), person()).prop_map(|(by, owner, who)| Op::Untrust { by, owner, who }),
        4 => prop_oneof![0u64..120, 3_000u64..4_000, DAY - 60..DAY + 60, 2 * DAY..8 * DAY].prop_map(|secs| Op::Wait { secs }),
    ]
}

struct World {
    env: Env,
    vault: VaultContractClient<'static>,
    token: token::Client<'static>,
    people: StdVec<Address>,
    /// Every hold id ever created, live or finished, so runs also try to
    /// finish the same hold twice.
    holds: StdVec<u64>,
    /// When each owner's pending change was proposed.
    proposed_at: BTreeMap<usize, u64>,
    /// Per owner, a record kept apart from the contract's own books.
    books: [Book; 2],
}

/// What really happened to one owner's money, as this test saw it.
#[derive(Default)]
struct Book {
    /// Everything that went out and didn't come back: amount, when, and the
    /// hold it went through (0: at once).
    out: StdVec<(i128, u64, u64)>,
    /// Payments that came back (each may round the contract's sum by 1).
    returned: i128,
    /// Since when the stake has been in the vault without a break.
    staked_since: Option<u64>,
    completed: u32,
}

impl Book {
    /// What left in the last 24 hours, fading evenly, rounded down.
    fn left(&self, now: u64) -> i128 {
        let day = DAY as i128;
        let faded =
            |&(amount, at, _): &(i128, u64, u64)| amount * (day - (now - at) as i128).max(0);
        self.out.iter().map(faded).sum::<i128>() / day
    }

    fn update(
        &mut self,
        op: &Op,
        pay: &Option<PayResult>,
        me: &Address,
        a: &Snap,
        b: &Snap,
        s: usize,
    ) {
        let (was, is) = (&a.accounts[s], &b.accounts[s]);
        let gone: StdVec<&Hold> = a
            .live
            .values()
            .filter(|h| h.owner == *me && !b.live.contains_key(&h.id))
            .collect();
        match op {
            Op::Pay { owner, amount, .. } | Op::Withdraw { owner, amount, .. }
                if OWNERS[s] == *owner =>
            {
                let r = pay.as_ref().unwrap();
                self.out.push((*amount, b.now, r.hold_id));
                self.completed += (r.sent && matches!(op, Op::Pay { .. })) as u32;
            }
            Op::Cancel { .. } | Op::Block { .. } => {
                for h in &gone {
                    self.out.retain(|o| o.2 != h.id);
                    self.returned += 1;
                }
            }
            Op::Approve { .. } | Op::Release { .. } => {
                self.completed +=
                    gone.iter().filter(|h| h.kind == HoldKind::Payment).count() as u32;
            }
            _ => {}
        }
        let staked = |x: &Account| x.balance + x.held >= config().min_stake;
        self.staked_since = match (staked(was), staked(is)) {
            (_, false) => None,
            (true, true) => self.staked_since,
            (false, true) => Some(b.now),
        };
    }
}

/// What the ledger looks like between two steps.
#[derive(Clone, Debug)]
struct Snap {
    now: u64,
    tokens: StdVec<i128>,
    in_vault: i128,
    accounts: StdVec<Account>,
    live: BTreeMap<u64, Hold>,
    pending: StdVec<Option<PendingChange>>,
}

impl World {
    /// `start`: 0 = no guardians yet, 1 = owner 0 has guardian 2,
    /// 2 = owner 0 has guardian 2 and owner 1 has guardian 3 (both settled
    /// in: a day has passed), 3 = owner 0's guardian 2 accepted just now,
    /// 4 = as 2, and both families are established: their blocks count.
    fn new(start: u8) -> Self {
        // No snapshot file per run: there are thousands of runs.
        let env = Env::new_with_config(soroban_sdk::testutils::EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.mock_all_auths();
        env.ledger().with_mut(|l| l.timestamp = 1_000_000);
        let admin = Address::generate(&env);
        let sac = env.register_stellar_asset_contract_v2(admin.clone());
        let fw_id = env.register(FirewallContract, (admin.clone(), 50i128, 0u64));
        let vault_id = env.register(VaultContract, (fw_id.clone(), sac.address(), config()));
        FirewallContractClient::new(&env, &fw_id).set_vault(&vault_id, &true);
        let mint = StellarAssetClient::new(&env, &sac.address());
        let vault = VaultContractClient::new(&env, &vault_id);
        let people: StdVec<Address> = (0..PEOPLE).map(|_| Address::generate(&env)).collect();
        for p in &people {
            mint.mint(p, &5_000);
        }
        for &o in &OWNERS {
            vault.open(&people[o]);
            vault.deposit(&people[o], &people[o], &2_000);
        }
        let n = match start {
            3 => 1,
            4 => 2,
            n => n as usize,
        };
        for (o, g) in [(0usize, 2usize), (1, 3)].into_iter().take(n) {
            vault.propose(&people[o], &Change::Guardian(Some(people[g].clone())));
            vault.accept_guardian(&people[g], &people[o]);
        }
        if start == 1 || start == 2 {
            env.ledger().with_mut(|l| l.timestamp += SETTINGS_DELAY);
        }
        if start == 4 {
            for &o in &OWNERS {
                for _ in 0..config().min_payments {
                    assert!(vault.pay(&people[o], &people[PEOPLE - 1], &20).sent);
                }
            }
            env.ledger().with_mut(|l| l.timestamp += config().min_age);
        }
        // From here on, a call carries only the signature of whoever makes it.
        env.set_auths(&[]);
        World {
            token: token::Client::new(&env, &sac.address()),
            vault,
            people,
            holds: StdVec::new(),
            proposed_at: BTreeMap::new(),
            books: [Book::default(), Book::default()].map(|b| Book {
                staked_since: Some(1_000_000),
                completed: if start == 4 { config().min_payments } else { 0 },
                ..b
            }),
            env,
        }
    }

    fn snap(&self) -> Snap {
        let accounts: StdVec<Account> = OWNERS
            .iter()
            .map(|&o| self.vault.account(&self.people[o]))
            .collect();
        let mut live = BTreeMap::new();
        for &o in &OWNERS {
            for h in self.vault.holds_of(&self.people[o]).iter() {
                live.insert(h.id, h);
            }
        }
        Snap {
            now: self.env.ledger().timestamp(),
            tokens: self.people.iter().map(|p| self.token.balance(p)).collect(),
            in_vault: self.token.balance(&self.vault.address),
            accounts,
            live,
            pending: OWNERS
                .iter()
                .map(|&o| self.vault.pending_change(&self.people[o]))
                .collect(),
        }
    }

    /// Turn roles into people, using the ledger as it is now. A hold pick
    /// that is even prefers a live hold; odd ones may name a finished one.
    fn resolve(&self, op: &Op, now: &Snap) -> Op {
        let idx = |a: &Address| self.people.iter().position(|p| p == a);
        let hold_owner = |pick: usize| -> Option<usize> {
            let id = self.pick_hold(pick, now);
            now.live.get(&id).and_then(|h| idx(&h.owner))
        };
        let role = |by: usize, owner: Option<usize>| -> usize {
            let o = owner.unwrap_or(OWNERS[by % 2]);
            let slot = owner_slot(o).unwrap();
            match by {
                ROLE_OWNER => o,
                ROLE_GUARDIAN => now.accounts[slot]
                    .guardian
                    .as_ref()
                    .and_then(idx)
                    .unwrap_or(5),
                ROLE_PROPOSED => match now.pending[slot].as_ref().map(|p| &p.change) {
                    Some(Change::Guardian(Some(g))) => idx(g).unwrap_or(5),
                    _ => (o + 2) % PEOPLE,
                },
                p => p,
            }
        };
        let mut op = op.clone();
        match &mut op {
            Op::Pay { by, owner, .. }
            | Op::Withdraw { by, owner, .. }
            | Op::Cancel { by, owner, .. }
            | Op::ProposeGuardian { by, owner, .. }
            | Op::ProposeTrust { by, owner, .. }
            | Op::Accept { by, owner }
            | Op::ApproveChange { by, owner }
            | Op::ObjectChange { by, owner }
            | Op::CancelChange { by, owner }
            | Op::Untrust { by, owner, .. } => *by = role(*by, Some(*owner)),
            Op::Block { by, hold } | Op::Approve { by, hold } => *by = role(*by, hold_owner(*hold)),
            _ => {}
        }
        // Pin hold picks to an id now, so the step and its check agree.
        match &mut op {
            Op::Cancel { hold, .. }
            | Op::Block { hold, .. }
            | Op::Approve { hold, .. }
            | Op::Release { hold } => *hold = self.pick_hold(*hold, now) as usize,
            _ => {}
        }
        op
    }
    fn pick_hold(&self, pick: usize, now: &Snap) -> u64 {
        if pick.is_multiple_of(2) && !now.live.is_empty() {
            *now.live.keys().nth((pick / 2) % now.live.len()).unwrap()
        } else if !self.holds.is_empty() {
            self.holds[(pick / 2) % self.holds.len()]
        } else {
            999
        }
    }

    /// Sign the next call as `by`, and only as `by`.
    fn sign(&self, by: usize, f: &'static str, args: soroban_sdk::Vec<Val>) {
        self.env.mock_auths(&[MockAuth {
            address: &self.people[by],
            invoke: &MockAuthInvoke {
                contract: &self.vault.address,
                fn_name: f,
                args,
                sub_invokes: &[],
            },
        }]);
    }
    fn unsigned(&self) {
        self.env.set_auths(&[]);
    }
    /// Hold picks are already pinned to an id by `resolve`.
    fn hold_id(&self, pick: usize) -> u64 {
        pick as u64
    }

    /// Run one step. Returns whether the contract accepted it, and for
    /// payments and withdrawals the result.
    fn run(&mut self, op: &Op) -> (bool, Option<PayResult>) {
        let e = &self.env;
        let p = |i: usize| self.people[i].clone();
        match *op {
            Op::Deposit { by, owner, amount } => {
                let transfer_args = (p(by), self.vault.address.clone(), amount).into_val(e);
                let sub = [MockAuthInvoke {
                    contract: &self.token.address,
                    fn_name: "transfer",
                    args: transfer_args,
                    sub_invokes: &[],
                }];
                e.mock_auths(&[MockAuth {
                    address: &self.people[by],
                    invoke: &MockAuthInvoke {
                        contract: &self.vault.address,
                        fn_name: "deposit",
                        args: (p(by), p(owner), amount).into_val(e),
                        sub_invokes: &sub,
                    },
                }]);
                (ok(self.vault.try_deposit(&p(by), &p(owner), &amount)), None)
            }
            Op::Pay {
                by,
                owner,
                to,
                amount,
            } => {
                self.sign(by, "pay", (p(owner), p(to), amount).into_val(e));
                match self.vault.try_pay(&p(owner), &p(to), &amount) {
                    Ok(Ok(r)) => {
                        if !r.sent {
                            self.holds.push(r.hold_id);
                        }
                        (true, Some(r))
                    }
                    _ => (false, None),
                }
            }
            Op::Withdraw { by, owner, amount } => {
                self.sign(by, "withdraw", (p(owner), amount).into_val(e));
                match self.vault.try_withdraw(&p(owner), &amount) {
                    Ok(Ok(r)) => {
                        if !r.sent {
                            self.holds.push(r.hold_id);
                        }
                        (true, Some(r))
                    }
                    _ => (false, None),
                }
            }
            Op::Cancel { by, owner, hold } => {
                let id = self.hold_id(hold);
                self.sign(by, "cancel", (p(owner), id).into_val(e));
                (ok(self.vault.try_cancel(&p(owner), &id)), None)
            }
            Op::Block { by, hold } => {
                let id = self.hold_id(hold);
                self.sign(by, "block", (p(by), id).into_val(e));
                (ok(self.vault.try_block(&p(by), &id)), None)
            }
            Op::Approve { by, hold } => {
                let id = self.hold_id(hold);
                self.sign(by, "approve", (p(by), id).into_val(e));
                (ok(self.vault.try_approve(&p(by), &id)), None)
            }
            Op::Release { hold } => {
                let id = self.hold_id(hold);
                self.unsigned();
                (ok(self.vault.try_release(&id)), None)
            }
            Op::ProposeGuardian { by, owner, who } => {
                let change = Change::Guardian(who.map(p));
                self.sign(by, "propose", (p(owner), change.clone()).into_val(e));
                (ok(self.vault.try_propose(&p(owner), &change)), None)
            }
            Op::ProposeTrust { by, owner, who } => {
                let change = Change::Trust(p(who));
                self.sign(by, "propose", (p(owner), change.clone()).into_val(e));
                (ok(self.vault.try_propose(&p(owner), &change)), None)
            }
            Op::Accept { by, owner } => {
                self.sign(by, "accept_guardian", (p(by), p(owner)).into_val(e));
                (ok(self.vault.try_accept_guardian(&p(by), &p(owner))), None)
            }
            Op::ApproveChange { by, owner } => {
                // The guardian agrees to what is pending now (or, with
                // nothing pending, to removing themselves: always refused).
                let change = match self.vault.pending_change(&p(owner)) {
                    Some(pending) => pending.change,
                    None => Change::Guardian(None),
                };
                let args = (p(by), p(owner), change.clone()).into_val(e);
                self.sign(by, "approve_change", args);
                let r = self.vault.try_approve_change(&p(by), &p(owner), &change);
                (ok(r), None)
            }
            Op::ObjectChange { by, owner } => {
                self.sign(by, "object_change", (p(by), p(owner)).into_val(e));
                (ok(self.vault.try_object_change(&p(by), &p(owner))), None)
            }
            Op::CancelChange { by, owner } => {
                self.sign(by, "cancel_change", (p(owner),).into_val(e));
                (ok(self.vault.try_cancel_change(&p(owner))), None)
            }
            Op::ApplyChange { owner } => {
                self.unsigned();
                (ok(self.vault.try_apply_change(&p(owner))), None)
            }
            Op::Untrust { by, owner, who } => {
                self.sign(by, "untrust", (p(owner), p(who)).into_val(e));
                (ok(self.vault.try_untrust(&p(owner), &p(who))), None)
            }
            Op::Wait { secs } => {
                e.ledger().with_mut(|l| l.timestamp += secs);
                (true, None)
            }
        }
    }
}

fn ok<T, E, F>(r: Result<Result<T, F>, E>) -> bool {
    matches!(r, Ok(Ok(_)))
}

fn owner_slot(i: usize) -> Option<usize> {
    OWNERS.iter().position(|&o| o == i)
}

/// The rules every step must keep. `a` is before, `b` after.
fn check(
    w: &World,
    op: &Op,
    accepted: bool,
    pay: &Option<PayResult>,
    a: &Snap,
    b: &Snap,
) -> Result<(), TestCaseError> {
    let who = |addr: &Address| w.people.iter().position(|p| p == addr);
    let guardian_of = |s: &Snap, o: usize| {
        s.accounts[owner_slot(o).unwrap()]
            .guardian
            .as_ref()
            .and_then(&who)
    };

    // 1. Every token the vault holds belongs to someone: balances plus
    //    held payments add up exactly to what is in the vault.
    let owed: i128 = b.accounts.iter().map(|x| x.balance + x.held).sum();
    prop_assert_eq!(
        b.in_vault,
        owed,
        "vault holds {} but owes {}",
        b.in_vault,
        owed
    );
    for (i, acct) in b.accounts.iter().enumerate() {
        prop_assert!(acct.balance >= 0 && acct.held >= 0, "negative balance");
        let held: i128 = b
            .live
            .values()
            .filter(|h| h.owner == w.people[OWNERS[i]])
            .map(|h| h.amount)
            .sum();
        prop_assert_eq!(acct.held, held, "held total doesn't match the holds");
    }

    // 2. Who received money from the vault in this step, and how much.
    let paid_out: StdVec<i128> = (0..PEOPLE).map(|i| b.tokens[i] - a.tokens[i]).collect();
    let left_vault = a.in_vault - b.in_vault;
    let finished: StdVec<&Hold> = a
        .live
        .values()
        .filter(|h| !b.live.contains_key(&h.id))
        .collect();

    if !accepted {
        // A refused call changes nothing at all.
        prop_assert_eq!(&a.tokens, &b.tokens, "a refused call moved money");
        prop_assert_eq!(a.in_vault, b.in_vault);
        prop_assert!(finished.is_empty(), "a refused call closed a hold");
        return Ok(());
    }

    match *op {
        Op::Deposit { by, amount, .. } => {
            prop_assert_eq!(paid_out[by], -amount);
            prop_assert_eq!(left_vault, -amount);
        }
        Op::Pay {
            by,
            owner,
            to,
            amount,
        } => {
            // Only the owner can spend from their vault.
            prop_assert_eq!(by, owner, "someone other than the owner paid from a vault");
            let r = pay.as_ref().unwrap();
            if r.sent {
                // A danger verdict never goes out at once.
                prop_assert!(
                    r.verdict.level != Level::Danger,
                    "a danger payment was sent at once"
                );
                prop_assert_eq!(paid_out[to], amount);
                prop_assert_eq!(left_vault, amount);
            } else {
                prop_assert!(r.verdict.level != Level::Clear, "a clear payment was held");
                prop_assert_eq!(left_vault, 0, "a held payment left the vault");
                let h = &b.live[&r.hold_id];
                prop_assert!(
                    h.release_at > b.now,
                    "a held payment can be released at once"
                );
            }
        }
        Op::Withdraw { by, owner, amount } => {
            prop_assert_eq!(by, owner, "someone other than the owner withdrew");
            let r = pay.as_ref().unwrap();
            if r.sent {
                prop_assert_eq!(
                    paid_out[owner],
                    amount,
                    "a withdrawal went somewhere other than the owner"
                );
                prop_assert_eq!(left_vault, amount);
            } else {
                prop_assert_eq!(left_vault, 0);
            }
        }
        Op::Cancel { by, owner, .. } => {
            prop_assert_eq!(by, owner, "someone other than the owner cancelled");
            prop_assert_eq!(left_vault, 0, "an undo sent money out");
            prop_assert_eq!(finished.len(), 1);
            prop_assert_eq!(&finished[0].owner, &w.people[owner]);
        }
        Op::Block { by, .. } => {
            prop_assert_eq!(left_vault, 0, "a block sent money out");
            prop_assert_eq!(finished.len(), 1);
            let o = who(&finished[0].owner).unwrap();
            prop_assert_eq!(
                guardian_of(a, o),
                Some(by),
                "someone other than the guardian blocked"
            );
            // The money is back with the owner.
            let s = owner_slot(o).unwrap();
            prop_assert_eq!(
                b.accounts[s].balance - a.accounts[s].balance,
                finished[0].amount
            );
        }
        Op::Approve { by, .. } => {
            prop_assert_eq!(finished.len(), 1);
            let h = finished[0];
            let o = who(&h.owner).unwrap();
            prop_assert_eq!(
                guardian_of(a, o),
                Some(by),
                "someone other than the guardian approved"
            );
            prop_assert!(
                Some(&h.to) != Some(&w.people[by]),
                "a guardian approved a payment to themselves"
            );
            let since = a.accounts[owner_slot(o).unwrap()].guardian_since;
            prop_assert!(
                b.now >= since + SETTINGS_DELAY,
                "a brand-new guardian let a payment through"
            );
            prop_assert_eq!(left_vault, h.amount);
            prop_assert_eq!(
                paid_out[who(&h.to).unwrap()],
                h.amount,
                "approved money went to the wrong account"
            );
        }
        Op::Release { hold } if finished.is_empty() => {
            // The network learned something: it waits again, no money moves.
            prop_assert_eq!(left_vault, 0);
            let (h, now) = (&a.live[&w.hold_id(hold)], &b.live[&w.hold_id(hold)]);
            prop_assert!(now.flags > h.flags || now.level > h.level);
            prop_assert!(now.level >= h.level && now.release_at > b.now);
            prop_assert_eq!(h.kind, HoldKind::Payment);
        }
        Op::Release { .. } => {
            prop_assert_eq!(finished.len(), 1);
            let h = finished[0];
            prop_assert!(b.now >= h.release_at, "a hold was released before its time");
            prop_assert_eq!(left_vault, h.amount);
            prop_assert_eq!(paid_out[who(&h.to).unwrap()], h.amount);
        }
        _ => {
            // Settings, waiting and so on never move money or close holds.
            prop_assert_eq!(left_vault, 0, "{:?} moved money", op);
            prop_assert!(finished.is_empty(), "{:?} closed a hold", op);
        }
    }
    // Only the steps above may close a hold; none closes more than one.
    prop_assert!(finished.len() <= 1);

    // 3. The limits, against this test's own record of what happened.
    for (s, book) in w.books.iter().enumerate() {
        let (was, is) = (&a.accounts[s], &b.accounts[s]);
        let real = book.left(b.now);
        let counted = is.out.left(b.now);
        // What left is never forgotten too early.
        prop_assert!(
            counted + book.returned >= real,
            "{} left lately, the vault counts {}",
            real,
            counted
        );
        // So at most half goes out at once, however it is split or timed.
        let owner = OWNERS[s];
        let sent = pay.as_ref().is_some_and(|r| r.sent);
        let unpaused = match *op {
            Op::Pay { owner: o, to, .. } => o == owner && !was.trusted.contains(&w.people[to]),
            Op::Withdraw { owner: o, .. } => o == owner && was.guardian.is_some(),
            _ => false,
        };
        if sent && unpaused {
            let had = was.balance + real - amount_of(op);
            let half = had + 2 * book.returned + 2;
            prop_assert!(real * 2 <= half, "over half went out at once");
        }
        // Warnings: at most three accounts, only by a family that completed
        // two payments and kept its stake for a week, which is then locked.
        prop_assert!(is.reports.len() <= config().max_reports);
        prop_assert!(is.vouches.len() <= config().max_vouches);
        if is.stake_until != was.stake_until {
            let blocked = matches!(*op, Op::Block { .. });
            prop_assert!(blocked, "a stake locked without a block");
            prop_assert_eq!(is.stake_until, b.now + config().signal_window);
            prop_assert!(book.completed >= config().min_payments);
            let kept = book.staked_since.map(|since| b.now - since);
            prop_assert!(
                kept >= Some(config().min_age),
                "a young stake warned the network"
            );
        }
        if b.now < is.stake_until {
            prop_assert!(is.balance >= config().min_stake, "a locked stake was spent");
        }
    }

    // 4. Settings. A guardian is replaced or removed, or a payee trusted,
    //    only after the public delay, or early if the current guardian agreed.
    for (s, &o) in OWNERS.iter().enumerate() {
        let (ga, gb) = (&a.accounts[s].guardian, &b.accounts[s].guardian);
        let newly_trusted = b.accounts[s]
            .trusted
            .iter()
            .any(|t| !a.accounts[s].trusted.contains(&t));
        let guardian_changed = ga != gb;
        if guardian_changed || newly_trusted {
            let p = a.pending[s].as_ref();
            prop_assert!(p.is_some(), "a setting changed with nothing proposed");
            let p = p.unwrap();
            let proposed = w.proposed_at[&o];
            // Early means the guardian at the time agreed: before this step,
            // or in this very step.
            let early = p.approved
                || matches!(*op, Op::ApproveChange { by, owner } if owner == o && guardian_of(a, o) == Some(by));
            if guardian_changed && ga.is_some() || newly_trusted {
                prop_assert!(
                    early || b.now >= proposed + SETTINGS_DELAY,
                    "a setting changed before the delay"
                );
            }
            if early {
                // Only a guardian who was guarding at the time can agree early.
                prop_assert!(ga.is_some(), "approved early without a guardian");
            }
            if let (true, Some(g)) = (guardian_changed, gb) {
                // A new guardian has to accept the role themselves.
                prop_assert_eq!(
                    Some(o),
                    owner_of_accept(op),
                    "a guardian was added without accepting"
                );
                prop_assert_eq!(
                    accept_by(op),
                    who(g),
                    "someone else accepted on the guardian's behalf"
                );
                prop_assert_eq!(
                    b.accounts[s].guardian_since,
                    b.now,
                    "guardian clock not reset"
                );
            }
        }
    }
    Ok(())
}

fn amount_of(op: &Op) -> i128 {
    match *op {
        Op::Pay { amount, .. } | Op::Withdraw { amount, .. } => amount,
        _ => 0,
    }
}
fn owner_of_accept(op: &Op) -> Option<usize> {
    if let Op::Accept { owner, .. } = op {
        Some(*owner)
    } else {
        None
    }
}
fn accept_by(op: &Op) -> Option<usize> {
    if let Op::Accept { by, .. } = op {
        Some(*by)
    } else {
        None
    }
}

type Tally = BTreeMap<&'static str, u32>;

/// Play one random sequence, checking every rule after every step, and
/// count what kind of step each one was.
fn run_case(start: u8, ops: &[Op], tally: &mut Tally) -> Result<(), TestCaseError> {
    let mut w = World::new(start);
    let mut before = w.snap();
    for planned in ops {
        let op = &w.resolve(planned, &before);
        let pending_before: StdVec<bool> = before.pending.iter().map(|p| p.is_some()).collect();
        let (accepted, pay) = w.run(op);
        let after = w.snap();
        // Remember when each change was proposed (for the delay rule).
        for (s, &o) in OWNERS.iter().enumerate() {
            let proposed_now = accepted
                && matches!(op, Op::ProposeGuardian { owner, .. } | Op::ProposeTrust { owner, .. } if *owner == o);
            if !pending_before[s] && after.pending[s].is_some() || proposed_now {
                w.proposed_at.insert(o, after.now);
            }
        }
        if accepted {
            for (s, &o) in OWNERS.iter().enumerate() {
                let me = w.people[o].clone();
                w.books[s].update(op, &pay, &me, &before, &after, s);
            }
        }
        let mut what = kind(op, accepted, &pay);
        if accepted && matches!(op, Op::Release { .. }) && before.live.len() == after.live.len() {
            what = "released, but waits again";
        }
        *tally.entry(what).or_default() += 1;
        for (a, b) in before.accounts.iter().zip(after.accounts.iter()) {
            if a.guardian.is_some() && a.guardian != b.guardian {
                *tally.entry("guardian replaced or removed").or_default() += 1;
            }
            if b.stake_until > a.stake_until {
                *tally.entry("the network was warned").or_default() += 1;
            }
            if b.trusted.len() > a.trusted.len() {
                *tally.entry("payee trusted").or_default() += 1;
            }
        }
        check(&w, op, accepted, &pay, &before, &after)?;
        before = after;
    }
    Ok(())
}

fn kind(op: &Op, accepted: bool, pay: &Option<PayResult>) -> &'static str {
    if !accepted {
        return "refused";
    }
    let sent = pay.as_ref().map(|r| r.sent).unwrap_or(false);
    let danger = pay
        .as_ref()
        .map(|r| r.verdict.level == Level::Danger)
        .unwrap_or(false);
    match op {
        Op::Pay { .. } if sent => "pay: sent at once",
        Op::Pay { .. } if danger => "pay: held (danger)",
        Op::Pay { .. } => "pay: held (caution)",
        Op::Withdraw { .. } if sent => "withdraw: at once",
        Op::Withdraw { .. } => "withdraw: held",
        Op::Block { .. } => "guardian blocked",
        Op::Approve { .. } => "guardian let it through",
        Op::Release { .. } => "released after the timer",
        Op::Cancel { .. } => "owner undid",
        Op::Accept { .. } => "guardian accepted",
        Op::ApproveChange { .. } => "guardian agreed to a change",
        Op::ObjectChange { .. } => "guardian objected",
        Op::ApplyChange { .. } => "change applied after the delay",
        Op::ProposeTrust { .. } => "trust proposed",
        Op::ProposeGuardian { .. } => "guardian change proposed",
        Op::Untrust { .. } => "payee untrusted",
        Op::Deposit { .. } => "deposit",
        Op::CancelChange { .. } => "change cancelled",
        Op::Wait { .. } => "time passed",
    }
}

fn plan() -> impl Strategy<Value = (u8, StdVec<Op>)> {
    (
        prop_oneof![0u8..4, Just(4u8)],
        prop::collection::vec(op(), 1..80),
    )
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 160, max_shrink_iters: 300, ..ProptestConfig::default() })]

    /// Random sequences of up to 80 steps by owners, guardians and strangers.
    #[test]
    fn money_moves_only_by_the_rules(case in plan()) {
        run_case(case.0, &case.1, &mut Tally::new())?;
    }
}

/// The random runs are only worth something if they reach the interesting
/// moments. 100 fixed-seed runs must include every one of these at least
/// once (see the counts with `cargo test -p vault reach -- --nocapture`).
#[test]
fn random_runs_reach_every_kind_of_step() {
    use proptest::strategy::ValueTree;
    use proptest::test_runner::TestRunner;
    let mut runner = TestRunner::deterministic();
    let mut tally = Tally::new();
    for _ in 0..100 {
        let (start, ops) = plan().new_tree(&mut runner).unwrap().current();
        run_case(start, &ops, &mut tally).unwrap();
    }
    std::eprintln!("{tally:#?}");
    for k in [
        "pay: sent at once",
        "pay: held (caution)",
        "pay: held (danger)",
        "withdraw: at once",
        "owner undid",
        "guardian blocked",
        "guardian let it through",
        "released after the timer",
        "guardian accepted",
        "guardian agreed to a change",
        "guardian objected",
        "change applied after the delay",
        "guardian replaced or removed",
        "payee trusted",
        "the network was warned",
        "released, but waits again",
        "refused",
    ] {
        assert!(
            tally.get(k).copied().unwrap_or(0) > 0,
            "no random run reached: {k}"
        );
    }
}
