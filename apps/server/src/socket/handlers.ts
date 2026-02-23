import type { Server as SocketIOServer, Socket } from 'socket.io';
import { CLIENT_EVENTS, SERVER_EVENTS } from '@superarcade/shared';
import type { Player } from '@superarcade/shared';
import type { GameManager } from '../game/GameManager';
import type { BalanceService } from '../services/BalanceService';
import { queryXlmBalance } from '../blockchain/stellar';

export function registerSocketHandlers(io: SocketIOServer, gameManager: GameManager, balanceService: BalanceService): void {
  io.on('connection', (socket: Socket) => {
    const player: Player = socket.data.player || {
      id: socket.id,
      type: 'human',
      displayName: `Guest-${socket.id.slice(-6)}`,
    };

    console.log(`[Socket] Connected: ${player.displayName} (${player.type}) id=${player.id}`);

    // Agents and stable-ID humans use a player.id !== socket.id.
    // Join the stable ID room so io.to(playerId) routes to this socket.
    if (player.id !== socket.id) {
      socket.join(player.id);
    }

    // Track clientId → playerId mapping.
    // Used by the disconnect handler to find rooms owned by previous identities.
    const clientId = socket.handshake.auth?.clientId as string | undefined;
    if (clientId) {
      gameManager.trackClientIdentity(clientId, player.id);
    }

    // Ensure player profile exists in MongoDB BEFORE any game operations.
    // Store the promise so handlers can await it.
    const profileReady = balanceService.getOrCreateProfile(player.id, player.displayName, player.type, player.address)
      .then(async profile => {
        // Query on-chain balance if player has a wallet address
        let balance = 0;
        if (player.address) {
          balance = await queryXlmBalance(player.address);
        }
        socket.emit(SERVER_EVENTS.BALANCE_UPDATED, { balance, playerId: player.id });
        return profile;
      })
      .catch(err => {
        console.error('[Socket] Failed to create/get profile:', err);
        socket.emit(SERVER_EVENTS.BALANCE_UPDATED, { balance: 0, playerId: player.id });
        return null;
      });

    // --- Lobby ---
    socket.on(CLIENT_EVENTS.LOBBY_SUBSCRIBE, () => {
      socket.join('lobby');
      const rooms = gameManager.getActiveRooms();
      socket.emit(SERVER_EVENTS.LOBBY_ROOMS, rooms);
    });

    socket.on(CLIENT_EVENTS.LOBBY_UNSUBSCRIBE, () => {
      socket.leave('lobby');
    });

    // --- Room ---
    socket.on(CLIENT_EVENTS.ROOM_CREATE, async (data: { gameType: string; wagerAmount?: string }, callback?: (res: unknown) => void) => {
      try {
        await profileReady; // ensure profile exists before balance check
        const room = await gameManager.createRoom(data.gameType, player, data.wagerAmount || '0');
        socket.join(room.id);
        socket.emit(SERVER_EVENTS.ROOM_CREATED, room);
        callback?.({ success: true, room });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        socket.emit(SERVER_EVENTS.ROOM_ERROR, { message });
        callback?.({ success: false, error: message });
      }
    });

    socket.on(CLIENT_EVENTS.ROOM_JOIN, async (data: { roomId: string }, callback?: (res: unknown) => void) => {
      try {
        await profileReady; // ensure profile exists before balance check
        const room = await gameManager.joinRoom(data.roomId, player);
        socket.join(room.id);
        socket.emit(SERVER_EVENTS.ROOM_UPDATED, room);
        callback?.({ success: true, room });

        // If the game is already active, re-send player-specific state.
        // This handles the case where GAME_STARTED was emitted before the
        // arena page mounted (e.g., joiner navigated after the join callback).
        if (room.gameState && room.status === 'active') {
          const { getEngine } = await import('../game/engines');
          const engine = getEngine(room.gameType);
          const view = engine.getPlayerView(room.gameState, player.id);
          socket.emit(SERVER_EVENTS.GAME_STATE, view);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        socket.emit(SERVER_EVENTS.ROOM_ERROR, { message });
        callback?.({ success: false, error: message });
      }
    });

    socket.on(CLIENT_EVENTS.ROOM_SPECTATE, async (data: { roomId: string }, callback?: (res: unknown) => void) => {
      try {
        const room = gameManager.spectateRoom(data.roomId, socket.id);
        callback?.({ success: true, room });

        // Re-send spectator view if game is active (handles late-joining spectators)
        if (room.gameState && (room.status === 'active' || room.status === 'finished')) {
          const { getEngine } = await import('../game/engines');
          const engine = getEngine(room.gameType);
          const view = engine.getSpectatorView(room.gameState);
          socket.emit(SERVER_EVENTS.GAME_STATE, view);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        socket.emit(SERVER_EVENTS.ROOM_ERROR, { message });
        callback?.({ success: false, error: message });
      }
    });

    socket.on(CLIENT_EVENTS.ROOM_LEAVE, (data: { roomId: string }) => {
      gameManager.leaveRoom(data.roomId, player.id);
      socket.leave(data.roomId);
      socket.leave(`spectate:${data.roomId}`);
    });

    // --- Game ---
    socket.on(CLIENT_EVENTS.GAME_MOVE, async (data: { roomId: string; data: unknown }, callback?: (res: unknown) => void) => {
      try {
        const gameState = await gameManager.submitMove(data.roomId, player.id, data.data);
        callback?.({ success: true, gameState });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        socket.emit(SERVER_EVENTS.ROOM_ERROR, { message });
        callback?.({ success: false, error: message });
      }
    });

    socket.on(CLIENT_EVENTS.GAME_FORFEIT, (data: { roomId: string }) => {
      gameManager.forfeitGame(data.roomId, player.id);
    });

    // --- Disconnect ---
    socket.on('disconnect', () => {
      console.log(`[Socket] Disconnected: ${player.displayName}`);
      // Grace period before cleaning up waiting rooms.
      // This handles socket reconnections (e.g., wallet address changes cause
      // the client to disconnect and reconnect with a new socket).
      setTimeout(async () => {
        // Check if the player has reconnected (same ID, different socket)
        const sockets = await io.in(player.id).fetchSockets();
        if (sockets.length > 0) {
          // Player reconnected with same identity — don't clean up
          return;
        }

        // Also check if the user reconnected with a DIFFERENT wallet (different player.id).
        // If the same clientId now maps to a different playerId with active sockets,
        // the user is still here — don't clean up their old rooms.
        if (clientId) {
          const currentPlayerId = gameManager.getCurrentPlayerId(clientId);
          if (currentPlayerId && currentPlayerId !== player.id) {
            const currentSockets = await io.in(currentPlayerId).fetchSockets();
            if (currentSockets.length > 0) {
              // User reconnected with a different wallet — don't clean up
              return;
            }
          }
        }

        const playerRooms = gameManager.findPlayerRooms(player.id);
        for (const roomId of playerRooms) {
          const room = gameManager.getRoom(roomId);
          if (!room) continue;
          if (room.status === 'waiting' || room.status === 'finished') {
            gameManager.leaveRoom(roomId, player.id);
          }
        }
      }, 120_000); // 2 minutes — gives time to share room code
    });
  });
}
