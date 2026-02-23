import { nanoid } from 'nanoid';
import type { GameState, Move, Player, TicTacToeState, TicTacToeMove } from '@superarcade/shared';
import { GAME_TYPES } from '@superarcade/shared';
import { BaseEngine } from './BaseEngine';

const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
  [0, 3, 6], [1, 4, 7], [2, 5, 8], // cols
  [0, 4, 8], [2, 4, 6],             // diagonals
];

export class TicTacToeEngine extends BaseEngine {
  readonly gameType = GAME_TYPES.TIC_TAC_TOE;
  readonly minPlayers = 2;
  readonly maxPlayers = 2;
  readonly turnTimeLimit = 60;

  createInitialState(players: Player[], roomId: string): GameState<TicTacToeState> {
    return {
      gameId: nanoid(),
      gameType: this.gameType,
      roomId,
      players,
      currentTurn: players[0].id,
      state: {
        board: Array(9).fill(null),
        size: 3,
      },
      status: 'active',
      winner: null,
      moveHistory: [],
      turnTimeLimit: this.turnTimeLimit,
      turnStartedAt: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  validateMove(gameState: GameState<TicTacToeState>, playerId: string, move: Move): string | null {
    if (gameState.currentTurn !== playerId) return 'Not your turn';
    if (gameState.status !== 'active') return 'Game is not active';
    const { position } = move.data as TicTacToeMove;
    if (position < 0 || position > 8) return 'Invalid position';
    if (gameState.state.board[position] !== null) return 'Cell already occupied';
    return null;
  }

  applyMove(gameState: GameState<TicTacToeState>, playerId: string, move: Move): GameState<TicTacToeState> {
    const { position } = move.data as TicTacToeMove;
    const newBoard = [...gameState.state.board];
    newBoard[position] = playerId;

    const otherPlayer = gameState.players.find(p => p.id !== playerId)!;

    const newState: GameState<TicTacToeState> = {
      ...gameState,
      state: { ...gameState.state, board: newBoard },
      currentTurn: otherPlayer.id,
      moveHistory: [...gameState.moveHistory, move],
      turnStartedAt: Date.now(),
      updatedAt: Date.now(),
    };

    // Check for winner
    const winner = this.checkWinner(newState);
    if (winner) {
      newState.status = 'finished';
      newState.winner = winner === 'draw' ? 'draw' : winner;
    }

    return newState;
  }

  checkWinner(gameState: GameState<TicTacToeState>): string | null {
    const { board } = gameState.state;
    for (const [a, b, c] of WIN_LINES) {
      if (board[a] && board[a] === board[b] && board[b] === board[c]) {
        return board[a]!;
      }
    }
    if (board.every(cell => cell !== null)) return 'draw';
    return null;
  }

  getPlayerView(state: GameState<TicTacToeState>): GameState<TicTacToeState> {
    return state; // TTT has no hidden info
  }

  getSpectatorView(state: GameState<TicTacToeState>): GameState<TicTacToeState> {
    return state;
  }

  handleTimeout(state: GameState<TicTacToeState>, playerId: string): GameState<TicTacToeState> {
    const otherPlayer = state.players.find(p => p.id !== playerId)!;
    return { ...state, status: 'finished', winner: otherPlayer.id };
  }
}
