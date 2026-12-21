#!/usr/bin/env bash
# Builds the test token and deploys it to the Stellar test network.
#
#   bash deploy.sh "<name>" "<symbol>"
#
# Test network only. The network is not an argument.
set -euo pipefail
cd "$(dirname "$0")"

NAME="${1:?Give the token name as the first argument.}"
SYMBOL="${2:?Give the token symbol as the second argument.}"
IDENTITY="${DEPLOYER:-token-deployer}"

# A contract's address follows from the deploying account and this value. Keeping both the
# same gives the same address again after the test network was reset.
SALT="6a6179782d746573742d746f6b656e2d76310000000000000000000000000000"

# The token must be recognisable as a test token.
case "$NAME $SYMBOL" in
  *[Tt][Ee][Ss][Tt]*) ;;
  *) echo "The name or the symbol must contain the word \"test\"." >&2; exit 1 ;;
esac

# The deploying account pays for the deployment and has no say over the token afterwards.
if ! stellar keys address "$IDENTITY" >/dev/null 2>&1; then
  echo "Making the deploying account \"$IDENTITY\" and funding it from the test faucet."
  stellar keys generate "$IDENTITY" --network testnet --fund
fi

stellar contract build --locked

stellar contract deploy \
  --wasm target/wasm32v1-none/release/test_token.wasm \
  --source-account "$IDENTITY" \
  --network testnet \
  --salt "$SALT" \
  --alias test-token \
  -- \
  --name "$NAME" \
  --symbol "$SYMBOL"
