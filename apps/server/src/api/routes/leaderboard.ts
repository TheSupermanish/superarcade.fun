import { Router } from 'express';
import type { GameManager } from '../../game/GameManager';

export function createLeaderboardRouter(gameManager: GameManager): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const entries = gameManager.getLeaderboard();
    res.json({ entries });
  });

  return router;
}
