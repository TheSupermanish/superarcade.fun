import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { connectDB } from './db';
import { BalanceService } from './services/BalanceService';
import { GameManager } from './game/GameManager';
import { registerSocketHandlers } from './socket/handlers';
import { socketAuthMiddleware } from './socket/middleware';
import agentRoutes from './api/routes/agent';
import { createGamesRouter } from './api/routes/games';
import { createLeaderboardRouter } from './api/routes/leaderboard';

const PORT = process.env.PORT || 23337;
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:2337';

async function main() {
  // Connect to MongoDB
  await connectDB();

  // Express app
  const app = express();
  app.use(cors({ origin: CORS_ORIGIN }));
  app.use(express.json());

  // HTTP server
  const httpServer = createServer(app);

  // Socket.io
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: CORS_ORIGIN,
      methods: ['GET', 'POST'],
    },
  });

  // Auth middleware
  io.use(socketAuthMiddleware);

  // Services
  const balanceService = new BalanceService();

  // Game Manager
  const gameManager = new GameManager(io, balanceService);

  // REST routes
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });
  app.use('/api/agent', agentRoutes);
  app.use('/api/games', createGamesRouter(gameManager));
  app.use('/api/leaderboard', createLeaderboardRouter(gameManager));

  // Player balance endpoint
  app.get('/api/player/:playerId/balance', async (req, res) => {
    try {
      const balance = await balanceService.getBalance(req.params.playerId);
      res.json({ balance });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Socket handlers
  registerSocketHandlers(io, gameManager, balanceService);

  // Start
  httpServer.listen(PORT, () => {
    console.log(`🎮 Moltiply Game Server running on port ${PORT}`);
    console.log(`   CORS origin: ${CORS_ORIGIN}`);
  });
}

main().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
