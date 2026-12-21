#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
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
