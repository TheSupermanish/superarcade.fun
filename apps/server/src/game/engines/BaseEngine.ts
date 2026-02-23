import type { GameState, Move, Player } from '@superarcade/shared';

export abstract class BaseEngine {
  abstract readonly gameType: string;
  abstract readonly minPlayers: number;
  abstract readonly maxPlayers: number;
  abstract readonly turnTimeLimit: number;

  abstract createInitialState(players: Player[], roomId: string, wagerAmount?: number): GameState;
  abstract validateMove(state: GameState, playerId: string, move: Move): string | null;
  abstract applyMove(state: GameState, playerId: string, move: Move): GameState;
  abstract checkWinner(state: GameState): string | null;
  abstract getPlayerView(state: GameState, playerId: string): GameState;
  abstract getSpectatorView(state: GameState): GameState;
  abstract handleTimeout(state: GameState, playerId: string): GameState;
}
