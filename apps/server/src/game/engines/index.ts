import { TicTacToeEngine } from './TicTacToeEngine';
import type { BaseEngine } from './BaseEngine';

const engines: Record<string, BaseEngine> = {
  'tic-tac-toe': new TicTacToeEngine(),
};

export function getEngine(gameType: string): BaseEngine {
  const engine = engines[gameType];
  if (!engine) throw new Error(`Unknown game type: ${gameType}`);
  return engine;
}

export function getAllEngines(): Record<string, BaseEngine> {
  return { ...engines };
}
