/**
 * Generic game strategy interface and shared helpers.
 */
import type { GameState, TicTacToeState, RPSState, RPSChoice, BattleshipState, PokerState, PokerBetAction } from '@superarcade/shared';
import { computeCommitment, randomSalt } from './RPSCommitment';
import { computeHandCommitment, computeSeedCommitment, randomSalt as pokerRandomSalt } from './PokerCommitment';

export type MoveData = unknown;

export interface GameStrategy {
  getMove(gameState: GameState, myId: string): Promise<MoveData>;
}

// ── Tic-Tac-Toe helpers ──

export function formatTTTBoard(board: (string | null)[], myId: string): string {
  const symbols = board.map((c, i) => {
    if (!c) return `${i}`;
    return c === myId ? 'X' : 'O';
  });
  return [
    `${symbols[0]} | ${symbols[1]} | ${symbols[2]}`,
    `--+---+--`,
    `${symbols[3]} | ${symbols[4]} | ${symbols[5]}`,
    `--+---+--`,
    `${symbols[6]} | ${symbols[7]} | ${symbols[8]}`,
  ].join('\n');
}

export function getTTTEmpty(board: (string | null)[]): number[] {
  return board.map((c, i) => (c === null ? i : -1)).filter(i => i >= 0);
}

// ── RPS helpers ──

/**
 * Stores pending commitment for the current round so reveal can use the same choice/salt.
 * Keyed by `${roomId}:${round}`.
 */
const pendingCommitments = new Map<string, { choice: RPSChoice; salt: string }>();

/**
 * Pick a random RPS choice for commit phase, compute Poseidon hash, store for reveal.
 * For reveal phase, retrieve the stored choice and salt.
 */
export async function getRPSMove(state: RPSState, myId: string, roomId: string, choiceFn?: () => RPSChoice): Promise<MoveData> {
  const commitKey = `${roomId}:${state.currentRound}`;

  if (state.phase === 'commit' && !state.committed[myId]) {
    const choice = choiceFn ? choiceFn() : (Math.floor(Math.random() * 3) as RPSChoice);
    const salt = randomSalt();
    const commitmentHash = await computeCommitment(choice, salt);

    // Store for reveal phase
    pendingCommitments.set(commitKey, { choice, salt });

    console.log(`[RPS] Committing choice ${['Rock', 'Paper', 'Scissors'][choice]} (hash: ${commitmentHash.slice(0, 12)}...)`);
    return { type: 'commit', commitmentHash, proof: '0' };
  }

  if (state.phase === 'reveal' && !(myId in state.revealedChoices)) {
    const pending = pendingCommitments.get(commitKey);
    if (!pending) {
      // Fallback: shouldn't happen but if it does, pick random (will likely fail verification)
      console.warn('[RPS] No pending commitment found, picking random');
      const choice = Math.floor(Math.random() * 3) as RPSChoice;
      return { type: 'reveal', choice, salt: '0' };
    }

    pendingCommitments.delete(commitKey);
    console.log(`[RPS] Revealing: ${['Rock', 'Paper', 'Scissors'][pending.choice]}`);
    return { type: 'reveal', choice: pending.choice, salt: pending.salt };
  }

  return null;
}

// ── Battleship helpers ──

export function getBattleshipSetup(): MoveData {
  const layouts = [
    {
      ships: [
        { id: 'carrier', size: 3, positions: [0, 1, 2] },
        { id: 'destroyer', size: 2, positions: [15, 20] },
        { id: 'scout', size: 1, positions: [24] },
      ],
    },
    {
      ships: [
        { id: 'carrier', size: 3, positions: [10, 11, 12] },
        { id: 'destroyer', size: 2, positions: [3, 8] },
        { id: 'scout', size: 1, positions: [20] },
      ],
    },
    {
      ships: [
        { id: 'carrier', size: 3, positions: [2, 7, 12] },
        { id: 'destroyer', size: 2, positions: [20, 21] },
        { id: 'scout', size: 1, positions: [15] },
      ],
    },
    {
      ships: [
        { id: 'carrier', size: 3, positions: [0, 5, 10] },
        { id: 'destroyer', size: 2, positions: [18, 19] },
        { id: 'scout', size: 1, positions: [4] },
      ],
    },
  ];
  const layout = layouts[Math.floor(Math.random() * layouts.length)];
  return { type: 'setup', ...layout };
}

// ── Poker helpers ──

