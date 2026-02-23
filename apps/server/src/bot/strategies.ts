/**
 * Bot move generation for all game types.
 * Uses minimax for TicTacToe, random for RPS, algorithmic for Battleship,
 * and heuristic for Poker. Manages commitment state for ZK games.
 */
import type {
  GameState,
  TicTacToeState,
  RPSState,
  RPSChoice,
  BattleshipState,
  PokerState,
  PokerBetAction,
} from '@superarcade/shared';
import {
  computeRPSCommitment,
  computeHandCommitment,
  computeSeedCommitment,
  randomSalt,
} from './commitments';

// ── Pending commitment storage (keyed by roomId or roomId:round) ──

const pendingRPS = new Map<string, { choice: RPSChoice; salt: string }>();
const pendingPokerSeeds = new Map<string, string>();
const pendingPokerHands = new Map<string, { card1: number; card2: number; salt: string }>();

/** Clean up all pending commitments for a room (call on game end). */
export function cleanupRoom(roomId: string): void {
  // Clean RPS entries (keyed roomId:round)
  for (const key of pendingRPS.keys()) {
    if (key.startsWith(`${roomId}:`)) pendingRPS.delete(key);
  }
  pendingPokerSeeds.delete(roomId);
  pendingPokerHands.delete(roomId);
}

// ── Should the bot act? ──

export function shouldBotAct(gameState: GameState, botId: string): boolean {
  if (gameState.status !== 'active') return false;

  switch (gameState.gameType) {
    case 'tic-tac-toe':
      return gameState.currentTurn === botId;

    case 'rps': {
      const rps = gameState.state as RPSState;
      if (rps.phase === 'commit' && !rps.committed[botId]) return true;
      if (rps.phase === 'reveal' && !(botId in rps.revealedChoices)) return true;
      return false;
    }

    case 'battleship': {
      const bs = gameState.state as BattleshipState;
      if (bs.phase === 'setup' && !bs.setupComplete[botId]) return true;
      if (bs.phase === 'playing' && gameState.currentTurn === botId) return true;
      return false;
    }

    case 'poker': {
      const pk = gameState.state as PokerState;
      const myState = pk.players[botId];
      if (!myState) return false;
      if (pk.phase === 'seeding' && !pk.seedCommitments?.[botId]) return true;
      if (pk.phase === 'revealing' && !pk.seedsRevealed?.[botId]) return true;
      if (pk.phase === 'deal' && !myState.committed) return true;
      if (pk.phase === 'showdown' && !myState.revealed && !myState.folded) return true;
      if (['preflop', 'flop', 'turn', 'river'].includes(pk.phase) &&
          !myState.folded && !myState.hasActed && gameState.currentTurn === botId) return true;
      return false;
    }

    default:
      return false;
  }
}

// ── Think delay (ms) — adds human-like timing ──

export function getThinkDelay(gameType: string, phase?: string): number {
  const rand = (min: number, max: number) => min + Math.random() * (max - min);

  switch (gameType) {
    case 'tic-tac-toe':
      return rand(1000, 2500);
    case 'rps':
      return phase === 'reveal' ? rand(400, 800) : rand(800, 1500);
    case 'battleship':
      return phase === 'setup' ? rand(1500, 2500) : rand(800, 1800);
    case 'poker':
      return rand(1000, 2500);
    default:
      return rand(1000, 2000);
  }
}

// ── Move generation ──

export async function generateMove(gameState: GameState, botId: string): Promise<unknown | null> {
  switch (gameState.gameType) {
    case 'tic-tac-toe':
      return getTTTMove(gameState as GameState<TicTacToeState>, botId);
    case 'rps':
      return getRPSMove(gameState as GameState<RPSState>, botId);
    case 'battleship':
      return getBattleshipMove(gameState as GameState<BattleshipState>, botId);
    case 'poker':
      return getPokerMove(gameState as GameState<PokerState>, botId);
    default:
      return null;
  }
}

