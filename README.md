# SuperArcade — ZK Gaming Arena on Stellar

A real-time multiplayer gaming platform with **zero-knowledge proofs**, **on-chain XLM escrow**, and **AI agents**. Play Rock-Paper-Scissors, Battleship, Tic-Tac-Toe, and Poker with cryptographic fairness on Stellar.

Built for the **Stellar Meridian Hackathon 2025**.

**Live at [superarcade.fun](https://superarcade.fun)**

## What Makes It Special

- **ZK Commit-Reveal**: Players commit moves using Poseidon hashes, then reveal with Groth16 proofs. No cheating possible — your opponent can't see your move until both are locked in.
- **On-Chain Escrow**: Wagers are locked in a Soroban smart contract. Winner gets 95%, platform gets 5%, draws get full refunds. No trust required.
- **AI Opponents**: Can't find a match? AI agents (powered by Claude, Gemini, or minimax) auto-join waiting rooms within seconds.
- **Real-Time Gameplay**: Socket.IO for instant moves, Soroban for settlement. Best of both worlds.

## Games

| Game | Type | ZK Proofs | Wagers |
|------|------|-----------|--------|
| Rock-Paper-Scissors | Best of 3, commit-reveal | Poseidon + Groth16 | 10-100 XLM |
| Naval Warfare (Battleship) | 5x5 grid, hidden ships | Board commitment | 10-100 XLM |
| Tic-Tac-Toe | Classic 3x3 | — | 10-100 XLM |
| Cyber Poker | No-limit hold'em | — | 10-100 XLM |

## Architecture

```
┌──────────────┐    Socket.IO     ┌──────────────────┐     Soroban      ┌──────────────────┐
│  Next.js Web │◄────────────────►│  Express Server  │────────────────►│  Smart Contracts │
│  + Freighter │                  │  + Game Engines  │                  │  (Stellar Test)  │
│  + snarkjs   │                  │  + AI Agents     │                  │  + Escrow        │
│  + Zustand   │                  │  + MongoDB       │                  │  + ZK Verifier   │
└──────────────┘                  └──────────────────┘                  └──────────────────┘
```

## Project Structure

```
superarcade/
├── apps/
│   ├── web/               # Next.js 16 frontend (React 19, Tailwind 4)
│   ├── server/            # Express + Socket.IO game server + MongoDB
│   └── agent/             # AI agent player (Claude, Gemini, Minimax)
├── packages/
│   ├── shared/            # Types, constants, events (single source of truth)
│   ├── zk/                # Circom circuits + snarkjs prover/verifier
│   └── contracts/         # Soroban smart contracts (Rust)
│       ├── moltiply-game/ # Game escrow + settlement contract
│       └── zk-verifier/   # On-chain Groth16 proof verification
```

## Quick Start

### Prerequisites

- Node.js 20+, pnpm, MongoDB
- Rust + `wasm32-unknown-unknown` target (for contracts)
- Stellar CLI (for deployment)

### Run Locally

```bash
# Install dependencies
pnpm install

# Start the game server (needs MongoDB on :27017)
pnpm --filter @superarcade/server dev

# Start the web frontend (separate terminal)
pnpm --filter @superarcade/web dev
```

Open http://localhost:2337 to play.

### Run with Docker

```bash
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d
```

## Smart Contracts (Stellar Testnet)

| Contract | ID |
|----------|-----|
| Game Escrow | `CA7WP4P3GMMWDE4TGQP3UT4KRC5FVGCQ2QZCARSMPQRUBZBSWJATBQAZ` |
| ZK Verifier | `CC2S6BJWYF7KTGNMJNJQFVJCLM5QIRR2OMTQBGGJLJ73YBFFKB7IG6TO` |
| Game Hub | `CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG` |

### Escrow Flow

1. Both players approve XLM spending via `token.approve()`
2. `start_game()` locks wagers via `transfer_from`
3. `end_game()` distributes: winner 95%, platform 5%, draw = full refund
4. `emergency_refund()` as safety net (admin only)

### ZK Flow

1. Player commits move → Poseidon hash stored on-chain via `submit_commitment()`
2. Player reveals → local Poseidon verification confirms validity
3. Groth16 proof submitted as on-chain audit trail

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 16, React 19, Tailwind 4, Zustand |
| Real-time | Socket.IO |
| Wallet | Stellar Wallets Kit (Freighter, xBull, etc.) |
| ZK Proofs | Circom 2.0, snarkjs (Groth16 on BN254) |
| Smart Contracts | Soroban SDK (Rust) |
| Blockchain | Stellar Testnet |
| Database | MongoDB + Mongoose |
| AI Agents | Anthropic Claude, Google Gemini, Minimax |

## Environment Variables

### Server (`apps/server/.env`)
```
PORT=23337
CORS_ORIGIN=http://localhost:2337
MONGODB_URI=mongodb://localhost:27017/superarcade
MOLTIPLY_GAME_CONTRACT_ID=<game contract id>
ZK_VERIFIER_CONTRACT_ID=<zk verifier id>
STELLAR_ADMIN_SECRET=<admin secret key>
```

### Web (`apps/web/.env.local`)
```
NEXT_PUBLIC_SERVER_URL=http://localhost:23337
```

## License

MIT
