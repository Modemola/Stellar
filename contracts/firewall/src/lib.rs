//! # Pause firewall: shared, hard-to-fake scam signals for every Stellar wallet
//!
//! Any wallet or payment company can call [`FirewallContract::check`] before a
//! payment and get a [`Verdict`]: clear, caution or danger, with the reasons.
//!
//! Signals can't be added by just anyone:
//! * Only **registered vaults** can record a block, and a vault does so only
//!   when a guardian blocked a real, escrowed payment from an established
//!   family (see the `vault` contract).
//! * Each family counts **once** per recipient, and so does each guardian:
//!   one person guarding many sock-puppet families adds one flag, not many.
//!   A flag **fades** after 30 days.
//! * Families and guardians are stored as hashes, so the shared registry is
//!   not a public list of victims' addresses.
//! * Good standing ("known to the network") needs [`KNOWN_VOUCHES`]
//!   distinct established families, with distinct guardians, who each paid
//!   the recipient at least the minimum amount: a dust payment from one sock
//!   family can't launder a fresh scam account.
//! * Flags only ever cause a **pause**, never a block: the worst a flag storm
//!   can do to an honest recipient is delay payments, with the reason shown.
//! * A recipient **verified** by a registered attester (e.g. a licensed payment
//!   company) is capped at caution.
//!
//! Limits on the admin (the intended admin is a multisig of partner wallets):
//! * the admin can't write flags itself: only registered vaults can;
//! * a new vault or attester only becomes active after a public delay
//!   (`role_delay`), announced by event, so wallets can see it coming;
//! * removing a vault is instant and **voids every flag it wrote**, for good
//!   (re-adding it does not bring them back); removing an attester voids its
//!   verifications, and an attester can only change its own;
//! * handing over the admin role takes two steps (propose, then accept);
//! * the contract can't be upgraded: nobody can change these rules later.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env, Vec,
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
/// Distinct established families (and guardians) who must have paid a
/// recipient before it stops being "new to the network".
pub const KNOWN_VOUCHES: u32 = 3;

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
    /// Fewer than `KNOWN_VOUCHES` established families have paid this
    /// recipient through Pause.
    pub new_to_network: bool,
    /// The amount is large for this payer (over 3x typical, or over half the balance).
    pub unusual: bool,
    /// The recipient is verified by a registered attester.
    pub verified: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Block {
    /// Hash of the family (vault owner) whose payment was blocked.
    pub family: BytesN<32>,
    /// Hash of the guardian who blocked it.
    pub guardian: BytesN<32>,
    /// The vault that reported it. If that vault is removed, the flag stops counting.
    pub vault: Address,
    pub at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recipient {
    pub blocks: Vec<Block>,
    /// Distinct established families (with distinct guardians) who completed
    /// a payment of at least the minimum amount to this recipient.
    pub successes: u32,
    /// The attester who verified this recipient, if any.
    pub verified_by: Option<Address>,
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
    RoleDelay,
    Vault(Address),
    Attester(Address),
    Recipient(Address),
    Vouched(Address, BytesN<32>),
    VouchedBy(Address, BytesN<32>),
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

/// A vault or attester was added (active from `active_at`) or removed.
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
    /// `role_delay`: seconds before a newly added vault or attester counts.
    pub fn __constructor(env: Env, admin: Address, min_amount: i128, role_delay: u64) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::MinAmount, &min_amount);
        env.storage().instance().set(&Key::RoleDelay, &role_delay);
        env.storage()
            .instance()
            .set(&Key::Radar, &Vec::<Address>::new(&env));
        Self::bump(&env);
    }

    // ----------------------------------------------------------- governance

    /// Add (after `role_delay`) or remove (at once) a vault.
    pub fn set_vault(env: Env, vault: Address, allowed: bool) {
        Self::admin(&env).require_auth();
        Self::set_role(&env, Role::Vault, vault, allowed);
    }

    /// Add (after `role_delay`) or remove (at once) an attester.
    pub fn set_attester(env: Env, attester: Address, allowed: bool) {
        Self::admin(&env).require_auth();
        Self::set_role(&env, Role::Attester, attester, allowed);
    }

    /// Step 1 of handing over the admin role.
    pub fn propose_admin(env: Env, new_admin: Address) {
        Self::admin(&env).require_auth();
        env.storage().instance().set(&Key::PendingAdmin, &new_admin);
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
        env.storage().persistent().get(&Key::Vault(vault))
    }

    // -------------------------------------------------------------- signals

    /// Called by a registered vault when a guardian blocks an escrowed
    /// payment. `family` and `guardian` are hashes of the vault owner and
    /// the guardian; the vault only reports established families.
    pub fn record_block(
        env: Env,
        vault: Address,
        recipient: Address,
        family: BytesN<32>,
        guardian: BytesN<32>,
        amount: i128,
    ) -> Result<u32, Error> {
        vault.require_auth();
        if !Self::is_vault(env.clone(), vault.clone()) {
            return Err(Error::NotVault);
        }
        let min: i128 = env.storage().instance().get(&Key::MinAmount).unwrap_or(0);
        if amount < min {
            return Err(Error::AmountTooSmall);
        }
        let now = env.ledger().timestamp();
        let mut r = Self::load(&env, &recipient);
        r.blocks = Self::active(&env, &r.blocks, now);
        // One family counts once, and so does one guardian: a newer block by
        // either replaces the older one.
        let mut kept = Vec::new(&env);
        for b in r.blocks.iter() {
            if b.family != family && b.guardian != guardian {
                kept.push_back(b);
            }
        }
        kept.push_back(Block {
            family,
            guardian,
            vault: vault.clone(),
            at: now,
        });
        r.blocks = kept;
        while r.blocks.len() > MAX_BLOCKS {
            r.blocks.pop_front();
        }
        let flags = r.blocks.len();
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
    /// recipient once, and only with a payment of at least the minimum
    /// amount. Returns whether this vouch counted.
    pub fn record_success(
        env: Env,
        vault: Address,
        recipient: Address,
        family: BytesN<32>,
        guardian: BytesN<32>,
        amount: i128,
    ) -> Result<bool, Error> {
        vault.require_auth();
        if !Self::is_vault(env.clone(), vault) {
            return Err(Error::NotVault);
        }
        Self::bump(&env);
        let min: i128 = env.storage().instance().get(&Key::MinAmount).unwrap_or(0);
        if amount < min {
            return Ok(false);
        }
        let by_family = Key::Vouched(recipient.clone(), family);
        let by_guardian = Key::VouchedBy(recipient.clone(), guardian);
        let p = env.storage().persistent();
        if p.has(&by_family) || p.has(&by_guardian) {
            return Ok(false);
        }
        for key in [&by_family, &by_guardian] {
            p.set(key, &true);
            p.extend_ttl(key, TTL_THRESHOLD, TTL);
        }
        let mut r = Self::load(&env, &recipient);
        r.successes = r.successes.saturating_add(1);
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
        let r = Self::load(&env, &recipient);
        let flags = Self::active(&env, &r.blocks, env.ledger().timestamp()).len();
        let new_to_network = r.successes < KNOWN_VOUCHES;
        let verified = match &r.verified_by {
            Some(a) => Self::is_attester(env.clone(), a.clone()),
            None => false,
        };
        let unusual = (typical > 0 && amount > typical.saturating_mul(3))
            || (balance > 0 && amount.saturating_mul(2) > balance);
        // The strongest signal wins: a flag must never make a risky
        // payment look safer than its amount and recipient already do.
        let by_flags = if flags >= DANGER_FLAGS {
            Level::Danger
        } else if flags >= 1 {
            Level::Caution
        } else {
            Level::Clear
        };
        let by_payment = if new_to_network && unusual {
            Level::Danger
        } else if unusual {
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

    fn set_role(env: &Env, role: Role, who: Address, add: bool) {
        let key = match role {
            Role::Vault => Key::Vault(who.clone()),
            Role::Attester => Key::Attester(who.clone()),
        };
        let mut active_at = 0;
        if add {
            // Re-adding an existing role keeps its original activation time.
            active_at = match env.storage().persistent().get::<_, u64>(&key) {
                Some(t) => t,
                None => {
                    let delay: u64 = env.storage().instance().get(&Key::RoleDelay).unwrap_or(0);
                    env.ledger().timestamp() + delay
                }
            };
            env.storage().persistent().set(&key, &active_at);
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL);
        } else {
            env.storage().persistent().remove(&key);
        }
        RoleChanged {
            who,
            role,
            added: add,
            active_at,
        }
        .publish(env);
        Self::bump(env);
    }

    fn active_role(env: &Env, key: Key) -> bool {
        match env.storage().persistent().get::<_, u64>(&key) {
            Some(t) => env.ledger().timestamp() >= t,
            None => false,
        }
    }

    /// Blocks inside the window, written by a vault that is registered now
    /// and was already registered then: removing a vault voids its flags for
    /// good, even if it is added again later.
    fn active(env: &Env, blocks: &Vec<Block>, now: u64) -> Vec<Block> {
        let mut out = Vec::new(env);
        // Usually every block comes from the same few vaults: remember answers.
        // u64::MAX means "not an active vault".
        let mut seen: Vec<(Address, u64)> = Vec::new(env);
        for b in blocks.iter() {
            if now.saturating_sub(b.at) >= WINDOW_SECS {
                continue;
            }
            let since = match seen.iter().find(|(v, _)| *v == b.vault) {
                Some((_, t)) => t,
                None => {
                    let t = match env
                        .storage()
                        .persistent()
                        .get::<_, u64>(&Key::Vault(b.vault.clone()))
                    {
                        Some(t) if now >= t => t,
                        _ => u64::MAX,
                    };
                    seen.push_back((b.vault.clone(), t));
                    t
                }
            };
            if b.at >= since {
                out.push_back(b);
            }
        }
        out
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
                successes: 0,
                verified_by: None,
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