// ── TicTacToe (minimax with alpha-beta pruning) ──

const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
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
  isMax: boolean,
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

  if (isMax) {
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

function getTTTMove(gs: GameState<TicTacToeState>, myId: string): unknown {
  const board = [...gs.state.board];
  const oppId = gs.players.find(p => p.id !== myId)!.id;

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

// ── RPS (random choice + commitment) ──

async function getRPSMove(gs: GameState<RPSState>, myId: string): Promise<unknown | null> {
  const state = gs.state;
  const commitKey = `${gs.roomId}:${state.currentRound}`;

  if (state.phase === 'commit' && !state.committed[myId]) {
    const choice = Math.floor(Math.random() * 3) as RPSChoice;
    const salt = randomSalt();
    const commitmentHash = await computeRPSCommitment(choice, salt);
    pendingRPS.set(commitKey, { choice, salt });
    console.log(`[Bot] RPS commit: ${['Rock', 'Paper', 'Scissors'][choice]}`);
    return { type: 'commit', commitmentHash, proof: '0' };
  }

  if (state.phase === 'reveal' && !(myId in state.revealedChoices)) {
    const pending = pendingRPS.get(commitKey);
    if (!pending) {
      console.warn('[Bot] No pending RPS commitment for reveal');
      return null;
    }
    pendingRPS.delete(commitKey);
    console.log(`[Bot] RPS reveal: ${['Rock', 'Paper', 'Scissors'][pending.choice]}`);
    return { type: 'reveal', choice: pending.choice, salt: pending.salt };
  }

  return null;
}

// ── Battleship (random placement + smart targeting) ──

const BATTLESHIP_LAYOUTS = [
  [
    { id: 'carrier', size: 3, positions: [0, 1, 2] },
    { id: 'destroyer', size: 2, positions: [15, 20] },
    { id: 'scout', size: 1, positions: [24] },
  ],
  [
    { id: 'carrier', size: 3, positions: [10, 11, 12] },
    { id: 'destroyer', size: 2, positions: [3, 8] },
    { id: 'scout', size: 1, positions: [20] },
  ],
  [
    { id: 'carrier', size: 3, positions: [2, 7, 12] },
    { id: 'destroyer', size: 2, positions: [20, 21] },
    { id: 'scout', size: 1, positions: [15] },
  ],
  [
    { id: 'carrier', size: 3, positions: [0, 5, 10] },
    { id: 'destroyer', size: 2, positions: [18, 19] },
    { id: 'scout', size: 1, positions: [4] },
  ],
];

function getBattleshipMove(gs: GameState<BattleshipState>, myId: string): unknown | null {
  const state = gs.state;

  if (state.phase === 'setup' && !state.setupComplete[myId]) {
    const ships = BATTLESHIP_LAYOUTS[Math.floor(Math.random() * BATTLESHIP_LAYOUTS.length)];
    return { type: 'setup', ships };
  }

  if (state.phase === 'playing' && gs.currentTurn === myId) {
    const opponentId = Object.keys(state.boards).find(id => id !== myId);
    if (!opponentId) return null;

    const board = state.boards[opponentId];
    const unshot: number[] = [];
    const adjacentToHits: number[] = [];

    for (let i = 0; i < board.cells.length; i++) {
      if (board.cells[i] !== 'hit' && board.cells[i] !== 'miss') unshot.push(i);
    }

    for (let i = 0; i < board.cells.length; i++) {
      if (board.cells[i] === 'hit') {
        const row = Math.floor(i / 5);
        const col = i % 5;
        const neighbors = [
          row > 0 ? i - 5 : -1,
          row < 4 ? i + 5 : -1,
          col > 0 ? i - 1 : -1,
          col < 4 ? i + 1 : -1,
        ].filter(n => n >= 0 && unshot.includes(n));
        adjacentToHits.push(...neighbors);
      }
    }

    let target: number;
    if (adjacentToHits.length > 0) {
      target = adjacentToHits[Math.floor(Math.random() * adjacentToHits.length)];
    } else {
      const checkerboard = unshot.filter(i => (Math.floor(i / 5) + i % 5) % 2 === 0);
      const pool = checkerboard.length > 0 ? checkerboard : unshot;
      target = pool[Math.floor(Math.random() * pool.length)];
    }

    return { type: 'shot', position: target };
  }

  return null;
}

// ── Poker (heuristic betting + commitments) ──

async function getPokerMove(gs: GameState<PokerState>, myId: string): Promise<unknown | null> {
  const state = gs.state;
  const myState = state.players[myId];
  if (!myState) return null;

  // Seeding phase
  if (state.phase === 'seeding' && !state.seedCommitments?.[myId]) {
    const seed = String(Math.floor(Math.random() * 1e15));
    const seedCommitment = await computeSeedCommitment(seed);
    pendingPokerSeeds.set(gs.roomId, seed);
    console.log(`[Bot] Poker seed commit`);
    return { type: 'seed_commit', seedCommitment, proof: '0' };
  }

  // Seed reveal
  if (state.phase === 'revealing' && !state.seedsRevealed?.[myId]) {
    const seed = pendingPokerSeeds.get(gs.roomId);
    if (!seed) return null;
    pendingPokerSeeds.delete(gs.roomId);
    return { type: 'seed_reveal', seed };
  }

  // Hand commit
  if (state.phase === 'deal' && !myState.committed) {
    const card1 = myState.holeCards[0];
    const card2 = myState.holeCards[1];
    const salt = randomSalt();
    const commitmentHash = await computeHandCommitment(card1, card2, salt);
    pendingPokerHands.set(gs.roomId, { card1, card2, salt });
    console.log(`[Bot] Poker hand commit`);
    return { type: 'commit', commitmentHash, proof: '0' };
  }

  // Showdown reveal
  if (state.phase === 'showdown' && !myState.revealed && !myState.folded) {
    const pending = pendingPokerHands.get(gs.roomId);
    if (!pending) return null;
    pendingPokerHands.delete(gs.roomId);
    return { type: 'reveal', card1: pending.card1, card2: pending.card2, salt: pending.salt };
  }

  // Betting phases
  const bettingPhases = ['preflop', 'flop', 'turn', 'river'];
  if (bettingPhases.includes(state.phase) && !myState.folded && !myState.hasActed && gs.currentTurn === myId) {
    return getPokerBet(state, myId);
  }

  return null;
}

function getPokerBet(state: PokerState, myId: string): unknown {
  const myState = state.players[myId];
  const holeCards = myState.holeCards;
  const rank1 = holeCards[0] % 13;
  const rank2 = holeCards[1] % 13;
  const suited = Math.floor(holeCards[0] / 13) === Math.floor(holeCards[1] / 13);
  const paired = rank1 === rank2;

  let strength = 0;
  if (paired) strength += 6;
  if (suited) strength += 2;
  strength += Math.max(rank1, rank2);
  if (rank1 >= 10 && rank2 >= 10) strength += 3;

  const callCost = state.currentBet - myState.currentBet;
  const potRatio = callCost > 0 ? state.pot / callCost : Infinity;

  if (strength >= 14) {
    const raiseAmount = state.currentBet + 40;
    const maxRaise = myState.chips + myState.currentBet;
    return { type: 'bet', action: 'raise' as PokerBetAction, amount: Math.min(raiseAmount, maxRaise) };
  }

  if (strength >= 8 || potRatio > 3) {
    if (callCost <= 0) return { type: 'bet', action: 'check' as PokerBetAction };
    return { type: 'bet', action: 'call' as PokerBetAction };
  }

  if (callCost <= 0) return { type: 'bet', action: 'check' as PokerBetAction };
  if (callCost <= state.blinds.big) return { type: 'bet', action: 'call' as PokerBetAction };
  return { type: 'bet', action: 'fold' as PokerBetAction };
}
