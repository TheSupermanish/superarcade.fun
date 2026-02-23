import { nanoid } from 'nanoid';
import type { Server as SocketIOServer } from 'socket.io';
import type { GameState, Move, Player, Room, LeaderboardEntry } from '@moltiply/shared';
import { SERVER_EVENTS } from '@moltiply/shared';
import { getEngine } from './engines';
import type { BaseEngine } from './engines/BaseEngine';
import { RPSEngine } from './engines/RPSEngine';
import { PokerEngine } from './engines/PokerEngine';
import { callStartGame, callEndGame, callSubmitCommitment, checkAllowance, type StellarCallResult, type GameOutcome } from '../blockchain/stellar';
import { STROOPS_PER_XLM } from '@moltiply/shared';
import type { BalanceService } from '../services/BalanceService';
import { GameResultModel } from '../db/models/GameResult';
import { PlayerProfileModel } from '../db/models/PlayerProfile';

export class GameManager {
  private rooms: Map<string, Room> = new Map();
  private turnTimers: Map<string, NodeJS.Timeout> = new Map();
  private stellarSessionCounter: number = Math.floor(Math.random() * 100000);
  private roomStellarSessions: Map<string, number> = new Map();
  private stellarStartPromises: Map<string, Promise<StellarCallResult>> = new Map();

  constructor(
    private io: SocketIOServer,
    private balanceService: BalanceService
  ) {}

  async createRoom(gameType: string, creator: Player, wagerAmount: string = '0'): Promise<Room> {
    // One game at a time: check if player is already in a room
    const existingRoom = this.findPlayerActiveRoom(creator.id);
    if (existingRoom) {
      if (existingRoom.status === 'waiting') {
        this.leaveRoom(existingRoom.id, creator.id);
      } else {
        throw new Error("You're already in an active game");
      }
    }

    const engine = getEngine(gameType);
    const wager = parseInt(wagerAmount, 10) || 0;

    // Validate balance if wager > 0
    if (wager > 0) {
      const balance = await this.balanceService.getBalance(creator.id);
      if (balance < wager) {
        throw new Error(`Insufficient balance. You have ${balance} XLM but need ${wager} XLM`);
      }
    }

    const roomId = nanoid(10);
    const room: Room = {
      id: roomId,
      gameType,
      players: [creator],
      maxPlayers: engine.maxPlayers,
      wagerAmount: String(wager),
      status: 'waiting',
      spectators: [],
      createdAt: Date.now(),
    };

    this.rooms.set(roomId, room);
    this.broadcastLobby();
    return room;
  }

