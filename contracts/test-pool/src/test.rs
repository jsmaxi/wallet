extern crate std;

use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation},
    token, Address, Env, IntoVal,
};

use crate::contract::{pays_out, TestPool, TestPoolClient};

// Both tokens count in ten-millionths, as the pool's real tokens do.
const ONE: i128 = 10_000_000;
// What the pool is filled with on the test network: 2,000 of one token, 20,000 of the other.
const FILL_A: i128 = 2_000 * ONE;
const FILL_B: i128 = 20_000 * ONE;
// A permission has to name the ledger it ends at. The tests start at ledger 0.
const PERMISSION_ENDS: u32 = 1_000;

struct World<'a> {
    pool: TestPoolClient<'a>,
    a: token::Client<'a>,
    b: token::Client<'a>,
    user: Address,
}

/// Two tokens, a pool that holds `fill_a` and `fill_b` of them, and a user who holds 1,000 of each.
/// Every approval is taken as given from here on. The tests that are about approvals say so.
fn world<'a>(e: &Env, fill_a: i128, fill_b: i128) -> World<'a> {
    e.mock_all_auths();
    let issuer = Address::generate(e);
    let token_a = e.register_stellar_asset_contract_v2(issuer.clone()).address();
    let token_b = e.register_stellar_asset_contract_v2(issuer).address();
    let pool = e.register(TestPool, (token_a.clone(), token_b.clone()));
    let user = Address::generate(e);

    let mint_a = token::StellarAssetClient::new(e, &token_a);
    let mint_b = token::StellarAssetClient::new(e, &token_b);
    if fill_a > 0 {
        mint_a.mint(&pool, &fill_a);
    }
    if fill_b > 0 {
        mint_b.mint(&pool, &fill_b);
    }
    mint_a.mint(&user, &(1_000 * ONE));
    mint_b.mint(&user, &(1_000 * ONE));

    World {
        pool: TestPoolClient::new(e, &pool),
        a: token::Client::new(e, &token_a),
        b: token::Client::new(e, &token_b),
        user,
    }
}

#[test]
fn the_rule_rounds_down_and_keeps_the_fee() {
    // 10 of A into 2,000 A and 20,000 B. Without a fee and without rounding: 99.5024...
    assert_eq!(pays_out(FILL_A, FILL_B, 10 * ONE), Some(992_054_607));
    // The other way: 100 of B.
    assert_eq!(pays_out(FILL_B, FILL_A, 100 * ONE), Some(99_205_460));
    // One unit is all fee.
    assert_eq!(pays_out(FILL_A, FILL_B, 1), Some(0));
    // A billion tokens on each side still fits.
    let billion = 1_000_000_000 * ONE;
    assert_eq!(pays_out(billion, billion, billion / 10), Some(906_610_893_880_149));
    // Numbers that do not fit give no answer rather than a wrong one.
    assert_eq!(pays_out(i128::MAX, i128::MAX, i128::MAX), None);
}

#[test]
fn the_pool_knows_its_tokens_and_what_it_holds() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);

    assert_eq!(w.pool.tokens(), (w.a.address.clone(), w.b.address.clone()));
    assert_eq!(w.pool.reserves(), (FILL_A, FILL_B));
}

#[test]
fn a_swap_pays_out_what_the_quote_said() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);
    let amount = 10 * ONE;

    let quoted = w.pool.quote(&w.a.address, &amount);
    assert_eq!(quoted, 992_054_607);

    w.a.approve(&w.user, &w.pool.address, &amount, &PERMISSION_ENDS);
    let paid = w.pool.swap(&w.user, &w.a.address, &amount, &quoted);

    assert_eq!(paid, quoted);
    assert_eq!(w.a.balance(&w.user), 1_000 * ONE - amount);
    assert_eq!(w.b.balance(&w.user), 1_000 * ONE + quoted);
    assert_eq!(w.pool.reserves(), (FILL_A + amount, FILL_B - quoted));
    // The permission was for exactly the amount, and it is used up.
    assert_eq!(w.a.allowance(&w.user, &w.pool.address), 0);
}

#[test]
fn it_trades_the_other_way_too() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);
    let amount = 100 * ONE;

    w.b.approve(&w.user, &w.pool.address, &amount, &PERMISSION_ENDS);
    let paid = w.pool.swap(&w.user, &w.b.address, &amount, &0);

    assert_eq!(paid, 99_205_460);
    assert_eq!(w.b.balance(&w.user), 1_000 * ONE - amount);
    assert_eq!(w.a.balance(&w.user), 1_000 * ONE + paid);
    assert_eq!(w.pool.reserves(), (FILL_A - paid, FILL_B + amount));
}