/**
 * Stores pending poker seed so reveal can use the same seed.
 * Keyed by roomId.
 */
const pendingPokerSeeds = new Map<string, string>();

/**
 * Stores pending poker commitment so reveal can use the same cards/salt.
 * Keyed by roomId.
 */
const pendingPokerCommitments = new Map<string, { card1: number; card2: number; salt: string }>();

/**
 * Handle poker seed, commit, reveal, and bet moves. Returns null when no action needed.
 */
export async function getPokerMove(
  state: PokerState,
  myId: string,
  roomId: string,
  betFn?: () => { action: PokerBetAction; amount?: number }
): Promise<MoveData> {
  const myState = state.players[myId];
  if (!myState) return null;

  // Seeding phase: generate random seed, compute Poseidon commitment
  if (state.phase === 'seeding' && !state.seedCommitments?.[myId]) {
    const seed = String(Math.floor(Math.random() * 1e15));
    const seedCommitment = await computeSeedCommitment(seed);
    pendingPokerSeeds.set(roomId, seed);
    console.log(`[Poker] Committing seed (hash: ${seedCommitment.slice(0, 12)}...)`);
    return { type: 'seed_commit', seedCommitment, proof: '0' };
  }

  // Revealing phase: reveal stored seed
  if (state.phase === 'revealing' && !state.seedsRevealed?.[myId]) {
    const seed = pendingPokerSeeds.get(roomId);
    if (!seed) {
      console.warn('[Poker] No pending seed found for reveal');
      return null;
    }
    pendingPokerSeeds.delete(roomId);
    console.log(`[Poker] Revealing seed`);
    return { type: 'seed_reveal', seed };
  }

  if (state.phase === 'deal' && !myState.committed) {
    const card1 = myState.holeCards[0];
    const card2 = myState.holeCards[1];
    const salt = pokerRandomSalt();
    const commitmentHash = await computeHandCommitment(card1, card2, salt);

    pendingPokerCommitments.set(roomId, { card1, card2, salt });

    const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
    const SUITS = ['c', 'd', 'h', 's'];
    console.log(`[Poker] Committing hand: ${RANKS[card1 % 13]}${SUITS[Math.floor(card1 / 13)]} ${RANKS[card2 % 13]}${SUITS[Math.floor(card2 / 13)]} (hash: ${commitmentHash.slice(0, 12)}...)`);
    return { type: 'commit', commitmentHash, proof: '0' };
  }

  if (state.phase === 'showdown' && !myState.revealed && !myState.folded) {
    const pending = pendingPokerCommitments.get(roomId);
    if (!pending) {
      console.warn('[Poker] No pending commitment found for reveal');
      return null;
    }
    pendingPokerCommitments.delete(roomId);
    console.log(`[Poker] Revealing hand`);
    return { type: 'reveal', card1: pending.card1, card2: pending.card2, salt: pending.salt };
  }

  // Betting phases
  const bettingPhases = ['preflop', 'flop', 'turn', 'river'];
  if (bettingPhases.includes(state.phase) && !myState.folded && !myState.hasActed) {
    if (betFn) {
      const bet = betFn();
      console.log(`[Poker] Bet: ${bet.action}${bet.amount ? ` ${bet.amount}` : ''}`);
      return { type: 'bet', ...bet };
    }
    // Default: check if possible, otherwise call
    if (myState.currentBet >= state.currentBet) {
      return { type: 'bet', action: 'check' as PokerBetAction };
    }
    return { type: 'bet', action: 'call' as PokerBetAction };
  }

  return null;
}

export function getBattleshipShot(state: BattleshipState, myId: string): MoveData {
  const opponentId = Object.keys(state.boards).find(id => id !== myId);
  if (!opponentId) return null;

  const board = state.boards[opponentId];
  const unshot: number[] = [];
  const adjacentToHits: number[] = [];

  for (let i = 0; i < board.cells.length; i++) {
    const cell = board.cells[i];
    if (cell !== 'hit' && cell !== 'miss') {
      unshot.push(i);
    }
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
    const checkerboard = unshot.filter(i => {
      const row = Math.floor(i / 5);
      const col = i % 5;
      return (row + col) % 2 === 0;
    });
    const pool = checkerboard.length > 0 ? checkerboard : unshot;
    target = pool[Math.floor(Math.random() * pool.length)];
  }

  console.log(`[Battleship] Shooting at position ${target}`);
  return { type: 'shot', position: target };
}
