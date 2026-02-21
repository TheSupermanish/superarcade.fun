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
