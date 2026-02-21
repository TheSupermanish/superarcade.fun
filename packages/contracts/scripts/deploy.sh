#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PKG_DIR="$(dirname "$SCRIPT_DIR")"
WASM_PATH="$PKG_DIR/target/wasm32-unknown-unknown/release/battleship_contract.wasm"

# Game Hub contract on Stellar testnet
GAME_HUB="CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG"
NETWORK="testnet"

echo "=== Battleship Contract Deployment ==="

# 1. Check if WASM exists
if [ ! -f "$WASM_PATH" ]; then
  echo "Building contract..."
  cd "$PKG_DIR" && cargo build --target wasm32-unknown-unknown --release
fi

echo "[1/4] WASM built: $WASM_PATH"

# 2. Generate admin keypair if not set
if [ -z "$STELLAR_ADMIN_SECRET" ]; then
  echo "[2/4] Generating admin keypair..."
  KEYS=$(stellar keys generate battleship-admin --network $NETWORK 2>&1 || true)
  ADMIN_SECRET=$(stellar keys show battleship-admin 2>&1 || echo "")
  ADMIN_PUBLIC=$(stellar keys address battleship-admin 2>&1 || echo "")
  echo "  Admin Public: $ADMIN_PUBLIC"
  echo "  Admin Secret: $ADMIN_SECRET"
  echo ""
  echo "  IMPORTANT: Fund this account at https://friendbot.stellar.org/?addr=$ADMIN_PUBLIC"
  echo "  Then set: export STELLAR_ADMIN_SECRET=$ADMIN_SECRET"
else
  ADMIN_SECRET="$STELLAR_ADMIN_SECRET"
  echo "[2/4] Using existing admin key"
fi

# 3. Deploy contract
echo "[3/4] Deploying contract to testnet..."
CONTRACT_ID=$(stellar contract deploy \
  --wasm "$WASM_PATH" \
  --source "$ADMIN_SECRET" \
  --network $NETWORK \
  2>&1)

echo "  Contract ID: $CONTRACT_ID"

# 4. Initialize contract
echo "[4/4] Initializing contract..."
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source "$ADMIN_SECRET" \
  --network $NETWORK \
  -- __constructor \
  --admin "$ADMIN_PUBLIC" \
  --game_hub "$GAME_HUB"

echo ""
echo "=== Deployment Complete ==="
echo "Contract ID: $CONTRACT_ID"
echo ""
echo "Add to your .env files:"
echo "  BATTLESHIP_CONTRACT_ID=$CONTRACT_ID"
echo "  STELLAR_ADMIN_SECRET=$ADMIN_SECRET"
