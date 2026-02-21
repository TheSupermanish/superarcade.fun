import { nanoid } from 'nanoid';
import type { Server as SocketIOServer } from 'socket.io';
import type { GameState, Move, Player, Room, LeaderboardEntry } from '@moltiply/shared';
import { SERVER_EVENTS, GAME_TYPES } from '@moltiply/shared';
import { getEngine } from './engines';
import type { BaseEngine } from './engines/BaseEngine';
import { callStartGame, callEndGame } from '../blockchain/stellar';

export class GameManager {
  private rooms: Map<string, Room> = new Map();
  private leaderboard: Map<string, LeaderboardEntry> = new Map();
  private turnTimers: Map<string, NodeJS.Timeout> = new Map();
  private stellarSessionCounter: number = Math.floor(Math.random() * 100000);
  private roomStellarSessions: Map<string, number> = new Map(); // roomId -> sessionId

  constructor(private io: SocketIOServer) {}

  createRoom(gameType: string, creator: Player, wagerAmount: string = '0'): Room {
    const engine = getEngine(gameType);
    const roomId = nanoid(10);

    const room: Room = {
      id: roomId,
      gameType,
      players: [creator],
      maxPlayers: engine.maxPlayers,
      wagerAmount,
      status: 'waiting',
      spectators: [],
      createdAt: Date.now(),
    };

    this.rooms.set(roomId, room);
    this.broadcastLobby();
    return room;
  }

  joinRoom(roomId: string, player: Player): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');

    // Idempotent: if player is already in the room, just return it
    // (handles page refresh / navigation re-join)
    if (room.players.some(p => p.id === player.id)) return room;

    if (room.status !== 'waiting') throw new Error('Room is not accepting players');
    if (room.players.length >= room.maxPlayers) throw new Error('Room is full');

    room.players.push(player);

    // Start the game if we have enough players
    const engine = getEngine(room.gameType);
    if (room.players.length >= engine.minPlayers) {
      this.startGame(room, engine);
    }

