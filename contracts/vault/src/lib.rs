//! # Pause vault: money with a pause button, driven by the network
//!
//! People keep money here. When they pay someone, the vault asks the shared
//! [firewall](../firewall) for a verdict:
//!
//! * **clear**: sent at once;
//! * **caution**: held for a short time (default 1 hour); the owner can undo;
//! * **danger**: held longer (default 24 hours); the guardian is alerted and
//!   can block (money returns to the owner) or approve early.
//!
//! Nobody acting means the payment goes through when the timer ends: the
//! owner stays in charge of their own money.
//!
//! When a guardian blocks a real payment from an established family, the
//! vault reports it to the firewall, so every wallet on Stellar is warned.
//!
//! Safety rules the tests prove:
//! * a guardian can never move money to anyone the owner didn't choose, and
//!   can't approve a payment to themselves;
//! * the token balance of the vault always equals what owners have plus what
//!   is held;
//! * a large withdrawal (over half the balance) is held like a risky payment,
//!   so "move it to a safe account" scams don't bypass the pause. "Large" is
//!   judged on everything sent out in the last 24 hours, so splitting it into
//!   halves doesn't help;
//! * a family's block warns the network at most `max_reports` times per
//!   `signal_window`, and each counted block keeps `min_stake` locked in the
//!   vault for that window: smearing honest recipients ties up one real stake
//!   per family, and one family can't smear an unlimited number;
//! * a family vouches for at most `max_vouches` new recipients per window;
//! * while there is a guardian, weakening changes (new guardian, removing the
//!   guardian) wait out a delay, and the guardian sees them. A trusted payee
//!   always waits the delay, guardian or not. The guardian can approve them
//!   early but can't veto them forever;
//! * a guardian can't approve anything early until they have held the role
//!   for the same delay, so a scammer posing as a helper can't use the role
//!   to wave money out (they can still block, which only returns money);
//! * the guardian can object once to a pending change, which then waits one
//!   more delay: time to talk the owner out of a scam, never a veto;
//! * a trusted payee skips the short pause, never a danger pause entirely;
//! * the rules are fixed at deployment: the vault has no admin and can't be
//!   upgraded.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token,
    xdr::ToXdr, Address, BytesN, Env, Vec,
};

#[cfg(test)]
mod props;
#[cfg(test)]
mod test;

const DAY_LEDGERS: u32 = 17_280;
const TTL: u32 = 60 * DAY_LEDGERS;
const TTL_THRESHOLD: u32 = TTL - DAY_LEDGERS;
/// Large withdrawals and payments are judged on what left in this window.
const OUTFLOW_WINDOW: u64 = 24 * 3600;
/// Trusted payees per owner.
pub const MAX_TRUSTED: u32 = 20;
/// Open holds per owner.
pub const MAX_HOLDS: u32 = 20;

