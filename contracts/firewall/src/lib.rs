//! # Pause firewall: shared, hard-to-fake scam signals for every Stellar wallet
//!
//! Any wallet or payment company can call [`FirewallContract::check`] before a
//! payment and get a [`Verdict`]: clear, caution or danger, with the reasons.
//!
//! Signals can't be added by just anyone:
//! * Only **registered vaults** can record a block, and a vault does so only
//!   when a guardian blocked a real, escrowed payment from an established
//!   family (see the `vault` contract).
//! * **One person counts once** per recipient, whether as a family or as a
//!   guardian, and in whichever wallet: one person guarding many sock-puppet
//!   families adds one flag, not many, and so does a couple guarding each
//!   other. A flag **fades** after 30 days.
//! * Families and guardians are stored as hashes, so the shared registry is
//!   not a public list of victims' addresses.
//! * A recipient that is still **new to the network** gets at least a short,
//!   undoable pause for any payment of the minimum amount or more.
//! * Good standing ("known to the network") needs [`KNOWN_VOUCHES`]
//!   distinct established families, with distinct guardians, who each paid
//!   the recipient at least the minimum amount: a dust payment from one sock
//!   family can't launder a fresh scam account.
//! * **A warning counts at once; trust has to age.** A vouch counts only
//!   after `trust_delay` without a block. A block cancels the vouches that
//!   haven't aged yet, and an account with an active flag earns no new ones.
//!   So a scammer's own victims can't make them look trusted, and nobody can
//!   buy a warning off after it was given.
//! * One family's block is enough to warn about a **stranger** (a recipient
//!   still new to the network), but a recipient that is known to the network
//!   needs blocks from [`KNOWN_CAUTION_FLAGS`] distinct families before it is
//!   paused: one person, or one mistaken block, can't smear a business that
//!   many families already pay. [`DANGER_FLAGS`] still means danger for all.
//! * Flags only ever cause a **pause**, never a block: the worst a flag storm
//!   can do to an honest recipient is delay payments, with the reason shown.
//! * A recipient **verified** by a registered attester (e.g. a licensed payment
//!   company) is capped at caution.
//! * A vault can only add or refresh **its own** signals. A rogue one can't
//!   erase or crowd out what the others wrote, and once it is removed its own
//!   signals are void. (Its blocks do cancel others' vouches that haven't
//!   aged yet, as any block does; those families can vouch again later.)
//!
//! Limits on the admin (the intended admin is a multisig of partner wallets):
//! * the admin can't write flags itself: only registered vaults can;
//! * a new vault or attester only becomes active after a public delay
//!   (`trust_delay`), announced by event, so wallets can see it coming;
//! * removing a vault stops its new reports at once, and **voids every flag
//!   and vouch it wrote** only after the same public delay, so even a
//!   captured admin can't silently clear a scammer's flags in one call; the
//!   vault can't be re-added during that delay, and re-adding it later does
//!   not bring old signals back;
//! * removing an attester voids its verifications at once (that only makes
//!   payments more careful) and for good: re-adding it doesn't revive them.
//!   An attester can only change its own;
//! * handing over the admin role takes two steps (propose, then accept),
//!   both announced by event;
//! * the contract can't be upgraded: nobody can change these rules later.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env, Vec,
};

#[cfg(test)]
mod attacks;
#[cfg(test)]
mod test;

/// A flag counts for 30 days.
pub const WINDOW_SECS: u64 = 30 * 24 * 3600;
/// Distinct families needed for a danger verdict.
pub const DANGER_FLAGS: u32 = 3;
/// Distinct families whose blocks put a recipient that is known to the
/// network (see [`KNOWN_VOUCHES`]) under caution. A stranger needs only one.
pub const KNOWN_CAUTION_FLAGS: u32 = 2;
/// Blocks kept per recipient and vault (its oldest dropped first).
pub const MAX_BLOCKS: u32 = 32;
/// Recipients kept in the public "recently flagged" radar list.
pub const RADAR_MAX: u32 = 20;
/// Distinct established families (and guardians) who must have paid a
/// recipient before it stops being "new to the network".
pub const KNOWN_VOUCHES: u32 = 3;
/// Vouches kept per recipient and vault (only a few are needed to be known).
pub const MAX_VOUCHES: u32 = 8;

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
    NotPendingAdmin = 4,
    /// Another active attester verified this recipient; only it can change that.
    VerifiedByOther = 5,
    /// A removed vault or attester can't be added back until its removal
    /// delay is over.
    RoleRetiring = 6,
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
    /// Fewer than `KNOWN_VOUCHES` established families have vouched for this
    /// recipient (paid them at least the minimum) at least `trust_delay` ago.
    pub new_to_network: bool,
    /// The amount is large for this payer: over half the balance, or over 3x
    /// typical (and at least the minimum amount).
    pub unusual: bool,
    /// The recipient is verified by a registered attester.
    pub verified: bool,
}

