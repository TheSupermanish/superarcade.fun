import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { GameManager } from './game/GameManager';
import { registerSocketHandlers } from './socket/handlers';
import { socketAuthMiddleware } from './socket/middleware';
import agentRoutes from './api/routes/agent';
import { createGamesRouter } from './api/routes/games';
import { createLeaderboardRouter } from './api/routes/leaderboard';

const PORT = process.env.PORT || 3001;
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:3000';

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

// Game Manager
const gameManager = new GameManager(io);

// REST routes
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});
app.use('/api/agent', agentRoutes);
app.use('/api/games', createGamesRouter(gameManager));
app.use('/api/leaderboard', createLeaderboardRouter(gameManager));

// Socket handlers
registerSocketHandlers(io, gameManager);

// Start
httpServer.listen(PORT, () => {
  console.log(`🎮 Moltiply Game Server running on port ${PORT}`);
  console.log(`   CORS origin: ${CORS_ORIGIN}`);
});
