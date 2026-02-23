#!/bin/bash
# Test script: launch multiple bot pairs to play different game types
# Usage: bash scripts/test-bots.sh

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TSX="$ROOT_DIR/node_modules/.bin/tsx"
AGENT_DIR="$ROOT_DIR/apps/agent"
LOG_DIR="/tmp/superarcade-bots"

mkdir -p "$LOG_DIR"

# Common env
export SERVER_URL=http://localhost:23337
export STRATEGY=minimax
export THINK_DELAY_MS=500
export WAGER_AMOUNT=0

echo "=== Launching Bot Test Suite ==="
echo "Logs in: $LOG_DIR"

# ─── RPS Pair ───────────────────────────────────────────
echo ""
echo "[1] Starting RPS Bot 1 (AlphaBot)..."
AGENT_NAME=AlphaBot GAME_TYPE=rps \
  "$TSX" "$AGENT_DIR/src/index.ts" > "$LOG_DIR/rps-bot1.log" 2>&1 &
RPS1_PID=$!
sleep 2

echo "[2] Starting RPS Bot 2 (BetaBot)..."
AGENT_NAME=BetaBot GAME_TYPE=rps \
  "$TSX" "$AGENT_DIR/src/index.ts" > "$LOG_DIR/rps-bot2.log" 2>&1 &
RPS2_PID=$!

# ─── Tic-Tac-Toe Pair ───────────────────────────────────
sleep 2
echo ""
echo "[3] Starting TicTacToe Bot 1 (GammaBot)..."
AGENT_NAME=GammaBot GAME_TYPE=tic-tac-toe \
  "$TSX" "$AGENT_DIR/src/index.ts" > "$LOG_DIR/ttt-bot1.log" 2>&1 &
TTT1_PID=$!
sleep 2

echo "[4] Starting TicTacToe Bot 2 (DeltaBot)..."
AGENT_NAME=DeltaBot GAME_TYPE=tic-tac-toe \
  "$TSX" "$AGENT_DIR/src/index.ts" > "$LOG_DIR/ttt-bot2.log" 2>&1 &
TTT2_PID=$!

# ─── Poker Pair ──────────────────────────────────────────
sleep 2
echo ""
echo "[5] Starting Poker Bot 1 (EpsilonBot)..."
AGENT_NAME=EpsilonBot GAME_TYPE=poker \
  "$TSX" "$AGENT_DIR/src/index.ts" > "$LOG_DIR/poker-bot1.log" 2>&1 &
PKR1_PID=$!
sleep 2

echo "[6] Starting Poker Bot 2 (ZetaBot)..."
AGENT_NAME=ZetaBot GAME_TYPE=poker \
  "$TSX" "$AGENT_DIR/src/index.ts" > "$LOG_DIR/poker-bot2.log" 2>&1 &
PKR2_PID=$!

echo ""
echo "All bots launched. PIDs:"
echo "  RPS:    $RPS1_PID, $RPS2_PID"
echo "  TTT:    $TTT1_PID, $TTT2_PID"
echo "  Poker:  $PKR1_PID, $PKR2_PID"
echo ""
echo "Monitoring for 90 seconds..."

# Monitor for a while
for i in $(seq 1 18); do
  sleep 5
  echo ""
  echo "--- ${i}x5s elapsed ---"

  # Check server logs for Stellar calls
  STELLAR_LINES=$(grep -c '\[Stellar\]' /tmp/superarcade-server.log 2>/dev/null || echo 0)
  echo "Server Stellar log lines: $STELLAR_LINES"

  # Show latest Stellar log entries
  grep '\[Stellar\]' /tmp/superarcade-server.log 2>/dev/null | tail -3

  # Check if bots are still alive
  for pid in $RPS1_PID $RPS2_PID $TTT1_PID $TTT2_PID $PKR1_PID $PKR2_PID; do
    kill -0 $pid 2>/dev/null || echo "  Bot $pid exited"
  done
done

echo ""
echo "=== Stopping bots ==="
kill $RPS1_PID $RPS2_PID $TTT1_PID $TTT2_PID $PKR1_PID $PKR2_PID 2>/dev/null

echo ""
echo "=== Bot Logs Summary ==="
for log in "$LOG_DIR"/*.log; do
  echo ""
  echo "--- $(basename $log) ---"
  tail -15 "$log"
done

echo ""
echo "=== Server Stellar Logs ==="
grep '\[Stellar\]' /tmp/superarcade-server.log 2>/dev/null || echo "No Stellar logs found"
