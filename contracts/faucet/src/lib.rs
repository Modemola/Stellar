//! # Test-dollar faucet
//!
//! Hands out a fixed amount of a testnet token so anyone (a judge, a tester)
//! can try Pause with no setup. The faucet contract is the token's admin, so
//! no issuer key is needed after deployment. Each address can claim once
//! per cooldown, and must sign for it. The total minted per day is capped, far
//! above what visitors use: whoever drains the cap stops every new visitor
//! until the next day, so it has to be out of reach for one person (see
//! `FAUCET` in scripts/deploy.mjs).
//!
//! `fund_vault` puts the test dollars straight into an owner's Pause vault
//! in one transaction, so a new user needs no trustline and no extra steps.
#![no_std]

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractimpl, contracttype, symbol_short,
    token::StellarAssetClient,
    vec, Address, Env, IntoVal,
};

#[cfg(test)]
mod test;

const DAY_LEDGERS: u32 = 17_280;
const DAY_SECS: u64 = 86_400;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    TooSoon = 1,
    CapReached = 2,
}

#[contractclient(name = "VaultClient")]
pub trait Vault {
    fn deposit(env: Env, from: Address, owner: Address, amount: i128);
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Vault,
    Amount,
    Cooldown,
    Cap,
    Minted,
    DayStart,
    MintedToday,
    Last(Address),
}

#[contract]
pub struct FaucetContract;

#[contractimpl]
impl FaucetContract {
    pub fn __constructor(
        env: Env,
        token: Address,
        vault: Address,
        amount: i128,
        cooldown: u64,
        cap: i128, // the most minted per day (a day starts at its first claim)
    ) {
        let s = env.storage().instance();
        s.set(&Key::Token, &token);
        s.set(&Key::Vault, &vault);
        s.set(&Key::Amount, &amount);
        s.set(&Key::Cooldown, &cooldown);
        s.set(&Key::Cap, &cap);
        s.set(&Key::Minted, &0i128);
    }

    /// Mint the faucet amount to `to`, who must ask for it themselves:
    /// otherwise anyone could use up somebody else's turn, or the day's limit
    /// in the name of addresses that don't exist. Returns the amount.
    pub fn claim(env: Env, to: Address) -> Result<i128, Error> {
        to.require_auth();
        let amount = Self::take(&env, &to)?;
        StellarAssetClient::new(&env, &Self::token(&env)).mint(&to, &amount);
        Ok(amount)
    }

    /// Mint the faucet amount straight into `owner`'s account in the Pause
    /// vault (the owner must have opened one). Returns the amount.
    pub fn fund_vault(env: Env, owner: Address) -> Result<i128, Error> {
        let amount = Self::take(&env, &owner)?;
        let token = Self::token(&env);
        let vault: Address = env.storage().instance().get(&Key::Vault).unwrap();
        let me = env.current_contract_address();
        StellarAssetClient::new(&env, &token).mint(&me, &amount);
        // The vault pulls the money from the faucet; authorise exactly that transfer.
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: token,
                    fn_name: symbol_short!("transfer"),
                    args: (me.clone(), vault.clone(), amount).into_val(&env),
                },
                sub_invocations: vec![&env],
            }),
        ]);
        VaultClient::new(&env, &vault).deposit(&me, &owner, &amount);
        Ok(amount)
    }

    /// Minted in the current day.
    pub fn minted_today(env: Env) -> i128 {
        let s = env.storage().instance();
        let start: u64 = s.get(&Key::DayStart).unwrap_or(0);
        if env.ledger().timestamp().saturating_sub(start) >= DAY_SECS {
            return 0;
        }
        s.get(&Key::MintedToday).unwrap_or(0)
    }

    /// Minted in total.
    pub fn minted(env: Env) -> i128 {
        env.storage().instance().get(&Key::Minted).unwrap()
    }

    fn token(env: &Env) -> Address {
        env.storage().instance().get(&Key::Token).unwrap()
    }

    /// Apply the cooldown and the daily cap; returns the amount to mint.
    fn take(env: &Env, who: &Address) -> Result<i128, Error> {
        let s = env.storage().instance();
        let amount: i128 = s.get(&Key::Amount).unwrap();
        let cooldown: u64 = s.get(&Key::Cooldown).unwrap();
        let cap: i128 = s.get(&Key::Cap).unwrap();
        let minted: i128 = s.get(&Key::Minted).unwrap();
        let now = env.ledger().timestamp();
        let key = Key::Last(who.clone());
        if let Some(last) = env.storage().temporary().get::<_, u64>(&key) {
            if now < last + cooldown {
                return Err(Error::TooSoon);
            }
        }
        let mut start: u64 = s.get(&Key::DayStart).unwrap_or(0);
        let mut today: i128 = s.get(&Key::MintedToday).unwrap_or(0);
        if now.saturating_sub(start) >= DAY_SECS {
            start = now;
            today = 0;
        }
        if today + amount > cap {
            return Err(Error::CapReached);
        }
        s.set(&Key::DayStart, &start);
        s.set(&Key::MintedToday, &(today + amount));
        s.set(&Key::Minted, &(minted.saturating_add(amount)));
        s.extend_ttl(DAY_LEDGERS * 29, DAY_LEDGERS * 30);
        env.storage().temporary().set(&key, &now);
        env.storage()
            .temporary()
            .extend_ttl(&key, DAY_LEDGERS, DAY_LEDGERS * 2);
        Ok(amount)
    }
}
