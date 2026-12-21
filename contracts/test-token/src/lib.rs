#![no_std]
// Same setting as the token library's own examples: the contract's functions are reached
// through the code the macros generate, which the compiler does not count as a use.
#![allow(dead_code)]

mod contract;
#[cfg(test)]
mod test;
