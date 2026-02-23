import { ApiClient } from './client/ApiClient';
import { SocketClient } from './client/SocketClient';
import { getBestMove } from './strategies/Minimax';
import { getClaudeMove } from './strategies/ClaudeStrategy';
import { getGeminiMove } from './strategies/GeminiStrategy';
import type { MoveData } from './strategies/GameStrategy';
import type { GameState } from '@superarcade/shared';

import { STROOPS_PER_XLM, DEFAULT_APPROVAL_AMOUNT } from '@superarcade/shared';

const SERVER_URL = process.env.SERVER_URL || 'http://localhost:23337';
const AGENT_NAME = process.env.AGENT_NAME || 'GeminiBot';
const STRATEGY = process.env.STRATEGY || 'gemini'; // 'minimax' | 'claude' | 'gemini'
const GAME_TYPE = process.env.GAME_TYPE || 'tic-tac-toe'; // 'tic-tac-toe' | 'rps' | 'battleship' | 'poker'
const THINK_DELAY_MS = parseInt(process.env.THINK_DELAY_MS || '800', 10);
const WAGER_AMOUNT = process.env.WAGER_AMOUNT || '0';
const WALLET_ADDRESS = process.env.WALLET_ADDRESS || '';
const WALLET_SECRET = process.env.WALLET_SECRET || '';

let apiKey = process.env.API_KEY || '';
let agentId = '';

async function getMove(gameState: GameState, myId: string): Promise<MoveData> {
  if (STRATEGY === 'gemini') {
    console.log(`[Agent] Asking Gemini for ${gameState.gameType} move...`);
    return getGeminiMove(gameState, myId);
  }
  if (STRATEGY === 'claude') {
    console.log(`[Agent] Asking Claude for ${gameState.gameType} move...`);
    return getClaudeMove(gameState, myId);
  }
  return getBestMove(gameState, myId);
}

/**
 * Determine if the agent should act right now.
 * Returns true if it's our turn (game-type-aware).
 */
function shouldAct(state: GameState, myId: string): boolean {
  if (state.status !== 'active') return false;

  switch (state.gameType) {
    case 'tic-tac-toe':
      return state.currentTurn === myId;

    case 'rps': {
      const rps = state.state as {
        phase: string;
        committed: Record<string, boolean>;
        revealedChoices: Record<string, number>;
      };
      if (rps.phase === 'commit' && !rps.committed[myId]) return true;
      if (rps.phase === 'reveal' && !(myId in rps.revealedChoices)) return true;
      return false;
    }

    case 'battleship': {
      const bs = state.state as {
        phase: string;
        setupComplete: Record<string, boolean>;
      };
      if (bs.phase === 'setup' && !bs.setupComplete[myId]) return true;
      if (bs.phase === 'playing' && state.currentTurn === myId) return true;
      return false;
    }

    case 'poker': {
      const pk = state.state as {
        phase: string;
        players: Record<string, { committed: boolean; revealed: boolean; folded: boolean; hasActed: boolean }>;
      };
      const myPk = pk.players[myId];
      if (!myPk) return false;
      if (pk.phase === 'deal' && !myPk.committed) return true;
      if (pk.phase === 'showdown' && !myPk.revealed && !myPk.folded) return true;
      const bettingPhases = ['preflop', 'flop', 'turn', 'river'];
      if (bettingPhases.includes(pk.phase) && !myPk.folded && !myPk.hasActed) {
        // Check if it's our turn
        return state.currentTurn === myId;
      }
      return false;
    }

    default:
      return state.currentTurn === myId;
  }
}

