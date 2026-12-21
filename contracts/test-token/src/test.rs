extern crate std;

use soroban_sdk::{testutils::Address as _, token, Address, Env, String};

use crate::contract::{TestToken, TestTokenClient, CLAIM_UNITS, DECIMALS};

fn create_client<'a>(e: &Env) -> TestTokenClient<'a> {
    let name = String::from_str(e, "Example Test Token");
    let symbol = String::from_str(e, "EXTEST");
    let address = e.register(TestToken, (name, symbol));
    TestTokenClient::new(e, &address)
}

#[test]
fn metadata_is_what_the_deployment_gave() {
    let e = Env::default();
    let client = create_client(&e);

    assert_eq!(client.name(), String::from_str(&e, "Example Test Token"));
    assert_eq!(client.symbol(), String::from_str(&e, "EXTEST"));
    assert_eq!(client.decimals(), DECIMALS);
    assert_eq!(client.decimals(), 7);
}

#[test]
fn an_address_that_never_held_the_token_has_zero() {
    let e = Env::default();
    let client = create_client(&e);
    let user = Address::generate(&e);

    assert_eq!(client.balance(&user), 0);
}

#[test]
fn claim_adds_the_fixed_amount_and_asks_nobody() {
    let e = Env::default();
    let client = create_client(&e);
    let user = Address::generate(&e);

    // No approvals are set up in this test. A claim that asked for one would fail here.
    client.claim(&user);

    assert!(e.auths().is_empty());
    assert_eq!(CLAIM_UNITS, 10_000_000_000);
    assert_eq!(client.balance(&user), CLAIM_UNITS);
}

#[test]
fn claims_add_up_and_stay_with_their_address() {
    let e = Env::default();
    let client = create_client(&e);
    let user = Address::generate(&e);
    let other = Address::generate(&e);

    client.claim(&user);
    client.claim(&user);
    client.claim(&other);

    assert_eq!(client.balance(&user), 2 * CLAIM_UNITS);
    assert_eq!(client.balance(&other), CLAIM_UNITS);
}

#[test]
fn transfer_moves_exactly_the_amount() {
    let e = Env::default();
    let client = create_client(&e);
    let sender = Address::generate(&e);
    let recipient = Address::generate(&e);
    client.claim(&sender);

    e.mock_all_auths();
    client.transfer(&sender, &recipient, &250);

    assert_eq!(client.balance(&sender), CLAIM_UNITS - 250);
    assert_eq!(client.balance(&recipient), 250);
}

#[test]
#[should_panic]
fn transfer_needs_the_senders_approval() {
    let e = Env::default();
    let client = create_client(&e);
    let sender = Address::generate(&e);
    let recipient = Address::generate(&e);
    client.claim(&sender);

    // No approval is given, so the library's check must stop this.
    client.transfer(&sender, &recipient, &250);
}

#[test]
#[should_panic(expected = "Error(Contract, #100)")]
fn transfer_of_more_than_the_balance_fails() {
    let e = Env::default();
    let client = create_client(&e);
    let sender = Address::generate(&e);
    let recipient = Address::generate(&e);
    client.claim(&sender);

    e.mock_all_auths();
    client.transfer(&sender, &recipient, &(CLAIM_UNITS + 1));
}

#[test]
fn burn_removes_from_the_holder() {
    let e = Env::default();
    let client = create_client(&e);
    let holder = Address::generate(&e);
    client.claim(&holder);

    e.mock_all_auths();
    client.burn(&holder, &400);

    assert_eq!(client.balance(&holder), CLAIM_UNITS - 400);
}

#[test]
fn works_through_the_standard_token_interface() {
    let e = Env::default();
    let name = String::from_str(&e, "Example Test Token");
    let symbol = String::from_str(&e, "EXTEST");
    let address = e.register(TestToken, (name, symbol));
    let user = Address::generate(&e);
    let recipient = Address::generate(&e);
    TestTokenClient::new(&e, &address).claim(&user);

    // The client every wallet and contract uses for a SEP-41 token.
    let standard = token::Client::new(&e, &address);
    e.mock_all_auths();
    standard.transfer(&user, &recipient, &1_000);

    assert_eq!(standard.decimals(), 7);
    assert_eq!(standard.balance(&user), CLAIM_UNITS - 1_000);
    assert_eq!(standard.balance(&recipient), 1_000);
}
