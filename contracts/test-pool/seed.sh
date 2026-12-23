#!/usr/bin/env bash
# Fills the test pool: sends XLM from the deploying account and claims test tokens for the pool.
#
#   bash seed.sh <pool address> [whole XLM] [number of claims]
#
# Without the last two: 2,000 XLM and 20 claims of 1,000 test tokens each, so that 1 XLM
# trades for about 10 test tokens. Run it again at any time to add more.
#
# Test network only. The network is not an argument.
set -euo pipefail
cd "$(dirname "$0")"

POOL="${1:?Give the pool address, the one deploy.sh printed, as the first argument.}"
WHOLE_XLM="${2:-2000}"
CLAIMS="${3:-20}"
IDENTITY="${DEPLOYER:-token-deployer}"
TEST_TOKEN="${TEST_TOKEN:-CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG}"

case "$POOL" in
  C???????????????????????????????????????????????????????) ;;
  *) echo "The pool address has 56 characters and starts with C." >&2; exit 1 ;;
esac
case "$WHOLE_XLM$CLAIMS" in
  *[!0-9]*) echo "The XLM amount and the number of claims are whole numbers." >&2; exit 1 ;;
esac

XLM="$(stellar contract id asset --asset native --network testnet)"
FROM="$(stellar keys address "$IDENTITY")"

if [ "$WHOLE_XLM" -gt 0 ]; then
  echo "Sending $WHOLE_XLM XLM to the pool."
  # Amounts are counted in ten-millionths.
  stellar contract invoke --id "$XLM" --source-account "$IDENTITY" --network testnet \
    -- transfer --from "$FROM" --to "$POOL" --amount "${WHOLE_XLM}0000000"
fi

i=0
while [ "$i" -lt "$CLAIMS" ]; do
  i=$((i + 1))
  echo "Claim $i of $CLAIMS: 1,000 test tokens for the pool."
  stellar contract invoke --id "$TEST_TOKEN" --source-account "$IDENTITY" --network testnet \
    -- claim --to "$POOL"
done

echo "The pool now holds, in ten-millionths (XLM first):"
# A read: nothing is sent, and the CLI does not remark on it.
stellar contract invoke --id "$POOL" --source-account "$IDENTITY" --network testnet --send no -- reserves
