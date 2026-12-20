//! # Test-dollar faucet
//!
//! Hands out a fixed amount of a testnet token so anyone (a judge, a tester)
//! can try Pause with no setup. The faucet contract is the token's admin, so
//! no issuer secret is needed after deployment. Each address can claim once
//! per cooldown; the total ever minted is capped.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token::StellarAssetClient, Address, Env,
};

#[cfg(test)]
mod test;

const DAY_LEDGERS: u32 = 17_280;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    TooSoon = 1,
    CapReached = 2,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Amount,
    Cooldown,
    Cap,
    Minted,
    Last(Address),
}

#[contract]
pub struct FaucetContract;

#[contractimpl]
impl FaucetContract {
    pub fn __constructor(env: Env, token: Address, amount: i128, cooldown: u64, cap: i128) {
        let s = env.storage().instance();
        s.set(&Key::Token, &token);
        s.set(&Key::Amount, &amount);
        s.set(&Key::Cooldown, &cooldown);
        s.set(&Key::Cap, &cap);
        s.set(&Key::Minted, &0i128);
    }

    /// Mint the faucet amount to `to`. Returns the amount.
    pub fn claim(env: Env, to: Address) -> Result<i128, Error> {
        let s = env.storage().instance();
        let amount: i128 = s.get(&Key::Amount).unwrap();
        let cooldown: u64 = s.get(&Key::Cooldown).unwrap();
        let cap: i128 = s.get(&Key::Cap).unwrap();
        let minted: i128 = s.get(&Key::Minted).unwrap();
        let now = env.ledger().timestamp();
        let key = Key::Last(to.clone());
        if let Some(last) = env.storage().temporary().get::<_, u64>(&key) {
            if now < last + cooldown {
                return Err(Error::TooSoon);
            }
        }
        if minted + amount > cap {
            return Err(Error::CapReached);
        }
        s.set(&Key::Minted, &(minted + amount));
        s.extend_ttl(DAY_LEDGERS * 29, DAY_LEDGERS * 30);
        env.storage().temporary().set(&key, &now);
        env.storage()
            .temporary()
            .extend_ttl(&key, DAY_LEDGERS, DAY_LEDGERS * 2);
        let token: Address = s.get(&Key::Token).unwrap();
        StellarAssetClient::new(&env, &token).mint(&to, &amount);
        Ok(amount)
    }

    pub fn minted(env: Env) -> i128 {
        env.storage().instance().get(&Key::Minted).unwrap()
    }
}
