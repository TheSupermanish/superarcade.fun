import Anthropic from '@anthropic-ai/sdk';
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

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function askClaude(prompt: string): Promise<string> {
  const message = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 50,
    messages: [{ role: 'user', content: prompt }],
  });
  return (message.content[0] as { text: string }).text.trim();
}

// ── Tic-Tac-Toe ──

async function getTTTMove(gameState: GameState<TicTacToeState>, myId: string): Promise<MoveData> {
  const board = gameState.state.board;
  const empty = getTTTEmpty(board);
  const boardText = formatTTTBoard(board, myId);

  const prompt = `You are playing Tic-Tac-Toe as X. The board uses positions 0-8 (0=top-left, 8=bottom-right).

Current board (empty cells show their position number):
${boardText}

Available positions: ${empty.join(', ')}

Pick the single best move position (just the number, nothing else).`;

  const text = await askClaude(prompt);
  const pos = parseInt(text, 10);

  if (isNaN(pos) || !empty.includes(pos)) {
    console.warn(`[Claude] Invalid TTT move "${text}", falling back to position ${empty[0]}`);
    return { position: empty[0] };
  }
  return { position: pos };
}

// ── RPS ──

async function getRPSMoveWithLLM(state: RPSState, myId: string, roomId: string): Promise<MoveData> {
  // For commit phase, ask Claude what to pick, then use getRPSMove which computes real hash
  if (state.phase === 'commit' && !state.committed[myId]) {
    const roundHistory = state.rounds.map((r, i) =>
      `Round ${i + 1}: ${r.winner === null ? 'Draw' : r.winner === myId ? 'You won' : 'Opponent won'}`
    ).join('\n');

    const prompt = `You are playing Rock-Paper-Scissors (best of ${state.bestOf}). Round ${state.currentRound + 1}.
Choices: 0=Rock, 1=Paper, 2=Scissors.
Scores: You=${state.scores[myId] ?? 0}, Opponent=${Object.entries(state.scores).find(([k]) => k !== myId)?.[1] ?? 0}
${roundHistory ? `\nHistory:\n${roundHistory}` : ''}

Pick your choice (just the number 0, 1, or 2, nothing else).`;

    let choice: RPSChoice;
    try {
      const text = await askClaude(prompt);
      const parsed = parseInt(text, 10);
      if (parsed === 0 || parsed === 1 || parsed === 2) {
        choice = parsed;
        console.log(`[Claude RPS] Chose ${['Rock', 'Paper', 'Scissors'][choice]}`);
      } else {
        choice = Math.floor(Math.random() * 3) as RPSChoice;
        console.warn(`[Claude RPS] Invalid "${text}", random fallback: ${['Rock', 'Paper', 'Scissors'][choice]}`);
      }
    } catch {
      choice = Math.floor(Math.random() * 3) as RPSChoice;
      console.warn(`[Claude RPS] API error, random fallback: ${['Rock', 'Paper', 'Scissors'][choice]}`);
    }

    // getRPSMove handles hashing and stores commitment for reveal
    return getRPSMove(state, myId, roomId, () => choice);
  }

  // For reveal phase, getRPSMove retrieves the stored commitment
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

    const prompt = `You are playing Battleship on a 5x5 grid. Sink all opponent ships (3+2+1=6 cells).

Opponent's board (H=hit, M=miss, numbers=unshot positions):
${gridRows.join('\n')}

Available targets: ${unshot.join(', ')}
${state.lastShot ? `Last shot: position ${state.lastShot.position} was a ${state.lastShot.result}` : ''}

Strategy: Target cells adjacent to hits. Otherwise use a checkerboard pattern.
Pick the best position to shoot (just the number, nothing else).`;

    const text = await askClaude(prompt);
    const pos = parseInt(text, 10);

    if (!isNaN(pos) && unshot.includes(pos)) {
      console.log(`[Claude Battleship] Shooting position ${pos}`);
      return { type: 'shot', position: pos };
    }

    console.warn(`[Claude Battleship] Invalid "${text}", using algorithmic fallback`);
    return getBattleshipShot(state, myId);
  }

  return null;
}

// ── Poker ──

async function getPokerMoveWithLLM(gameState: GameState<PokerState>, myId: string): Promise<MoveData> {
  const state = gameState.state;
  const myState = state.players[myId];

  // Commit and reveal are handled automatically by getPokerMove
  if (state.phase === 'deal' || state.phase === 'showdown') {
    return getPokerMove(state, myId, gameState.roomId);
  }

  // Betting: ask LLM for decision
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
    else validActions.push(`call (${callAmount} chips)`);
    validActions.push(`raise (min ${state.currentBet + 20})`);

    const prompt = `You are playing heads-up Texas Hold'em poker. Phase: ${state.phase}.
Your hole cards: ${holeStr}
Community cards: ${communityStr}
Pot: ${state.pot} | Your chips: ${myState.chips} | Current bet: ${state.currentBet} | Your current bet: ${myState.currentBet}
Valid actions: ${validActions.join(', ')}

Respond with EXACTLY one of: fold, check, call, or raise NUMBER
Example: "raise 60" or "call" or "fold"`;

    try {
      const text = await askClaude(prompt);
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

      console.warn(`[Claude Poker] Unrecognized "${text}", defaulting to ${canCheck ? 'check' : 'call'}`);
    } catch {
      console.warn('[Claude Poker] API error, defaulting');
    }

    // Fallback
    return getPokerMove(state, myId, gameState.roomId);
  }

  return null;
}

// ── Unified entry point ──

export async function getClaudeMove(gameState: GameState, myId: string): Promise<MoveData> {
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