async function playGame(api: ApiClient, socket: SocketClient, roomId: string, myId: string): Promise<void> {
  return new Promise((resolve) => {
    let gameActive = false;
    let movePending = false;
    let latestState: GameState | null = null;

    const handleState = async (state: GameState) => {
      latestState = state;
      if (!gameActive) return;
      if (state.status !== 'active') return;
      if (movePending) return;
      if (!shouldAct(state, myId)) return;

      movePending = true;

      // Simulate thinking
      await new Promise(r => setTimeout(r, THINK_DELAY_MS));

      try {
        const moveData = await getMove(state, myId);
        if (moveData === null) {
          // No action needed right now (e.g., waiting for opponent)
          movePending = false;
          return;
        }
        console.log(`[Agent] Submitting ${state.gameType} move:`, JSON.stringify(moveData));
        const result = await api.submitMove(roomId, moveData);
        // Process the REST response state to catch transitions (e.g., setup → playing)
        if (result?.gameState) {
          latestState = result.gameState;
        }
      } catch (err) {
        console.error('[Agent] Move error:', err);
      }
      movePending = false;

      // Re-check latest state in case we missed a state update while pending
      if (latestState && latestState.status === 'active' && shouldAct(latestState, myId)) {
        handleState(latestState);
      }
    };

    const handleStarted = (state: GameState) => {
      gameActive = true;
      const playerIndex = state.players.findIndex(p => p.id === myId);
      console.log(`[Agent] Game started! ${state.gameType} — I am player ${playerIndex + 1}`);
      handleState(state);
    };

    const handleEnded = (data: { winner: string | null; gameState: GameState }) => {
      gameActive = false;
      socket.offAll();

      const result = data.winner === myId ? 'WIN' : data.winner === 'draw' ? 'DRAW' : 'LOSS';
      console.log(`[Agent] Game over — ${result}`);
      resolve();
    };

    socket.onGameStarted(handleStarted);
    socket.onGameState(handleState);
    socket.onGameEnded(handleEnded);

    // Race condition fix: game:started may have already fired before listeners registered.
    api.getState(roomId).then(({ gameState: state }) => {
      if (state?.status === 'active') {
        gameActive = true;
        handleState(state);
      }
    }).catch(() => {});
  });
}

async function run(): Promise<void> {
  // Register first to get apiKey, then build clients
  if (!apiKey) {
    console.log(`[Agent] Registering as "${AGENT_NAME}"...`);
    const tmpApi = new ApiClient(SERVER_URL, '');
    const reg = await tmpApi.register(AGENT_NAME, WALLET_ADDRESS || undefined);
    apiKey = reg.apiKey;
    agentId = reg.agentId;
    console.log(`[Agent] Registered! apiKey=${apiKey} agentId=${agentId}`);
  }

  const api = new ApiClient(SERVER_URL, apiKey);
  const socket = new SocketClient(SERVER_URL, apiKey, AGENT_NAME);

  // Connect socket
  await socket.connect();
  console.log(`[Agent] Strategy: ${STRATEGY.toUpperCase()} | Game: ${GAME_TYPE} | Wager: ${WAGER_AMOUNT} XLM`);

  // Auto-approve escrow if wagering and wallet is configured
  const wagerNum = parseInt(WAGER_AMOUNT, 10) || 0;
  if (wagerNum > 0 && WALLET_ADDRESS && WALLET_SECRET) {
    try {
      const currentAllowance = await api.checkAllowance(WALLET_ADDRESS);
      const neededStroops = wagerNum * STROOPS_PER_XLM;
      if (currentAllowance < neededStroops) {
        console.log(`[Agent] Insufficient escrow allowance (${currentAllowance} < ${neededStroops}), approving...`);
        const result = await api.approveEscrow(WALLET_SECRET, DEFAULT_APPROVAL_AMOUNT);
        if (result.success) {
          console.log(`[Agent] Escrow approved! tx: ${result.txHash}`);
        } else {
          console.warn(`[Agent] Escrow approval failed: ${result.error}`);
        }
      } else {
        console.log(`[Agent] Escrow allowance OK: ${currentAllowance} stroops`);
      }
    } catch (err) {
      console.warn('[Agent] Escrow auto-approve error:', err);
    }
  }

  // Main loop — keep playing games
  let gamesPlayed = 0;
  while (true) {
    console.log(`\n[Agent] Looking for a ${GAME_TYPE} game... (played: ${gamesPlayed})`);

    // Find an open room or create one
    const rooms = await api.getAvailableRooms();
    const openRoom = rooms.find(r =>
      r.status === 'waiting' &&
      r.gameType === GAME_TYPE &&
      r.wagerAmount === WAGER_AMOUNT &&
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
      const { roomId: newRoomId } = await api.createRoom(GAME_TYPE, WAGER_AMOUNT);
      roomId = newRoomId;
      console.log(`[Agent] Created room ${roomId}, waiting for opponent...`);

      // Wait for someone to join (poll every 2s, max 120s)
      let waited = 0;
      while (waited < 120000) {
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
