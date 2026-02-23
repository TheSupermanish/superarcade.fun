# ZK Proofs + On-Chain Escrow Architecture

## Overview

SuperArcade uses two independent on-chain systems that work together:

1. **ZK Proofs (Groth16 + Poseidon)** - Prevent cheating in commit-reveal games
2. **XLM Escrow** - Lock real XLM wagers on-chain, distribute to winners

These are **separate flows** that don't block each other. Games resolve off-chain for speed; on-chain verification serves as an async cryptographic audit trail.

---

## Which Games Use ZK Proofs?

| Game | Circuit | Proves | Private Inputs |
|------|---------|--------|----------------|
| Rock-Paper-Scissors | `choice_commitment` | Valid choice (0-2) committed | `choice`, `salt` |
| Poker | `hand_commitment` | Valid hole cards (0-51, distinct) committed | `card1`, `card2`, `salt` |
| Battleship | `board_commitment` | Valid ship placement (6 cells, binary board) committed | `board[25]`, `salt` |
| Tic-Tac-Toe | None | N/A (no hidden information) | N/A |

---

## Transaction Timeline

A wagered ZK game produces **3 separate on-chain transactions**:

```
t=0     start_game()          Escrow: lock wagers from both players
        [blocks until confirmed]

t=10s   submit_commitment()   ZK: submit Groth16 proof (fire-and-forget, async)
        [does NOT block game]

t=2min  end_game()            Escrow: distribute pot (winner gets 95%, platform gets 5%)
        [blocks until confirmed]
```

---

## Detailed Flow

### Phase 1: Game Start (Escrow Lock)

```
Player creates room (wager: 10 XLM)
  |
  v
Server calls callStartGame()
  |-- Admin authorizes tx (platform sponsors gas)
  |-- token.transfer_from(player1, contract, 10 XLM)  // from pre-approved allowance
  |-- token.transfer_from(player2, contract, 10 XLM)
  |-- GameSession stored on-chain: { wager_amount: 100000000, escrow_funded: true }
  |
  v
Wait for tx confirmation (~5s)
  |
  v
Game begins
```

### Phase 2: Commitment (ZK Proof Generation + Submission)

```
Client-side (browser):
  |
  |-- Generate salt (random 256-bit number)
  |-- Compute commitment = Poseidon(secret_data, salt)
  |-- Generate Groth16 proof via snarkjs (proves commitment is valid)
  |-- Send { commitmentHash, proof: { pi_a, pi_b, pi_c } } to server via Socket.IO
  |
  v
Server-side:
  |
  |-- Validate move and apply to game state (immediate, synchronous)
  |-- Emit updated game state to all players
  |
  |-- ASYNC (fire-and-forget): submitProofOnChain()
  |   |-- Convert proof components to bytes (G1, G2 points)
  |   |-- Build public inputs array [commitmentHash, ...]
  |   |-- Call contract.submit_commitment()
  |   |   |-- Cross-contract call to ZK Verifier
  |   |   |-- Groth16 verification on-chain
  |   |   |-- Store commitment + proof_verified flag
  |   |-- If success: emit ZK_VERIFIED_ONCHAIN event
  |   |-- If failure: log error, game continues unaffected
```

### Phase 3: Reveal (Local Verification)

```
Client-side:
  |-- Send { choice/cards, salt } to server
  |
  v
Server-side:
  |-- Recompute: Poseidon(revealed_data, salt)
  |-- Compare against stored commitmentHash
  |-- If match: apply reveal, continue game
  |-- If mismatch: reject move (player was cheating)
```

### Phase 4: Game End (Escrow Settlement)

```
Game finishes (winner determined by game engine)
  |
  v
Server calls callEndGame(outcome)
  |
  |-- outcome = Player1Won | Player2Won | Draw
  |
  v
On-chain contract:
  |-- Draw: refund both players (10 XLM each)
  |-- Win:
  |   |-- pot = 20 XLM
  |   |-- fee = pot * 5% = 1 XLM
  |   |-- payout = pot - fee = 19 XLM
  |   |-- token.transfer(contract, winner, 19 XLM)
  |   |-- token.transfer(contract, platform_wallet, 1 XLM)
  |
  v
Server emits ESCROW_SETTLED event with tx hash
```

---

## Approval Flow (One-Time)

