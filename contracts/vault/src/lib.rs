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
//! owner stays in charge of their own money. One exception: if the network
//! first warned about the recipient while the payment waited, or now calls
//! them a danger, it waits again under what the network knows now (at most
//! twice, whatever happens).
//!
//! When a guardian blocks a real payment from an established family, the
//! vault reports it to the firewall, so every wallet on Stellar is warned.
//!
//! Safety rules the tests prove:
//! * a guardian can never move money to anyone the owner didn't choose, and
//!   can't approve a payment to themselves;
//! * the vault never holds less of the token than what owners have plus what
//!   is held (tokens sent straight to its address belong to nobody);
//! * a large withdrawal (over half the balance) is held like a risky payment,
//!   so "move it to a safe account" scams don't bypass the pause. "Large" is
//!   judged on what already left too, and that fades over 24 hours, so
//!   splitting it into halves doesn't help;
//! * small payments to one stranger add up over a day, so sending them a
//!   large sum in many small pieces doesn't skip the pause either;
//! * only an established family's blocks and payments tell the network
//!   anything: it has completed payments, and has kept `min_stake` in the
//!   vault for `min_age`, so money borrowed for a moment doesn't work;
//! * a family's blocks warn the network about at most `max_reports` accounts
//!   per `signal_window`, and each counted block keeps `min_stake` locked in
//!   the vault for that window: smearing honest recipients ties up one real
//!   stake per family, and one family can't smear an unlimited number;
//! * a family vouches for at most `max_vouches` new recipients per window,
//!   and never with a danger payment that simply ran out: people who were
//!   talked into it don't make a scammer look trusted;
//! * while there is a guardian, weakening changes (new guardian, removing the
//!   guardian) wait out a delay, and the guardian sees them. A trusted payee
//!   always waits the delay, guardian or not. The guardian can approve them
//!   early but can't veto them forever;
//! * the guardian agrees to the exact change they saw, never to one that
//!   makes themselves a trusted payee;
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
    xdr::ToXdr, Address, BytesN, Env, Map, Vec,
};

#[cfg(test)]
mod attacks;
#[cfg(test)]
mod props;
#[cfg(test)]
mod test;

const DAY_LEDGERS: u32 = 17_280;
const TTL: u32 = 60 * DAY_LEDGERS;
const TTL_THRESHOLD: u32 = TTL - DAY_LEDGERS;
/// Money that left counts towards "large" for this long, a little less every
/// second.
const FADE_SECS: u64 = 24 * 3600;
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
    /// The pending change is not the one the guardian agreed to.
    ChangeDiffers = 17,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Seconds a caution payment waits.
    pub hold_short: u64,
    /// Seconds a danger payment or large withdrawal waits.
    pub hold_long: u64,
    /// Seconds a weakening settings change waits while there is a guardian,
    /// and a new trusted payee always waits.
    pub settings_delay: u64,
    /// An owner is "established" (their guardian's blocks create network
    /// flags) after this many completed payments...
    pub min_payments: u32,
    /// ...and this many seconds of keeping...
    pub min_age: u64,
    /// ...at least this much in the vault. After a counted block it stays
    /// locked for `signal_window`, so every sock-puppet family ties up real
    /// money.
    pub min_stake: i128,
    /// Accounts a family can warn the network about per `signal_window`.
    pub max_reports: u32,
    /// New recipients a family can vouch for per `signal_window`.
    pub max_vouches: u32,
    /// Seconds for the two limits above and the stake lock (30 days for real).
    pub signal_window: u64,
}

impl Config {
    fn pause_for(&self, level: Level) -> u64 {
        match level {
            Level::Clear => 0,
            Level::Caution => self.hold_short,
            Level::Danger => self.hold_long,
        }
    }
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
    /// Pauses so far; numbers the next one (see `next_hold_id`).
    pub pauses: u32,
    /// Whom this family warned the network about, and when (inside the window).
    pub reports: Map<Address, u64>,
    /// Whom this family vouched for, and when (inside the window).
    pub vouches: Map<Address, u64>,
    /// Since when at least `min_stake` has been in the vault without a break
    /// (paused payments count: that money hasn't left).
    pub staked_since: Option<u64>,
    /// `min_stake` can't be spent before this time (0: not locked).
    pub stake_until: u64,
    /// What has gone out (sent or held) lately.
    pub out: Recent,
    /// When the current guardian took the role.
    pub guardian_since: u64,
}

