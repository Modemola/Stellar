//! # Pocket: a second, separately written wallet on the same firewall
//!
//! Pocket stands in for **another wallet company** plugging into the shared
//! [firewall](../firewall). It is a different product from the Pause vault:
//! one person, no guardian. It uses only the firewall's public interface:
//! `check` before every payment, and `record_block` when its user reports a
//! paused payment as a scam. Because both wallets write to the same
//! registry, a scam reported in Pocket warns Pause users, and a block in
//! Pause warns Pocket users.
//!
//! * **clear**: sent at once;
//! * **caution**: waits `hold_short`; **danger**: waits `hold_long`;
//! * while it waits, the owner can **cancel** it (money back, nothing else)
//!   or **report** it (money back, and the network is warned); when the wait
//!   is over, anyone can release it to the recipient.
//!
//! Pocket's own anti-smear rules (each wallet the firewall's council
//! registers answers for its rules; these are Pocket's):
//! * a report warns the network only about an account **the network already
//!   doubts** when the report is made: new to the network, or already
//!   flagged. A payment paused only because it is large for this owner can
//!   be cancelled or reported, but that report warns nobody. So no one can
//!   use Pocket to smear a clean shop that families already pay;
//! * only an **established** owner's report counts: `min_payments` completed
//!   payments, and `min_stake` kept in Pocket for `min_age` seconds;
//! * each counted report keeps `min_stake` locked for `signal_window`, and an
//!   owner warns the network about at most `max_reports` accounts per window;
//! * the firewall stores a hash of the owner as both "family" and "decider",
//!   the same hash the Pause vault uses for a person, so someone with a Pause
//!   vault and a Pocket counts once, not twice.
//!
//! Money rules the tests prove: only the owner's signature spends, cancels,
//! reports or withdraws; a paused payment goes only to the recipient the
//! owner chose, or back to the owner; Pocket never holds less of the token
//! than what owners have plus what is paused. Pauses are numbered per owner, so
//! two people's payments landing in the same ledger never compete for a
//! number. No admin, no upgrade: the rules are fixed at deployment.
//!
//! Kept simpler than the Pause vault on purpose: a payment that is already
//! waiting isn't checked again when it is released, small payments aren't
//! added up, and only a new pause and a report are announced by event.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token,
    xdr::ToXdr, Address, BytesN, Env, Map, Vec,
};

#[cfg(test)]
mod test;

const DAY_LEDGERS: u32 = 17_280;
const TTL: u32 = 60 * DAY_LEDGERS;
const TTL_THRESHOLD: u32 = TTL - DAY_LEDGERS;
/// Open pauses per owner.
pub const MAX_HOLDS: u32 = 20;

