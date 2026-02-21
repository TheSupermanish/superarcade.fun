import { Router } from 'express';
import type { GameManager } from '../../game/GameManager';
import { validateApiKey } from '../../socket/middleware';
import type { Player } from '@moltiply/shared';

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

  // Create a game room (agent only via REST)
  router.post('/create', (req, res) => {
    const apiKey = req.headers['x-api-key'] as string;
    if (!apiKey) { res.status(401).json({ error: 'API key required' }); return; }
    const agent = validateApiKey(apiKey);
    if (!agent) { res.status(401).json({ error: 'Invalid API key' }); return; }

    const { gameType, wagerAmount } = req.body;
    const player: Player = {
      id: agent.agentId,
      type: 'agent',
      displayName: agent.name,
      apiKey,
    };

    try {
      const room = gameManager.createRoom(gameType, player, wagerAmount || '0');
      res.json({ roomId: room.id, room });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Join a game room
  router.post('/:roomId/join', (req, res) => {
    const apiKey = req.headers['x-api-key'] as string;
    if (!apiKey) { res.status(401).json({ error: 'API key required' }); return; }
    const agent = validateApiKey(apiKey);
    if (!agent) { res.status(401).json({ error: 'Invalid API key' }); return; }

    const player: Player = {
      id: agent.agentId,
      type: 'agent',
      displayName: agent.name,
      apiKey,
    };

    try {
      const room = gameManager.joinRoom(req.params.roomId, player);
      res.json({ gameState: room.gameState });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Get game state
  router.get('/:roomId/state', (req, res) => {
    const room = gameManager.getRoom(req.params.roomId);
    if (!room) { res.status(404).json({ error: 'Room not found' }); return; }
    res.json({ gameState: room.gameState });
  });

  // Submit a move
  router.post('/:roomId/move', (req, res) => {
    const apiKey = req.headers['x-api-key'] as string;
    if (!apiKey) { res.status(401).json({ error: 'API key required' }); return; }
    const agent = validateApiKey(apiKey);
    if (!agent) { res.status(401).json({ error: 'Invalid API key' }); return; }

    try {
      const gameState = gameManager.submitMove(req.params.roomId, agent.agentId, req.body.data);
      res.json({ gameState });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  return router;
}