/// Money that left lately, as counted at `at`. It counts in full at first and
/// fades evenly to nothing over 24 hours, so no waiting for the right minute
/// makes room for more. When more leaves, what is left of the old and the new
/// fade together over the next 24 hours.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recent {
    pub total: i128,
    pub at: u64,
}

impl Recent {
    fn none() -> Self {
        Recent { total: 0, at: 0 }
    }

    /// What still counts at `now`, rounded up.
    fn left(&self, now: u64) -> i128 {
        let day = FADE_SECS as i128;
        let left = FADE_SECS.saturating_sub(now.saturating_sub(self.at)) as i128;
        match self.total.checked_mul(left) {
            Some(x) => x / day + i128::from(x % day > 0),
            // Too large to multiply first; the rounding is nothing here.
            None => self.total / day * left,
        }
    }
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
    /// Other families' blocks were already a warning when the wait began.
    pub warned: bool,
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
    Account(Address),
    Hold(u64),
    Pending(Address),
    Guarding(Address),
    /// Small payments an owner sent to a stranger lately (temporary).
    Pieces(Address, Address),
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
    }

    // ------------------------------------------------------------ accounts

    pub fn open(env: Env, owner: Address) -> Result<(), Error> {
        owner.require_auth();
        if env.storage().persistent().has(&Key::Account(owner.clone())) {
            return Err(Error::AccountExists);
        }
        let mut acct = Account {
            guardian: None,
            balance: 0,
            held: 0,
            typical: 0,
            payments: 0,
            opened_at: env.ledger().timestamp(),
            trusted: Vec::new(&env),
            holds: Vec::new(&env),
            pauses: 0,
            reports: Map::new(&env),
            vouches: Map::new(&env),
            staked_since: None,
            stake_until: 0,
            out: Recent::none(),
            guardian_since: 0,
        };
        Self::save(&env, &owner, &mut acct);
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
        Self::save(&env, &owner, &mut acct);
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
        let verdict = Self::judge(&env, &owner, &mut acct, &to, amount);
        acct.out.total += amount;
        // Trusted payees skip the pause, unless the network has flagged them.
        let trusted = acct.trusted.contains(&to) && verdict.flags == 0;
        let cfg = Self::config(&env);
        // A trusted payee skips the short pause, but a danger verdict (e.g.
        // most of the balance at once) still waits the short pause.
        let wait = match (trusted, verdict.level) {
            (true, Level::Caution) => 0,
            (true, Level::Danger) => cfg.hold_short,
            (_, level) => cfg.pause_for(level),
        };
        acct.balance -= amount;
        if wait == 0 {
            if verdict.new_to_network && !trusted {
                Self::add_piece(&env, &owner, &to, amount);
            }
            Self::save(&env, &owner, &mut acct);
            Self::complete(&env, &owner, &to, amount, 0, true);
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
        acct.out.total += amount;
        let verdict = Verdict {
            level: if large { Level::Danger } else { Level::Clear },
            flags: 0,
            new_to_network: false,
            unusual: large,
            verified: false,
        };
        acct.balance -= amount;
        if !large || acct.guardian.is_none() {
            Self::save(&env, &owner, &mut acct);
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
        let mut acct = Self::refund(&env, &hold);
        let mut flags = 0;
        let now = env.ledger().timestamp();
        let cfg = Self::config(&env);
        acct.reports = Self::recent(&env, &acct.reports, now, cfg.signal_window);
        // The same scammer trying again doesn't use up another warning.
        let room =
            acct.reports.len() < cfg.max_reports || acct.reports.contains_key(hold.to.clone());
        if hold.kind == HoldKind::Payment && Self::established(&env, &acct) && room {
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
                acct.reports.set(hold.to.clone(), now);
                acct.stake_until = now + cfg.signal_window;
                Self::save(&env, &hold.owner, &mut acct);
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
        // Someone looked at it and said yes: that counts as good standing.
        Self::finish(&env, &hold, true);
        Ok(())
    }

    /// Anyone can release a hold once its timer is over. Returns whether the
    /// money went: if the network learned something about the recipient while
    /// the payment waited, it waits again instead (once per new level).
    pub fn release(env: Env, hold_id: u64) -> Result<bool, Error> {
        let mut hold = Self::get_hold(&env, hold_id)?;
        if env.ledger().timestamp() < hold.release_at {
            return Err(Error::NotYet);
        }
        if hold.kind == HoldKind::Payment {
            let news = Self::ask_network(&env, &hold.to, hold.amount)
                .filter(|v| (!hold.warned && Self::warns(v)) || v.level > hold.level);
            if let Some(v) = news {
                hold.warned |= Self::warns(&v);
                hold.flags = v.flags;
                hold.level = hold.level.max(v.level);
                hold.release_at =
                    env.ledger().timestamp() + Self::config(&env).pause_for(hold.level);
                let guardian = Self::load(&env, &hold.owner)?.guardian;
                Self::hold_back(&env, &hold, guardian);
                return Ok(false);
            }
        }
        // A danger nobody stopped in time says nothing good about anyone.
        Self::finish(&env, &hold, hold.level < Level::Danger);
        Ok(true)
    }

    // ------------------------------------------------------------ settings

    /// Propose a settings change. With no guardian it applies at once, except
    /// a new guardian (who must accept) and a trusted payee (who always waits
    /// `settings_delay`). With a guardian, weakening changes wait
    /// `settings_delay` too, and the guardian is alerted by event.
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

    /// The current guardian agrees early to `change`, the one they saw. Like a
    /// payment to themselves, trusting themselves has to wait out its delay.
    pub fn approve_change(
        env: Env,
        guardian: Address,
        owner: Address,
        change: Change,
    ) -> Result<(), Error> {
        guardian.require_auth();
        let acct = Self::load(&env, &owner)?;
        if acct.guardian != Some(guardian.clone()) {
            return Err(Error::NotGuardian);
        }
        if change == Change::Trust(guardian) {
            return Err(Error::GuardianIsRecipient);
        }
        Self::settled_in(&env, &acct)?;
        let key = Key::Pending(owner.clone());
        let mut p: PendingChange = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NoChange)?;
        if p.change != change {
            return Err(Error::ChangeDiffers);
        }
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
        Self::save(&env, &owner, &mut acct);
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

    /// What the network says about this payment, made stricter where the
    /// vault knows more than the network does.
    fn judge(
        env: &Env,
        owner: &Address,
        acct: &mut Account,
        to: &Address,
        amount: i128,
    ) -> Verdict {
        let firewall = Self::firewall(env);
        let mut v = firewall.check(to, &amount, &acct.typical, &acct.balance);
        // Splitting a large payment into halves must not make it look small:
        // judge it on what already left too.
        if Self::outflow_is_large(env, acct, amount) && !v.unusual {
            v.unusual = true;
            v.level = v.level.max(if v.new_to_network && !v.verified {
                Level::Danger
            } else {
                Level::Caution
            });
        }
        // Nor must sending it in many small pieces: to a stranger they add up.
        if v.level == Level::Clear && v.new_to_network {
            let before = Self::pieces(env, owner, to).left(env.ledger().timestamp());
            v.level = firewall
                .check(to, &amount.saturating_add(before), &0, &0)
                .level;
        }
        v
    }

    /// Small payments this owner sent this stranger lately.
    fn pieces(env: &Env, owner: &Address, to: &Address) -> Recent {
        env.storage()
            .temporary()
            .get(&Key::Pieces(owner.clone(), to.clone()))
            .unwrap_or(Recent::none())
    }

    fn add_piece(env: &Env, owner: &Address, to: &Address, amount: i128) {
        let now = env.ledger().timestamp();
        let sent = Recent {
            total: Self::pieces(env, owner, to).left(now) + amount,
            at: now,
        };
        let key = Key::Pieces(owner.clone(), to.clone());
        env.storage().temporary().set(&key, &sent);
        // It has faded after a day; the entry may go after that.
        env.storage()
            .temporary()
            .extend_ttl(&key, DAY_LEDGERS, 2 * DAY_LEDGERS);
    }

    /// Would sending `amount` now take over half of what the owner has,
    /// counting what already left lately? Brings `acct.out` up to date.
    fn outflow_is_large(env: &Env, acct: &mut Account, amount: i128) -> bool {
        let now = env.ledger().timestamp();
        acct.out = Recent {
            total: acct.out.left(now),
            at: now,
        };
        let out = acct.out.total.saturating_add(amount);
        out.saturating_mul(2) > acct.balance.saturating_add(acct.out.total)
    }

    /// What the network says about a payment, whoever makes it. (Nothing if
    /// the firewall fails: that must never keep paused money from moving.)
    fn ask_network(env: &Env, to: &Address, amount: i128) -> Option<Verdict> {
        Self::firewall(env)
            .try_check(to, &amount, &0, &0)
            .ok()
            .and_then(Result::ok)
    }

    /// Are blocks part of the reason for this answer of the network?
    fn warns(v: &Verdict) -> bool {
        v.flags > 0 && v.level > Level::Clear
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
        // One block of a known shop is no warning yet, though the payment may
        // wait for its amount. (Never asked for a withdrawal: no flags there.)
        let warned = verdict.flags > 0
            && Self::ask_network(env, to, amount).is_some_and(|v| Self::warns(&v));
        let id = Self::next_hold_id(env, owner, acct);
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
            warned,
            created_at: now,
            release_at: now + wait,
        };
        acct.held += amount;
        acct.holds.push_back(id);
        Self::save(env, owner, acct);
        Self::hold_back(env, &hold, acct.guardian.clone());
        Ok(id)
    }

    /// The id of an owner's next pause: a hash of the owner and their own
    /// count. With one shared counter, every pause anywhere would change the
    /// id (and so the storage record) the next one needs: payments already
    /// signed would fail, and anyone could cause that on purpose, cheaply.
    fn next_hold_id(env: &Env, owner: &Address, acct: &mut Account) -> u64 {
        loop {
            acct.pauses += 1;
            let mut from = owner.clone().to_xdr(env);
            from.extend_from_array(&acct.pauses.to_be_bytes());
            let hash = env.crypto().sha256(&from).to_array();
            let id = u64::from_be_bytes(*hash.first_chunk().unwrap());
            // 0 means "no hold"; a clash is as good as impossible, but must
            // never replace somebody's paused money.
            if id != 0 && !env.storage().persistent().has(&Key::Hold(id)) {
                return id;
            }
        }
    }

    /// Store a held payment and tell the owner and the guardian about it.
    fn hold_back(env: &Env, hold: &Hold, guardian: Option<Address>) {
        let key = Key::Hold(hold.id);
        env.storage().persistent().set(&key, hold);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
        Held {
            owner: hold.owner.clone(),
            guardian,
            hold_id: hold.id,
            to: hold.to.clone(),
            amount: hold.amount,
            level: hold.level,
            release_at: hold.release_at,
        }
        .publish(env);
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

    /// The money goes back to the owner; returns their account.
    fn refund(env: &Env, hold: &Hold) -> Account {
        let mut acct = Self::close_hold(env, hold);
        acct.balance += hold.amount;
        // Money that came back didn't leave: take what still counts of it off.
        let now = env.ledger().timestamp();
        let back = Recent {
            total: hold.amount,
            at: hold.created_at,
        };
        acct.out = Recent {
            total: (acct.out.left(now) - back.left(now)).max(0),
            at: now,
        };
        Self::save(env, &hold.owner, &mut acct);
        acct
    }

    /// The money goes where the owner sent it. `vouch`: may it count as good
    /// standing for the recipient?
    fn finish(env: &Env, hold: &Hold, vouch: bool) {
        let mut acct = Self::close_hold(env, hold);
        Self::save(env, &hold.owner, &mut acct);
        match hold.kind {
            HoldKind::Payment => {
                Self::complete(env, &hold.owner, &hold.to, hold.amount, hold.id, vouch)
            }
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
    fn complete(env: &Env, owner: &Address, to: &Address, amount: i128, hold_id: u64, vouch: bool) {
        let mut acct = Self::load(env, owner).unwrap();
        // Only established families build a recipient's good standing, so
        // fresh sock-puppet accounts can't launder a scammer's reputation,
        // and each family vouches for a limited number of new recipients.
        let cfg = Self::config(env);
        let now = env.ledger().timestamp();
        acct.vouches = Self::recent(env, &acct.vouches, now, cfg.signal_window);
        let vouch = vouch
            && Self::established(env, &acct)
            && acct.vouches.len() < cfg.max_vouches
            && !acct.vouches.contains_key(to.clone());
        acct.payments = acct.payments.saturating_add(1);
        acct.typical = if acct.typical == 0 {
            amount
        } else {
            (acct.typical * 3 + amount) / 4
        };
        Self::save(env, owner, &mut acct);
        Self::token(env).transfer(&env.current_contract_address(), to, &amount);
        if vouch {
            // Families without a guardian all share one "no guardian" id, so
            // together they count as a single vouch.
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
                acct.vouches.set(to.clone(), now);
                Self::save(env, owner, &mut acct);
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
        Self::save(env, owner, &mut acct);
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
}
