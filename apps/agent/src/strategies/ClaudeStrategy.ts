import Anthropic from '@anthropic-ai/sdk';
import type { GameState, TicTacToeState } from '@moltiply/shared';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

function boardToText(board: (string | null)[], myId: string): string {
  const symbols = board.map((c, i) => {
    if (!c) return `${i}`; // show position number for empty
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

export async function getClaudeMove(
  gameState: GameState<TicTacToeState>,
  myId: string,
): Promise<number> {
  const board = gameState.state.board;
  const empty = board.map((c, i) => (c === null ? i : -1)).filter(i => i >= 0);
  const boardText = boardToText(board, myId);

  const prompt = `You are playing Tic-Tac-Toe as X. The board uses positions 0-8 (0=top-left, 8=bottom-right).

Current board (empty cells show their position number):
${boardText}

Available positions: ${empty.join(', ')}

Pick the single best move position (just the number, nothing else).`;

  const message = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 10,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (message.content[0] as { text: string }).text.trim();
  const pos = parseInt(text, 10);

  // Fallback to first empty if Claude returns invalid move
  if (isNaN(pos) || !empty.includes(pos)) {
    console.warn(`[Claude] Invalid move "${text}", falling back to position ${empty[0]}`);
    return empty[0];
  }

  return pos;
}
