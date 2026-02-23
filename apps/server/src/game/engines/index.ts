import { TicTacToeEngine } from './TicTacToeEngine';
import { BattleshipEngine } from './BattleshipEngine';
import { RPSEngine } from './RPSEngine';
import { PokerEngine } from './PokerEngine';
import type { BaseEngine } from './BaseEngine';

const engines: Record<string, BaseEngine> = {
  'tic-tac-toe': new TicTacToeEngine(),
  'battleship': new BattleshipEngine(),
  'rps': new RPSEngine(),
  'poker': new PokerEngine(),
};

export function getEngine(gameType: string): BaseEngine {
  const engine = engines[gameType];
  if (!engine) throw new Error(`Unknown game type: ${gameType}`);
  return engine;
}

export function getAllEngines(): Record<string, BaseEngine> {
  return { ...engines };
}
