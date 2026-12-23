//! Test pool for the demo site's swap example.
//!
//! The pool holds two tokens and trades one for the other at a price that follows from what
//! it holds: the more of a token it has, the less that token is worth to it. This is the plain
//! "constant product" rule, with a small fee that stays in the pool.
//!
//! What the pool holds is its liquidity. Anyone adds to it by sending either token to the
//! pool's address. Nobody can take liquidity out again, other than by trading. There is no
//! owner, no administrator and no upgrade function. Once deployed, nobody can change this
//! contract.
//!
//! A trade is `swap`. The pool takes what it is paid with `transfer_from`, so the trader gives
//! it a permission for the amount first (`approve` on the token), and then approves the swap
//! itself. The approval of the swap covers this one call and nothing under it.
//!
//! Test network only. The tokens in it have no value, so neither has the price.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, panic_with_error, symbol_short, token,
    Address, Env, Symbol,
};

/// Of every 1,000 units paid in, 997 count towards the price. The other 3 stay in the pool.
pub const FEE_KEPT: i128 = 997;
pub const FEE_PARTS: i128 = 1_000;

// How long the contract stays on the network without being used. A ledger closes about every
// five seconds. A swap that finds fewer than `LIFETIME_THRESHOLD` left extends it to `LIFETIME_LEDGERS`.
const DAY_IN_LEDGERS: u32 = 17_280;
const LIFETIME_THRESHOLD: u32 = 14 * DAY_IN_LEDGERS;
const LIFETIME_LEDGERS: u32 = 30 * DAY_IN_LEDGERS;

const TOKEN_A: Symbol = symbol_short!("token_a");
const TOKEN_B: Symbol = symbol_short!("token_b");

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PoolError {
    /// The token named is not one of the pool's two.
    NotAPoolToken = 1,
    /// An amount must be above zero, and a minimum must not be below zero.
    AmountNotPositive = 2,
    /// The pool holds none of one of its tokens, so it has no price.
    PoolEmpty = 3,
    /// The amount is so small that the pool would pay out nothing for it.
    PaysNothing = 4,
    /// The pool would pay out less than the minimum the trader asked for.
    BelowMinimum = 5,
    /// The numbers are too large to work out.
    TooLarge = 6,
    /// A pool needs two different tokens.
    SameToken = 7,
}

/// Published once for every trade.
#[contractevent]
pub struct Swapped {
    #[topic]
    pub user: Address,
    /// The token the trader paid with.
    pub sell: Address,
    /// What the trader paid.
    pub amount: i128,
    /// What the pool paid out, in the other token.
    pub out: i128,
}

#[contract]
pub struct TestPool;

#[contractimpl]
impl TestPool {
    /// Runs once, when the contract is deployed. The two tokens are given then and stay.
    pub fn __constructor(e: &Env, token_a: Address, token_b: Address) {
        if token_a == token_b {
            panic_with_error!(e, PoolError::SameToken);
        }
        e.storage().instance().set(&TOKEN_A, &token_a);
        e.storage().instance().set(&TOKEN_B, &token_b);
    }

    /// The pool's two tokens, in the order they were given at deployment.
    pub fn tokens(e: &Env) -> (Address, Address) {
        pair(e)
    }

    /// What the pool holds of each token right now, in the same order as `tokens`.
    pub fn reserves(e: &Env) -> (i128, i128) {
        let (token_a, token_b) = pair(e);
        let pool = e.current_contract_address();
        (
            token::Client::new(e, &token_a).balance(&pool),
            token::Client::new(e, &token_b).balance(&pool),
        )
    }

    /// What `swap` would pay out right now for `amount` of the token `sell`. Moves nothing.
    pub fn quote(e: &Env, sell: Address, amount: i128) -> i128 {
        let (_, out) = work_out(e, &sell, amount);
        out
    }

    /// Trades `amount` of the token `sell` for the pool's other token and answers what was
    /// paid out. Fails, and moves nothing, when that would be less than `min_out`.
    ///
    /// `user` approves this call. The pool then takes `amount` with the permission `user`
    /// gave it on the token beforehand, and pays out to `user`.
    pub fn swap(e: &Env, user: Address, sell: Address, amount: i128, min_out: i128) -> i128 {
        user.require_auth();
        if min_out < 0 {
            panic_with_error!(e, PoolError::AmountNotPositive);
        }

        // The price is worked out from what the pool holds before anything moves.
        let (buy, out) = work_out(e, &sell, amount);
        if out < min_out {
            panic_with_error!(e, PoolError::BelowMinimum);
        }

        let pool = e.current_contract_address();
        // The pool is the spender here and the one that calls, so this needs nobody's approval
        // but the permission `user` gave. Without that permission the token refuses and the
        // whole trade is undone.
        token::Client::new(e, &sell).transfer_from(&pool, &user, &pool, &amount);
        token::Client::new(e, &buy).transfer(&pool, &user, &out);

        e.storage().instance().extend_ttl(LIFETIME_THRESHOLD, LIFETIME_LEDGERS);
        Swapped { user, sell, amount, out }.publish(e);
        out
    }
}

fn pair(e: &Env) -> (Address, Address) {
    let token_a: Address = e.storage().instance().get(&TOKEN_A).unwrap();
    let token_b: Address = e.storage().instance().get(&TOKEN_B).unwrap();
    (token_a, token_b)
}

/// The token the pool pays out for `sell`, and how much of it for `amount`.
fn work_out(e: &Env, sell: &Address, amount: i128) -> (Address, i128) {
    if amount <= 0 {
        panic_with_error!(e, PoolError::AmountNotPositive);
    }
    let (token_a, token_b) = pair(e);
    let buy = if *sell == token_a {
        token_b
    } else if *sell == token_b {
        token_a
    } else {
        panic_with_error!(e, PoolError::NotAPoolToken)
    };

    let pool = e.current_contract_address();
    let held_of_sold = token::Client::new(e, sell).balance(&pool);
    let held_of_bought = token::Client::new(e, &buy).balance(&pool);
    if held_of_sold <= 0 || held_of_bought <= 0 {
        panic_with_error!(e, PoolError::PoolEmpty);
    }

    let out = match pays_out(held_of_sold, held_of_bought, amount) {
        Some(out) => out,
        None => panic_with_error!(e, PoolError::TooLarge),
    };
    if out <= 0 {
        panic_with_error!(e, PoolError::PaysNothing);
    }
    (buy, out)
}

/// The constant product rule. With `x` held of the token paid in and `y` of the other, paying
/// in `a` pays out `y * a / (x + a)`, where `a` is the amount after the fee. Both divisions
/// round down, in the pool's favour. `None` when a number does not fit.
///
/// The answer is always below `y`: a trade cannot empty the pool.
pub fn pays_out(held_of_sold: i128, held_of_bought: i128, amount: i128) -> Option<i128> {
    let counted = amount.checked_mul(FEE_KEPT)?.checked_div(FEE_PARTS)?;
    let top = held_of_bought.checked_mul(counted)?;
    let bottom = held_of_sold.checked_add(counted)?;
    top.checked_div(bottom)
}
