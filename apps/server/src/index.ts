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
import { initDevWallets } from './services/DevWalletService';
import { AutoMatchmaker } from './bot/AutoMatchmaker';
import { queryXlmBalance } from './blockchain/stellar';
import { PlayerProfileModel } from './db/models/PlayerProfile';

const PORT = process.env.PORT || 23337;
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:2337';

async function main() {
  // Connect to MongoDB
  await connectDB();

  // Load dev wallet secrets from env
  initDevWallets();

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

  // Player balance endpoint — queries on-chain XLM balance
  app.get('/api/player/:playerId/balance', async (req, res) => {
    try {
      const profile = await PlayerProfileModel.findOne({ playerId: req.params.playerId });
      if (profile?.walletAddress) {
        const balance = await queryXlmBalance(profile.walletAddress);
        res.json({ balance, source: 'chain' });
      } else {
        res.json({ balance: 0, source: 'none' });
      }
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Socket handlers
  registerSocketHandlers(io, gameManager, balanceService);

  // Auto-matchmaking bots
  const botEnabled = process.env.BOT_MATCHMAKER_ENABLED !== 'false';
  if (botEnabled) {
    const matchmaker = new AutoMatchmaker(gameManager, balanceService);
    gameManager.onStateChange((room) => matchmaker.onStateChange(room));
    gameManager.onGameEnd((roomId) => matchmaker.onGameEnd(roomId));
    matchmaker.start();
  }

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