    this.broadcastLobby();
    return room;
  }

  spectateRoom(roomId: string, socketId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');

    if (!room.spectators.includes(socketId)) {
      room.spectators.push(socketId);
    }

    // Join the spectator socket room
    this.io.in(socketId).socketsJoin(`spectate:${roomId}`);

    // Send current game state to spectator
    if (room.gameState) {
      const engine = getEngine(room.gameType);
      const view = engine.getSpectatorView(room.gameState);
      this.io.to(socketId).emit(SERVER_EVENTS.GAME_STATE, view);
    }

    return room;
  }

  leaveRoom(roomId: string, playerId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;

    // Remove spectator
    room.spectators = room.spectators.filter(id => id !== playerId);
    this.io.in(playerId).socketsLeave(`spectate:${roomId}`);

    // Remove player (if game hasn't started)
    if (room.status === 'waiting') {
      room.players = room.players.filter(p => p.id !== playerId);
      if (room.players.length === 0) {
        this.rooms.delete(roomId);
      }
    } else if (room.status === 'active') {
      // Forfeit if game is active
      this.forfeitGame(roomId, playerId);
    }

    this.broadcastLobby();
  }

  submitMove(roomId: string, playerId: string, moveData: unknown): GameState {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    if (!room.gameState) throw new Error('Game not started');
    if (room.status !== 'active') throw new Error('Game is not active');

    const engine = getEngine(room.gameType);

    const move: Move = {
      playerId,
      gameType: room.gameType,
      data: moveData,
      timestamp: Date.now(),
      moveNumber: room.gameState.moveHistory.length + 1,
    };

    const error = engine.validateMove(room.gameState, playerId, move);
    if (error) throw new Error(error);

    room.gameState = engine.applyMove(room.gameState, playerId, move);

    // Clear and reset turn timer
    this.clearTurnTimer(roomId);

    if (room.gameState.status === 'finished') {
      room.status = 'finished';
      this.updateLeaderboard(room);
      this.broadcastGameEnd(room);
    } else {
      this.startTurnTimer(room, engine);
      this.broadcastGameState(room, engine);
    }

    this.broadcastLobby();
    return room.gameState;
  }

  forfeitGame(roomId: string, playerId: string): void {
    const room = this.rooms.get(roomId);
    if (!room || !room.gameState || room.status !== 'active') return;

    const winner = room.gameState.players.find(p => p.id !== playerId);
    if (winner) {
      room.gameState.status = 'finished';
      room.gameState.winner = winner.id;
      room.status = 'finished';
      this.clearTurnTimer(roomId);
      this.updateLeaderboard(room);
      this.broadcastGameEnd(room);
      this.broadcastLobby();
    }
  }

  getRoom(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  getActiveRooms(): Room[] {
    return Array.from(this.rooms.values()).filter(
      r => r.status === 'waiting' || r.status === 'active'
    );
  }

  getAllRooms(): Room[] {
    return Array.from(this.rooms.values());
  }

  getLeaderboard(): LeaderboardEntry[] {
    return Array.from(this.leaderboard.values())
      .sort((a, b) => b.wins - a.wins)
      .slice(0, 50);
  }

  // --- Private helpers ---

  private startGame(room: Room, engine: BaseEngine): void {
    room.status = 'active';
    room.gameState = engine.createInitialState(room.players, room.id);

    // Notify players
    for (const player of room.players) {
      const view = engine.getPlayerView(room.gameState, player.id);
      this.io.to(player.id).emit(SERVER_EVENTS.GAME_STARTED, view);
    }

    // Notify spectators
    const spectatorView = engine.getSpectatorView(room.gameState);
    this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_STARTED, spectatorView);

    this.startTurnTimer(room, engine);

    // Fire-and-forget: register game on Stellar for battleship games
    if (room.gameType === GAME_TYPES.BATTLESHIP) {
      const sessionId = ++this.stellarSessionCounter;
      this.roomStellarSessions.set(room.id, sessionId);

      const p1Address = room.players[0]?.address;
      const p2Address = room.players[1]?.address;
      if (p1Address && p2Address) {
        callStartGame(sessionId, p1Address, p2Address).catch(err => {
          console.error('[GameManager] Stellar start_game failed:', err);
        });
      }
    }
  }

  private startTurnTimer(room: Room, engine: BaseEngine): void {
    this.clearTurnTimer(room.id);
    const timer = setTimeout(() => {
      if (room.gameState && room.status === 'active') {
        const timedOutPlayer = room.gameState.currentTurn;
        room.gameState = engine.handleTimeout(room.gameState, timedOutPlayer);
        room.status = 'finished';
        this.updateLeaderboard(room);

        this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_TIMEOUT, { playerId: timedOutPlayer });
        for (const player of room.players) {
          this.io.to(player.id).emit(SERVER_EVENTS.GAME_TIMEOUT, { playerId: timedOutPlayer });
        }

        this.broadcastGameEnd(room);
        this.broadcastLobby();
      }
    }, engine.turnTimeLimit * 1000);

    this.turnTimers.set(room.id, timer);
  }

  private clearTurnTimer(roomId: string): void {
    const timer = this.turnTimers.get(roomId);
    if (timer) {
      clearTimeout(timer);
      this.turnTimers.delete(roomId);
    }
  }

  private broadcastGameState(room: Room, engine: BaseEngine): void {
    if (!room.gameState) return;

    for (const player of room.players) {
      const view = engine.getPlayerView(room.gameState, player.id);
      this.io.to(player.id).emit(SERVER_EVENTS.GAME_STATE, view);
    }

    const spectatorView = engine.getSpectatorView(room.gameState);
    this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_STATE, spectatorView);
  }

  private broadcastGameEnd(room: Room): void {
    if (!room.gameState) return;
    const payload = { winner: room.gameState.winner, gameState: room.gameState };

    for (const player of room.players) {
      this.io.to(player.id).emit(SERVER_EVENTS.GAME_ENDED, payload);
    }
    this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_ENDED, payload);

    // Fire-and-forget: report game result to Stellar for battleship games
    if (room.gameType === GAME_TYPES.BATTLESHIP) {
      const sessionId = this.roomStellarSessions.get(room.id);
      if (sessionId && room.gameState.winner && room.gameState.winner !== 'draw') {
        const player1Won = room.gameState.winner === room.players[0]?.id;
        callEndGame(sessionId, player1Won).catch(err => {
          console.error('[GameManager] Stellar end_game failed:', err);
        });
      }
      this.roomStellarSessions.delete(room.id);
    }
  }

  private broadcastLobby(): void {
    const rooms = this.getActiveRooms().map(r => ({
      id: r.id,
      gameType: r.gameType,
      players: r.players.map(p => ({ id: p.id, displayName: p.displayName, type: p.type })),
      maxPlayers: r.maxPlayers,
      wagerAmount: r.wagerAmount,
      status: r.status,
      spectators: r.spectators,
      createdAt: r.createdAt,
    }));
    this.io.to('lobby').emit(SERVER_EVENTS.LOBBY_ROOMS, rooms);
  }

  private updateLeaderboard(room: Room): void {
    if (!room.gameState) return;

    for (const player of room.players) {
      const existing = this.leaderboard.get(player.id) || {
        playerId: player.id,
        displayName: player.displayName,
        playerType: player.type,
        wins: 0,
        losses: 0,
        draws: 0,
        winRate: 0,
      };

      if (room.gameState.winner === 'draw') {
        existing.draws++;
      } else if (room.gameState.winner === player.id) {
        existing.wins++;
      } else {
        existing.losses++;
      }

      const total = existing.wins + existing.losses + existing.draws;
      existing.winRate = total > 0 ? existing.wins / total : 0;
      existing.displayName = player.displayName;

      this.leaderboard.set(player.id, existing);
    }
  }
}
