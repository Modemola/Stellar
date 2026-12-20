//! # Pause firewall: shared, hard-to-fake scam signals for every Stellar wallet
//!
//! Any wallet or payment company can call [`FirewallContract::check`] before a
//! payment and get a [`Verdict`]: clear, caution or danger, with the reasons.
//!
//! Signals can't be added by just anyone:
//! * Only **registered vaults** can record a block, and a vault does so only
//!   when a guardian blocked a real, escrowed payment from an established
//!   family (see the `vault` contract).
//! * Each family counts **once** per recipient, and a flag **fades** after 30
//!   days.
//! * Flags only ever cause a **pause**, never a block: the worst a flag storm
//!   can do to an honest recipient is delay payments, with the reason shown.
//! * A recipient **verified** by a registered attester (e.g. a licensed payment
//!   company) is capped at caution.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, Env, Vec,
};

#[cfg(test)]
mod test;

/// A flag counts for 30 days.
pub const WINDOW_SECS: u64 = 30 * 24 * 3600;
/// Distinct families needed for a danger verdict.
pub const DANGER_FLAGS: u32 = 3;
/// Blocks kept per recipient (oldest dropped first).
pub const MAX_BLOCKS: u32 = 32;
/// Recipients kept in the public "recently flagged" radar list.
pub const RADAR_MAX: u32 = 20;

