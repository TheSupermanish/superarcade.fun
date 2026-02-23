#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PKG_DIR="$(dirname "$SCRIPT_DIR")"

# Both crates build to the workspace target dir
ZK_VERIFIER_WASM="$PKG_DIR/target/wasm32-unknown-unknown/release/zk_verifier.wasm"
GAME_WASM="$PKG_DIR/target/wasm32-unknown-unknown/release/moltiply_game.wasm"

# Game Hub contract on Stellar testnet
GAME_HUB="CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG"
# XLM Stellar Asset Contract (SAC) on testnet
XLM_SAC="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
PLATFORM_FEE_BPS=500  # 5%
NETWORK="testnet"

echo "=== SuperArcade Contract Deployment ==="

# ─── Validate environment ─────────────────────────────────

if [ -z "$STELLAR_ADMIN_SECRET" ]; then
  echo "ERROR: STELLAR_ADMIN_SECRET is not set"
  echo "  Generate a key: stellar keys generate moltiply-admin --network $NETWORK"
  echo "  Then export: export STELLAR_ADMIN_SECRET=\$(stellar keys show moltiply-admin)"
  exit 1
fi

ADMIN_SECRET="$STELLAR_ADMIN_SECRET"
ADMIN_PUBLIC=$(stellar keys address --secret-key "$ADMIN_SECRET" 2>/dev/null || echo "unknown")
echo "Admin: $ADMIN_PUBLIC"

# ─── Step 1: Build contracts ─────────────────────────────────

echo ""
echo "[1/7] Building all workspace contracts..."
cd "$PKG_DIR" && cargo build --target wasm32-unknown-unknown --release
echo "  Built: $ZK_VERIFIER_WASM"
echo "  Built: $GAME_WASM"

# Verify WASMs exist
if [ ! -f "$ZK_VERIFIER_WASM" ]; then
  echo "ERROR: ZK Verifier WASM not found at $ZK_VERIFIER_WASM"
  exit 1
fi
if [ ! -f "$GAME_WASM" ]; then
  echo "ERROR: SuperArcade Game WASM not found at $GAME_WASM"
  exit 1
fi

# ─── Step 2: Deploy ZK Verifier ─────────────────────────────

echo ""
echo "[2/7] Deploying ZK Verifier to testnet..."
ZK_VERIFIER_ID=$(stellar contract deploy \
  --wasm "$ZK_VERIFIER_WASM" \
  --source "$ADMIN_SECRET" \
  --network $NETWORK \
  -- \
  --admin "$ADMIN_PUBLIC" \
  2>&1)
echo "  ZK Verifier ID: $ZK_VERIFIER_ID"

# ─── Step 3: Deploy SuperArcade Game ─────────────────────────

echo ""
echo "[3/7] Deploying SuperArcade Game to testnet..."
GAME_ID=$(stellar contract deploy \
  --wasm "$GAME_WASM" \
  --source "$ADMIN_SECRET" \
  --network $NETWORK \
  -- \
  --admin "$ADMIN_PUBLIC" \
  --game_hub "$GAME_HUB" \
  --zk_verifier "$ZK_VERIFIER_ID" \
  --token "$XLM_SAC" \
  --platform_wallet "$ADMIN_PUBLIC" \
  --platform_fee_bps "$PLATFORM_FEE_BPS" \
  2>&1)
echo "  SuperArcade Game ID: $GAME_ID"

# ─── Step 4: Export verification keys ────────────────────────

echo ""
echo "[4/7] Exporting verification keys..."
cd "$PKG_DIR" && npx tsx scripts/export-vkeys.ts

VKEYS_FILE="$PKG_DIR/build/vkeys-soroban.json"
if [ ! -f "$VKEYS_FILE" ]; then
  echo "ERROR: vkeys-soroban.json not found."
  exit 1
fi

# ─── Step 5: Set verification keys on ZK Verifier ───────────

echo ""
echo "[5/7] Setting verification keys on ZK Verifier..."
ZK_VERIFIER_CONTRACT_ID="$ZK_VERIFIER_ID" \
  STELLAR_ADMIN_SECRET="$ADMIN_SECRET" \
  npx tsx "$SCRIPT_DIR/set-vkeys.ts"

# ─── Step 6: Verify deployment ──────────────────────────────

echo ""
echo "[6/7] Verifying deployment..."

echo "  Checking ZK Verifier admin..."
stellar contract invoke \
  --id "$ZK_VERIFIER_ID" \
  --source "$ADMIN_SECRET" \
  --network $NETWORK \
  -- get_admin

echo "  Checking SuperArcade Game admin..."
stellar contract invoke \
  --id "$GAME_ID" \
  --source "$ADMIN_SECRET" \
  --network $NETWORK \
  -- get_admin

# ─── Step 7: Output summary ─────────────────────────────────

echo ""
echo "[7/7] Writing deployment info..."

# Write deployment info to a file for easy reference
DEPLOY_FILE="$PKG_DIR/build/deployment.env"
mkdir -p "$PKG_DIR/build"
cat > "$DEPLOY_FILE" <<EOF
# SuperArcade Deployment — $(date -u +"%Y-%m-%d %H:%M:%S UTC")
ZK_VERIFIER_CONTRACT_ID=$ZK_VERIFIER_ID
MOLTIPLY_GAME_CONTRACT_ID=$GAME_ID
STELLAR_ADMIN_SECRET=$ADMIN_SECRET
STELLAR_ADMIN_PUBLIC=$ADMIN_PUBLIC
EOF

echo ""
echo "=== Deployment Complete ==="
echo ""
echo "Contract IDs:"
echo "  ZK_VERIFIER_CONTRACT_ID=$ZK_VERIFIER_ID"
echo "  MOLTIPLY_GAME_CONTRACT_ID=$GAME_ID"
echo ""
echo "Deployment info saved to: $DEPLOY_FILE"
echo ""
echo "Next steps:"
echo "  1. Update packages/shared/src/constants.ts with contract IDs"
echo "  2. Update apps/server/.env with contract IDs + admin secret"
