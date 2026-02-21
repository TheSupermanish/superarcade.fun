import type { GameState, TicTacToeState } from '@moltiply/shared';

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

export function getBestMove(gameState: GameState<TicTacToeState>, myId: string): number {
  const board = [...gameState.state.board];
  const oppId = gameState.players.find(p => p.id !== myId)!.id;

  let bestScore = -Infinity;
  let bestPos = -1;

  // Always take center if available (slight optimization)
  if (board[4] === null) return 4;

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

  return bestPos;
}
