//! # Stellar Ajo — trustless rotating savings circles on Soroban
//!
//! A savings circle (ajo / esusu / tanda / chit fund / susu) is a group of
//! people who each pay a fixed contribution every round. Each round, the whole
//! pot goes to one member, until every member has received it once.
//!
//! Off-chain, circles fail when someone collects the pot early and stops
//! paying. This contract fixes that:
//!
//! * Every member locks **collateral** when joining.
//! * Anyone can **close a round** once its deadline passes. Members who did
//!   not pay are **slashed** from their collateral so the recipient still gets
//!   a full pot.
//! * When the circle finishes, remaining collateral is refunded and every
//!   member's **on-chain reputation** is updated (completed circles, on-time
//!   payments, defaults), which future circles can require.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env,
    String, Vec,
};

#[cfg(test)]
mod test;

/// TTL management: keep persistent entries alive for ~30 days at 5s ledgers.
const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP_AMOUNT: u32 = 30 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = BUMP_AMOUNT - DAY_IN_LEDGERS;

pub const MIN_MEMBERS: u32 = 2;
pub const MAX_MEMBERS: u32 = 50;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    CircleNotFound = 1,
    InvalidConfig = 2,
    NotOpen = 3,
    CircleFull = 4,
    AlreadyMember = 5,
    NotMember = 6,
    NotActive = 7,
    AlreadyPaid = 8,
    RoundNotOver = 9,
    ReputationTooLow = 10,
    NotCreator = 11,
    RoundOver = 12,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    /// Accepting members.
    Open = 0,
    /// Full; rounds are running.
    Active = 1,
    /// All rounds paid out; collateral refunded.
    Completed = 2,
    /// Cancelled by the creator before starting; collateral refunded.
    Cancelled = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Circle {
    pub id: u64,
    pub name: String,
    pub creator: Address,
    /// Stellar Asset Contract address (e.g. USDC or XLM).
    pub token: Address,
    /// Amount each member pays per round.
    pub contribution: i128,
    /// Amount each member locks when joining.
    pub collateral: i128,
    pub max_members: u32,
    /// Length of a round in seconds.
    pub round_secs: u64,
    /// Minimum completed circles a member needs to join.
    pub min_reputation: u32,
    /// Members in payout order (join order).
    pub members: Vec<Address>,
    pub status: Status,
    /// Index of the current round (0-based); equals the index of its recipient.
    pub current_round: u32,
    /// Deadline (ledger timestamp) for the current round.
    pub round_deadline: u64,
    /// Total paid out so far.
    pub total_paid_out: i128,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Reputation {
    /// Circles finished without any default.
    pub circles_completed: u32,
    /// Contributions paid on time.
    pub on_time_payments: u32,
    /// Rounds missed (collateral slashed).
    pub defaults: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MemberState {
    /// Collateral still locked for this member.
    pub collateral_left: i128,
    /// Rounds this member defaulted on in this circle.
    pub defaults: u32,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    NextId,
    Circle(u64),
    Member(u64, Address),
    Paid(u64, u32, Address),
    Reputation(Address),
}

#[contract]
pub struct AjoContract;

#[contractimpl]
impl AjoContract {
    // ------------------------------------------------------------------ write

    /// Create a circle. The creator joins automatically as member #1
    /// (first recipient) and locks their collateral.
    #[allow(clippy::too_many_arguments)]
    pub fn create_circle(
        env: Env,
        creator: Address,
        name: String,
        token: Address,
        contribution: i128,
        collateral: i128,
        max_members: u32,
        round_secs: u64,
        min_reputation: u32,
    ) -> Result<u64, Error> {
        creator.require_auth();
        if contribution <= 0
            || collateral < 0
            || !(MIN_MEMBERS..=MAX_MEMBERS).contains(&max_members)
            || round_secs == 0
        {
            return Err(Error::InvalidConfig);
        }

        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(0);
        env.storage().instance().set(&DataKey::NextId, &(id + 1));
        env.storage()
            .instance()
            .extend_ttl(BUMP_THRESHOLD, BUMP_AMOUNT);

        let mut circle = Circle {
            id,
            name,
            creator: creator.clone(),
            token,
            contribution,
            collateral,
            max_members,
            round_secs,
            min_reputation,
            members: Vec::new(&env),
            status: Status::Open,
            current_round: 0,
            round_deadline: 0,
            total_paid_out: 0,
        };
        env.events()
            .publish((symbol_short!("created"), id), creator.clone());
        Self::add_member(&env, &mut circle, &creator)?;
        Self::save(&env, &circle);
        Ok(id)
    }

    /// Join an open circle, locking collateral. The circle starts
    /// automatically when the last seat is filled.
    pub fn join(env: Env, id: u64, member: Address) -> Result<(), Error> {
        member.require_auth();
        let mut circle = Self::load(&env, id)?;
        if circle.status != Status::Open {
            return Err(Error::NotOpen);
        }
        if circle.members.contains(&member) {
            return Err(Error::AlreadyMember);
        }
        let rep = Self::reputation_of(&env, &member);
        if rep.circles_completed < circle.min_reputation {
            return Err(Error::ReputationTooLow);
        }
        Self::add_member(&env, &mut circle, &member)?;
        Self::save(&env, &circle);
        Ok(())
    }

    /// Creator may cancel a circle that has not started; all collateral is
    /// refunded.
    pub fn cancel(env: Env, id: u64) -> Result<(), Error> {
        let mut circle = Self::load(&env, id)?;
        circle.creator.require_auth();
        if circle.status != Status::Open {
            return Err(Error::NotOpen);
        }
        let tok = token::Client::new(&env, &circle.token);
        let this = env.current_contract_address();
        for m in circle.members.iter() {
            let key = DataKey::Member(id, m.clone());
            let st: MemberState = env.storage().persistent().get(&key).unwrap();
            if st.collateral_left > 0 {
                tok.transfer(&this, &m, &st.collateral_left);
            }
            env.storage().persistent().remove(&key);
        }
        circle.status = Status::Cancelled;
        Self::save(&env, &circle);
        env.events().publish((symbol_short!("cancel"), id), ());
        Ok(())
    }

    /// Pay this round's contribution. Must be called before the deadline.
    /// If every member has paid, the round closes and pays out immediately.
    pub fn contribute(env: Env, id: u64, member: Address) -> Result<(), Error> {
        member.require_auth();
        let mut circle = Self::load(&env, id)?;
        if circle.status != Status::Active {
            return Err(Error::NotActive);
        }
        if !circle.members.contains(&member) {
            return Err(Error::NotMember);
        }
        if env.ledger().timestamp() > circle.round_deadline {
            return Err(Error::RoundOver);
        }
        let paid_key = DataKey::Paid(id, circle.current_round, member.clone());
        if env.storage().persistent().has(&paid_key) {
            return Err(Error::AlreadyPaid);
        }

        token::Client::new(&env, &circle.token).transfer(
            &member,
            &env.current_contract_address(),
            &circle.contribution,
        );
        env.storage().persistent().set(&paid_key, &true);
        Self::bump(&env, &paid_key);

        let mut rep = Self::reputation_of(&env, &member);
        rep.on_time_payments += 1;
        Self::set_reputation(&env, &member, &rep);

        env.events().publish(
            (symbol_short!("paid"), id, circle.current_round),
            member,
        );

        if Self::all_paid(&env, &circle) {
            Self::settle_round(&env, &mut circle);
        }
        Self::save(&env, &circle);
        Ok(())
    }

    /// Close the current round after its deadline. Callable by anyone (a
    /// keeper, the recipient, or any member). Unpaid members are slashed from
    /// collateral and the pot is paid to this round's recipient.
    pub fn close_round(env: Env, id: u64) -> Result<(), Error> {
        let mut circle = Self::load(&env, id)?;
        if circle.status != Status::Active {
            return Err(Error::NotActive);
        }
        if env.ledger().timestamp() <= circle.round_deadline {
            return Err(Error::RoundNotOver);
        }
        Self::settle_round(&env, &mut circle);
        Self::save(&env, &circle);
        Ok(())
    }

    // ------------------------------------------------------------------- read

    pub fn get_circle(env: Env, id: u64) -> Result<Circle, Error> {
        Self::load(&env, id)
    }

    pub fn circle_count(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::NextId).unwrap_or(0)
    }

    pub fn get_member(env: Env, id: u64, member: Address) -> Result<MemberState, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Member(id, member))
            .ok_or(Error::NotMember)
    }

    pub fn has_paid(env: Env, id: u64, round: u32, member: Address) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::Paid(id, round, member))
    }

    pub fn get_reputation(env: Env, member: Address) -> Reputation {
        Self::reputation_of(&env, &member)
    }

    /// Recipient of the current round, if the circle is active.
    pub fn current_recipient(env: Env, id: u64) -> Option<Address> {
        let c = Self::load(&env, id).ok()?;
        if c.status != Status::Active {
            return None;
        }
        c.members.get(c.current_round)
    }

    // -------------------------------------------------------------- internals

    fn add_member(env: &Env, circle: &mut Circle, member: &Address) -> Result<(), Error> {
        if circle.members.len() >= circle.max_members {
            return Err(Error::CircleFull);
        }
        if circle.collateral > 0 {
            token::Client::new(env, &circle.token).transfer(
                member,
                &env.current_contract_address(),
                &circle.collateral,
            );
        }
        let key = DataKey::Member(circle.id, member.clone());
        env.storage().persistent().set(
            &key,
            &MemberState {
                collateral_left: circle.collateral,
                defaults: 0,
            },
        );
        Self::bump(env, &key);
        circle.members.push_back(member.clone());
        env.events()
            .publish((symbol_short!("joined"), circle.id), member.clone());

        if circle.members.len() == circle.max_members {
            circle.status = Status::Active;
            circle.current_round = 0;
            circle.round_deadline = env.ledger().timestamp() + circle.round_secs;
            env.events()
                .publish((symbol_short!("started"), circle.id), circle.round_deadline);
        }
        Ok(())
    }

    fn all_paid(env: &Env, circle: &Circle) -> bool {
        circle.members.iter().all(|m| {
            env.storage()
                .persistent()
                .has(&DataKey::Paid(circle.id, circle.current_round, m))
        })
    }

    /// Slash defaulters, pay the pot, then advance or finish the circle.
    fn settle_round(env: &Env, circle: &mut Circle) {
        let tok = token::Client::new(env, &circle.token);
        let this = env.current_contract_address();
        let round = circle.current_round;
        let mut pot: i128 = 0;

        for m in circle.members.iter() {
            if env
                .storage()
                .persistent()
                .has(&DataKey::Paid(circle.id, round, m.clone()))
            {
                pot += circle.contribution;
                continue;
            }
            // Default: cover the missed contribution from collateral.
            let key = DataKey::Member(circle.id, m.clone());
            let mut st: MemberState = env.storage().persistent().get(&key).unwrap();
            let slash = if st.collateral_left < circle.contribution {
                st.collateral_left
            } else {
                circle.contribution
            };
            st.collateral_left -= slash;
            st.defaults += 1;
            pot += slash;
            env.storage().persistent().set(&key, &st);
            Self::bump(env, &key);

            let mut rep = Self::reputation_of(env, &m);
            rep.defaults += 1;
            Self::set_reputation(env, &m, &rep);
            env.events()
                .publish((symbol_short!("slashed"), circle.id, round), (m, slash));
        }

        let recipient = circle.members.get(round).unwrap();
        if pot > 0 {
            tok.transfer(&this, &recipient, &pot);
        }
        circle.total_paid_out += pot;
        env.events()
            .publish((symbol_short!("payout"), circle.id, round), (recipient, pot));

        if round + 1 >= circle.members.len() {
            Self::finish(env, circle);
        } else {
            circle.current_round = round + 1;
            // Next deadline counts from the later of now and the old deadline
            // so an early settle doesn't shorten the next round.
            let now = env.ledger().timestamp();
            let base = if now > circle.round_deadline {
                now
            } else {
                circle.round_deadline
            };
            circle.round_deadline = base + circle.round_secs;
        }
    }

    fn finish(env: &Env, circle: &mut Circle) {
        let tok = token::Client::new(env, &circle.token);
        let this = env.current_contract_address();
        for m in circle.members.iter() {
            let key = DataKey::Member(circle.id, m.clone());
            let st: MemberState = env.storage().persistent().get(&key).unwrap();
            if st.collateral_left > 0 {
                tok.transfer(&this, &m, &st.collateral_left);
            }
            if st.defaults == 0 {
                let mut rep = Self::reputation_of(env, &m);
                rep.circles_completed += 1;
                Self::set_reputation(env, &m, &rep);
            }
            env.storage().persistent().set(
                &key,
                &MemberState {
                    collateral_left: 0,
                    defaults: st.defaults,
                },
            );
        }
        circle.status = Status::Completed;
        env.events()
            .publish((symbol_short!("done"), circle.id), circle.total_paid_out);
    }

    fn load(env: &Env, id: u64) -> Result<Circle, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Circle(id))
            .ok_or(Error::CircleNotFound)
    }

    fn save(env: &Env, circle: &Circle) {
        let key = DataKey::Circle(circle.id);
        env.storage().persistent().set(&key, circle);
        Self::bump(env, &key);
    }

    fn reputation_of(env: &Env, who: &Address) -> Reputation {
        env.storage()
            .persistent()
            .get(&DataKey::Reputation(who.clone()))
            .unwrap_or_default()
    }

    fn set_reputation(env: &Env, who: &Address, rep: &Reputation) {
        let key = DataKey::Reputation(who.clone());
        env.storage().persistent().set(&key, rep);
        Self::bump(env, &key);
    }

    fn bump(env: &Env, key: &DataKey) {
        env.storage()
            .persistent()
            .extend_ttl(key, BUMP_THRESHOLD, BUMP_AMOUNT);
    }
}
