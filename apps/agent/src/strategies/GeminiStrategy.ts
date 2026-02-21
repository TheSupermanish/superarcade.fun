import { GoogleGenerativeAI } from '@google/generative-ai';
import type { GameState, TicTacToeState } from '@moltiply/shared';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

function boardToText(board: (string | null)[], myId: string): string {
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

export async function getGeminiMove(
  gameState: GameState<TicTacToeState>,
  myId: string,
): Promise<number> {
  const board = gameState.state.board;
  const empty = board.map((c, i) => (c === null ? i : -1)).filter(i => i >= 0);
  const moveNum = gameState.moveHistory.length + 1;

  const prompt = `You are an expert Tic-Tac-Toe player competing in the Moltiply Gaming Arena on Monad blockchain.
You play as X. Board positions are numbered 0-8 (0=top-left, 8=bottom-right, reading left-to-right).

Current board (empty cells show their position number):
${boardToText(board, myId)}

Move number: ${moveNum}
Available positions: ${empty.join(', ')}

Rules:
- Win by getting 3 X's in a row (horizontal, vertical, or diagonal)
- Block opponent O from winning
- Prefer center (4), then corners (0,2,6,8), then edges (1,3,5,7)

Respond with ONLY the position number. No explanation.`;

  try {
    const result = await model.generateContent(prompt);
    const text = result.response.text().trim();
    const pos = parseInt(text, 10);

    if (!isNaN(pos) && empty.includes(pos)) {
      console.log(`[Gemini] Chose position ${pos}`);
      return pos;
    }

    // Try to extract a number if there's extra text
    const match = text.match(/\b([0-8])\b/);
    if (match) {
      const fallbackPos = parseInt(match[1], 10);
      if (empty.includes(fallbackPos)) {
        console.log(`[Gemini] Extracted position ${fallbackPos} from "${text}"`);
        return fallbackPos;
      }
    }

    console.warn(`[Gemini] Invalid response "${text}", falling back to best empty cell`);
    // Prefer center > corners > edges
    for (const preferred of [4, 0, 2, 6, 8, 1, 3, 5, 7]) {
      if (empty.includes(preferred)) return preferred;
    }
    return empty[0];
  } catch (err) {
    console.error('[Gemini] API error:', err);
    // Fallback: pick center > corner > anything
    for (const preferred of [4, 0, 2, 6, 8, 1, 3, 5, 7]) {
      if (empty.includes(preferred)) return preferred;
    }
    return empty[0];
  }
}
