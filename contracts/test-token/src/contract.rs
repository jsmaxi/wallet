//! Test token for the wallet's demo.
//!
//! A plain SEP-41 token put together from OpenZeppelin's Stellar library: balances, transfers,
//! allowances, burning, name, symbol and decimals all come from the library unchanged.
//!
//! One function is our own: `claim`. It hands a fixed amount to any address, for anyone who
//! asks. That is what makes this a test token and nothing else: anyone can make more of it,
//! so it has no value. There is no owner, no administrator and no upgrade function. Once
//! deployed, nobody can change this contract.
//!
//! Test network only.

use soroban_sdk::{contract, contractimpl, Address, Env, MuxedAddress, String};
use stellar_tokens::fungible::{burnable::FungibleBurnable, Base, Compose, FungibleToken};

/// Seven decimals, as Stellar assets have.
pub const DECIMALS: u32 = 7;

/// What one claim hands out: 1,000 tokens, in the token's smallest units.
pub const CLAIM_UNITS: i128 = 1_000 * 10_000_000;

#[contract]
pub struct TestToken;

#[contractimpl]
impl TestToken {
    /// Runs once, when the contract is deployed. The name and the symbol are given then,
    /// and cannot be changed afterwards.
    pub fn __constructor(e: &Env, name: String, symbol: String) {
        Base::set_metadata(e, DECIMALS, name, symbol);
    }

    /// Mints `CLAIM_UNITS` of this test token to `to`.
    ///
    /// Anyone may call this, for any address, as often as they like. No approval is asked
    /// of anyone: receiving a token needs none, and there is no supply to protect.
    pub fn claim(e: &Env, to: Address) {
        // Minting goes through the contract type, as the library asks.
        <Self as FungibleToken>::ContractType::mint(e, &to, CLAIM_UNITS);
    }
}

// The standard token functions. `Compose<(Base,)>` selects the library's plain token, and the
// macro fills in every function with the library's own code.
#[contractimpl(contracttrait)]
impl FungibleToken for TestToken {
    type ContractType = Compose<(Base,)>;
}

// SEP-41 also asks for `burn` and `burn_from`. Library code again.
#[contractimpl(contracttrait)]
impl FungibleBurnable for TestToken {}
