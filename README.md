# MOLTIPLY.fun — ZK Battleship on Stellar

A real-time multiplayer Battleship game with **zero-knowledge proofs** for hidden board verification and **Soroban smart contracts** for on-chain game settlement on Stellar.

Built for the **ZK Gaming on Stellar** hackathon.

## How ZK Powers the Gameplay

In Battleship, each player hides their ship placement from their opponent. Zero-knowledge proofs solve the trust problem:

1. **Board Commitment**: When placing ships, each player generates a **Poseidon hash commitment** of their board layout using a Groth16 ZK circuit. This proof guarantees:
   - All board cells are binary (ship or empty)
   - Exactly 6 cells contain ships (3+2+1)
   - The hash matches the committed board

2. **Verifiable Gameplay**: The commitment hash is stored on-chain. After the game, anyone can verify the player's board was valid without ever seeing the actual ship positions.

3. **Circuit**: `packages/zk/circuits/board_commitment.circom` — Circom circuit compiled to WASM for browser-side proof generation via snarkjs.

## Architecture

```
┌─────────────────┐     Socket.IO      ┌──────────────────┐
│   Next.js Web   │◄──────────────────►│   Express Server  │
│   (React 19)    │    Real-time moves  │   (Game Engine)   │
│   + Freighter   │                     │   + Battleship    │
│   + snarkjs     │                     │   + Stellar SDK   │
└────────┬────────┘                     └────────┬──────────┘
         │                                        │
         │  ZK Proof                              │  start_game / end_game
         │  Generation                            │
         ▼                                        ▼
┌─────────────────┐                     ┌──────────────────┐
│  Circom Circuit  │                     │  Soroban Contract │
│  (board_commit)  │                     │  (Stellar Testnet)│
└─────────────────┘                     └────────┬──────────┘
                                                  │
                                                  ▼
                                        ┌──────────────────┐
                                        │    Game Hub       │
                                        │  CB4VZAT...EMYG  │
                                        └──────────────────┘
```

**Hybrid approach**: Real-time gameplay via Socket.IO for instant UX. On-chain settlement via Soroban for verifiability. ZK proofs for trustless hidden information.

## Project Structure

```
moltiply.fun/
├── apps/
│   ├── web/               # Next.js frontend (React 19, Tailwind 4)
│   ├── server/            # Express + Socket.IO game server
│   └── agent/             # AI agent player
├── packages/
│   ├── shared/            # Types, constants, events (single source of truth)
│   ├── zk/                # Circom circuits + snarkjs prover/verifier
│   └── contracts/         # Soroban smart contract (Rust)
```

## Game: ZK Battleship

- **5x5 grid** with 3 ships (sizes 3, 2, 1 = 6 total cells)
- **Setup phase**: Both players place ships simultaneously, generating ZK board commitment proofs
- **Playing phase**: Alternating shots, hit/miss feedback, opponent ships hidden
- **Win condition**: First to sink all 6 opponent ship cells

## Setup

### Prerequisites

```bash
# Node.js 20+, pnpm
npm install -g pnpm

# Rust + WASM target (for Soroban contract)
rustup target add wasm32-unknown-unknown

# Stellar CLI (for contract deployment)
cargo install --locked stellar-cli --features opt

# Circom + snarkjs (for ZK circuits)
cargo install --locked circom
npm install -g snarkjs
```

### Install & Run

```bash
# Install all dependencies
pnpm install

# Start the game server
pnpm --filter @moltiply/server dev

# Start the web frontend (separate terminal)
pnpm --filter @moltiply/web dev
```

Open http://localhost:13337 to play.

### Build ZK Circuits (optional)

```bash
cd packages/zk
npm install circomlib
bash scripts/setup.sh
# Copy build artifacts to apps/web/public/zk/
```

### Deploy Soroban Contract

```bash
cd packages/contracts
cargo build --target wasm32-unknown-unknown --release
bash scripts/deploy.sh
# Set BATTLESHIP_CONTRACT_ID and STELLAR_ADMIN_SECRET in server .env
```

## Environment Variables

### Server (`apps/server/.env`)
```
PORT=3001
CORS_ORIGIN=http://localhost:13337
BATTLESHIP_CONTRACT_ID=<deployed contract id>
STELLAR_ADMIN_SECRET=<admin secret key>
```

### Web (`apps/web/.env.local`)
```
NEXT_PUBLIC_SERVER_URL=http://localhost:1337
```

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 16, React 19, Tailwind 4, Zustand |
| Real-time | Socket.IO |
| Wallet | Freighter (Stellar wallet extension) |
| ZK Proofs | Circom 2.0, snarkjs (Groth16 on BN254) |
| Smart Contract | Soroban SDK 25.0.2 (Rust) |
| Blockchain | Stellar Testnet |
| Game Hub | `CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG` |

## Key Files

- `packages/shared/src/types.ts` — All game types including `BattleshipState`
- `apps/server/src/game/engines/BattleshipEngine.ts` — Core game logic
- `apps/web/src/components/game/BattleshipBoard.tsx` — Game UI
- `packages/zk/circuits/board_commitment.circom` — ZK circuit
- `packages/contracts/src/lib.rs` — Soroban smart contract
- `apps/server/src/blockchain/stellar.ts` — Server ↔ Stellar bridge

## License

MIT
