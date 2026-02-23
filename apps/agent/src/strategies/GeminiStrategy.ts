import { GoogleGenerativeAI } from '@google/generative-ai';
import type { GameState, TicTacToeState, RPSState, RPSChoice, BattleshipState, PokerState } from '@superarcade/shared';
import {
  type MoveData,
  formatTTTBoard,
  getTTTEmpty,
  getRPSMove,
  getBattleshipSetup,
  getBattleshipShot,
  getPokerMove,
} from './GameStrategy';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

async function askGemini(prompt: string): Promise<string> {
  const result = await model.generateContent(prompt);
  return result.response.text().trim();
}

function parseNumber(text: string, valid: number[]): number | null {
  const pos = parseInt(text, 10);
  if (!isNaN(pos) && valid.includes(pos)) return pos;

  const match = text.match(/\b(\d+)\b/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (valid.includes(n)) return n;
  }
  return null;
}

// ── Tic-Tac-Toe ──

async function getTTTMove(gameState: GameState<TicTacToeState>, myId: string): Promise<MoveData> {
  const board = gameState.state.board;
  const empty = getTTTEmpty(board);
  const boardText = formatTTTBoard(board, myId);

  const prompt = `You are an expert Tic-Tac-Toe player. You play as X. Positions 0-8 (0=top-left, 8=bottom-right).

Current board (empty cells show their position number):
${boardText}

Move number: ${gameState.moveHistory.length + 1}
Available positions: ${empty.join(', ')}

Rules: Win with 3 in a row. Block opponent. Prefer center (4), corners (0,2,6,8), edges (1,3,5,7).
Respond with ONLY the position number. No explanation.`;

  try {
    const text = await askGemini(prompt);
    const pos = parseNumber(text, empty);
    if (pos !== null) {
      console.log(`[Gemini TTT] Chose position ${pos}`);
      return { position: pos };
    }
    console.warn(`[Gemini TTT] Invalid "${text}", falling back`);
  } catch (err) {
    console.error('[Gemini TTT] API error:', err);
  }

  for (const preferred of [4, 0, 2, 6, 8, 1, 3, 5, 7]) {
    if (empty.includes(preferred)) return { position: preferred };
  }
  return { position: empty[0] };
}

// ── RPS ──

async function getRPSMoveWithLLM(state: RPSState, myId: string, roomId: string): Promise<MoveData> {
  if (state.phase === 'commit' && !state.committed[myId]) {
    const roundHistory = state.rounds.map((r, i) =>
      `Round ${i + 1}: ${r.winner === null ? 'Draw' : r.winner === myId ? 'You won' : 'Opponent won'}`
    ).join('\n');

    const prompt = `You are playing Rock-Paper-Scissors (best of ${state.bestOf}). Round ${state.currentRound + 1}.
0=Rock, 1=Paper, 2=Scissors.
Scores: You=${state.scores[myId] ?? 0}, Opponent=${Object.entries(state.scores).find(([k]) => k !== myId)?.[1] ?? 0}
${roundHistory ? `\nHistory:\n${roundHistory}` : ''}

Pick 0, 1, or 2. Just the number.`;

    let choice: RPSChoice;
    try {
      const text = await askGemini(prompt);
      const parsed = parseInt(text, 10);
      if (parsed === 0 || parsed === 1 || parsed === 2) {
        choice = parsed;
        console.log(`[Gemini RPS] Chose ${['Rock', 'Paper', 'Scissors'][choice]}`);
      } else {
        choice = Math.floor(Math.random() * 3) as RPSChoice;
        console.warn(`[Gemini RPS] Invalid "${text}", random fallback`);
      }
    } catch {
      choice = Math.floor(Math.random() * 3) as RPSChoice;
      console.warn(`[Gemini RPS] API error, random fallback`);
    }

    return getRPSMove(state, myId, roomId, () => choice);
  }

  return getRPSMove(state, myId, roomId);
}

// ── Battleship ──