Before playing wagered games, players must approve the contract to spend their XLM:

```
Player clicks "Play 10 XLM"
  |
  v
Check allowance (read-only RPC call)
  |-- If allowance >= wager: proceed to game
  |-- If allowance < wager:
      |
      v
      Server builds unsigned approve() tx
        |-- token.approve(player, contract, 10000 XLM, expiry)
        |-- Admin is tx source (pays gas)
        |-- Player must sign the auth entry
      |
      v
      Client signs via Freighter wallet
      |
      v
      Submit to Stellar RPC
      |
      v
      Allowance set for ~6 months (3M ledgers)
      |
      v
      Player can now play wagered games without re-approving
```

**For AI Agents:** Auto-approve on startup using the agent's secret key.

---

## Why Separate ZK and Escrow?

1. **Performance** - ZK verification is expensive (~60s on-chain). Blocking gameplay would be unacceptable.

2. **Fault Tolerance** - If ZK verification fails (network error, RPC congestion), the game still works. The off-chain engine enforces rules locally.

3. **Simplicity** - Escrow only needs the game outcome (win/lose/draw), not the ZK proofs. The contract's `end_game` doesn't reference `submit_commitment` at all.

4. **Auditability** - On-chain ZK proofs create an immutable record that commitments were valid. Anyone can verify after the fact.

---

## Smart Contract Functions

| Function | Purpose | Auth | Blocks Game? |
|----------|---------|------|-------------|
| `start_game(wager)` | Register game + lock escrow | Admin | Yes (must confirm before game proceeds) |
| `submit_commitment(proof)` | Submit + verify ZK proof | Admin | No (fire-and-forget) |
| `end_game(outcome)` | Distribute escrow based on outcome | Admin | Yes (must confirm for payout) |
| `emergency_refund(session)` | Admin refund for stuck games | Admin | N/A |

---

## Proof Format

**Client generates (snarkjs output):**
```json
{
  "pi_a": ["12345...", "67890...", "1"],
  "pi_b": [["111...", "222..."], ["333...", "444..."], ["1", "0"]],
  "pi_c": ["777...", "888...", "1"]
}
```

**Server converts to bytes for Soroban:**
```
pi_a → 64 bytes (two 32-byte big-endian field elements)
pi_b → 128 bytes (four 32-byte big-endian field elements)
pi_c → 64 bytes (two 32-byte big-endian field elements)
```

**Public inputs (commitment hash):**
```
U256 split into 4 x u64: [hi_hi, hi_lo, lo_hi, lo_lo]
```

---

## Circuits

Located in `packages/zk/circuits/`:

- `choice_commitment.circom` - RPS: `Poseidon(choice, salt)` where `choice in {0,1,2}`
- `hand_commitment.circom` - Poker: `Poseidon(card1, card2, salt)` where cards in `{0..51}`, `card1 != card2`
- `board_commitment.circom` - Battleship: `Poseidon(board[25], salt)` where board is binary and `sum(board) == 6`

Setup scripts: `packages/zk/scripts/setup-rps.sh`, `setup-poker.sh`

Verification keys exported to: `apps/web/public/zk/` and set on-chain via `packages/contracts/scripts/set-vkeys.ts`

---

## Timeout + Disconnect Handling

All timeout/disconnect scenarios settle escrow correctly:

| Scenario | Outcome | Escrow Action |
|----------|---------|---------------|
| Player leaves mid-game | Turn timer expires, opponent wins | Payout to winner (95%) |
| Bot crashes | Turn timer expires, human wins | Payout to winner (95%) |
| Both disconnect | Draw detected | Refund both players |
| ZK proof fails on-chain | Game continues off-chain | Escrow settles based on game outcome |
| start_game tx fails | Room cancelled, no escrow to settle | No action |

---

## Contract Addresses (Stellar Testnet)

| Contract | Address |
|----------|---------|
| SuperArcade Game | `CA7WP4P3GMMWDE4TGQP3UT4KRC5FVGCQ2QZCARSMPQRUBZBSWJATBQAZ` |
| ZK Verifier | `CC2S6BJWYF7KTGNMJNJQFVJCLM5QIRR2OMTQBGGJLJ73YBFFKB7IG6TO` |
| Game Hub | `CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG` |
| XLM SAC | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