  async joinRoom(roomId: string, player: Player): Promise<Room> {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');

    // Idempotent: if player is already in the room, just return it
    if (room.players.some(p => p.id === player.id)) return room;

    // One game at a time: check if player is already in another room
    const existingRoom = this.findPlayerActiveRoom(player.id);
    if (existingRoom) {
      if (existingRoom.status === 'waiting') {
        this.leaveRoom(existingRoom.id, player.id);
      } else {
        throw new Error("You're already in an active game");
      }
    }

    if (room.status !== 'waiting') throw new Error('Room is not accepting players');
    if (room.players.length >= room.maxPlayers) throw new Error('Room is full');

    const wager = parseInt(room.wagerAmount, 10) || 0;

    // Validate balance if wager > 0
    if (wager > 0) {
      const balance = await this.balanceService.getBalance(player.id);
      if (balance < wager) {
        throw new Error(`Insufficient balance. You have ${balance} XLM but need ${wager} XLM`);
      }
    }

    room.players.push(player);

    // Start the game if we have enough players
    const engine = getEngine(room.gameType);
    if (room.players.length >= engine.minPlayers) {
      await this.startGame(room, engine);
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

    this.io.in(socketId).socketsJoin(`spectate:${roomId}`);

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

    room.spectators = room.spectators.filter(id => id !== playerId);
    this.io.in(playerId).socketsLeave(`spectate:${roomId}`);

    if (room.status === 'waiting') {
      room.players = room.players.filter(p => p.id !== playerId);
      if (room.players.length === 0) {
        this.rooms.delete(roomId);
      }
    } else if (room.status === 'active') {
      this.forfeitGame(roomId, playerId);
    }

    this.broadcastLobby();
  }

  async submitMove(roomId: string, playerId: string, moveData: unknown): Promise<GameState> {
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

    // RPS reveal: verify commitment hash matches before applying
    if (engine instanceof RPSEngine) {
      const rpsData = moveData as { type: string; choice?: number; salt?: string };
      if (rpsData.type === 'reveal') {
        const commitmentHash = (room.gameState.state as { commitments: Record<string, string> }).commitments[playerId];
        const valid = await engine.verifyReveal(
          commitmentHash,
          rpsData.choice as 0 | 1 | 2,
          rpsData.salt!
        );
        if (!valid) throw new Error('Reveal does not match commitment');
      }
    }

    // Poker reveal: verify commitment hash matches before applying
    if (engine instanceof PokerEngine) {
      const pokerData = moveData as { type: string; card1?: number; card2?: number; salt?: string };
      if (pokerData.type === 'reveal') {
        const pokerState = room.gameState.state as { players: Record<string, { commitmentHash: string }> };
        const commitmentHash = pokerState.players[playerId].commitmentHash;
        const valid = await engine.verifyReveal(
          commitmentHash,
          pokerData.card1!,
          pokerData.card2!,
          pokerData.salt!
        );
        if (!valid) throw new Error('Reveal does not match commitment');
      }
    }

    room.gameState = engine.applyMove(room.gameState, playerId, move);

    // Fire-and-forget: submit ZK commitment + proof to Soroban for on-chain verification
    this.submitProofOnChain(room, playerId, moveData);

    this.clearTurnTimer(roomId);

    if (room.gameState.status === 'finished') {
      room.status = 'finished';
      await this.broadcastGameEnd(room);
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
      // Fire-and-forget async settlement
      this.broadcastGameEnd(room).catch(err => {
        console.error('[GameManager] forfeit broadcastGameEnd error:', err);
      });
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

  async getLeaderboard(): Promise<LeaderboardEntry[]> {
    const profiles = await PlayerProfileModel.find()
      .sort({ 'stats.wins': -1 })
      .limit(50)
      .lean();

    return profiles.map(p => {
      const total = p.stats.wins + p.stats.losses + p.stats.draws;
      return {
        playerId: p.playerId,
        displayName: p.displayName,
        playerType: p.playerType,
        wins: p.stats.wins,
        losses: p.stats.losses,
        draws: p.stats.draws,
        winRate: total > 0 ? p.stats.wins / total : 0,
        balance: p.balance,
        totalWagered: p.stats.totalWagered,
        totalWon: p.stats.totalWon,
      };
    });
  }

  // --- Private helpers ---

  /**
   * Fire-and-forget: submit ZK commitment + proof to Soroban for on-chain verification.
   * Called after applying commit (RPS) or setup (Battleship) moves.
   */
  private submitProofOnChain(room: Room, playerId: string, moveData: unknown): void {
    const data = moveData as Record<string, unknown>;
    const moveType = data?.type as string | undefined;

    // Only submit for commit (RPS) and setup (Battleship) moves that have proofs
    if (moveType !== 'commit' && moveType !== 'setup') return;

    const proofStr = data.proof as string | undefined;
    const commitmentHash = data.commitmentHash as string | undefined;
    if (!proofStr || !commitmentHash) return;

    const player = room.players.find(p => p.id === playerId);
    if (!player?.address) return;

    const sessionId = this.roomStellarSessions.get(room.id);
    if (!sessionId) return;

    // Determine circuit ID based on move type and game type
    let circuitId: string;
    if (moveType === 'commit') {
      circuitId = room.gameType === 'poker' ? 'hand' : 'choice';
    } else {
      circuitId = 'board';
    }

    // Build public inputs array
    // choice_commitment: [commitment]
    // board_commitment: [commitment, totalShipCells]
    const publicInputs = moveType === 'commit'
      ? [commitmentHash]
      : [commitmentHash, '6']; // totalShipCells = 6 (from BATTLESHIP_CONFIG)

    try {
      const proof = JSON.parse(proofStr);
      // Skip if the proof is not a valid Groth16 proof object
      if (!proof || typeof proof !== 'object' || !proof.pi_a) return;
      callSubmitCommitment(sessionId, player.address, commitmentHash, proof, circuitId, publicInputs)
        .then(result => {
          if (result.success) {
            console.log(`[Stellar] ZK proof verified on-chain: ${circuitId} (tx: ${result.txHash})`);
            // Emit on-chain verification event to all players in the room
            for (const p of room.players) {
              this.io.to(p.id).emit(SERVER_EVENTS.ZK_VERIFIED_ONCHAIN, {
                playerId: player.id,
                txHash: result.txHash,
                circuitId,
              });
            }
            this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.ZK_VERIFIED_ONCHAIN, {
              playerId: player.id,
              txHash: result.txHash,
              circuitId,
            });
          }
        })
        .catch(err => {
          console.error('[Stellar] submit_commitment failed:', err);
        });
    } catch {
      // Invalid proof JSON — skip on-chain submission
    }
  }

  private async startGame(room: Room, engine: BaseEngine): Promise<void> {
    const wager = parseInt(room.wagerAmount, 10) || 0;

    // Deduct wagers from all players atomically
    if (wager > 0) {
      const deducted: string[] = [];
      for (const player of room.players) {
        const ok = await this.balanceService.deductWager(player.id, wager, room.id);
        if (!ok) {
          // Rollback already-deducted players
          for (const pid of deducted) {
            await this.balanceService.refundWager(pid, wager, room.id);
          }
          throw new Error(`Player ${player.displayName} has insufficient balance for wager`);
        }
        deducted.push(player.id);
      }

      // Emit updated balances
      for (const player of room.players) {
        const balance = await this.balanceService.getBalance(player.id);
        this.io.to(player.id).emit(SERVER_EVENTS.BALANCE_UPDATED, { balance });
      }
    }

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

    // Register game on Stellar if both players have addresses
    const p1Address = room.players[0]?.address;
    const p2Address = room.players[1]?.address;
    if (p1Address && p2Address) {
      const sessionId = ++this.stellarSessionCounter;
      this.roomStellarSessions.set(room.id, sessionId);
      const wagerStroops = wager * STROOPS_PER_XLM;
      const startPromise = callStartGame(
        sessionId, p1Address, p2Address, room.gameType, 100, 100, wagerStroops,
      );
      startPromise.catch(err => {
        console.error('[GameManager] Stellar start_game failed:', err);
      });
      this.stellarStartPromises.set(room.id, startPromise);
    }
  }

  private startTurnTimer(room: Room, engine: BaseEngine): void {
    this.clearTurnTimer(room.id);
    const timeLimit = room.gameState?.turnTimeLimit ?? engine.turnTimeLimit;
    const timer = setTimeout(() => {
      (async () => {
        if (room.gameState && room.status === 'active') {
          const timedOutPlayer = room.gameState.currentTurn;
          room.gameState = engine.handleTimeout(room.gameState, timedOutPlayer);
          room.status = 'finished';

          this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_TIMEOUT, { playerId: timedOutPlayer });
          for (const player of room.players) {
            this.io.to(player.id).emit(SERVER_EVENTS.GAME_TIMEOUT, { playerId: timedOutPlayer });
          }

          await this.broadcastGameEnd(room);
          this.broadcastLobby();
        }
      })().catch(err => {
        console.error('[GameManager] Turn timer async error:', err);
      });
    }, timeLimit * 1000);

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

  private async broadcastGameEnd(room: Room): Promise<void> {
    if (!room.gameState) return;

    const wager = parseInt(room.wagerAmount, 10) || 0;
    const playerIds = room.players.map(p => p.id);

    // Settle wagers
    const payouts = await this.balanceService.settleGame(
      room.id, wager, room.gameState.winner, playerIds
    );

    // Update stats in MongoDB
    for (const player of room.players) {
      if (room.gameState.winner === 'draw') {
        await this.balanceService.updateStats(player.id, 'draw');
      } else if (room.gameState.winner === player.id) {
        await this.balanceService.updateStats(player.id, 'win');
      } else {
        await this.balanceService.updateStats(player.id, 'loss');
      }
    }

    // Persist game result to MongoDB
    const potSize = wager * playerIds.length;
    const platformFee = payouts.find(p => p.type === 'fee')?.amount ?? 0;
    const stellarSessionId = this.roomStellarSessions.get(room.id);
    const duration = Date.now() - room.createdAt;

    GameResultModel.create({
      roomId: room.id,
      gameType: room.gameType,
      players: room.players.map(p => ({ playerId: p.id, displayName: p.displayName, playerType: p.type })),
      winner: room.gameState.winner,
      wagerAmount: wager,
      potSize,
      platformFee,
      payouts,
      moveCount: room.gameState.moveHistory.length,
      stellarSessionId,
      duration,
    }).catch(err => {
      console.error('[GameManager] Failed to persist GameResult:', err);
    });

    // Emit game ended + updated balances
    const payload = {
      winner: room.gameState.winner,
      gameState: room.gameState,
      payouts,
      potSize,
    };

    for (const player of room.players) {
      this.io.to(player.id).emit(SERVER_EVENTS.GAME_ENDED, payload);
      const balance = await this.balanceService.getBalance(player.id);
      this.io.to(player.id).emit(SERVER_EVENTS.BALANCE_UPDATED, { balance });
    }
    this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_ENDED, payload);

    // Schedule room cleanup after 5 minutes
    this.scheduleRoomCleanup(room.id);

    // Report game result to Stellar — wait for start_game to confirm first
    const sessionId = this.roomStellarSessions.get(room.id);
    const startPromise = this.stellarStartPromises.get(room.id);
    this.roomStellarSessions.delete(room.id);
    this.stellarStartPromises.delete(room.id);

    if (sessionId && startPromise && room.gameState.winner) {
      let outcome: GameOutcome;
      if (room.gameState.winner === 'draw') {
        outcome = 'draw';
      } else if (room.gameState.winner === room.players[0]?.id) {
        outcome = 'player1';
      } else {
        outcome = 'player2';
      }

      startPromise
        .then(startResult => {
          if (!startResult.success) {
            console.log('[GameManager] Skipping end_game: start_game did not succeed');
            return;
          }
          return callEndGame(sessionId, outcome);
        })
        .then(endResult => {
          if (endResult?.success && endResult.txHash) {
            // Emit escrow settled event
            for (const player of room.players) {
              this.io.to(player.id).emit(SERVER_EVENTS.ESCROW_SETTLED, {
                txHash: endResult.txHash,
                outcome,
              });
            }
            this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.ESCROW_SETTLED, {
              txHash: endResult.txHash,
              outcome,
            });
          }
        })
        .catch(err => {
          console.error('[GameManager] Stellar end_game failed:', err);
        });
    }
  }

  /**
   * Find the first waiting or active room a player is in.
   */
  findPlayerActiveRoom(playerId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      if ((room.status === 'waiting' || room.status === 'active') &&
          room.players.some(p => p.id === playerId)) {
        return room;
      }
    }
    return undefined;
  }

  /**
   * Find all rooms a player is in — used for disconnect handling.
   */
  findPlayerRooms(playerId: string): string[] {
    const roomIds: string[] = [];
    for (const [roomId, room] of this.rooms) {
      if (room.players.some(p => p.id === playerId)) {
        roomIds.push(roomId);
      }
    }
    return roomIds;
  }

  /**
   * Clean up finished rooms older than 5 minutes to prevent memory leaks.
   */
  private scheduleRoomCleanup(roomId: string): void {
    setTimeout(() => {
      const room = this.rooms.get(roomId);
      if (room && room.status === 'finished') {
        this.rooms.delete(roomId);
      }
    }, 5 * 60 * 1000); // 5 minutes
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
}
