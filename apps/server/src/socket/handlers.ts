import type { Server as SocketIOServer, Socket } from 'socket.io';
import { CLIENT_EVENTS, SERVER_EVENTS } from '@moltiply/shared';
import type { Player } from '@moltiply/shared';
import type { GameManager } from '../game/GameManager';

export function registerSocketHandlers(io: SocketIOServer, gameManager: GameManager): void {
  io.on('connection', (socket: Socket) => {
    const player: Player = socket.data.player || {
      id: socket.id,
      type: 'human',
      displayName: `Player-${socket.id.slice(0, 6)}`,
    };

    console.log(`[Socket] Connected: ${player.displayName} (${player.type})`);

    // Agents use a stable agentId as player.id (not socket.id).
    // Join the agentId room so io.to(agentId) routes to this socket.
    if (player.id !== socket.id) {
      socket.join(player.id);
    }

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
    socket.on(CLIENT_EVENTS.ROOM_CREATE, (data: { gameType: string; wagerAmount?: string }, callback?: (res: unknown) => void) => {
      try {
        const room = gameManager.createRoom(data.gameType, player, data.wagerAmount || '0');
        socket.join(room.id);
        socket.emit(SERVER_EVENTS.ROOM_CREATED, room);
        callback?.({ success: true, room });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        socket.emit(SERVER_EVENTS.ROOM_ERROR, { message });
        callback?.({ success: false, error: message });
      }
    });

    socket.on(CLIENT_EVENTS.ROOM_JOIN, (data: { roomId: string }, callback?: (res: unknown) => void) => {
      try {
        const room = gameManager.joinRoom(data.roomId, player);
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
    socket.on(CLIENT_EVENTS.GAME_MOVE, (data: { roomId: string; data: unknown }, callback?: (res: unknown) => void) => {
      try {
        const gameState = gameManager.submitMove(data.roomId, player.id, data.data);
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
    });
  });
}
