#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Env, String,
};

const CONTRIB: i128 = 100;
const COLLAT: i128 = 200;
const ROUND: u64 = 7 * 24 * 3600;

struct Setup<'a> {
    env: Env,
    ajo: AjoContractClient<'a>,
    token: TokenClient<'a>,
    users: std::vec::Vec<Address>,
}

fn setup(n: usize) -> Setup<'static> {
    let env = Env::default();
    env.mock_all_auths();
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let token = TokenClient::new(&env, &sac.address());
    let admin = StellarAssetClient::new(&env, &sac.address());
    let users: std::vec::Vec<Address> = (0..n)
        .map(|_| {
            let u = Address::generate(&env);
            admin.mint(&u, &10_000);
            u
        })
        .collect();
    let id = env.register(AjoContract, ());
    let ajo = AjoContractClient::new(&env, &id);
    Setup {
        env,
        ajo,
        token,
        users,
    }
}

fn create(s: &Setup, max: u32, min_rep: u32) -> u64 {
    s.ajo.create_circle(
        &s.users[0],
        &String::from_str(&s.env, "Lagos Friends"),
        &s.token.address,
        &CONTRIB,
        &COLLAT,
        &max,
        &ROUND,
        &min_rep,
    )
}

fn advance(env: &Env, secs: u64) {
    env.ledger().with_mut(|l| l.timestamp += secs);
}

#[test]
fn full_happy_path() {
    let s = setup(3);
    let id = create(&s, 3, 0);
    assert_eq!(s.ajo.get_circle(&id).status, Status::Open);
    s.ajo.join(&id, &s.users[1]);
    s.ajo.join(&id, &s.users[2]);

    let c = s.ajo.get_circle(&id);
    assert_eq!(c.status, Status::Active);
    assert_eq!(s.token.balance(&s.ajo.address), 3 * COLLAT);

    for round in 0..3u32 {
        assert_eq!(
            s.ajo.current_recipient(&id),
            Some(s.users[round as usize].clone())
        );
        for u in &s.users {
            s.ajo.contribute(&id, u);
        }
    }

    let c = s.ajo.get_circle(&id);
    assert_eq!(c.status, Status::Completed);
    assert_eq!(c.total_paid_out, 3 * 3 * CONTRIB);
    // Everyone paid 3*100 and received 300, collateral refunded.
    for u in &s.users {
        assert_eq!(s.token.balance(u), 10_000);
        let rep = s.ajo.get_reputation(u);
        assert_eq!(rep.circles_completed, 1);
        assert_eq!(rep.on_time_payments, 3);
        assert_eq!(rep.defaults, 0);
    }
    assert_eq!(s.token.balance(&s.ajo.address), 0);
}

#[test]
fn defaulter_is_slashed_and_recipient_made_whole() {
    let s = setup(3);
    let id = create(&s, 3, 0);
    s.ajo.join(&id, &s.users[1]);
    s.ajo.join(&id, &s.users[2]);

    // Round 0: user 2 doesn't pay.
    s.ajo.contribute(&id, &s.users[0]);
    s.ajo.contribute(&id, &s.users[1]);
    assert_eq!(
        s.ajo.try_close_round(&id),
        Err(Ok(Error::RoundNotOver))
    );
    advance(&s.env, ROUND + 1);
    s.ajo.close_round(&id);

    // Recipient (user 0) got a full pot of 300.
    assert_eq!(
        s.token.balance(&s.users[0]),
        10_000 - COLLAT - CONTRIB + 3 * CONTRIB
    );
    let m = s.ajo.get_member(&id, &s.users[2]);
    assert_eq!(m.collateral_left, COLLAT - CONTRIB);
    assert_eq!(m.defaults, 1);
    assert_eq!(s.ajo.get_reputation(&s.users[2]).defaults, 1);
    assert_eq!(s.ajo.get_circle(&id).current_round, 1);

    // Late payment for the closed round is rejected.
    assert_eq!(s.ajo.try_contribute(&id, &s.users[2]).is_ok(), true); // pays round 1
    s.ajo.contribute(&id, &s.users[0]);
    s.ajo.contribute(&id, &s.users[1]);
    // Round 2: everyone pays.
    for u in &s.users {
        s.ajo.contribute(&id, u);
    }
    let c = s.ajo.get_circle(&id);
    assert_eq!(c.status, Status::Completed);
    assert_eq!(c.total_paid_out, 9 * CONTRIB);
    // Defaulter does not get circle completion credit.
    assert_eq!(s.ajo.get_reputation(&s.users[2]).circles_completed, 0);
    assert_eq!(s.ajo.get_reputation(&s.users[0]).circles_completed, 1);
    assert_eq!(s.token.balance(&s.ajo.address), 0);
}

