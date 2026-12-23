#!/usr/bin/env bash
# Builds the test pool and deploys it to the Stellar test network, for XLM and the test token.
#
#   bash deploy.sh
#
# Test network only. The network is not an argument.
set -euo pipefail
cd "$(dirname "$0")"

IDENTITY="${DEPLOYER:-token-deployer}"
# The wallet's test token, JTEST. Another address can be given for a token deployed anew.
TEST_TOKEN="${TEST_TOKEN:-CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG}"

# A contract's address follows from the deploying account and this value. Keeping both the
# same gives the same address again after the test network was reset.
SALT="6a6179782d746573742d706f6f6c2d7631000000000000000000000000000000"

# The deploying account pays for the deployment and has no say over the pool afterwards.
if ! stellar keys address "$IDENTITY" >/dev/null 2>&1; then
  echo "Making the deploying account \"$IDENTITY\" and funding it from the test faucet."
  stellar keys generate "$IDENTITY" --network testnet --fund
fi

# XLM as contracts see it: the network's own contract for it. The CLI works out its address.
XLM="$(stellar contract id asset --asset native --network testnet)"
echo "XLM:        $XLM"
echo "Test token: $TEST_TOKEN"

stellar contract build --locked

stellar contract deploy \
  --wasm target/wasm32v1-none/release/test_pool.wasm \
  --source-account "$IDENTITY" \
  --network testnet \
  --salt "$SALT" \
  --alias test-pool \
  -- \
  --token_a "$XLM" \
  --token_b "$TEST_TOKEN"