// ------------------------------------------------------- firewall interface
// The same shapes as the `firewall` contract; kept here so the vault wasm
// doesn't embed the firewall's code.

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
    fn record_success(
        env: Env,
        vault: Address,
        recipient: Address,
        family: BytesN<32>,
        guardian: BytesN<32>,
        amount: i128,
    ) -> bool;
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
    NotGuardian = 7,
    NotYet = 8,
    TooManyHolds = 9,
    TooManyTrusted = 10,
    NoChange = 11,
    ChangePending = 12,
    GuardianIsRecipient = 13,
    BadGuardian = 14,
    /// The family's stake is locked after a block that warned the network.
    StakeLocked = 15,
    /// A guardian can't rush anything through until they have been the
    /// guardian for `settings_delay`.
    GuardianTooNew = 16,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Seconds a caution payment waits.
    pub hold_short: u64,
    /// Seconds a danger payment or large withdrawal waits.
    pub hold_long: u64,
    /// Seconds a weakening settings change waits while there is a guardian.
    pub settings_delay: u64,
    /// An owner is "established" (their guardian's blocks create network
    /// flags) after this many completed payments...
    pub min_payments: u32,
    /// ...and this many seconds since opening...
    pub min_age: u64,
    /// ...while keeping at least this much in the vault (not counting the
    /// payment being blocked). After a counted block it stays locked for
    /// `signal_window`, so every sock-puppet family ties up real money.
    pub min_stake: i128,
    /// Counted blocks (network warnings) per family per `signal_window`.
    pub max_reports: u32,
    /// New recipients a family can vouch for per `signal_window`.
    pub max_vouches: u32,
    /// Seconds for the two limits above and the stake lock (30 days for real).
    pub signal_window: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Account {
    pub guardian: Option<Address>,
    pub balance: i128,
    pub held: i128,
    /// Running average of completed payment sizes.
    pub typical: i128,
    pub payments: u32,
    pub opened_at: u64,
    pub trusted: Vec<Address>,
    pub holds: Vec<u64>,
    /// When this family's recent counted blocks happened (inside the window).
    pub reports: Vec<u64>,
    /// When this family's recent vouches happened (inside the window).
    pub vouches: Vec<u64>,
    /// `min_stake` can't be spent before this time (0: not locked).
    pub stake_until: u64,
    /// Rolling 24h outflow: start of the window, the balance then, and what
    /// has gone out (sent or held) since.
    pub out_since: u64,
    pub out_base: i128,
    pub out_total: i128,
    /// When the current guardian took the role.
    pub guardian_since: u64,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum HoldKind {
    Payment = 0,
    Withdrawal = 1,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Hold {
    pub id: u64,
    pub owner: Address,
    pub to: Address,
    pub amount: i128,
    pub kind: HoldKind,
    pub level: Level,
    pub flags: u32,
    pub new_to_network: bool,
    pub unusual: bool,
    pub created_at: u64,
    pub release_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Change {
    /// Set, replace or (with None) remove the guardian.
    Guardian(Option<Address>),
    Trust(Address),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingChange {
    pub change: Change,
    pub ready_at: u64,
    /// The current guardian agreed early.
    pub approved: bool,
    /// The current guardian asked for more time (once per change).
    pub objected: bool,
}

/// What happened to a payment.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayResult {
    pub sent: bool,
    /// Hold id, or 0 when sent at once.
    pub hold_id: u64,
    pub verdict: Verdict,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Firewall,
    Token,
    Config,
    NextId,
    Account(Address),
    Hold(u64),
    Pending(Address),
    Guarding(Address),
}

// ------------------------------------------------------------------- events

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub owner: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
    pub hold_id: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Held {
    #[topic]
    pub owner: Address,
    #[topic]
    pub guardian: Option<Address>,
    pub hold_id: u64,
    pub to: Address,
    pub amount: i128,
    pub level: Level,
    pub release_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Stopped {
    #[topic]
    pub owner: Address,
    pub hold_id: u64,
    pub by_guardian: bool,
    /// Active network flags on the recipient after this block (0 if not reported).
    pub flags: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChangeProposed {
    #[topic]
    pub owner: Address,
    pub change: Change,
    pub ready_at: u64,
}

/// A pending change was withdrawn by the owner or agreed early by the guardian.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChangeUpdated {
    #[topic]
    pub owner: Address,
    pub cancelled: bool,
    pub approved: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChangeApplied {
    #[topic]
    pub owner: Address,
    pub change: Change,
}

// ----------------------------------------------------------------- contract

#[contract]
pub struct VaultContract;

#[contractimpl]
impl VaultContract {
    /// The rules are fixed here, forever: there is no admin and no upgrade,
    /// so nobody (including the people who deployed it) can shorten the
    /// pauses or switch off the safety checks later.
    pub fn __constructor(env: Env, firewall: Address, token: Address, config: Config) {
        let s = env.storage().instance();
        s.set(&Key::Firewall, &firewall);
        s.set(&Key::Token, &token);
        s.set(&Key::Config, &config);
        s.set(&Key::NextId, &1u64);
    }

    // ------------------------------------------------------------ accounts

    pub fn open(env: Env, owner: Address) -> Result<(), Error> {
        owner.require_auth();
        if env.storage().persistent().has(&Key::Account(owner.clone())) {
            return Err(Error::AccountExists);
        }
        let acct = Account {
            guardian: None,
            balance: 0,
            held: 0,
            typical: 0,
            payments: 0,
            opened_at: env.ledger().timestamp(),
            trusted: Vec::new(&env),
            holds: Vec::new(&env),
            reports: Vec::new(&env),
            vouches: Vec::new(&env),
            stake_until: 0,
            out_since: 0,
            out_base: 0,
            out_total: 0,
            guardian_since: 0,
        };
        Self::save(&env, &owner, &acct);
        Ok(())
    }

    pub fn deposit(env: Env, from: Address, owner: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        let mut acct = Self::load(&env, &owner)?;
        Self::token(&env).transfer(&from, env.current_contract_address(), &amount);
        acct.balance += amount;
        Self::save(&env, &owner, &acct);
        Ok(())
    }

    // ------------------------------------------------------------ payments

    pub fn pay(env: Env, owner: Address, to: Address, amount: i128) -> Result<PayResult, Error> {
        owner.require_auth();
        let mut acct = Self::load(&env, &owner)?;
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount > acct.balance {
            return Err(Error::InsufficientFunds);
        }
        if to == owner || to == env.current_contract_address() {
            return Err(Error::BadRecipient);
        }
        Self::check_stake(&env, &acct, amount)?;
        let mut verdict = Self::firewall(&env).check(&to, &amount, &acct.typical, &acct.balance);
        // Splitting a large payment into halves must not make it look small:
        // judge it on everything sent out in the last 24 hours too.
        if Self::outflow_is_large(&env, &mut acct, amount) && !verdict.unusual {
            verdict.unusual = true;
            let by_amount = if verdict.new_to_network {
                Level::Danger
            } else {
                Level::Caution
            };
            if by_amount > verdict.level {
                verdict.level = by_amount;
            }
            if verdict.verified && verdict.level == Level::Danger {
                verdict.level = Level::Caution;
            }
        }
        acct.out_total += amount;
        // Trusted payees skip the pause, unless the network has flagged them.
        let trusted = acct.trusted.contains(&to) && verdict.flags == 0;
        let cfg = Self::config(&env);
        // A trusted payee skips the short pause, but a danger verdict (e.g.
        // most of the balance at once) still waits the short pause.
        let wait = match (trusted, verdict.level) {
            (_, Level::Clear) | (true, Level::Caution) => 0,
            (true, Level::Danger) | (false, Level::Caution) => cfg.hold_short,
            (false, Level::Danger) => cfg.hold_long,
        };
        acct.balance -= amount;
        if wait == 0 {
            Self::save(&env, &owner, &acct);
            Self::complete(&env, &owner, &to, amount, 0);
            return Ok(PayResult {
                sent: true,
                hold_id: 0,
                verdict,
            });
        }
        let hold = Self::new_hold(
            &env,
            &owner,
            &mut acct,
            &to,
            amount,
            HoldKind::Payment,
            &verdict,
            wait,
        )?;
        Ok(PayResult {
            sent: false,
            hold_id: hold,
            verdict,
        })
    }

    /// Take money out to the owner's own address. Large withdrawals (over
    /// half the balance) are held like a danger payment while a guardian is
    /// set, so "move it somewhere safe" scams can't skip the pause.
    pub fn withdraw(env: Env, owner: Address, amount: i128) -> Result<PayResult, Error> {
        owner.require_auth();
        let mut acct = Self::load(&env, &owner)?;
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount > acct.balance {
            return Err(Error::InsufficientFunds);
        }
        Self::check_stake(&env, &acct, amount)?;
        let large = Self::outflow_is_large(&env, &mut acct, amount);
        acct.out_total += amount;
        let verdict = Verdict {
            level: if large { Level::Danger } else { Level::Clear },
            flags: 0,
            new_to_network: false,
            unusual: large,
            verified: false,
        };
        acct.balance -= amount;
        if !large || acct.guardian.is_none() {
            Self::save(&env, &owner, &acct);
            Self::token(&env).transfer(&env.current_contract_address(), &owner, &amount);
            Paid {
                owner: owner.clone(),
                to: owner,
                amount,
                hold_id: 0,
            }
            .publish(&env);
            return Ok(PayResult {
                sent: true,
                hold_id: 0,
                verdict,
            });
        }
        let wait = Self::config(&env).hold_long;
        let to = owner.clone();
        let hold = Self::new_hold(
            &env,
            &owner,
            &mut acct,
            &to,
            amount,
            HoldKind::Withdrawal,
            &verdict,
            wait,
        )?;
        Ok(PayResult {
            sent: false,
            hold_id: hold,
            verdict,
        })
    }

    /// The owner changes their mind: the money comes back.
    pub fn cancel(env: Env, owner: Address, hold_id: u64) -> Result<(), Error> {
        owner.require_auth();
        let hold = Self::get_hold(&env, hold_id)?;
        if hold.owner != owner {
            return Err(Error::NoHold);
        }
        Self::refund(&env, &hold);
        Stopped {
            owner,
            hold_id,
            by_guardian: false,
            flags: 0,
        }
        .publish(&env);
        Ok(())
    }

    /// The guardian stops a held payment: the money returns to the owner,
    /// and (for an established family) every wallet is warned about the
    /// recipient. Returns the recipient's active flag count (0 if not reported).
    pub fn block(env: Env, guardian: Address, hold_id: u64) -> Result<u32, Error> {
        guardian.require_auth();
        let hold = Self::get_hold(&env, hold_id)?;
        let acct = Self::load(&env, &hold.owner)?;
        if acct.guardian != Some(guardian.clone()) {
            return Err(Error::NotGuardian);
        }
        // `acct` was read before the refund, so its balance excludes this payment.
        Self::refund(&env, &hold);
        let mut flags = 0;
        let now = env.ledger().timestamp();
        let cfg = Self::config(&env);
        let reports = Self::recent(&env, &acct.reports, now, cfg.signal_window);
        if hold.kind == HoldKind::Payment
            && Self::established(&env, &acct)
            && reports.len() < cfg.max_reports
        {
            // A firewall refusal (e.g. amount under its minimum) must never
            // stop the money going back to the owner.
            if let Ok(Ok(n)) = Self::firewall(&env).try_record_block(
                &env.current_contract_address(),
                &hold.to,
                &Self::hash(&env, &hold.owner),
                &Self::hash(&env, &guardian),
                &hold.amount,
            ) {
                flags = n;
                // The warning counted: it uses one of this family's reports
                // and keeps its stake in the vault for the whole window.
                let mut a = Self::load(&env, &hold.owner)?;
                a.reports = reports;
                a.reports.push_back(now);
                a.stake_until = now + cfg.signal_window;
                Self::save(&env, &hold.owner, &a);
            }
        }
        Stopped {
            owner: hold.owner,
            hold_id,
            by_guardian: true,
            flags,
        }
        .publish(&env);
        Ok(flags)
    }

    /// The guardian agrees early. A guardian can't approve a payment to
    /// themselves: that one has to wait out its timer.
    pub fn approve(env: Env, guardian: Address, hold_id: u64) -> Result<(), Error> {
        guardian.require_auth();
        let hold = Self::get_hold(&env, hold_id)?;
        let acct = Self::load(&env, &hold.owner)?;
        if acct.guardian != Some(guardian.clone()) {
            return Err(Error::NotGuardian);
        }
        if hold.to == guardian {
            return Err(Error::GuardianIsRecipient);
        }
        Self::settled_in(&env, &acct)?;
        Self::finish(&env, &hold);
        Ok(())
    }

    /// Anyone can release a hold once its timer is over.
    pub fn release(env: Env, hold_id: u64) -> Result<(), Error> {
        let hold = Self::get_hold(&env, hold_id)?;
        if env.ledger().timestamp() < hold.release_at {
            return Err(Error::NotYet);
        }
        Self::finish(&env, &hold);
        Ok(())
    }

    // ------------------------------------------------------------ settings

    /// Propose a settings change. With no guardian it applies at once
    /// (except a new guardian, who must accept). With a guardian, weakening
    /// changes wait `settings_delay` and the guardian is alerted by event.
    pub fn propose(env: Env, owner: Address, change: Change) -> Result<(), Error> {
        owner.require_auth();
        let acct = Self::load(&env, &owner)?;
        if env.storage().persistent().has(&Key::Pending(owner.clone())) {
            return Err(Error::ChangePending);
        }
        match &change {
            Change::Guardian(Some(g)) if *g == owner => return Err(Error::BadGuardian),
            Change::Guardian(g) if *g == acct.guardian => return Err(Error::NoChange),
            Change::Trust(p) if acct.trusted.contains(p) => return Err(Error::NoChange),
            Change::Trust(p) if *p == owner => return Err(Error::BadRecipient),
            Change::Trust(_) if acct.trusted.len() >= MAX_TRUSTED => {
                return Err(Error::TooManyTrusted)
            }
            _ => {}
        }
        // A trusted payee skips the pause, so it always waits, guardian or
        // not: "add me as trusted, then pay me" can't skip the pause.
        let delay = if acct.guardian.is_some() || matches!(change, Change::Trust(_)) {
            Self::config(&env).settings_delay
        } else {
            0
        };
        let pending = PendingChange {
            change: change.clone(),
            ready_at: env.ledger().timestamp() + delay,
            approved: false,
            objected: false,
        };
        let key = Key::Pending(owner.clone());
        env.storage().persistent().set(&key, &pending);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
        ChangeProposed {
            owner: owner.clone(),
            change,
            ready_at: pending.ready_at,
        }
        .publish(&env);
        // Apply now if nothing stands in the way.
        let _ = Self::try_apply(&env, &owner, None);
        Ok(())
    }

    /// The owner withdraws a pending change.
    pub fn cancel_change(env: Env, owner: Address) -> Result<(), Error> {
        owner.require_auth();
        let key = Key::Pending(owner.clone());
        if !env.storage().persistent().has(&key) {
            return Err(Error::NoChange);
        }
        env.storage().persistent().remove(&key);
        ChangeUpdated {
            owner,
            cancelled: true,
            approved: false,
        }
        .publish(&env);
        Ok(())
    }

    /// The current guardian agrees to a pending change early.
    pub fn approve_change(env: Env, guardian: Address, owner: Address) -> Result<(), Error> {
        guardian.require_auth();
        let acct = Self::load(&env, &owner)?;
        if acct.guardian != Some(guardian) {
            return Err(Error::NotGuardian);
        }
        Self::settled_in(&env, &acct)?;
        let key = Key::Pending(owner.clone());
        let mut p: PendingChange = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NoChange)?;
        p.approved = true;
        env.storage().persistent().set(&key, &p);
        ChangeUpdated {
            owner: owner.clone(),
            cancelled: false,
            approved: true,
        }
        .publish(&env);
        let _ = Self::try_apply(&env, &owner, None);
        Ok(())
    }

    /// The current guardian asks for more time on a pending change (for
    /// example their own removal right after a suspicious call): it waits one
    /// more `settings_delay`. Only once per change, so a guardian can delay
    /// but never veto, and it cancels any early approval.
    pub fn object_change(env: Env, guardian: Address, owner: Address) -> Result<(), Error> {
        guardian.require_auth();
        let acct = Self::load(&env, &owner)?;
        if acct.guardian != Some(guardian) {
            return Err(Error::NotGuardian);
        }
        let key = Key::Pending(owner.clone());
        let mut p: PendingChange = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NoChange)?;
        if p.objected {
            return Err(Error::NoChange);
        }
        p.objected = true;
        p.approved = false;
        p.ready_at = p.ready_at.saturating_add(Self::config(&env).settings_delay);
        env.storage().persistent().set(&key, &p);
        ChangeProposed {
            owner,
            change: p.change,
            ready_at: p.ready_at,
        }
        .publish(&env);
        Ok(())
    }

    /// A proposed new guardian accepts the role (once any delay is over or
    /// the current guardian approved).
    pub fn accept_guardian(env: Env, guardian: Address, owner: Address) -> Result<(), Error> {
        guardian.require_auth();
        Self::try_apply(&env, &owner, Some(guardian))
    }

    /// Anyone can apply a change whose delay is over.
    pub fn apply_change(env: Env, owner: Address) -> Result<(), Error> {
        Self::try_apply(&env, &owner, None)
    }

    /// Removing a trusted payee makes the owner safer, so it is instant.
    pub fn untrust(env: Env, owner: Address, payee: Address) -> Result<(), Error> {
        owner.require_auth();
        let mut acct = Self::load(&env, &owner)?;
        let i = acct.trusted.first_index_of(&payee).ok_or(Error::NoChange)?;
        acct.trusted.remove(i);
        Self::save(&env, &owner, &acct);
        Ok(())
    }

    // --------------------------------------------------------------- reads

    pub fn account(env: Env, owner: Address) -> Result<Account, Error> {
        Self::load(&env, &owner)
    }

    pub fn hold(env: Env, hold_id: u64) -> Result<Hold, Error> {
        Self::get_hold(&env, hold_id)
    }

    pub fn holds_of(env: Env, owner: Address) -> Result<Vec<Hold>, Error> {
        let acct = Self::load(&env, &owner)?;
        let mut out = Vec::new(&env);
        for id in acct.holds.iter() {
            if let Ok(h) = Self::get_hold(&env, id) {
                out.push_back(h);
            }
        }
        Ok(out)
    }

    /// Owners this address guards.
    pub fn guarding(env: Env, guardian: Address) -> Vec<Address> {
        env.storage()
            .persistent()
            .get(&Key::Guarding(guardian))
            .unwrap_or(Vec::new(&env))
    }

    pub fn pending_change(env: Env, owner: Address) -> Option<PendingChange> {
        env.storage().persistent().get(&Key::Pending(owner))
    }

    pub fn get_config(env: Env) -> Config {
        Self::config(&env)
    }

    pub fn token_id(env: Env) -> Address {
        env.storage().instance().get(&Key::Token).unwrap()
    }

    pub fn firewall_id(env: Env) -> Address {
        env.storage().instance().get(&Key::Firewall).unwrap()
    }

    // ----------------------------------------------------------- internals

    fn config(env: &Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }

    fn token(env: &Env) -> token::Client<'_> {
        let id: Address = env.storage().instance().get(&Key::Token).unwrap();
        token::Client::new(env, &id)
    }

    fn firewall(env: &Env) -> FirewallClient<'_> {
        let id: Address = env.storage().instance().get(&Key::Firewall).unwrap();
        FirewallClient::new(env, &id)
    }

    fn established(env: &Env, acct: &Account) -> bool {
        let cfg = Self::config(env);
        acct.payments >= cfg.min_payments
            && env.ledger().timestamp().saturating_sub(acct.opened_at) >= cfg.min_age
            && acct.balance >= cfg.min_stake
    }

    /// Timestamps still inside the window.
    fn recent(env: &Env, times: &Vec<u64>, now: u64, window: u64) -> Vec<u64> {
        let mut out = Vec::new(env);
        for t in times.iter() {
            if now.saturating_sub(t) < window {
                out.push_back(t);
            }
        }
        out
    }

    /// A guardian who took the role less than `settings_delay` ago can block
    /// but can't rush money or changes through: a scammer who talks an owner
    /// into making them guardian can't then wave their own payment past the
    /// pause.
    fn settled_in(env: &Env, acct: &Account) -> Result<(), Error> {
        let since = acct.guardian_since;
        if env.ledger().timestamp() < since.saturating_add(Self::config(env).settings_delay) {
            return Err(Error::GuardianTooNew);
        }
        Ok(())
    }

    /// While the stake is locked, `min_stake` can't leave the vault.
    fn check_stake(env: &Env, acct: &Account, amount: i128) -> Result<(), Error> {
        if env.ledger().timestamp() < acct.stake_until
            && acct.balance - amount < Self::config(env).min_stake
        {
            return Err(Error::StakeLocked);
        }
        Ok(())
    }

    /// Would sending `amount` now take over half of what the owner had at the
    /// start of the current 24h window? Starts a new window when it is over.
    fn outflow_is_large(env: &Env, acct: &mut Account, amount: i128) -> bool {
        let now = env.ledger().timestamp();
        if acct.out_since == 0 || now.saturating_sub(acct.out_since) >= OUTFLOW_WINDOW {
            acct.out_since = now;
            acct.out_base = acct.balance;
            acct.out_total = 0;
        }
        acct.out_total.saturating_add(amount).saturating_mul(2) > acct.out_base.max(acct.balance)
    }

    /// What the shared firewall stores instead of an address.
    fn hash(env: &Env, who: &Address) -> BytesN<32> {
        env.crypto().sha256(&who.clone().to_xdr(env)).into()
    }

    #[allow(clippy::too_many_arguments)]
    fn new_hold(
        env: &Env,
        owner: &Address,
        acct: &mut Account,
        to: &Address,
        amount: i128,
        kind: HoldKind,
        verdict: &Verdict,
        wait: u64,
    ) -> Result<u64, Error> {
        if acct.holds.len() >= MAX_HOLDS {
            return Err(Error::TooManyHolds);
        }
        let id: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        env.storage().instance().set(&Key::NextId, &(id + 1));
        let now = env.ledger().timestamp();
        let hold = Hold {
            id,
            owner: owner.clone(),
            to: to.clone(),
            amount,
            kind,
            level: verdict.level,
            flags: verdict.flags,
            new_to_network: verdict.new_to_network,
            unusual: verdict.unusual,
            created_at: now,
            release_at: now + wait,
        };
        acct.held += amount;
        acct.holds.push_back(id);
        Self::save(env, owner, acct);
        let key = Key::Hold(id);
        env.storage().persistent().set(&key, &hold);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
        Held {
            owner: owner.clone(),
            guardian: acct.guardian.clone(),
            hold_id: id,
            to: to.clone(),
            amount,
            level: verdict.level,
            release_at: hold.release_at,
        }
        .publish(env);
        Ok(id)
    }

    fn get_hold(env: &Env, id: u64) -> Result<Hold, Error> {
        env.storage()
            .persistent()
            .get(&Key::Hold(id))
            .ok_or(Error::NoHold)
    }

    /// Remove a hold from storage and from the owner's list; returns the
    /// owner's account with `held` reduced.
    fn close_hold(env: &Env, hold: &Hold) -> Account {
        env.storage().persistent().remove(&Key::Hold(hold.id));
        let mut acct = Self::load(env, &hold.owner).unwrap();
        if let Some(i) = acct.holds.first_index_of(hold.id) {
            acct.holds.remove(i);
        }
        acct.held -= hold.amount;
        acct
    }

    fn refund(env: &Env, hold: &Hold) {
        let mut acct = Self::close_hold(env, hold);
        acct.balance += hold.amount;
        // Money that came back didn't leave: take it off this window's outflow.
        if hold.created_at >= acct.out_since {
            acct.out_total = (acct.out_total - hold.amount).max(0);
        }
        Self::save(env, &hold.owner, &acct);
    }

    fn finish(env: &Env, hold: &Hold) {
        let acct = Self::close_hold(env, hold);
        Self::save(env, &hold.owner, &acct);
        match hold.kind {
            HoldKind::Payment => Self::complete(env, &hold.owner, &hold.to, hold.amount, hold.id),
            HoldKind::Withdrawal => {
                Self::token(env).transfer(&env.current_contract_address(), &hold.to, &hold.amount);
                Paid {
                    owner: hold.owner.clone(),
                    to: hold.to.clone(),
                    amount: hold.amount,
                    hold_id: hold.id,
                }
                .publish(env);
            }
        }
    }

    /// Money leaves the vault to the recipient. The account's balance has
    /// already been reduced.
    fn complete(env: &Env, owner: &Address, to: &Address, amount: i128, hold_id: u64) {
        let mut acct = Self::load(env, owner).unwrap();
        let established = Self::established(env, &acct);
        acct.payments = acct.payments.saturating_add(1);
        acct.typical = if acct.typical == 0 {
            amount
        } else {
            (acct.typical * 3 + amount) / 4
        };
        Self::save(env, owner, &acct);
        Self::token(env).transfer(&env.current_contract_address(), to, &amount);
        // Only established families build a recipient's good standing, so
        // fresh sock-puppet accounts can't launder a scammer's reputation,
        // and each family vouches for a limited number of new recipients.
        if established {
            let cfg = Self::config(env);
            let now = env.ledger().timestamp();
            let vouches = Self::recent(env, &acct.vouches, now, cfg.signal_window);
            if vouches.len() < cfg.max_vouches {
                // Families without a guardian all share one "no guardian"
                // id, so together they count as a single vouch.
                let guardian = match &acct.guardian {
                    Some(g) => Self::hash(env, g),
                    None => BytesN::from_array(env, &[0; 32]),
                };
                if let Ok(Ok(true)) = Self::firewall(env).try_record_success(
                    &env.current_contract_address(),
                    to,
                    &Self::hash(env, owner),
                    &guardian,
                    &amount,
                ) {
                    let mut a = Self::load(env, owner).unwrap();
                    a.vouches = vouches;
                    a.vouches.push_back(now);
                    Self::save(env, owner, &a);
                }
            }
        }
        Paid {
            owner: owner.clone(),
            to: to.clone(),
            amount,
            hold_id,
        }
        .publish(env);
    }

    fn try_apply(env: &Env, owner: &Address, accepting: Option<Address>) -> Result<(), Error> {
        let key = Key::Pending(owner.clone());
        let p: PendingChange = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NoChange)?;
        let mut acct = Self::load(env, owner)?;
        let ready = p.approved || env.ledger().timestamp() >= p.ready_at;
        if !ready {
            return Err(Error::NotYet);
        }
        match &p.change {
            Change::Guardian(Some(g)) => {
                // A new guardian has to say yes.
                if accepting.as_ref() != Some(g) {
                    return Err(Error::NotGuardian);
                }
                if let Some(old) = acct.guardian.clone() {
                    Self::unlink(env, &old, owner);
                }
                Self::link(env, g, owner);
                acct.guardian = Some(g.clone());
                acct.guardian_since = env.ledger().timestamp();
            }
            Change::Guardian(None) => {
                if let Some(old) = acct.guardian.clone() {
                    Self::unlink(env, &old, owner);
                }
                acct.guardian = None;
            }
            Change::Trust(payee) => {
                if acct.trusted.len() >= MAX_TRUSTED {
                    return Err(Error::TooManyTrusted);
                }
                if !acct.trusted.contains(payee) {
                    acct.trusted.push_back(payee.clone());
                }
            }
        }
        Self::save(env, owner, &acct);
        env.storage().persistent().remove(&key);
        ChangeApplied {
            owner: owner.clone(),
            change: p.change,
        }
        .publish(env);
        Ok(())
    }

    fn link(env: &Env, guardian: &Address, owner: &Address) {
        let key = Key::Guarding(guardian.clone());
        let mut list: Vec<Address> = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or(Vec::new(env));
        if !list.contains(owner) {
            list.push_back(owner.clone());
        }
        env.storage().persistent().set(&key, &list);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
    }

    fn unlink(env: &Env, guardian: &Address, owner: &Address) {
        let key = Key::Guarding(guardian.clone());
        let mut list: Vec<Address> = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or(Vec::new(env));
        if let Some(i) = list.first_index_of(owner) {
            list.remove(i);
        }
        env.storage().persistent().set(&key, &list);
    }

    fn load(env: &Env, owner: &Address) -> Result<Account, Error> {
        env.storage()
            .persistent()
            .get(&Key::Account(owner.clone()))
            .ok_or(Error::NoAccount)
    }

    fn save(env: &Env, owner: &Address, acct: &Account) {
        let key = Key::Account(owner.clone());
        env.storage().persistent().set(&key, acct);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
        env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL);
    }
}