#[test]
fn early_recipient_who_runs_is_covered_by_collateral() {
    let s = setup(3);
    let id = create(&s, 3, 0);
    s.ajo.join(&id, &s.users[1]);
    s.ajo.join(&id, &s.users[2]);
    for u in &s.users {
        s.ajo.contribute(&id, u);
    }
    // User 0 got the pot, then disappears for rounds 1 and 2.
    for _ in 1..3 {
        s.ajo.contribute(&id, &s.users[1]);
        s.ajo.contribute(&id, &s.users[2]);
        let deadline = s.ajo.get_circle(&id).round_deadline;
        s.env.ledger().with_mut(|l| l.timestamp = deadline + 1);
        s.ajo.close_round(&id);
    }
    // Users 1 and 2 each received a full pot.
    assert_eq!(s.token.balance(&s.users[1]), 10_000);
    assert_eq!(s.token.balance(&s.users[2]), 10_000);
    // Runner lost 2 contributions' worth of collateral.
    assert_eq!(s.ajo.get_member(&id, &s.users[0]).collateral_left, 0);
    assert_eq!(s.ajo.get_reputation(&s.users[0]).defaults, 2);
    assert_eq!(s.ajo.get_circle(&id).status, Status::Completed);
}

#[test]
fn cannot_pay_after_deadline_or_twice() {
    let s = setup(2);
    let id = create(&s, 2, 0);
    s.ajo.join(&id, &s.users[1]);
    s.ajo.contribute(&id, &s.users[0]);
    assert_eq!(
        s.ajo.try_contribute(&id, &s.users[0]),
        Err(Ok(Error::AlreadyPaid))
    );
    advance(&s.env, ROUND + 1);
    assert_eq!(
        s.ajo.try_contribute(&id, &s.users[1]),
        Err(Ok(Error::RoundOver))
    );
}

#[test]
fn join_rules() {
    let s = setup(4);
    let id = create(&s, 2, 0);
    assert_eq!(
        s.ajo.try_join(&id, &s.users[0]),
        Err(Ok(Error::AlreadyMember))
    );
    s.ajo.join(&id, &s.users[1]);
    assert_eq!(s.ajo.try_join(&id, &s.users[2]), Err(Ok(Error::NotOpen)));
    assert_eq!(
        s.ajo.try_contribute(&id, &s.users[3]),
        Err(Ok(Error::NotMember))
    );
    assert_eq!(s.ajo.try_join(&99, &s.users[2]), Err(Ok(Error::CircleNotFound)));
}

#[test]
fn reputation_gate() {
    let s = setup(3);
    // users 0 and 1 complete a circle.
    let first = create(&s, 2, 0);
    s.ajo.join(&first, &s.users[1]);
    for _ in 0..2 {
        s.ajo.contribute(&first, &s.users[0]);
        s.ajo.contribute(&first, &s.users[1]);
    }
    // Trusted circle requires 1 completed circle.
    let trusted = create(&s, 3, 1);
    assert_eq!(
        s.ajo.try_join(&trusted, &s.users[2]),
        Err(Ok(Error::ReputationTooLow))
    );
    s.ajo.join(&trusted, &s.users[1]);
}

#[test]
fn cancel_refunds_collateral() {
    let s = setup(3);
    let id = create(&s, 3, 0);
    s.ajo.join(&id, &s.users[1]);
    s.ajo.cancel(&id);
    assert_eq!(s.ajo.get_circle(&id).status, Status::Cancelled);
    assert_eq!(s.token.balance(&s.users[0]), 10_000);
    assert_eq!(s.token.balance(&s.users[1]), 10_000);
    assert_eq!(s.ajo.try_join(&id, &s.users[2]), Err(Ok(Error::NotOpen)));
}

#[test]
fn invalid_config_rejected() {
    let s = setup(1);
    let name = String::from_str(&s.env, "x");
    let bad = [(0i128, 0i128, 3u32, ROUND), (100, -1, 3, ROUND), (100, 0, 1, ROUND), (100, 0, 51, ROUND), (100, 0, 3, 0)];
    for (c, col, m, r) in bad {
        assert_eq!(
            s.ajo.try_create_circle(&s.users[0], &name, &s.token.address, &c, &col, &m, &r, &0),
            Err(Ok(Error::InvalidConfig))
        );
    }
}