// ------------------------------------------------------- firewall interface
// The firewall's public shapes, declared here: Pocket depends only on the
// interface, as another wallet company would.

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Level {
    Clear = 0,
    Caution = 1,
    Danger = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Verdict {
    pub level: Level,
    pub flags: u32,
    pub new_to_network: bool,
    pub unusual: bool,
    pub verified: bool,
}

#[contractclient(name = "FirewallClient")]
pub trait Firewall {
    fn check(env: Env, recipient: Address, amount: i128, typical: i128, balance: i128) -> Verdict;
    fn record_block(
        env: Env,
        vault: Address,
        recipient: Address,
        family: BytesN<32>,
        guardian: BytesN<32>,
        amount: i128,
    ) -> u32;
}

// -------------------------------------------------------------------- types

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NoAccount = 1,
    AccountExists = 2,
    BadAmount = 3,
    InsufficientFunds = 4,
    BadRecipient = 5,
    NoHold = 6,
    NotYet = 7,
    TooManyHolds = 8,
    /// `min_stake` stays in Pocket for a while after a counted report.
    StakeLocked = 9,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Seconds a caution payment waits.
    pub hold_short: u64,
    /// Seconds a danger payment waits.
    pub hold_long: u64,
    /// An owner's reports warn the network after this many completed
    /// payments...
    pub min_payments: u32,
    /// ...and this many seconds of keeping...
    pub min_age: u64,
    /// ...at least this much in Pocket.
    pub min_stake: i128,
    /// Accounts an owner can warn the network about per `signal_window`.
    pub max_reports: u32,
    /// Seconds for the report limit and the stake lock.
    pub signal_window: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Account {
    pub balance: i128,
    pub held: i128,
    pub payments: u32,
    pub opened_at: u64,
    /// Number for this owner's next pause.
    pub next: u32,
    pub holds: Vec<u32>,
    /// Whom this owner warned the network about lately, and when.
    pub reports: Map<Address, u64>,
    /// Since when at least `min_stake` has been in Pocket without a break
    /// (paused payments count: that money hasn't left).
    pub staked_since: Option<u64>,
    /// `min_stake` can't leave Pocket before this time (0: not locked).
    pub stake_until: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Hold {
    pub owner: Address,
    pub n: u32,
    pub to: Address,
    pub amount: i128,
    /// What the network said when the payment was made.
    pub verdict: Verdict,
    pub created_at: u64,
    pub release_at: u64,
}

/// What happened to a payment.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayResult {
    pub sent: bool,
    /// This owner's pause number, or 0 when sent at once.
    pub hold: u32,
    pub verdict: Verdict,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Firewall,
    Token,
    Config,
    Account(Address),
    Hold(Address, u32),
}

// ------------------------------------------------------------------- events

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Held {
    #[topic]
    pub owner: Address,
    pub hold: u32,
    pub to: Address,
    pub amount: i128,
    pub level: Level,
    pub release_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reported {
    #[topic]
    pub owner: Address,
    #[topic]
    pub to: Address,
    pub hold: u32,
    /// The recipient's active flag count, or 0 if this report warned nobody.
    pub flags: u32,
}

// ----------------------------------------------------------------- contract

#[contract]
pub struct PocketContract;

#[contractimpl]
impl PocketContract {
    pub fn __constructor(env: Env, firewall: Address, token: Address, config: Config) {
        let s = env.storage().instance();
        s.set(&Key::Firewall, &firewall);
        s.set(&Key::Token, &token);
        s.set(&Key::Config, &config);
    }

    pub fn open(env: Env, owner: Address) -> Result<(), Error> {
        owner.require_auth();
        if env.storage().persistent().has(&Key::Account(owner.clone())) {
            return Err(Error::AccountExists);
        }
        let mut acct = Account {
            balance: 0,
            held: 0,
            payments: 0,
            opened_at: env.ledger().timestamp(),
            next: 1,
            holds: Vec::new(&env),
            reports: Map::new(&env),
            staked_since: None,
            stake_until: 0,
        };
        Self::save(&env, &owner, &mut acct);
        Ok(())
    }

    pub fn deposit(env: Env, owner: Address, amount: i128) -> Result<(), Error> {
        owner.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        let mut acct = Self::load(&env, &owner)?;
        Self::token(&env).transfer(&owner, env.current_contract_address(), &amount);
        acct.balance += amount;
        Self::save(&env, &owner, &mut acct);
        Ok(())
    }

    pub fn withdraw(env: Env, owner: Address, amount: i128) -> Result<(), Error> {
        owner.require_auth();
        let mut acct = Self::load(&env, &owner)?;
        Self::spendable(&env, &acct, amount)?;
        acct.balance -= amount;
        Self::save(&env, &owner, &mut acct);
        Self::token(&env).transfer(&env.current_contract_address(), &owner, &amount);
        Ok(())
    }

    /// Pay `to`. The network's verdict decides whether it goes at once or
    /// waits (and for how long).
    pub fn pay(env: Env, owner: Address, to: Address, amount: i128) -> Result<PayResult, Error> {
        owner.require_auth();
        if to == owner || to == env.current_contract_address() {
            return Err(Error::BadRecipient);
        }
        let mut acct = Self::load(&env, &owner)?;
        Self::spendable(&env, &acct, amount)?;
        // Pocket keeps no payment history beyond a count, so it passes no
        // "typical" amount; the balance lets the firewall spot "send it all".
        let verdict = Self::firewall(&env).check(&to, &amount, &0, &acct.balance);
        acct.balance -= amount;
        if verdict.level == Level::Clear {
            acct.payments += 1;
            Self::save(&env, &owner, &mut acct);
            Self::token(&env).transfer(&env.current_contract_address(), &to, &amount);
            return Ok(PayResult {
                sent: true,
                hold: 0,
                verdict,
            });
        }
        if acct.holds.len() >= MAX_HOLDS {
            return Err(Error::TooManyHolds);
        }
        let cfg = Self::config(&env);
        let wait = if verdict.level == Level::Danger {
            cfg.hold_long
        } else {
            cfg.hold_short
        };
        let now = env.ledger().timestamp();
        let n = acct.next;
        acct.next += 1;
        acct.held += amount;
        acct.holds.push_back(n);
        Self::save(&env, &owner, &mut acct);
        let hold = Hold {
            owner: owner.clone(),
            n,
            to: to.clone(),
            amount,
            verdict: verdict.clone(),
            created_at: now,
            release_at: now + wait,
        };
        let key = Key::Hold(owner.clone(), n);
        env.storage().persistent().set(&key, &hold);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
        Held {
            owner,
            hold: n,
            to,
            amount,
            level: verdict.level,
            release_at: hold.release_at,
        }
        .publish(&env);
        Ok(PayResult {
            sent: false,
            hold: n,
            verdict,
        })
    }

    /// The owner changes their mind: the money comes back, nothing else.
    pub fn cancel(env: Env, owner: Address, hold: u32) -> Result<(), Error> {
        owner.require_auth();
        let h = Self::get_hold(&env, &owner, hold)?;
        Self::close(&env, &h, false)?;
        Ok(())
    }

    /// The owner says this was a scam: the money comes back and, if the
    /// rules above allow, every wallet using the firewall is warned.
    /// Returns the recipient's active flag count (0 if no warning was added).
    pub fn report(env: Env, owner: Address, hold: u32) -> Result<u32, Error> {
        owner.require_auth();
        let h = Self::get_hold(&env, &owner, hold)?;
        let mut acct = Self::close(&env, &h, false)?;
        let cfg = Self::config(&env);
        let now = env.ledger().timestamp();
        acct.reports = Self::recent(&env, &acct.reports, now, cfg.signal_window);
        // Asked again now: families may have come to know the shop since.
        let doubted = matches!(
            Self::firewall(&env).try_check(&h.to, &h.amount, &0, &0),
            Ok(Ok(v)) if v.new_to_network || v.flags > 0
        );
        // The same scammer trying again doesn't use up another report.
        let room = acct.reports.len() < cfg.max_reports || acct.reports.contains_key(h.to.clone());
        let mut flags = 0;
        if doubted && Self::established(&env, &acct) && room {
            let me = Self::hash(&env, &owner);
            // A firewall refusal (e.g. under its minimum amount) must never
            // stop the money going back to the owner.
            if let Ok(Ok(n)) = Self::firewall(&env).try_record_block(
                &env.current_contract_address(),
                &h.to,
                &me,
                &me,
                &h.amount,
            ) {
                flags = n;
                acct.reports.set(h.to.clone(), now);
                acct.stake_until = now + cfg.signal_window;
                Self::save(&env, &owner, &mut acct);
            }
        }
        Reported {
            owner,
            to: h.to,
            hold,
            flags,
        }
        .publish(&env);
        Ok(flags)
    }

    /// Anyone can send a paused payment on to its recipient once the wait
    /// is over.
    pub fn release(env: Env, owner: Address, hold: u32) -> Result<(), Error> {
        let h = Self::get_hold(&env, &owner, hold)?;
        if env.ledger().timestamp() < h.release_at {
            return Err(Error::NotYet);
        }
        Self::close(&env, &h, true)?;
        Ok(())
    }

    // ---------------------------------------------------------------- views

    pub fn account(env: Env, owner: Address) -> Result<Account, Error> {
        Self::load(&env, &owner)
    }

    pub fn hold(env: Env, owner: Address, hold: u32) -> Result<Hold, Error> {
        Self::get_hold(&env, &owner, hold)
    }

    pub fn get_config(env: Env) -> Config {
        Self::config(&env)
    }

    pub fn firewall_id(env: Env) -> Address {
        env.storage().instance().get(&Key::Firewall).unwrap()
    }

    pub fn token_id(env: Env) -> Address {
        env.storage().instance().get(&Key::Token).unwrap()
    }

    // ------------------------------------------------------------ internals

    fn config(env: &Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }

    fn token(env: &Env) -> token::Client<'_> {
        token::Client::new(env, &Self::token_id(env.clone()))
    }

    fn firewall(env: &Env) -> FirewallClient<'_> {
        FirewallClient::new(env, &Self::firewall_id(env.clone()))
    }

    fn load(env: &Env, owner: &Address) -> Result<Account, Error> {
        env.storage()
            .persistent()
            .get(&Key::Account(owner.clone()))
            .ok_or(Error::NoAccount)
    }

    fn save(env: &Env, owner: &Address, acct: &mut Account) {
        // The stake's age: a stake that left starts again when it comes back.
        acct.staked_since = if acct.balance + acct.held < Self::config(env).min_stake {
            None
        } else {
            acct.staked_since.or(Some(env.ledger().timestamp()))
        };
        let key = Key::Account(owner.clone());
        env.storage().persistent().set(&key, &*acct);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
        env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL);
    }

    fn get_hold(env: &Env, owner: &Address, n: u32) -> Result<Hold, Error> {
        env.storage()
            .persistent()
            .get(&Key::Hold(owner.clone(), n))
            .ok_or(Error::NoHold)
    }

    /// Settle a pause: to the recipient (`send`) or back to the owner, whose
    /// account it returns.
    fn close(env: &Env, h: &Hold, send: bool) -> Result<Account, Error> {
        let mut acct = Self::load(env, &h.owner)?;
        acct.held -= h.amount;
        if let Some(i) = acct.holds.first_index_of(h.n) {
            acct.holds.remove(i);
        }
        if send {
            acct.payments += 1;
        } else {
            acct.balance += h.amount;
        }
        Self::save(env, &h.owner, &mut acct);
        env.storage()
            .persistent()
            .remove(&Key::Hold(h.owner.clone(), h.n));
        if send {
            Self::token(env).transfer(&env.current_contract_address(), &h.to, &h.amount);
        }
        Ok(acct)
    }

    /// Can `amount` leave the owner's balance now?
    fn spendable(env: &Env, acct: &Account, amount: i128) -> Result<(), Error> {
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount > acct.balance {
            return Err(Error::InsufficientFunds);
        }
        if env.ledger().timestamp() < acct.stake_until
            && acct.balance - amount < Self::config(env).min_stake
        {
            return Err(Error::StakeLocked);
        }
        Ok(())
    }

    fn established(env: &Env, acct: &Account) -> bool {
        let cfg = Self::config(env);
        let now = env.ledger().timestamp();
        acct.payments >= cfg.min_payments
            && acct.balance >= cfg.min_stake
            && acct
                .staked_since
                .is_some_and(|since| now.saturating_sub(since) >= cfg.min_age)
    }

    /// Entries still inside the window.
    fn recent(env: &Env, all: &Map<Address, u64>, now: u64, window: u64) -> Map<Address, u64> {
        let mut out = Map::new(env);
        for (who, at) in all.iter() {
            if now.saturating_sub(at) < window {
                out.set(who, at);
            }
        }
        out
    }

    /// What the firewall stores instead of an address: the same hash the
    /// Pause vault uses, so one person counts once across both wallets.
    fn hash(env: &Env, who: &Address) -> BytesN<32> {
        env.crypto().sha256(&who.clone().to_xdr(env)).into()
    }
}
