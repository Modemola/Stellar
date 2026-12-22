#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{
    storage::Instance as _, storage::Temporary as _, Address as _, Ledger,
};
use soroban_sdk::token::TokenClient;

struct T<'a> {
    env: Env,
    f: FaucetContractClient<'a>,
    tok: TokenClient<'a>,
    vault: vault::VaultContractClient<'a>,
}

fn setup(cap: i128) -> T<'static> {
    let env = Env::default();
    env.mock_all_auths();
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer.clone());
    let fw = env.register(firewall::FirewallContract, (issuer, 50i128, 0u64));
    let cfg = vault::Config {
        hold_short: 3600,
        hold_long: 86_400,
        settings_delay: 86_400,
        min_payments: 2,
        min_age: 7 * 86_400,
        min_stake: 200,
        max_reports: 3,
        max_vouches: 10,
        signal_window: 30 * 86_400,
    };
    let v = env.register(vault::VaultContract, (fw, sac.address(), cfg));
    let id = env.register(
        FaucetContract,
        (sac.address(), v.clone(), 2_000i128, 3_600u64, cap),
    );
    // Hand token admin to the faucet; the issuer key is no longer needed.
    StellarAssetClient::new(&env, &sac.address()).set_admin(&id);
    T {
        f: FaucetContractClient::new(&env, &id),
        tok: TokenClient::new(&env, &sac.address()),
        vault: vault::VaultContractClient::new(&env, &v),
        env,
    }
}

#[test]
fn claim_mints_and_respects_cooldown() {
    let t = setup(1_000_000);
    let a = Address::generate(&t.env);
    assert_eq!(t.f.claim(&a), 2_000);
    assert_eq!(t.tok.balance(&a), 2_000);
    assert_eq!(t.f.try_claim(&a), Err(Ok(Error::TooSoon)));
    t.env.ledger().with_mut(|l| l.timestamp += 3_600);
    t.f.claim(&a);
    assert_eq!(t.tok.balance(&a), 4_000);
}

#[test]
fn each_day_is_capped() {
    let t = setup(5_000);
    t.f.claim(&Address::generate(&t.env));
    t.f.claim(&Address::generate(&t.env));
    assert_eq!(
        t.f.try_claim(&Address::generate(&t.env)),
        Err(Ok(Error::CapReached))
    );
    assert_eq!(t.f.minted(), 4_000);
    assert_eq!(t.f.minted_today(), 4_000);
}

/// Review S2: draining the cap with fresh addresses only stops the faucet
/// until the next day (it used to be a lifetime cap).
#[test]
fn a_drained_faucet_works_again_the_next_day() {
    let t = setup(4_000);
    t.f.claim(&Address::generate(&t.env));
    t.f.claim(&Address::generate(&t.env));
    let judge = Address::generate(&t.env);
    assert_eq!(t.f.try_claim(&judge), Err(Ok(Error::CapReached)));
    t.env.ledger().with_mut(|l| l.timestamp += 86_400);
    assert_eq!(t.f.minted_today(), 0);
    assert_eq!(t.f.claim(&judge), 2_000);
    assert_eq!(t.f.minted(), 6_000);
}

#[test]
fn fund_vault_puts_dollars_straight_into_the_vault() {
    let t = setup(1_000_000);
    let mum = Address::generate(&t.env);
    t.vault.open(&mum);
    assert_eq!(t.f.fund_vault(&mum), 2_000);
    assert_eq!(t.vault.account(&mum).balance, 2_000);
    assert_eq!(t.tok.balance(&t.vault.address), 2_000);
    assert_eq!(t.tok.balance(&t.f.address), 0);
    assert_eq!(t.f.try_fund_vault(&mum), Err(Ok(Error::TooSoon)));
}

#[test]
fn fund_vault_needs_no_signature_from_anyone() {
    let t = setup(1_000_000);
    let mum = Address::generate(&t.env);
    t.vault.open(&mum);
    // Only the faucet's own contract authorisation is used.
    t.env.set_auths(&[]);
    t.f.fund_vault(&mum);
    assert_eq!(t.vault.account(&mum).balance, 2_000);
}

// ------------------------------- the clock, at a real-world time and ledger

/// A Tuesday in 2026 instead of the test clock's midnight in 1970.
const NOW: u64 = 1_797_948_000;

impl T<'_> {
    fn addr(&self) -> Address {
        Address::generate(&self.env)
    }
    /// Time passes and ledgers close, one every five seconds.
    fn skip(&self, secs: u64) {
        self.env.ledger().with_mut(|l| {
            l.timestamp += secs;
            l.sequence_number += (secs / 5) as u32;
        });
    }
}

fn setup_now(cap: i128) -> T<'static> {
    let t = setup(cap);
    t.skip(NOW % 5 + 5 * 1_000_000);
    t.env.ledger().with_mut(|l| l.timestamp = NOW);
    t
}

