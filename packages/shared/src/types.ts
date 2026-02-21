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

// Leaderboard
export interface LeaderboardEntry {
  playerId: string;
  displayName: string;
  playerType: 'human' | 'agent';
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
}
