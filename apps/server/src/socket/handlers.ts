import type { Server as SocketIOServer, Socket } from 'socket.io';
import { CLIENT_EVENTS, SERVER_EVENTS } from '@moltiply/shared';
import type { Player } from '@moltiply/shared';
import type { GameManager } from '../game/GameManager';
import type { BalanceService } from '../services/BalanceService';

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

    // Ensure player profile exists in MongoDB BEFORE any game operations.
    // Store the promise so handlers can await it.
    const profileReady = balanceService.getOrCreateProfile(player.id, player.displayName, player.type, player.address)
      .then(profile => {
        // Send initial balance + stable player ID to the client
        socket.emit(SERVER_EVENTS.BALANCE_UPDATED, { balance: profile.balance, playerId: player.id });
        return profile;
      })
      .catch(err => {
        console.error('[Socket] Failed to create/get profile:', err);
        // Still send the player ID even if profile creation fails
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
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        socket.emit(SERVER_EVENTS.ROOM_ERROR, { message });
        callback?.({ success: false, error: message });
      }
    });

    socket.on(CLIENT_EVENTS.ROOM_SPECTATE, (data: { roomId: string }, callback?: (res: unknown) => void) => {
      try {
        const room = gameManager.spectateRoom(data.roomId, socket.id);
        callback?.({ success: true, room });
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
      // Only leave waiting rooms — active games stay alive for reconnection.
      // The turn timer will handle forfeit if the player doesn't return.
      const playerRooms = gameManager.findPlayerRooms(player.id);
      for (const roomId of playerRooms) {
        const room = gameManager.getRoom(roomId);
        if (!room) continue;
        if (room.status === 'waiting') {
          gameManager.leaveRoom(roomId, player.id);
        }
      }
    });
  });
}
