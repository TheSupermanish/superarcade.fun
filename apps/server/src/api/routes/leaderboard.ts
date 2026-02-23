import { Router } from 'express';
import type { GameManager } from '../../game/GameManager';

export function createLeaderboardRouter(gameManager: GameManager): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    try {
      const entries = await gameManager.getLeaderboard();
      res.json({ entries });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  return router;
}
