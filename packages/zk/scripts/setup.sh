#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PKG_DIR="$(dirname "$SCRIPT_DIR")"
BUILD_DIR="$PKG_DIR/build"
CIRCUIT_DIR="$PKG_DIR/circuits"

mkdir -p "$BUILD_DIR"

echo "=== ZK Battleship: Trusted Setup ==="

# 1. Install circomlib if not present
if [ ! -d "$PKG_DIR/node_modules/circomlib" ]; then
  echo "[1/6] Installing circomlib..."
  cd "$PKG_DIR" && npm install circomlib
else
  echo "[1/6] circomlib already installed"
fi

# 2. Compile circuit
echo "[2/6] Compiling board_commitment circuit..."
circom "$CIRCUIT_DIR/board_commitment.circom" \
  --r1cs --wasm --sym \
  -o "$BUILD_DIR"

# 3. Powers of Tau ceremony (phase 1)
if [ ! -f "$BUILD_DIR/pot14_final.ptau" ]; then
  echo "[3/6] Running Powers of Tau ceremony..."
  snarkjs powersoftau new bn128 14 "$BUILD_DIR/pot14_0000.ptau" -v
  snarkjs powersoftau contribute "$BUILD_DIR/pot14_0000.ptau" "$BUILD_DIR/pot14_0001.ptau" \
    --name="First contribution" -v -e="random entropy for battleship"
  snarkjs powersoftau prepare phase2 "$BUILD_DIR/pot14_0001.ptau" "$BUILD_DIR/pot14_final.ptau" -v
  rm -f "$BUILD_DIR/pot14_0000.ptau" "$BUILD_DIR/pot14_0001.ptau"
else
  echo "[3/6] Powers of Tau already computed"
fi

# 4. Groth16 setup (phase 2)
echo "[4/6] Running Groth16 setup..."
snarkjs groth16 setup "$BUILD_DIR/board_commitment.r1cs" "$BUILD_DIR/pot14_final.ptau" \
  "$BUILD_DIR/board_commitment_0000.zkey"

snarkjs zkey contribute "$BUILD_DIR/board_commitment_0000.zkey" "$BUILD_DIR/board_commitment_final.zkey" \
  --name="Battleship contribution" -v -e="zk battleship on stellar"

rm -f "$BUILD_DIR/board_commitment_0000.zkey"

# 5. Export verification key
echo "[5/6] Exporting verification key..."
snarkjs zkey export verificationkey "$BUILD_DIR/board_commitment_final.zkey" \
  "$BUILD_DIR/board_commitment_vkey.json"

# 6. Copy artifacts for web
echo "[6/6] Done! Circuit artifacts in $BUILD_DIR"
echo ""
echo "Files:"
ls -lh "$BUILD_DIR/board_commitment"* 2>/dev/null || true
ls -lh "$BUILD_DIR/"*.ptau 2>/dev/null || true
echo ""
echo "To use in browser, copy these to apps/web/public/zk/:"
echo "  - build/board_commitment_js/board_commitment.wasm"
echo "  - build/board_commitment_final.zkey"
echo "  - build/board_commitment_vkey.json"