#[test]
fn a_swap_never_makes_the_pool_poorer() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);
    let before = FILL_A * FILL_B;

    w.a.approve(&w.user, &w.pool.address, &(500 * ONE), &PERMISSION_ENDS);
    w.pool.swap(&w.user, &w.a.address, &(500 * ONE), &0);
    let (held_a, held_b) = w.pool.reserves();
    assert!(held_a * held_b >= before);

    // And back again with everything that came out: the user ends with less than they started with.
    let got = w.b.balance(&w.user) - 1_000 * ONE;
    w.b.approve(&w.user, &w.pool.address, &got, &PERMISSION_ENDS);
    w.pool.swap(&w.user, &w.b.address, &got, &0);
    assert!(w.a.balance(&w.user) < 1_000 * ONE);
    let (held_a, held_b) = w.pool.reserves();
    assert!(held_a * held_b >= before);
}

#[test]
fn the_users_approval_covers_the_swap_and_nothing_under_it() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);
    let amount = 10 * ONE;
    let minimum: i128 = 900_000_000;
    w.a.approve(&w.user, &w.pool.address, &amount, &PERMISSION_ENDS);

    w.pool.swap(&w.user, &w.a.address, &amount, &minimum);

    // One approval, by the user, for this call with these values. The transfers inside the
    // swap are not part of it: the pool makes them in its own name.
    assert_eq!(
        e.auths(),
        std::vec![(
            w.user.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    w.pool.address.clone(),
                    symbol_short!("swap"),
                    (w.user.clone(), w.a.address.clone(), amount, minimum).into_val(&e),
                )),
                sub_invocations: std::vec![],
            }
        )]
    );
}

#[test]
#[should_panic]
fn a_swap_needs_the_users_approval() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);
    w.a.approve(&w.user, &w.pool.address, &(10 * ONE), &PERMISSION_ENDS);

    // From here on no approval is taken as given.
    e.set_auths(&[]);
    w.pool.swap(&w.user, &w.a.address, &(10 * ONE), &0);
}

#[test]
#[should_panic]
fn a_swap_needs_the_permission_on_the_token() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);

    // The swap itself is approved, but the pool was never allowed to take the token.
    w.pool.swap(&w.user, &w.a.address, &(10 * ONE), &0);
}

#[test]
#[should_panic]
fn a_permission_for_less_than_the_amount_is_not_enough() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);
    w.a.approve(&w.user, &w.pool.address, &(10 * ONE - 1), &PERMISSION_ENDS);

    w.pool.swap(&w.user, &w.a.address, &(10 * ONE), &0);
}

#[test]
#[should_panic(expected = "Error(Contract, #5)")]
fn below_the_minimum_nothing_moves() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);
    let amount = 10 * ONE;
    w.a.approve(&w.user, &w.pool.address, &amount, &PERMISSION_ENDS);

    // One unit more than the pool would pay.
    w.pool.swap(&w.user, &w.a.address, &amount, &992_054_608);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn a_token_that_is_not_in_the_pool_is_refused() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);
    let other = e.register_stellar_asset_contract_v2(Address::generate(&e)).address();

    w.pool.quote(&other, &ONE);
}

#[test]
#[should_panic(expected = "Error(Contract, #2)")]
fn an_amount_of_zero_is_refused() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);

    w.pool.quote(&w.a.address, &0);
}

#[test]
#[should_panic(expected = "Error(Contract, #2)")]
fn a_minimum_below_zero_is_refused() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);

    w.pool.swap(&w.user, &w.a.address, &ONE, &-1);
}

#[test]
#[should_panic(expected = "Error(Contract, #3)")]
fn an_empty_pool_has_no_price() {
    let e = Env::default();
    let w = world(&e, FILL_A, 0);

    w.pool.quote(&w.a.address, &ONE);
}

#[test]
#[should_panic(expected = "Error(Contract, #4)")]
fn an_amount_that_would_pay_nothing_is_refused() {
    let e = Env::default();
    let w = world(&e, FILL_A, FILL_B);

    w.pool.quote(&w.a.address, &1);
}

#[test]
#[should_panic]
fn a_pool_needs_two_different_tokens() {
    let e = Env::default();
    let token = e.register_stellar_asset_contract_v2(Address::generate(&e)).address();

    e.register(TestPool, (token.clone(), token));
}
