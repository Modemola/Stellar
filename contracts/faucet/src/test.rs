#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::token::TokenClient;

fn setup(cap: i128) -> (Env, FaucetContractClient<'static>, TokenClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let id = env.register(FaucetContract, (sac.address(), 2_000i128, 3_600u64, cap));
    // Hand token admin to the faucet; the issuer key is no longer needed.
    StellarAssetClient::new(&env, &sac.address()).set_admin(&id);
    (
        env.clone(),
        FaucetContractClient::new(&env, &id),
        TokenClient::new(&env, &sac.address()),
    )
}

#[test]
fn claim_mints_and_respects_cooldown() {
    let (env, f, tok) = setup(1_000_000);
    let a = Address::generate(&env);
    assert_eq!(f.claim(&a), 2_000);
    assert_eq!(tok.balance(&a), 2_000);
    assert_eq!(f.try_claim(&a), Err(Ok(Error::TooSoon)));
    env.ledger().with_mut(|l| l.timestamp += 3_600);
    f.claim(&a);
    assert_eq!(tok.balance(&a), 4_000);
}

#[test]
fn total_is_capped() {
    let (env, f, _) = setup(5_000);
    f.claim(&Address::generate(&env));
    f.claim(&Address::generate(&env));
    assert_eq!(
        f.try_claim(&Address::generate(&env)),
        Err(Ok(Error::CapReached))
    );
    assert_eq!(f.minted(), 4_000);
}