#[test]
fn the_cooldown_ends_after_exactly_an_hour() {
    let t = setup_now(1_000_000);
    let a = t.addr();
    t.f.claim(&a);
    assert_eq!(t.f.try_claim(&a), Err(Ok(Error::TooSoon)), "same ledger");
    t.skip(3_599);
    assert_eq!(t.f.try_claim(&a), Err(Ok(Error::TooSoon)));
    t.skip(1);
    assert_eq!(t.f.claim(&a), 2_000);
    // The hour starts again with the second claim.
    t.skip(3_599);
    assert_eq!(t.f.try_claim(&a), Err(Ok(Error::TooSoon)));
}

/// One person, one cooldown, whichever way the dollars arrive.
#[test]
fn claiming_and_funding_the_vault_share_one_cooldown() {
    let t = setup_now(1_000_000);
    let (a, b) = (t.addr(), t.addr());
    t.vault.open(&a);
    t.vault.open(&b);
    t.f.claim(&a);
    assert_eq!(t.f.try_fund_vault(&a), Err(Ok(Error::TooSoon)));
    t.f.fund_vault(&b);
    assert_eq!(t.f.try_claim(&b), Err(Ok(Error::TooSoon)));
    assert_eq!(t.f.minted_today(), 4_000, "both count towards the day");
}

/// A day starts at its first claim, lasts 24 hours, and is capped.
#[test]
fn the_cap_holds_all_day_and_not_longer() {
    let t = setup_now(4_000);
    assert_eq!(t.f.minted_today(), 0);
    t.f.claim(&t.addr());
    t.skip(12 * 3_600);
    t.f.claim(&t.addr());
    assert_eq!(t.f.minted_today(), 4_000);
    t.skip(12 * 3_600 - 1);
    assert_eq!(t.f.try_claim(&t.addr()), Err(Ok(Error::CapReached)));
    assert_eq!(t.f.minted_today(), 4_000);
    t.skip(1);
    assert_eq!(t.f.minted_today(), 0);
    t.f.claim(&t.addr());
    assert_eq!(t.f.minted_today(), 2_000, "the new day starts empty");
    t.f.claim(&t.addr());
    // The second day is as long as the first, and has the same cap.
    t.skip(86_399);
    assert_eq!(t.f.try_claim(&t.addr()), Err(Ok(Error::CapReached)));
    t.skip(1);
    t.f.claim(&t.addr());
    assert_eq!(t.f.minted(), 10_000);
}

/// Refused is refused: no cooldown starts and nothing counts for the day.
#[test]
fn a_refused_claim_costs_nothing() {
    let t = setup_now(4_000);
    let (a, late) = (t.addr(), t.addr());
    // No account in the vault yet: nothing is minted, and nothing used up.
    assert!(t.f.try_fund_vault(&a).is_err());
    assert_eq!((t.f.minted(), t.f.minted_today()), (0, 0));
    assert_eq!(t.tok.balance(&t.f.address), 0);
    t.f.claim(&a);
    t.f.claim(&t.addr());
    assert_eq!(t.f.try_claim(&late), Err(Ok(Error::CapReached)));
    t.skip(86_400);
    t.f.claim(&late);
}

/// The last claim is kept in temporary storage, which the network deletes.
/// It lives a day at least, 24 times longer than the cooldown.
#[test]
fn the_cooldown_is_never_forgotten_early() {
    let t = setup_now(1_000_000);
    let a = t.addr();
    let left = || {
        t.env.as_contract(&t.f.address, || {
            let key = Key::Last(a.clone());
            t.env.storage().temporary().get_ttl(&key)
        })
    };
    t.f.claim(&a);
    assert_eq!(left(), 2 * DAY_LEDGERS);
    // Claiming again and again never leaves less than a day.
    for _ in 0..30 {
        t.skip(3_600);
        t.f.claim(&a);
        assert!(left() >= DAY_LEDGERS);
        assert_eq!(t.f.try_claim(&a), Err(Ok(Error::TooSoon)));
    }
    // The faucet's own settings are kept for a month after each claim.
    let own = || {
        t.env
            .as_contract(&t.f.address, || t.env.storage().instance().get_ttl())
    };
    assert!(own() >= 29 * DAY_LEDGERS);
    t.skip(2 * 86_400);
    t.f.claim(&a);
    assert_eq!(own(), 30 * DAY_LEDGERS);
}

/// Nobody can use up another person's turn: with the web app a passkey
/// wallet's first deposit comes from here, and a stranger's `claim` for it
/// would have stopped its owner for an hour.
#[test]
fn nobody_can_claim_for_someone_else() {
    let t = setup_now(1_000_000);
    let ada = t.addr();
    t.vault.open(&ada);
    t.env.set_auths(&[]); // Ada signs nothing
    assert!(t.f.try_claim(&ada).is_err());
    assert_eq!(t.f.minted_today(), 0);
    // The faucet still fills a vault without a signature: that only helps.
    assert_eq!(t.f.fund_vault(&ada), 2_000);
}
