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

// ---------------------------------------------------------------------------------------------
// More on claims, burning and permissions
// ---------------------------------------------------------------------------------------------

#[test]
fn the_claim_amount_is_a_thousand_whole_tokens() {
    assert_eq!(CLAIM_UNITS, 1_000 * 10i128.pow(DECIMALS));
}

#[test]
fn a_claim_can_be_for_a_contract_address() {
    let e = Env::default();
    let client = create_client(&e);
    // Another contract: a second token deployed beside the first.
    let other = create_client(&e);

    client.claim(&other.address);

    assert_eq!(client.balance(&other.address), CLAIM_UNITS);
    // The second token is a contract of its own, with balances of its own.
    assert_eq!(other.balance(&other.address), 0);
    assert_eq!(other.balance(&client.address), 0);
}

#[test]
fn a_transfer_to_oneself_changes_nothing() {
    let e = Env::default();
    let client = create_client(&e);
    let holder = Address::generate(&e);
    client.claim(&holder);

    e.mock_all_auths();
    client.transfer(&holder, &holder, &250);

    assert_eq!(client.balance(&holder), CLAIM_UNITS);
}

#[test]
#[should_panic]
fn a_transfer_of_less_than_nothing_fails() {
    let e = Env::default();
    let client = create_client(&e);
    let sender = Address::generate(&e);
    let recipient = Address::generate(&e);
    client.claim(&sender);

    e.mock_all_auths();
    client.transfer(&sender, &recipient, &-1);
}

#[test]
#[should_panic]
fn burn_needs_the_holders_approval() {
    let e = Env::default();
    let client = create_client(&e);
    let holder = Address::generate(&e);
    client.claim(&holder);

    // No approval is given, so the library's check must stop this.
    client.burn(&holder, &400);
}

#[test]
#[should_panic]
fn burn_of_more_than_the_balance_fails() {
    let e = Env::default();
    let client = create_client(&e);
    let holder = Address::generate(&e);
    client.claim(&holder);

    e.mock_all_auths();
    client.burn(&holder, &(CLAIM_UNITS + 1));
}

#[test]
fn after_burning_everything_a_new_claim_still_works() {
    let e = Env::default();
    let client = create_client(&e);
    let holder = Address::generate(&e);
    client.claim(&holder);

    e.mock_all_auths();
    client.burn(&holder, &CLAIM_UNITS);
    assert_eq!(client.balance(&holder), 0);

    client.claim(&holder);
    assert_eq!(client.balance(&holder), CLAIM_UNITS);
}

#[test]
fn a_permission_lets_a_spender_take_up_to_its_amount() {
    let e = Env::default();
    let client = create_client(&e);
    let standard = token::Client::new(&e, &client.address);
    let owner = Address::generate(&e);
    let spender = Address::generate(&e);
    let recipient = Address::generate(&e);
    client.claim(&owner);

    e.mock_all_auths();
    // The permission ends at ledger 1,000. The tests start at ledger 0.
    standard.approve(&owner, &spender, &500, &1_000);
    assert_eq!(standard.allowance(&owner, &spender), 500);

    standard.transfer_from(&spender, &owner, &recipient, &200);

    assert_eq!(standard.allowance(&owner, &spender), 300);
    assert_eq!(standard.balance(&owner), CLAIM_UNITS - 200);
    assert_eq!(standard.balance(&recipient), 200);
    assert_eq!(standard.balance(&spender), 0);
}

#[test]
fn a_permission_is_between_one_owner_and_one_spender() {
    let e = Env::default();
    let client = create_client(&e);
    let standard = token::Client::new(&e, &client.address);
    let owner = Address::generate(&e);
    let spender = Address::generate(&e);
    let other = Address::generate(&e);
    client.claim(&owner);

    e.mock_all_auths();
    standard.approve(&owner, &spender, &500, &1_000);

    assert_eq!(standard.allowance(&owner, &other), 0);
    assert_eq!(standard.allowance(&other, &spender), 0);
    assert_eq!(standard.allowance(&spender, &owner), 0);
}

#[test]
#[should_panic]
fn a_spender_cannot_take_more_than_the_permission() {
    let e = Env::default();
    let client = create_client(&e);
    let standard = token::Client::new(&e, &client.address);
    let owner = Address::generate(&e);
    let spender = Address::generate(&e);
    client.claim(&owner);

    e.mock_all_auths();
    standard.approve(&owner, &spender, &500, &1_000);
    standard.transfer_from(&spender, &owner, &spender, &501);
}

#[test]
#[should_panic]
fn without_a_permission_a_spender_takes_nothing() {
    let e = Env::default();
    let client = create_client(&e);
    let standard = token::Client::new(&e, &client.address);
    let owner = Address::generate(&e);
    let spender = Address::generate(&e);
    client.claim(&owner);

    e.mock_all_auths();
    standard.transfer_from(&spender, &owner, &spender, &1);
}
