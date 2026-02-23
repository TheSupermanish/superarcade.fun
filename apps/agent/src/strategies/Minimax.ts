import type { GameState, TicTacToeState, RPSState, BattleshipState, PokerState, PokerBetAction } from '@superarcade/shared';
import type { MoveData } from './GameStrategy';
import { getRPSMove, getBattleshipSetup, getBattleshipShot, getPokerMove } from './GameStrategy';

// ── Tic-Tac-Toe minimax (perfect play) ──

const WIN_LINES = [
  [0,1,2],[3,4,5],[6,7,8],
  [0,3,6],[1,4,7],[2,5,8],
  [0,4,8],[2,4,6],
];

function checkWinner(board: (string | null)[], myId: string, oppId: string): 'me' | 'opp' | 'draw' | null {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[b] === board[c]) {
      return board[a] === myId ? 'me' : 'opp';
    }
  }
  if (board.every(c => c !== null)) return 'draw';
  return null;
}

function minimax(
  board: (string | null)[],
  isMaximizing: boolean,
  myId: string,
  oppId: string,
  alpha: number,
  beta: number,
  depth: number,
): number {
  const result = checkWinner(board, myId, oppId);
  if (result === 'me') return 10 - depth;
  if (result === 'opp') return depth - 10;
  if (result === 'draw') return 0;

  if (isMaximizing) {
    let best = -Infinity;
    for (let i = 0; i < 9; i++) {
      if (!board[i]) {
        board[i] = myId;
        best = Math.max(best, minimax(board, false, myId, oppId, alpha, beta, depth + 1));
        board[i] = null;
        alpha = Math.max(alpha, best);
        if (beta <= alpha) break;
      }
    }
    return best;
  } else {
    let best = Infinity;
    for (let i = 0; i < 9; i++) {
      if (!board[i]) {
        board[i] = oppId;
        best = Math.min(best, minimax(board, true, myId, oppId, alpha, beta, depth + 1));
        board[i] = null;
        beta = Math.min(beta, best);
        if (beta <= alpha) break;
      }
    }
    return best;
  }
}

function getTTTBestMove(gameState: GameState<TicTacToeState>, myId: string): MoveData {
  const board = [...gameState.state.board];
  const oppId = gameState.players.find(p => p.id !== myId)!.id;

  // Always take center if available
  if (board[4] === null) return { position: 4 };

  let bestScore = -Infinity;
  let bestPos = -1;

  for (let i = 0; i < 9; i++) {
    if (!board[i]) {
      board[i] = myId;
      const score = minimax(board, false, myId, oppId, -Infinity, Infinity, 0);
      board[i] = null;
      if (score > bestScore) {
        bestScore = score;
        bestPos = i;
      }
    }
  }

  return { position: bestPos };
}

// ── RPS (random — no minimax possible) ──

async function getRPSBestMove(gameState: GameState<RPSState>, myId: string): Promise<MoveData> {
  return getRPSMove(gameState.state, myId, gameState.roomId);
}

// ── Battleship (algorithmic) ──

function getBattleshipBestMove(gameState: GameState<BattleshipState>, myId: string): MoveData {
  const state = gameState.state;
  if (state.phase === 'setup' && !state.setupComplete[myId]) {
    return getBattleshipSetup();
  }
  if (state.phase === 'playing' && gameState.currentTurn === myId) {
    return getBattleshipShot(state, myId);
  }
  return null;
}

// ── Poker (basic heuristic) ──

async function getPokerBestMove(gameState: GameState<PokerState>, myId: string): Promise<MoveData> {
  const state = gameState.state;
  const myState = state.players[myId];
  if (!myState) return null;

  // For commit/reveal phases, use the shared helper
  // For betting phases, provide a simple heuristic
  return getPokerMove(state, myId, gameState.roomId, () => {
    // Simple poker heuristic: evaluate hand strength relative to community cards
    const holeCards = myState.holeCards;
    const rank1 = holeCards[0] % 13; // 0=2 .. 12=A
    const rank2 = holeCards[1] % 13;
    const suited = Math.floor(holeCards[0] / 13) === Math.floor(holeCards[1] / 13);
    const paired = rank1 === rank2;

    // Simple hand strength score
    let strength = 0;
    if (paired) strength += 6;
    if (suited) strength += 2;
    strength += Math.max(rank1, rank2); // High card value (0-12)
    if (rank1 >= 10 && rank2 >= 10) strength += 3; // Both face cards

    // Adjust based on pot odds
    const callCost = state.currentBet - myState.currentBet;
    const potRatio = callCost > 0 ? state.pot / callCost : Infinity;

    if (strength >= 14) {
      // Strong hand — raise
      const raiseAmount = state.currentBet + 40;
      const maxRaise = myState.chips + myState.currentBet;
      return { action: 'raise' as PokerBetAction, amount: Math.min(raiseAmount, maxRaise) };
    }

    if (strength >= 8 || potRatio > 3) {
      // Decent hand or good pot odds — call/check
      if (callCost <= 0) return { action: 'check' as PokerBetAction };
      return { action: 'call' as PokerBetAction };
    }

    // Weak hand — fold if facing a bet, check if free
    if (callCost <= 0) return { action: 'check' as PokerBetAction };
    if (callCost <= state.blinds.big) return { action: 'call' as PokerBetAction };
    return { action: 'fold' as PokerBetAction };
  });
}

// ── Unified entry point ──

export async function getBestMove(gameState: GameState, myId: string): Promise<MoveData> {
  switch (gameState.gameType) {
    case 'tic-tac-toe':
      return getTTTBestMove(gameState as GameState<TicTacToeState>, myId);
    case 'rps':
      return getRPSBestMove(gameState as GameState<RPSState>, myId);
    case 'battleship':
      return getBattleshipBestMove(gameState as GameState<BattleshipState>, myId);
    case 'poker':
      return getPokerBestMove(gameState as GameState<PokerState>, myId);
    default:
      throw new Error(`Unsupported game type: ${gameState.gameType}`);
  }
}