/// What one family told the network about a recipient: a flag (its guardian
/// blocked a payment) or a vouch (it completed one of at least the minimum
/// amount).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signal {
    /// Hash of the family (vault owner).
    pub family: BytesN<32>,
    /// Hash of its guardian.
    pub guardian: BytesN<32>,
    /// The vault that wrote it. If that vault is removed, it stops counting.
    pub vault: Address,
    pub at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recipient {
    /// Flags and vouches count only while the vault that wrote them is
    /// registered, and one person's count once.
    pub blocks: Vec<Signal>,
    pub vouches: Vec<Signal>,
    /// The attester who verified this recipient, if any, and when.
    pub verified_by: Option<Address>,
    pub verified_at: u64,
}

/// When a vault or attester counts: from `active_at` until `ends_at`
/// (`u64::MAX` while registered).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RoleRec {
    pub active_at: u64,
    pub ends_at: u64,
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
    PendingAdmin,
    MinAmount,
    TrustDelay,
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
    pub vault: Address,
    pub flags: u32,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Role {
    Vault = 0,
    Attester = 1,
}

/// A vault or attester was added (it counts from `active_at`) or removed
/// (what it wrote stops counting at `active_at`).
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RoleChanged {
    #[topic]
    pub who: Address,
    pub role: Role,
    pub added: bool,
    pub active_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminChanged {
    pub admin: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminProposed {
    pub admin: Address,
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
    /// `min_amount`: smallest payment (in the token's smallest units) that
    /// counts as a signal either way: a blocked payment that creates a flag,
    /// or a completed payment that vouches. Dust counts for nothing.
    /// `trust_delay`: seconds before anything newly trusted counts: an added
    /// vault or attester, or a family's vouch for a recipient.
    pub fn __constructor(env: Env, admin: Address, min_amount: i128, trust_delay: u64) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::MinAmount, &min_amount);
        env.storage().instance().set(&Key::TrustDelay, &trust_delay);
        env.storage()
            .instance()
            .set(&Key::Radar, &Vec::<Address>::new(&env));
        Self::bump(&env);
    }

    // ----------------------------------------------------------- governance

    /// Add (after `trust_delay`) or remove a vault. A removed vault can't
    /// report at once; its past flags and vouches stop counting after
    /// `trust_delay`.
    pub fn set_vault(env: Env, vault: Address, allowed: bool) -> Result<(), Error> {
        Self::admin(&env).require_auth();
        Self::set_role(&env, Role::Vault, vault, allowed)
    }

    /// Add (after `trust_delay`) or remove (at once) an attester.
    pub fn set_attester(env: Env, attester: Address, allowed: bool) -> Result<(), Error> {
        Self::admin(&env).require_auth();
        Self::set_role(&env, Role::Attester, attester, allowed)
    }

    /// Step 1 of handing over the admin role, announced by event.
    pub fn propose_admin(env: Env, new_admin: Address) {
        Self::admin(&env).require_auth();
        env.storage().instance().set(&Key::PendingAdmin, &new_admin);
        AdminProposed { admin: new_admin }.publish(&env);
    }

    /// Step 2: the new admin accepts.
    pub fn accept_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        new_admin.require_auth();
        let pending: Option<Address> = env.storage().instance().get(&Key::PendingAdmin);
        if pending != Some(new_admin.clone()) {
            return Err(Error::NotPendingAdmin);
        }
        env.storage().instance().set(&Key::Admin, &new_admin);
        env.storage().instance().remove(&Key::PendingAdmin);
        AdminChanged { admin: new_admin }.publish(&env);
        Ok(())
    }

    pub fn admin_id(env: Env) -> Address {
        Self::admin(&env)
    }

    /// Registered and past its delay.
    pub fn is_vault(env: Env, vault: Address) -> bool {
        Self::active_role(&env, Key::Vault(vault))
    }

    pub fn is_attester(env: Env, attester: Address) -> bool {
        Self::active_role(&env, Key::Attester(attester))
    }

    /// When a vault becomes (or became) active; None if not registered.
    pub fn vault_active_at(env: Env, vault: Address) -> Option<u64> {
        Self::role(&env, &Key::Vault(vault))
            .filter(|r| r.ends_at == u64::MAX)
            .map(|r| r.active_at)
    }

    // -------------------------------------------------------------- signals

    /// Called by a registered vault when a guardian blocks an escrowed
    /// payment. `family` and `guardian` are hashes of the vault owner and
    /// the guardian; the vault only reports established families. Returns
    /// the recipient's active flags.
    pub fn record_block(
        env: Env,
        vault: Address,
        recipient: Address,
        family: BytesN<32>,
        guardian: BytesN<32>,
        amount: i128,
    ) -> Result<u32, Error> {
        Self::writer(&env, &vault)?;
        if amount < Self::min_amount(&env) {
            return Err(Error::AmountTooSmall);
        }
        let now = env.ledger().timestamp();
        let mut r = Self::load(&env, &recipient);
        r.blocks = Self::flagging(&env, &r.blocks, now);
        let block = Signal {
            family,
            guardian,
            vault: vault.clone(),
            at: now,
        };
        Self::put(&mut r.blocks, block, MAX_BLOCKS);
        // Standing that hasn't aged yet may come from this very scam.
        r.vouches = Self::aged(&env, &r.vouches, now);
        let flags = Self::households(&env, &r.blocks);
        Self::save(&env, &recipient, &r);
        Self::bump_radar(&env, &recipient);
        Flagged {
            recipient,
            vault,
            flags,
        }
        .publish(&env);
        Ok(flags)
    }

    /// Called by a registered vault when an established family's payment
    /// completes unblocked. Each family, and each guardian, vouches for a
    /// recipient once, only with a payment of at least the minimum amount,
    /// and never for one with an active flag. The vouch counts after
    /// `trust_delay`. Returns whether it was recorded.
    pub fn record_success(
        env: Env,
        vault: Address,
        recipient: Address,
        family: BytesN<32>,
        guardian: BytesN<32>,
        amount: i128,
    ) -> Result<bool, Error> {
        Self::writer(&env, &vault)?;
        Self::bump(&env);
        if amount < Self::min_amount(&env) {
            return Ok(false);
        }
        let now = env.ledger().timestamp();
        let mut r = Self::load(&env, &recipient);
        if !Self::flagging(&env, &r.blocks, now).is_empty() {
            return Ok(false);
        }
        r.vouches = Self::written(&env, &r.vouches, now);
        let vouch = Signal {
            family,
            guardian,
            vault: vault.clone(),
            at: now,
        };
        // Judged among this vault's own vouches, so another one can't use up
        // a family's word.
        let mut own = Vec::new(&env);
        for v in r.vouches.iter().filter(|v| v.vault == vault) {
            own.push_back(v);
        }
        let before = Self::households(&env, &own);
        own.push_back(vouch.clone());
        if before >= MAX_VOUCHES || Self::households(&env, &own) == before {
            // Already well known, or these people vouched before.
            return Ok(false);
        }
        r.vouches.push_back(vouch);
        Self::save(&env, &recipient, &r);
        Ok(true)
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
        if !Self::is_attester(env.clone(), attester.clone()) {
            return Err(Error::NotAttester);
        }
        let mut r = Self::load(&env, &recipient);
        // An attester can only change its own verification (a removed
        // attester's verification no longer counts, so it can be replaced).
        if let Some(other) = &r.verified_by {
            if *other != attester && Self::is_attester(env.clone(), other.clone()) {
                return Err(Error::VerifiedByOther);
            }
        }
        r.verified_by = if verified {
            Some(attester.clone())
        } else {
            None
        };
        r.verified_at = env.ledger().timestamp();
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
        // Every vault payment calls this, so ordinary traffic keeps the
        // firewall's own storage alive (a no-op when it is already long).
        Self::bump(&env);
        let now = env.ledger().timestamp();
        let r = Self::load(&env, &recipient);
        let flags = Self::households(&env, &Self::flagging(&env, &r.blocks, now));
        let new_to_network =
            Self::households(&env, &Self::aged(&env, &r.vouches, now)) < KNOWN_VOUCHES;
        // A verification counts while its attester is active, and only if it
        // was made during the attester's current registration.
        let verified = match &r.verified_by {
            Some(a) => match Self::role(&env, &Key::Attester(a.clone())) {
                Some(rec) => {
                    rec.active_at <= now && now < rec.ends_at && r.verified_at >= rec.active_at
                }
                None => false,
            },
            None => false,
        };
        let min = Self::min_amount(&env);
        // Three times a tiny habit is still tiny: someone who first sends $1
        // to test isn't in danger when they then send $4.
        let unusual = (typical > 0 && amount >= min && amount > typical.saturating_mul(3))
            || (balance > 0 && amount.saturating_mul(2) > balance);
        // The strongest signal wins: a flag must never make a risky
        // payment look safer than its amount and recipient already do.
        // One block warns about a stranger; a recipient many established
        // families already pay needs a second, independent family.
        let caution_flags = if new_to_network {
            1
        } else {
            KNOWN_CAUTION_FLAGS
        };
        let by_flags = if flags >= DANGER_FLAGS {
            Level::Danger
        } else if flags >= caution_flags {
            Level::Caution
        } else {
            Level::Clear
        };
        let by_payment = if new_to_network && unusual {
            Level::Danger
        } else if unusual || (new_to_network && !verified && amount >= min) {
            // Nobody established has paid this account yet: a short pause
            // the owner can undo, so "send half now" scams can't skip it.
            Level::Caution
        } else {
            Level::Clear
        };
        let mut level = by_flags.max(by_payment);
        if verified && level == Level::Danger {
            level = Level::Caution;
        }
        Verdict {
            level,
            flags,
            new_to_network,
            unusual,
            verified,
        }
    }

    /// Active flags for a recipient.
    pub fn flags(env: Env, recipient: Address) -> u32 {
        let r = Self::load(&env, &recipient);
        Self::households(
            &env,
            &Self::flagging(&env, &r.blocks, env.ledger().timestamp()),
        )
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
            let active = Self::flagging(&env, &r.blocks, now);
            if let Some(last_at) = active.iter().map(|b| b.at).max() {
                out.push_back(RadarEntry {
                    recipient: a,
                    flags: Self::households(&env, &active),
                    last_at,
                });
            }
        }
        out
    }

    // ------------------------------------------------------------ internals

    fn admin(env: &Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }

    fn min_amount(env: &Env) -> i128 {
        env.storage().instance().get(&Key::MinAmount).unwrap()
    }

    fn trust_delay(env: &Env) -> u64 {
        env.storage().instance().get(&Key::TrustDelay).unwrap()
    }

    /// Only a registered, active vault that authorised this call may write.
    fn writer(env: &Env, vault: &Address) -> Result<(), Error> {
        vault.require_auth();
        if !Self::is_vault(env.clone(), vault.clone()) {
            return Err(Error::NotVault);
        }
        Ok(())
    }

    fn set_role(env: &Env, role: Role, who: Address, add: bool) -> Result<(), Error> {
        let key = match role {
            Role::Vault => Key::Vault(who.clone()),
            Role::Attester => Key::Attester(who.clone()),
        };
        let now = env.ledger().timestamp();
        let delay = Self::trust_delay(env);
        let old = Self::role(env, &key);
        let rec = if add {
            match old {
                // Re-adding a registered role keeps its original activation time.
                Some(r) if r.ends_at == u64::MAX => r,
                // A removed role's signals are still fading out: wait.
                Some(r) if now < r.ends_at.saturating_add(delay) => {
                    return Err(Error::RoleRetiring)
                }
                // A fresh registration: older signals don't come back.
                _ => RoleRec {
                    active_at: now + delay,
                    ends_at: u64::MAX,
                },
            }
        } else {
            match old {
                Some(r) if r.ends_at == u64::MAX => RoleRec {
                    active_at: r.active_at,
                    ends_at: now,
                },
                Some(r) => r,
                None => return Ok(()),
            }
        };
        env.storage().persistent().set(&key, &rec);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL);
        RoleChanged {
            who,
            role,
            added: add,
            active_at: match (add, role) {
                (true, _) => rec.active_at,
                (false, Role::Vault) => rec.ends_at.saturating_add(delay),
                (false, Role::Attester) => rec.ends_at,
            },
        }
        .publish(env);
        Self::bump(env);
        Ok(())
    }

    fn role(env: &Env, key: &Key) -> Option<RoleRec> {
        env.storage().persistent().get(key)
    }

    fn active_role(env: &Env, key: Key) -> bool {
        let now = env.ledger().timestamp();
        match Self::role(env, &key) {
            Some(r) => r.active_at <= now && now < r.ends_at,
            None => false,
        }
    }

    /// Signals whose vault counts now: written while it was registered, and
    /// it still is, or was removed less than `trust_delay` ago.
    fn written(env: &Env, signals: &Vec<Signal>, now: u64) -> Vec<Signal> {
        let delay = Self::trust_delay(env);
        let mut roles: Vec<(Address, RoleRec)> = Vec::new(env);
        let mut out = Vec::new(env);
        for s in signals.iter() {
            let known = roles.iter().find(|(v, _)| *v == s.vault).map(|(_, r)| r);
            let rec = known.unwrap_or_else(|| {
                let r = Self::role(env, &Key::Vault(s.vault.clone())).unwrap_or(RoleRec {
                    active_at: u64::MAX,
                    ends_at: 0,
                });
                roles.push_back((s.vault.clone(), r.clone()));
                r
            });
            if s.at >= rec.active_at
                && s.at <= rec.ends_at
                && (rec.ends_at == u64::MAX || now < rec.ends_at.saturating_add(delay))
            {
                out.push_back(s);
            }
        }
        out
    }

    /// Blocks that count now: a warning counts at once, for the window.
    fn flagging(env: &Env, blocks: &Vec<Signal>, now: u64) -> Vec<Signal> {
        let mut out = Vec::new(env);
        for b in Self::written(env, blocks, now).iter() {
            if now.saturating_sub(b.at) < WINDOW_SECS {
                out.push_back(b);
            }
        }
        out
    }

    /// Vouches that count now: trust has to age first.
    fn aged(env: &Env, vouches: &Vec<Signal>, now: u64) -> Vec<Signal> {
        let delay = Self::trust_delay(env);
        let mut out = Vec::new(env);
        for v in Self::written(env, vouches, now).iter() {
            if now.saturating_sub(v.at) >= delay {
                out.push_back(v);
            }
        }
        out
    }

    /// How many separate households these signals come from: a signal counts
    /// only if neither its family nor its guardian appeared in an earlier one.
    fn households(env: &Env, signals: &Vec<Signal>) -> u32 {
        let mut people: Vec<BytesN<32>> = Vec::new(env);
        let mut n = 0;
        for s in signals.iter() {
            if !people.contains(&s.family) && !people.contains(&s.guardian) {
                people.push_back(s.family);
                people.push_back(s.guardian);
                n += 1;
            }
        }
        n
    }

    /// Add a signal, or refresh it where it stands if the same vault already
    /// recorded the same family and guardian. A vault that is over `max`
    /// loses the one it said longest ago; other vaults' are never touched.
    fn put(signals: &mut Vec<Signal>, new: Signal, max: u32) {
        let mut own = 0;
        let mut oldest: Option<(u32, u64)> = None;
        for (i, s) in (0u32..).zip(signals.iter()) {
            if s.vault != new.vault {
                continue;
            }
            if s.family == new.family && s.guardian == new.guardian {
                signals.set(i, new);
                return;
            }
            own += 1;
            if oldest.is_none_or(|(_, at)| s.at < at) {
                oldest = Some((i, s.at));
            }
        }
        if let Some((i, _)) = oldest.filter(|_| own >= max) {
            signals.remove(i);
        }
        signals.push_back(new);
    }

    /// Keep the contract's own storage (admin, settings, radar) alive.
    fn bump(env: &Env) {
        env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL);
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
                vouches: Vec::new(env),
                verified_by: None,
                verified_at: 0,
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
