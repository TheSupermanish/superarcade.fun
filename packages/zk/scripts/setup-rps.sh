#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PKG_DIR="$(dirname "$SCRIPT_DIR")"
BUILD_DIR="$PKG_DIR/build"
CIRCUIT_DIR="$PKG_DIR/circuits"

mkdir -p "$BUILD_DIR"

echo "=== ZK Rock-Paper-Scissors: Trusted Setup ==="

# 1. Install circomlib if not present
if [ ! -d "$PKG_DIR/node_modules/circomlib" ]; then
  echo "[1/6] Installing circomlib..."
  cd "$PKG_DIR" && npm install circomlib
else
  echo "[1/6] circomlib already installed"
fi

# 2. Compile circuit
echo "[2/6] Compiling choice_commitment circuit..."
circom "$CIRCUIT_DIR/choice_commitment.circom" \
  --r1cs --wasm --sym \
  -o "$BUILD_DIR"

# 3. Reuse existing Powers of Tau ceremony (from battleship setup)
if [ ! -f "$BUILD_DIR/pot14_final.ptau" ]; then
  echo "[3/6] Running Powers of Tau ceremony..."
  snarkjs powersoftau new bn128 14 "$BUILD_DIR/pot14_0000.ptau" -v
  snarkjs powersoftau contribute "$BUILD_DIR/pot14_0000.ptau" "$BUILD_DIR/pot14_0001.ptau" \
    --name="First contribution" -v -e="random entropy for rps"
  snarkjs powersoftau prepare phase2 "$BUILD_DIR/pot14_0001.ptau" "$BUILD_DIR/pot14_final.ptau" -v
  rm -f "$BUILD_DIR/pot14_0000.ptau" "$BUILD_DIR/pot14_0001.ptau"
else
  echo "[3/6] Powers of Tau already computed (reusing from battleship)"
fi

# 4. Groth16 setup (phase 2)
echo "[4/6] Running Groth16 setup..."
snarkjs groth16 setup "$BUILD_DIR/choice_commitment.r1cs" "$BUILD_DIR/pot14_final.ptau" \
  "$BUILD_DIR/choice_commitment_0000.zkey"

snarkjs zkey contribute "$BUILD_DIR/choice_commitment_0000.zkey" "$BUILD_DIR/choice_commitment_final.zkey" \
  --name="RPS contribution" -v -e="zk rps on stellar"

rm -f "$BUILD_DIR/choice_commitment_0000.zkey"

# 5. Export verification key
echo "[5/6] Exporting verification key..."
snarkjs zkey export verificationkey "$BUILD_DIR/choice_commitment_final.zkey" \
  "$BUILD_DIR/choice_commitment_vkey.json"

# 6. Copy artifacts for web
WEB_ZK_DIR="$PKG_DIR/../../apps/web/public/zk"
mkdir -p "$WEB_ZK_DIR"

echo "[6/6] Copying artifacts to web/public/zk/..."
cp "$BUILD_DIR/choice_commitment_js/choice_commitment.wasm" "$WEB_ZK_DIR/"
cp "$BUILD_DIR/choice_commitment_final.zkey" "$WEB_ZK_DIR/"
cp "$BUILD_DIR/choice_commitment_vkey.json" "$WEB_ZK_DIR/"

echo ""
echo "Done! Artifacts:"
ls -lh "$WEB_ZK_DIR/choice_commitment"* 2>/dev/null || true