const DAY_LEDGERS: u32 = 17_280;
const TTL: u32 = 60 * DAY_LEDGERS;
const TTL_THRESHOLD: u32 = TTL - DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotVault = 1,
    NotAttester = 2,
    AmountTooSmall = 3,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Level {
    /// Send now.
    Clear = 0,
    /// Short pause and a warning.
    Caution = 1,
    /// Long pause; the guardian is alerted.
    Danger = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Verdict {
    pub level: Level,
    /// Distinct families who blocked payments to this recipient in the window.
    pub flags: u32,
    /// The recipient has never received a completed payment through Pause.
    pub new_to_network: bool,
    /// The amount is large for this payer (over 3x typical, or over half the balance).
    pub unusual: bool,
    /// The recipient is verified by a registered attester.
    pub verified: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Block {
    pub family: Address,
    pub at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recipient {
    pub blocks: Vec<Block>,
    pub successes: u32,
    pub verified: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RadarEntry {
    pub recipient: Address,
    pub flags: u32,
    pub last_at: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    MinAmount,
    Vault(Address),
    Attester(Address),
    Recipient(Address),
    Radar,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Flagged {
    #[topic]
    pub recipient: Address,
    pub family: Address,
    pub flags: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Verified {
    #[topic]
    pub recipient: Address,
    pub attester: Address,
    pub verified: bool,
}

#[contract]
pub struct FirewallContract;

#[contractimpl]
impl FirewallContract {
    /// `min_amount`: smallest escrowed payment whose block can create a flag
    /// (in the token's smallest units), so flags can't be made with dust.
    pub fn __constructor(env: Env, admin: Address, min_amount: i128) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::MinAmount, &min_amount);
        env.storage()
            .instance()
            .set(&Key::Radar, &Vec::<Address>::new(&env));
    }

    // ----------------------------------------------------------- governance

    pub fn set_vault(env: Env, vault: Address, allowed: bool) {
        Self::admin(&env).require_auth();
        Self::set_flag(&env, Key::Vault(vault), allowed);
    }

    pub fn set_attester(env: Env, attester: Address, allowed: bool) {
        Self::admin(&env).require_auth();
        Self::set_flag(&env, Key::Attester(attester), allowed);
    }

    pub fn is_vault(env: Env, vault: Address) -> bool {
        env.storage().persistent().has(&Key::Vault(vault))
    }

    // -------------------------------------------------------------- signals

    /// Called by a registered vault when a guardian blocks an escrowed
    /// payment. `family` is the vault owner whose payment was blocked; the
    /// vault only reports established families.
    pub fn record_block(
        env: Env,
        vault: Address,
        recipient: Address,
        family: Address,
        amount: i128,
    ) -> Result<u32, Error> {
        vault.require_auth();
        if !Self::is_vault(env.clone(), vault) {
            return Err(Error::NotVault);
        }
        let min: i128 = env.storage().instance().get(&Key::MinAmount).unwrap_or(0);
        if amount < min {
            return Err(Error::AmountTooSmall);
        }
        let now = env.ledger().timestamp();
        let mut r = Self::load(&env, &recipient);
        r.blocks = Self::active(&env, &r.blocks, now);
        // One family counts once; a repeat block refreshes its date.
        let mut found = None;
        for (i, b) in r.blocks.iter().enumerate() {
            if b.family == family {
                found = Some(i as u32);
            }
        }
        if let Some(i) = found {
            r.blocks.remove(i);
        }
        r.blocks.push_back(Block {
            family: family.clone(),
            at: now,
        });
        while r.blocks.len() > MAX_BLOCKS {
            r.blocks.pop_front();
        }
        let flags = r.blocks.len();
        Self::save(&env, &recipient, &r);
        Self::bump_radar(&env, &recipient);
        Flagged {
            recipient,
            family,
            flags,
        }
        .publish(&env);
        Ok(flags)
    }

    /// Called by a registered vault when a payment completes unblocked.
    pub fn record_success(env: Env, vault: Address, recipient: Address) -> Result<(), Error> {
        vault.require_auth();
        if !Self::is_vault(env.clone(), vault) {
            return Err(Error::NotVault);
        }
        let mut r = Self::load(&env, &recipient);
        r.successes = r.successes.saturating_add(1);
        Self::save(&env, &recipient, &r);
        Ok(())
    }

    /// A registered attester (e.g. a licensed payment company) vouches for a
    /// recipient. Verified recipients are never paused for longer than caution.
    pub fn set_verified(
        env: Env,
        attester: Address,
        recipient: Address,
        verified: bool,
    ) -> Result<(), Error> {
        attester.require_auth();
        if !env
            .storage()
            .persistent()
            .has(&Key::Attester(attester.clone()))
        {
            return Err(Error::NotAttester);
        }
        let mut r = Self::load(&env, &recipient);
        r.verified = verified;
        Self::save(&env, &recipient, &r);
        Verified {
            recipient,
            attester,
            verified,
        }
        .publish(&env);
        Ok(())
    }

    // ---------------------------------------------------------------- reads

    /// The verdict for paying `amount` to `recipient`. `typical` and `balance`
    /// describe the payer (pass 0 if unknown).
    pub fn check(
        env: Env,
        recipient: Address,
        amount: i128,
        typical: i128,
        balance: i128,
    ) -> Verdict {
        let r = Self::load(&env, &recipient);
        let flags = Self::active(&env, &r.blocks, env.ledger().timestamp()).len();
        let new_to_network = r.successes == 0;
        let unusual = (typical > 0 && amount > typical.saturating_mul(3))
            || (balance > 0 && amount.saturating_mul(2) > balance);
        let mut level = if flags >= DANGER_FLAGS {
            Level::Danger
        } else if flags >= 1 {
            Level::Caution
        } else if new_to_network && unusual {
            Level::Danger
        } else if unusual {
            Level::Caution
        } else {
            Level::Clear
        };
        if r.verified && level == Level::Danger {
            level = Level::Caution;
        }
        Verdict {
            level,
            flags,
            new_to_network,
            unusual,
            verified: r.verified,
        }
    }

    /// Active flags for a recipient.
    pub fn flags(env: Env, recipient: Address) -> u32 {
        let r = Self::load(&env, &recipient);
        Self::active(&env, &r.blocks, env.ledger().timestamp()).len()
    }

    pub fn recipient(env: Env, recipient: Address) -> Recipient {
        Self::load(&env, &recipient)
    }

    /// Recently flagged recipients with their active flag counts, newest first.
    pub fn radar(env: Env) -> Vec<RadarEntry> {
        let now = env.ledger().timestamp();
        let list: Vec<Address> = env
            .storage()
            .instance()
            .get(&Key::Radar)
            .unwrap_or(Vec::new(&env));
        let mut out = Vec::new(&env);
        for a in list.iter() {
            let r = Self::load(&env, &a);
            let active = Self::active(&env, &r.blocks, now);
            if active.is_empty() {
                continue;
            }
            out.push_back(RadarEntry {
                recipient: a,
                flags: active.len(),
                last_at: active.last().map(|b| b.at).unwrap_or(0),
            });
        }
        out
    }

    // ------------------------------------------------------------ internals

    fn admin(env: &Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }

    fn set_flag(env: &Env, key: Key, on: bool) {
        if on {
            env.storage().persistent().set(&key, &true);
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL);
        } else {
            env.storage().persistent().remove(&key);
        }
    }

    fn active(env: &Env, blocks: &Vec<Block>, now: u64) -> Vec<Block> {
        let mut out = Vec::new(env);
        for b in blocks.iter() {
            if now.saturating_sub(b.at) < WINDOW_SECS {
                out.push_back(b);
            }
        }
        out
    }

    fn bump_radar(env: &Env, recipient: &Address) {
        let mut list: Vec<Address> = env
            .storage()
            .instance()
            .get(&Key::Radar)
            .unwrap_or(Vec::new(env));
        if let Some(i) = list.first_index_of(recipient) {
            list.remove(i);
        }
        list.push_front(recipient.clone());
        while list.len() > RADAR_MAX {
            list.pop_back();
        }
        env.storage().instance().set(&Key::Radar, &list);
        env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL);
    }

    fn load(env: &Env, recipient: &Address) -> Recipient {
        env.storage()
            .persistent()
            .get(&Key::Recipient(recipient.clone()))
            .unwrap_or(Recipient {
                blocks: Vec::new(env),
                successes: 0,
                verified: false,
            })
    }

    fn save(env: &Env, recipient: &Address, r: &Recipient) {
        let key = Key::Recipient(recipient.clone());
        env.storage().persistent().set(&key, r);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
    }
}
