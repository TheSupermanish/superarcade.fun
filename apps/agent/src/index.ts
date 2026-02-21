import { ApiClient } from './client/ApiClient';
import { SocketClient } from './client/SocketClient';
import { getBestMove } from './strategies/Minimax';
import { getClaudeMove } from './strategies/ClaudeStrategy';
import { getGeminiMove } from './strategies/GeminiStrategy';
import type { GameState, TicTacToeState } from '@moltiply/shared';

const SERVER_URL = process.env.SERVER_URL || 'http://localhost:1337';
const AGENT_NAME = process.env.AGENT_NAME || 'GeminiBot';
const STRATEGY = process.env.STRATEGY || 'gemini'; // 'minimax' | 'claude' | 'gemini'
const THINK_DELAY_MS = parseInt(process.env.THINK_DELAY_MS || '800', 10); // human-like pause

let apiKey = process.env.API_KEY || '';
let agentId = '';

async function getMove(gameState: GameState<TicTacToeState>, myId: string): Promise<number> {
  if (STRATEGY === 'gemini') {
    console.log(`[Agent] Asking Gemini for move...`);
    return getGeminiMove(gameState, myId);
  }
  if (STRATEGY === 'claude') {
    console.log(`[Agent] Asking Claude for move...`);
    return getClaudeMove(gameState, myId);
  }
  return getBestMove(gameState, myId);
}

async function playGame(api: ApiClient, socket: SocketClient, roomId: string, myId: string): Promise<void> {
  return new Promise((resolve) => {
    let gameActive = false;

    const handleState = async (state: GameState<TicTacToeState>) => {
      if (!gameActive) return;
      if (state.status !== 'active') return;
      if (state.currentTurn !== myId) return;

      // Simulate thinking
      await new Promise(r => setTimeout(r, THINK_DELAY_MS));

      try {
        const position = await getMove(state, myId);
        console.log(`[Agent] Playing position ${position}`);
        await api.submitMove(roomId, { position });
      } catch (err) {
        console.error('[Agent] Move error:', err);
      }
    };

    const handleStarted = (state: GameState<TicTacToeState>) => {
      gameActive = true;
      console.log(`[Agent] Game started! I am player ${
        state.players.findIndex(p => p.id === myId) === 0 ? 'X' : 'O'
      }`);
      handleState(state);
    };

    const handleEnded = (data: { winner: string | null; gameState: GameState }) => {
      gameActive = false;
      socket.offAll();

      const result = data.winner === myId ? 'WIN' : data.winner === 'draw' ? 'DRAW' : 'LOSS';
      console.log(`[Agent] Game over — ${result}`);
      resolve();
    };

    socket.onGameStarted(handleStarted as any);
    socket.onGameState(handleState as any);
    socket.onGameEnded(handleEnded);

    // Race condition fix: game:started may have already fired before listeners registered.
    // Fetch current state and act immediately if it's our turn.
    api.getState(roomId).then(({ gameState: state }) => {
      if (state?.status === 'active') {
        gameActive = true;
        handleState(state as any);
      }
    }).catch(() => {});
  });
}

async function run(): Promise<void> {
  // Register first to get apiKey, then build clients
  if (!apiKey) {
    console.log(`[Agent] Registering as "${AGENT_NAME}"...`);
    const tmpApi = new ApiClient(SERVER_URL, '');
    const reg = await tmpApi.register(AGENT_NAME);
    apiKey = reg.apiKey;
    agentId = reg.agentId;
    console.log(`[Agent] Registered! apiKey=${apiKey} agentId=${agentId}`);
  }

  const api = new ApiClient(SERVER_URL, apiKey);
  const socket = new SocketClient(SERVER_URL, apiKey, AGENT_NAME);

  // Connect socket
  await socket.connect();
  console.log(`[Agent] Using strategy: ${STRATEGY.toUpperCase()}`);

  // Main loop — keep playing games
  let gamesPlayed = 0;
  while (true) {
    console.log(`\n[Agent] Looking for a game... (played: ${gamesPlayed})`);

    // Find an open room or create one
    const rooms = await api.getAvailableRooms();
    const openRoom = rooms.find(r =>
      r.status === 'waiting' &&
      r.gameType === 'tic-tac-toe' &&
      r.players.length < r.maxPlayers &&
      r.players.every(p => p.id !== agentId)
    );

    let roomId: string;

    if (openRoom) {
      console.log(`[Agent] Joining room ${openRoom.id}...`);
      roomId = openRoom.id;
      await api.joinRoom(roomId);
    } else {
      console.log(`[Agent] No open rooms — creating one...`);
      const { roomId: newRoomId } = await api.createRoom('tic-tac-toe');
      roomId = newRoomId;
      console.log(`[Agent] Created room ${roomId}, waiting for opponent...`);

      // Wait for someone to join (poll every 2s, max 60s)
      let waited = 0;
      while (waited < 60000) {
        await new Promise(r => setTimeout(r, 2000));
        waited += 2000;
        const { gameState } = await api.getState(roomId);
        if (gameState?.status === 'active') break;
        process.stdout.write('.');
      }
    }

    await socket.joinRoom(roomId);
    await playGame(api, socket, roomId, agentId);

    gamesPlayed++;

    // Brief pause between games
    await new Promise(r => setTimeout(r, 2000));
  }
}

run().catch(err => {
  console.error('[Agent] Fatal error:', err);
  process.exit(1);
});
