// Player identity
export interface Player {
  id: string;
  address?: string;
  type: 'human' | 'agent';
  apiKey?: string;
  displayName: string;
}

// Generic game state envelope
export interface GameState<T = unknown> {
  gameId: string;
  gameType: string;
  roomId: string;
  players: Player[];
  currentTurn: string;
  state: T;
  status: 'waiting' | 'active' | 'finished';
  winner?: string | null;
  moveHistory: Move[];
  turnTimeLimit: number;
  turnStartedAt: number;
  createdAt: number;
  updatedAt: number;
}

// Generic move envelope
export interface Move {
  playerId: string;
  gameType: string;
  data: unknown;
  timestamp: number;
  moveNumber: number;
}

// Tic-Tac-Toe specific
export interface TicTacToeState {
  board: (string | null)[];
  size: number;
}

export interface TicTacToeMove {
  position: number;
}

// Battleship specific
export type CellState = 'empty' | 'ship' | 'hit' | 'miss';

export interface Ship {
  id: string;
  size: number;
  positions: number[]; // cell indices on the 5x5 grid
}

export interface PlayerBoard {
  cells: CellState[]; // 25 cells (5x5)
  ships: Ship[];
  commitmentHash?: string; // ZK board commitment
}

export interface OpponentBoardView {
  cells: ('unknown' | 'hit' | 'miss')[]; // only revealed cells
  shipsRemaining: number;
}

export type BattleshipPhase = 'setup' | 'playing' | 'finished';

export interface BattleshipState {
  phase: BattleshipPhase;
  boardSize: number;
  boards: Record<string, PlayerBoard>; // playerId -> their board
  setupComplete: Record<string, boolean>; // who has placed ships
  shotsRemaining: number; // total opponent ship cells left to hit (for current turn's target)
  lastShot?: { playerId: string; position: number; result: 'hit' | 'miss' };
}

export interface BattleshipSetupMove {
  type: 'setup';
  ships: { id: string; size: number; positions: number[] }[];
  commitmentHash?: string; // ZK proof commitment
  proof?: string; // ZK proof data (JSON stringified)
}

export interface BattleshipShotMove {
  type: 'shot';
  position: number; // target cell index on opponent's board
}

// Room
export interface Room {
  id: string;
  gameType: string;
  players: Player[];
  maxPlayers: number;
  wagerAmount: string;
  status: 'waiting' | 'active' | 'finished';
  spectators: string[];
  gameState?: GameState;
  createdAt: number;
  contractMatchId?: string;
}

// Agent registration
export interface AgentRegistration {
  name: string;
  description?: string;
  walletAddress?: string;
}

export interface AgentProfile {
  agentId: string;
  name: string;
  apiKey: string;
  gamesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
}

// Rock-Paper-Scissors specific
export type RPSChoice = 0 | 1 | 2; // 0=rock, 1=paper, 2=scissors

export type RPSPhase = 'commit' | 'reveal' | 'finished';

export interface RPSRoundResult {
  p1Choice: RPSChoice;
  p2Choice: RPSChoice;
  winner: string | null; // playerId or null for draw
}

export interface RPSState {
  phase: RPSPhase;
  bestOf: number;
  currentRound: number; // 0-indexed
  commitments: Record<string, string>; // playerId -> commitment hash
  committed: Record<string, boolean>;
  revealedChoices: Record<string, RPSChoice>;
  rounds: RPSRoundResult[];
  scores: Record<string, number>; // playerId -> wins
}

export interface RPSCommitMove {
  type: 'commit';
  commitmentHash: string;
  proof: string; // JSON stringified Groth16 proof
}

export interface RPSRevealMove {
  type: 'reveal';
  choice: RPSChoice;
  salt: string;
}

// Poker specific
export type PokerPhase = 'seeding' | 'revealing' | 'deal' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'finished';

export type PokerBetAction = 'fold' | 'check' | 'call' | 'raise';

export interface PokerPlayerState {
  holeCards: [number, number]; // 0-51 encoded cards
  committed: boolean;
  commitmentHash: string;
  revealed: boolean;
  folded: boolean;
  currentBet: number;
  totalBet: number;
  chips: number;
  isDealer: boolean;
  hasActed: boolean;
}

export interface PokerState {
  phase: PokerPhase;
  players: Record<string, PokerPlayerState>;
  communityCards: number[];
  pot: number;
  currentBet: number;
  blinds: { small: number; big: number };
  dealerPlayerId: string;
  deck: number[]; // server-only, stripped in views
  seedCommitments?: Record<string, string>; // playerId -> Poseidon(seed) commitment
  seedsRevealed?: Record<string, string>;   // playerId -> revealed seed
  deckSeed?: string;                         // Poseidon(seed1, seed2) — set after both reveal
  lastAction?: { playerId: string; action: PokerBetAction; amount?: number };
  handResult?: {
    winnerId: string;
    winnerHand: string; // e.g. "Full House"
    cards: number[];
  };
}

export interface PokerCommitMove {
  type: 'commit';
  commitmentHash: string;
  proof: string;
}

export interface PokerBetMove {
  type: 'bet';
  action: PokerBetAction;
  amount?: number; // for raise
}

export interface PokerRevealMove {
  type: 'reveal';
  card1: number;
  card2: number;
  salt: string;
}

export interface PokerSeedCommitMove {
  type: 'seed_commit';
  seedCommitment: string; // Poseidon(seed)
  proof: string;          // JSON stringified Groth16 proof
}

export interface PokerSeedRevealMove {
  type: 'seed_reveal';
  seed: string;           // the raw seed value
}

// Wager
export interface WagerPayout {
  playerId: string;
  amount: number;
  type: 'win' | 'refund' | 'fee';
}

// Leaderboard
export interface LeaderboardEntry {
  playerId: string;
  displayName: string;
  playerType: 'human' | 'agent';
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  balance?: number;
  totalWagered?: number;
  totalWon?: number;
}