async function getBattleshipMove(gameState: GameState<BattleshipState>, myId: string): Promise<MoveData> {
  const state = gameState.state;

  if (state.phase === 'setup' && !state.setupComplete[myId]) {
    return getBattleshipSetup();
  }

  if (state.phase === 'playing' && gameState.currentTurn === myId) {
    const opponentId = Object.keys(state.boards).find(id => id !== myId);
    if (!opponentId) return null;

    const board = state.boards[opponentId];
    const unshot: number[] = [];
    for (let i = 0; i < board.cells.length; i++) {
      if (board.cells[i] !== 'hit' && board.cells[i] !== 'miss') {
        unshot.push(i);
      }
    }

    const gridRows: string[] = [];
    for (let row = 0; row < 5; row++) {
      const cells: string[] = [];
      for (let col = 0; col < 5; col++) {
        const idx = row * 5 + col;
        const cell = board.cells[idx];
        if (cell === 'hit') cells.push(' H ');
        else if (cell === 'miss') cells.push(' M ');
        else cells.push(idx < 10 ? ` ${idx} ` : `${idx} `);
      }
      gridRows.push(cells.join('|'));
    }

    const prompt = `You are playing Battleship on a 5x5 grid. Sink all opponent ships (sizes: 3, 2, 1 = 6 cells).

Opponent's board (H=hit, M=miss, numbers=available targets):
${gridRows.join('\n')}

Available targets: ${unshot.join(', ')}
${state.lastShot ? `Last shot: position ${state.lastShot.position} = ${state.lastShot.result}` : ''}

Target adjacent to hits first, then use checkerboard pattern.
Respond with ONLY the position number.`;

    try {
      const text = await askGemini(prompt);
      const pos = parseNumber(text, unshot);
      if (pos !== null) {
        console.log(`[Gemini Battleship] Shooting position ${pos}`);
        return { type: 'shot', position: pos };
      }
      console.warn(`[Gemini Battleship] Invalid "${text}", using algorithmic fallback`);
    } catch (err) {
      console.error('[Gemini Battleship] API error:', err);
    }

    return getBattleshipShot(state, myId);
  }

  return null;
}

// ── Poker ──

async function getPokerMoveWithLLM(gameState: GameState<PokerState>, myId: string): Promise<MoveData> {
  const state = gameState.state;
  const myState = state.players[myId];

  if (state.phase === 'deal' || state.phase === 'showdown') {
    return getPokerMove(state, myId, gameState.roomId);
  }

  const bettingPhases = ['preflop', 'flop', 'turn', 'river'];
  if (bettingPhases.includes(state.phase) && myState && !myState.folded && !myState.hasActed) {
    const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
    const SUITS = ['c', 'd', 'h', 's'];
    const cardStr = (c: number) => `${RANKS[c % 13]}${SUITS[Math.floor(c / 13)]}`;

    const holeStr = `${cardStr(myState.holeCards[0])} ${cardStr(myState.holeCards[1])}`;
    const communityStr = state.communityCards.length > 0
      ? state.communityCards.map(cardStr).join(' ')
      : 'none';

    const canCheck = myState.currentBet >= state.currentBet;
    const callAmount = state.currentBet - myState.currentBet;

    const validActions: string[] = ['fold'];
    if (canCheck) validActions.push('check');
    else validActions.push(`call (${callAmount})`);
    validActions.push(`raise (min ${state.currentBet + 20})`);

    const prompt = `Heads-up Texas Hold'em. Phase: ${state.phase}.
Hole cards: ${holeStr}. Community: ${communityStr}.
Pot: ${state.pot}. Chips: ${myState.chips}. Bet: ${state.currentBet}. Your bet: ${myState.currentBet}.
Actions: ${validActions.join(', ')}.
Respond: fold, check, call, or raise NUMBER.`;

    try {
      const text = await askGemini(prompt);
      const lower = text.toLowerCase().trim();

      if (lower === 'fold') {
        return getPokerMove(state, myId, gameState.roomId, () => ({ action: 'fold' }));
      }
      if (lower === 'check' && canCheck) {
        return getPokerMove(state, myId, gameState.roomId, () => ({ action: 'check' }));
      }
      if (lower === 'call' || lower.startsWith('call')) {
        return getPokerMove(state, myId, gameState.roomId, () => ({ action: 'call' }));
      }
      const raiseMatch = lower.match(/raise\s+(\d+)/);
      if (raiseMatch) {
        const amount = parseInt(raiseMatch[1], 10);
        return getPokerMove(state, myId, gameState.roomId, () => ({ action: 'raise', amount }));
      }

      console.warn(`[Gemini Poker] Unrecognized "${text}", defaulting`);
    } catch (err) {
      console.error('[Gemini Poker] API error:', err);
    }

    return getPokerMove(state, myId, gameState.roomId);
  }

  return null;
}

// ── Unified entry point ──

export async function getGeminiMove(gameState: GameState, myId: string): Promise<MoveData> {
  switch (gameState.gameType) {
    case 'tic-tac-toe':
      return getTTTMove(gameState as GameState<TicTacToeState>, myId);
    case 'rps':
      return getRPSMoveWithLLM(gameState.state as unknown as RPSState, myId, gameState.roomId);
    case 'battleship':
      return getBattleshipMove(gameState as GameState<BattleshipState>, myId);
    case 'poker':
      return getPokerMoveWithLLM(gameState as GameState<PokerState>, myId);
    default:
      throw new Error(`Unsupported game type: ${gameState.gameType}`);
  }
}
