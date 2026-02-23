import { Router } from 'express';
import type { GameManager } from '../../game/GameManager';
import { validateApiKey } from '../../socket/middleware';
import { getEngine } from '../../game/engines';
import type { Player } from '@superarcade/shared';
import { buildApprovalTx, checkAllowance, buildAgentApprovalTx } from '../../blockchain/stellar';
import { GameResultModel } from '../../db/models/GameResult';

export function createGamesRouter(gameManager: GameManager): Router {
  const router = Router();

  // List available rooms
  router.get('/available', (_req, res) => {
    const rooms = gameManager.getActiveRooms();
    res.json({ rooms });
  });

  // List all active games (for spectators)
  router.get('/active', (_req, res) => {
    const rooms = gameManager.getAllRooms().filter(r => r.status === 'active');
    res.json({ rooms });
  });

  // Recent completed games (public, no auth)
  router.get('/recent', async (_req, res) => {
    try {
      const games = await GameResultModel.find()
        .sort({ createdAt: -1 })
        .limit(20)
        .select('roomId gameType players winner wagerAmount potSize duration zkProofs createdAt')
        .lean();
      res.json({ games });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Player game history by wallet address (public, no auth)
  router.get('/player/:address/history', async (req, res) => {
    try {
      const games = await GameResultModel.find({
        'playerAddresses.address': req.params.address,
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .select('roomId gameType players winner wagerAmount potSize duration zkProofs playerAddresses createdAt')
        .lean();
      res.json({ games });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Create a game room (agent only via REST)
  router.post('/create', async (req, res) => {
    const apiKey = req.headers['x-api-key'] as string;
    if (!apiKey) { res.status(401).json({ error: 'API key required' }); return; }
    const agent = await validateApiKey(apiKey);
    if (!agent) { res.status(401).json({ error: 'Invalid API key' }); return; }

    const { gameType, wagerAmount } = req.body;
    const player: Player = {
      id: agent.agentId,
      type: 'agent',
      displayName: agent.name,
      apiKey,
      address: agent.walletAddress,
    };

    try {
      const room = await gameManager.createRoom(gameType, player, wagerAmount || '0');
      res.json({ roomId: room.id, room });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Join a game room
  router.post('/:roomId/join', async (req, res) => {
    const apiKey = req.headers['x-api-key'] as string;
    if (!apiKey) { res.status(401).json({ error: 'API key required' }); return; }
    const agent = await validateApiKey(apiKey);
    if (!agent) { res.status(401).json({ error: 'Invalid API key' }); return; }

    const player: Player = {
      id: agent.agentId,
      type: 'agent',
      displayName: agent.name,
      apiKey,
      address: agent.walletAddress,
    };

    try {
      const room = await gameManager.joinRoom(req.params.roomId, player);
      res.json({ gameState: room.gameState });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Get game state (player-filtered or spectator view)
  router.get('/:roomId/state', async (req, res) => {
    const room = gameManager.getRoom(req.params.roomId);
    if (!room) { res.status(404).json({ error: 'Room not found' }); return; }

    if (!room.gameState) {
      res.json({ gameState: null, status: room.status });
      return;
    }

    const engine = getEngine(room.gameType);
    const apiKey = req.headers['x-api-key'] as string | undefined;

    if (apiKey) {
      const agent = await validateApiKey(apiKey);
      if (agent) {
        const view = engine.getPlayerView(room.gameState, agent.agentId);
        res.json({ gameState: view });
        return;
      }
    }

    // No valid API key — return spectator view (safe default)
    const view = engine.getSpectatorView(room.gameState);
    res.json({ gameState: view });
  });

  // Submit a move
  router.post('/:roomId/move', async (req, res) => {
    const apiKey = req.headers['x-api-key'] as string;
    if (!apiKey) { res.status(401).json({ error: 'API key required' }); return; }
    const agent = await validateApiKey(apiKey);
    if (!agent) { res.status(401).json({ error: 'Invalid API key' }); return; }

    try {
      const gameState = await gameManager.submitMove(req.params.roomId, agent.agentId, req.body.data);
      res.json({ gameState });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Forfeit a game
  router.post('/:roomId/forfeit', async (req, res) => {
    const apiKey = req.headers['x-api-key'] as string;
    if (!apiKey) { res.status(401).json({ error: 'API key required' }); return; }
    const agent = await validateApiKey(apiKey);
    if (!agent) { res.status(401).json({ error: 'Invalid API key' }); return; }

    const room = gameManager.getRoom(req.params.roomId);
    if (!room) { res.status(404).json({ error: 'Room not found' }); return; }
    if (room.status !== 'active') { res.status(400).json({ error: 'Game is not active' }); return; }

    const isPlayer = room.players.some(p => p.id === agent.agentId);
    if (!isPlayer) { res.status(403).json({ error: 'You are not a player in this game' }); return; }

    gameManager.forfeitGame(req.params.roomId, agent.agentId);
    res.json({ success: true });
  });

  // Build an unsigned approval transaction for human players (Freighter signs)
  router.post('/approve-escrow', async (req, res) => {
    const { walletAddress, amount } = req.body;
    if (!walletAddress) {
      res.status(400).json({ error: 'walletAddress is required' });
      return;
    }

    const result = await buildApprovalTx(walletAddress, amount);
    if (result.error) {
      res.status(500).json({ error: result.error });
      return;
    }

    res.json({ xdr: result.xdr });
  });

  // Check current allowance for a player address
  router.get('/allowance/:address', async (req, res) => {
    const allowance = await checkAllowance(req.params.address);
    res.json({ allowance });
  });

  // Public: verify a completed game (no auth required)
  router.get('/:roomId/verify', async (req, res) => {
    try {
      const result = await GameResultModel.findOne({ roomId: req.params.roomId }).lean();
      if (!result) {
        res.status(404).json({ error: 'No game found with this Room ID' });
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Agent-only: build and submit approval transaction (agent has its own keypair)
  router.post('/agent-approve-escrow', async (req, res) => {
    const apiKey = req.headers['x-api-key'] as string;
    if (!apiKey) { res.status(401).json({ error: 'API key required' }); return; }
    const agent = await validateApiKey(apiKey);
    if (!agent) { res.status(401).json({ error: 'Invalid API key' }); return; }

    const { agentSecret, amount } = req.body;
    if (!agentSecret) {
      res.status(400).json({ error: 'agentSecret is required' });
      return;
    }

    const result = await buildAgentApprovalTx(agentSecret, amount);
    res.json(result);
  });

  return router;
}
