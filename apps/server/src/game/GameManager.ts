import { nanoid } from 'nanoid';
import type { Server as SocketIOServer } from 'socket.io';
import type { GameState, Move, Player, Room, LeaderboardEntry } from '@superarcade/shared';
import { SERVER_EVENTS } from '@superarcade/shared';
import { getEngine } from './engines';
import type { BaseEngine } from './engines/BaseEngine';
import { RPSEngine } from './engines/RPSEngine';
import { PokerEngine } from './engines/PokerEngine';
import { callStartGame, callEndGame, callEmergencyRefund, callSubmitCommitment, queryXlmBalance, checkAllowance, type StellarCallResult, type GameOutcome } from '../blockchain/stellar';
import { STROOPS_PER_XLM, WAGER_CONFIG } from '@superarcade/shared';
import type { BalanceService } from '../services/BalanceService';
import { GameResultModel } from '../db/models/GameResult';
import { PlayerProfileModel } from '../db/models/PlayerProfile';
import { isDevWallet } from '../services/DevWalletService';

export class GameManager {
  private rooms: Map<string, Room> = new Map();
  private turnTimers: Map<string, NodeJS.Timeout> = new Map();
  private stellarSessionCounter: number = Math.floor(Math.random() * 100000);
  private roomStellarSessions: Map<string, number> = new Map();
  /** Per-room lock to prevent concurrent join race conditions */
  private roomJoinLocks: Map<string, Promise<Room>> = new Map();
  /** Rooms currently settling (prevents timer from firing during settlement) */
  private settlingRooms: Set<string> = new Set();
  /** Maps clientId (stable UUID) → current player.id (walletAddress or clientId).
   *  Used for disconnect cleanup when wallet changes cause identity switches. */
  private clientPlayerMap: Map<string, string> = new Map();
  /** Listeners notified after every game state change (used by AutoMatchmaker). */
  private stateChangeListeners: ((room: Room) => void)[] = [];
  /** Listeners notified when a game ends (used by AutoMatchmaker for cleanup). */
  private gameEndListeners: ((roomId: string) => void)[] = [];
  /** Per-room collected ZK proof data for persistence in GameResult. */
  private roomZkProofs: Map<string, { playerId: string; circuitId: string; commitmentHash: string; txHash: string }[]> = new Map();
  /** Per-room pending ZK proof submission promises (awaited before DB persist). */
  private roomZkPending: Map<string, Promise<void>[]> = new Map();
  /** Per-room start_game tx hash for persistence in GameResult. */
  private roomStartTxHashes: Map<string, string> = new Map();

  constructor(
    private io: SocketIOServer,
    private balanceService: BalanceService
  ) {}

  /** Register a callback for game state changes (e.g., bot move scheduling). */
  onStateChange(listener: (room: Room) => void): void {
    this.stateChangeListeners.push(listener);
  }

  /** Register a callback for game end events (e.g., bot cleanup). */
  onGameEnd(listener: (roomId: string) => void): void {
    this.gameEndListeners.push(listener);
  }

  private notifyStateChange(room: Room): void {
    for (const listener of this.stateChangeListeners) {
      try { listener(room); } catch (err) {
        console.error('[GameManager] stateChange listener error:', err);
      }
    }
  }

  private notifyGameEnd(roomId: string): void {
    for (const listener of this.gameEndListeners) {
      try { listener(roomId); } catch (err) {
        console.error('[GameManager] gameEnd listener error:', err);
      }
    }
  }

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

    // Enforce minimum wager
    if (wager < WAGER_CONFIG.MIN_WAGER) {
      throw new Error(`Minimum wager is ${WAGER_CONFIG.MIN_WAGER} XLM`);
    }

    // Validate on-chain balance if wager > 0
    if (wager > 0) {
      if (!creator.address) throw new Error('Wallet required for wagered games');
      const xlmBalance = await queryXlmBalance(creator.address);
      if (xlmBalance < wager) {
        throw new Error(`Insufficient XLM. Have ${xlmBalance.toFixed(2)}, need ${wager}`);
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
    // Serialize joins per room to prevent race conditions (double-click, reconnect storms)
    const existing = this.roomJoinLocks.get(roomId);
    const joinPromise = (existing ?? Promise.resolve({} as Room)).then(
      () => this._joinRoomInner(roomId, player),
      () => this._joinRoomInner(roomId, player), // proceed even if previous join errored
    );
    this.roomJoinLocks.set(roomId, joinPromise);
    try {
      return await joinPromise;
    } finally {
      // Clean up lock if it's still ours
      if (this.roomJoinLocks.get(roomId) === joinPromise) {
        this.roomJoinLocks.delete(roomId);
      }
    }
  }

  private async _joinRoomInner(roomId: string, player: Player): Promise<Room> {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');

    // Idempotent: if player is already in the room, just return it
    if (room.players.some(p => p.id === player.id)) return room;

    // Reconnect by wallet address: player might have a new socket/ID but same wallet
    if (room.status !== 'waiting' && player.address) {
      const existing = room.players.find(p => p.address === player.address);
      if (existing) {
        // Update identity to match the new socket
        existing.id = player.id;
        existing.displayName = player.displayName;
        return room;
      }
    }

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

    // Prevent same wallet address from being both players (e.g., two tabs with same wallet)
    if (player.address && room.players.some(p => p.address === player.address)) {
      throw new Error('This wallet is already in the room. Use a different wallet to join as opponent.');
    }

    const wager = parseInt(room.wagerAmount, 10) || 0;

    // Validate on-chain balance if wager > 0
    if (wager > 0) {
      if (!player.address) throw new Error('Wallet required for wagered games');
      const xlmBalance = await queryXlmBalance(player.address);
      if (xlmBalance < wager) {
        throw new Error(`Insufficient XLM. Have ${xlmBalance.toFixed(2)}, need ${wager}`);
      }
    }

    room.players.push(player);

    // Start the game if we have enough players
    const engine = getEngine(room.gameType);
    if (room.players.length >= engine.minPlayers) {
      try {
        await this.startGame(room, engine);
      } catch (err) {
        // Rollback: remove the player that was just added so the room stays joinable
        room.players = room.players.filter(p => p.id !== player.id);
        // Reset room status if startGame partially completed (e.g., escrow succeeded but init failed)
        // startGame mutates room.status to 'active' before createInitialState, so it may be 'active' here
        if ((room.status as string) === 'active') {
          room.status = 'waiting';
          room.gameState = undefined;
        }
        throw err;
      }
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
        console.log(`[GameManager] Deleting empty room ${roomId} (last player ${playerId} left)`);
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

    // Poker seed_reveal: verify seed matches commitment before applying
    if (engine instanceof PokerEngine) {
      const pokerData = moveData as { type: string; seed?: string; card1?: number; card2?: number; salt?: string };
      if (pokerData.type === 'seed_reveal') {
        const pokerState = room.gameState.state as { seedCommitments?: Record<string, string> };
        const commitment = pokerState.seedCommitments?.[playerId];
        if (!commitment) throw new Error('No seed commitment found');
        const valid = await engine.verifySeedReveal(commitment, pokerData.seed!);
        if (!valid) throw new Error('Seed reveal does not match commitment');
      }
      // Poker reveal: verify commitment hash matches before applying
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

    // Re-check after async verification: timer may have fired during await,
    // or another move may have advanced the game state (e.g., round resolved)
    if (room.status !== 'active' || room.gameState.status !== 'active') {
      throw new Error('Game ended while verifying move');
    }

    // Re-validate move against current state (state may have changed during async gap)
    const revalidateError = engine.validateMove(room.gameState, playerId, move);
    if (revalidateError) {
      throw new Error(revalidateError);
    }

    room.gameState = engine.applyMove(room.gameState, playerId, move);

    // After both seeds revealed, deal cards from the deterministic shuffle
    if (engine instanceof PokerEngine) {
      const pokerState = room.gameState.state as {
        phase: string;
        seedsRevealed?: Record<string, string>;
        deck: number[];
      };
      if (
        pokerState.phase === 'deal' &&
        pokerState.deck.length === 0 &&
        pokerState.seedsRevealed &&
        Object.keys(pokerState.seedsRevealed).length >= 2
      ) {
        room.gameState = await engine.dealFromSeeds(room.gameState as GameState<any>);
      }
    }

    // Fire-and-forget: submit ZK commitment + proof to Soroban for on-chain verification
    this.submitProofOnChain(room, playerId, moveData);

    this.clearTurnTimer(roomId);

    if (room.gameState.status === 'finished') {
      room.status = 'finished';
      // Broadcast the finished game state immediately so clients can show the
      // winner while settlement happens in the background
      this.broadcastGameState(room, engine);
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
      // Broadcast finished state immediately so clients show result during settlement
      const engine = getEngine(room.gameType);
      this.broadcastGameState(room, engine);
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

    // Only submit for commit (RPS/Poker), setup (Battleship), and seed_commit (Poker seed) moves that have proofs
    if (moveType !== 'commit' && moveType !== 'setup' && moveType !== 'seed_commit') return;

    const proofStr = data.proof as string | undefined;
    const commitmentHash = (moveType === 'seed_commit' ? data.seedCommitment : data.commitmentHash) as string | undefined;
    if (!proofStr || !commitmentHash) return;

    const player = room.players.find(p => p.id === playerId);
    if (!player?.address) return;

    const sessionId = this.roomStellarSessions.get(room.id);
    if (!sessionId) return;

    // Determine circuit ID based on move type and game type
    let circuitId: string;
    if (moveType === 'seed_commit') {
      circuitId = 'seed';
    } else if (moveType === 'commit') {
      circuitId = room.gameType === 'poker' ? 'hand' : 'choice';
    } else {
      circuitId = 'board';
    }

    // Build public inputs array
    // choice_commitment / hand_commitment / seed_commitment: [commitment]
    // board_commitment: [commitment, totalShipCells]
    const publicInputs = moveType === 'setup'
      ? [commitmentHash, '6'] // totalShipCells = 6 (from BATTLESHIP_CONFIG)
      : [commitmentHash];

    try {
      const proof = JSON.parse(proofStr);
      // Skip if the proof is not a valid Groth16 proof object
      if (!proof || typeof proof !== 'object' || !proof.pi_a) return;
      const proofPromise = callSubmitCommitment(sessionId, player.address, commitmentHash, proof, circuitId, publicInputs)
        .then(result => {
          if (result.success) {
            console.log(`[Stellar] ZK proof verified on-chain: ${circuitId} (tx: ${result.txHash})`);
            // Persist ZK proof data for GameResult
            if (result.txHash) {
              const proofs = this.roomZkProofs.get(room.id) ?? [];
              proofs.push({ playerId: player.id, circuitId, commitmentHash, txHash: result.txHash });
              this.roomZkProofs.set(room.id, proofs);
            }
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
      // Track the promise so broadcastGameEnd can await it before persisting
      const pending = this.roomZkPending.get(room.id) ?? [];
      pending.push(proofPromise);
      this.roomZkPending.set(room.id, pending);
    } catch {
      // Invalid proof JSON — skip on-chain submission
    }
  }

  private async startGame(room: Room, engine: BaseEngine): Promise<void> {
    const wager = parseInt(room.wagerAmount, 10) || 0;

    const p1Address = room.players[0]?.address;
    const p2Address = room.players[1]?.address;

    // Blocking on-chain escrow for wagered games
    if (wager > 0 && p1Address && p2Address) {
      const wagerStroops = wager * STROOPS_PER_XLM;

      // Pre-flight: check each player's allowance before calling the contract
      // This gives specific error messages (which wallet needs approval)
      for (const player of room.players) {
        if (!player.address) continue;
        try {
          const allowance = await checkAllowance(player.address);
          if (allowance < wagerStroops) {
            const shortAddr = `${player.address.slice(0, 4)}...${player.address.slice(-4)}`;
            const isDevW = isDevWallet(player.address);
            const errMsg = isDevW
              ? `Dev wallet ${shortAddr} has insufficient allowance (${allowance}). Server pre-approval may have failed — check server logs.`
              : `Wallet ${shortAddr} needs to approve XLM for the game contract. Click "Approve XLM" before playing.`;
            this.emitEscrowFailed(room, errMsg);
            throw new Error(errMsg);
          }
        } catch (err) {
          if (err instanceof Error && (err.message.includes('needs to approve') || err.message.includes('insufficient allowance'))) {
            throw err; // Re-throw our own error
          }
          console.warn(`[GameManager] Allowance check failed for ${player.address}:`, err);
          // Don't block on allowance check failure — let callStartGame handle it
        }
      }

      // 1. Emit ESCROW_LOCKING to show spinner
      this.emitToRoom(room, SERVER_EVENTS.ESCROW_LOCKING, {
        message: 'Locking XLM escrow on Stellar...',
      });

      // 2. BLOCKING callStartGame — locks XLM on-chain
      const sessionId = ++this.stellarSessionCounter;
      this.roomStellarSessions.set(room.id, sessionId);
      const startResult = await callStartGame(
        sessionId, p1Address, p2Address, room.gameType, 100, 100, wagerStroops,
      );

      if (!startResult.success) {
        this.roomStellarSessions.delete(room.id);
        const errMsg = `Escrow lock failed: ${startResult.error}`;
        this.emitEscrowFailed(room, errMsg);
        throw new Error(errMsg);
      }

      // 3. Success — notify with txHash
      console.log(`[Stellar] Game escrow locked on-chain (tx: ${startResult.txHash})`);
      if (startResult.txHash) {
        this.roomStartTxHashes.set(room.id, startResult.txHash);
      }
      this.emitToRoom(room, SERVER_EVENTS.ESCROW_STARTED, {
        txHash: startResult.txHash,
        sessionId,
      });
    } else if (p1Address && p2Address) {
      // Non-wagered game with wallets — still register on-chain (no escrow)
      const sessionId = ++this.stellarSessionCounter;
      this.roomStellarSessions.set(room.id, sessionId);
      callStartGame(sessionId, p1Address, p2Address, room.gameType, 100, 100, 0)
        .then(result => {
          if (result.success && result.txHash) {
            this.roomStartTxHashes.set(room.id, result.txHash);
            this.emitToRoom(room, SERVER_EVENTS.ESCROW_STARTED, {
              txHash: result.txHash,
              sessionId,
            });
          }
        })
        .catch(err => {
          console.error('[GameManager] Stellar start_game (no wager) failed:', err);
        });
    }

    // Guard: verify we still have enough players after async escrow
    // (a player may have disconnected and been removed during the await)
    if (room.players.length < engine.minPlayers) {
      throw new Error('Not enough players to start (player disconnected during escrow)');
    }

    room.gameState = engine.createInitialState(room.players, room.id, wager);
    room.status = 'active';

    // Notify players
    for (const player of room.players) {
      const view = engine.getPlayerView(room.gameState, player.id);
      this.io.to(player.id).emit(SERVER_EVENTS.GAME_STARTED, view);
    }

    // Notify spectators
    const spectatorView = engine.getSpectatorView(room.gameState);
    this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_STARTED, spectatorView);

    this.startTurnTimer(room, engine);

    // Notify listeners (e.g., AutoMatchmaker for bot moves)
    this.notifyStateChange(room);

    // Emit on-chain balances after escrow lock
    if (wager > 0) {
      for (const player of room.players) {
        if (player.address) {
          const xlmBalance = await queryXlmBalance(player.address);
          this.io.to(player.id).emit(SERVER_EVENTS.BALANCE_UPDATED, { balance: xlmBalance });
        }
      }
    }
  }

  private startTurnTimer(room: Room, engine: BaseEngine): void {
    this.clearTurnTimer(room.id);
    const timeLimit = room.gameState?.turnTimeLimit ?? engine.turnTimeLimit;
    const timer = setTimeout(() => {
      (async () => {
        // Skip if game already ended or is settling (prevents race with async submitMove)
        if (!room.gameState || room.status !== 'active' || this.settlingRooms.has(room.id)) {
          return;
        }
        const timedOutPlayer = room.gameState.currentTurn;
        room.gameState = engine.handleTimeout(room.gameState, timedOutPlayer);
        room.status = 'finished';

        // Broadcast finished state immediately so clients show result during settlement
        this.broadcastGameState(room, engine);

        this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_TIMEOUT, { playerId: timedOutPlayer });
        for (const player of room.players) {
          this.io.to(player.id).emit(SERVER_EVENTS.GAME_TIMEOUT, { playerId: timedOutPlayer });
        }

        await this.broadcastGameEnd(room);
        this.broadcastLobby();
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

    // Notify listeners (e.g., AutoMatchmaker for bot moves)
    this.notifyStateChange(room);
  }

  private async broadcastGameEnd(room: Room): Promise<void> {
    if (!room.gameState) return;

    // Prevent double settlement and stop timer from interfering
    if (this.settlingRooms.has(room.id)) return;
    this.settlingRooms.add(room.id);
    this.clearTurnTimer(room.id);

    const wager = parseInt(room.wagerAmount, 10) || 0;
    const playerIds = room.players.map(p => p.id);

    // Update stats in MongoDB (keep for leaderboard/profiles) — non-blocking
    for (const player of room.players) {
      try {
        if (room.gameState.winner === 'draw') {
          await this.balanceService.updateStats(player.id, 'draw');
        } else if (room.gameState.winner === player.id) {
          await this.balanceService.updateStats(player.id, 'win');
        } else {
          await this.balanceService.updateStats(player.id, 'loss');
        }
      } catch (err) {
        console.error(`[GameManager] Failed to update stats for ${player.id}:`, err);
      }
    }

    // Determine outcome
    let outcome: GameOutcome | null = null;
    if (room.gameState.winner) {
      if (room.gameState.winner === 'draw') {
        outcome = 'draw';
      } else if (room.gameState.winner === room.players[0]?.id) {
        outcome = 'player1';
      } else {
        outcome = 'player2';
      }
    }

    // On-chain settlement (wrapped in try/catch to ensure GAME_ENDED always fires)
    const sessionId = this.roomStellarSessions.get(room.id);
    let endGameTxHash: string | undefined;
    let wasEmergencyRefund = false;

    try {
      if (wager > 0 && sessionId && outcome) {
        // Blocking on-chain settlement for wagered games
        this.emitToRoom(room, SERVER_EVENTS.ESCROW_SETTLING, {
          message: 'Settling payout on Stellar...',
        });

        const endResult = await callEndGame(sessionId, outcome);
        if (endResult.success && endResult.txHash) {
          endGameTxHash = endResult.txHash;
          console.log(`[Stellar] Game settled on-chain (tx: ${endResult.txHash})`);
          this.emitToRoom(room, SERVER_EVENTS.ESCROW_SETTLED, {
            txHash: endResult.txHash,
            outcome,
          });
        } else {
          // Fallback: emergency refund
          console.error(`[Stellar] end_game failed: ${endResult.error}. Attempting emergency_refund...`);
          const refundResult = await callEmergencyRefund(sessionId);
          if (refundResult.success) {
            wasEmergencyRefund = true;
            endGameTxHash = refundResult.txHash;
            console.log(`[Stellar] Emergency refund succeeded (tx: ${refundResult.txHash})`);
            this.emitToRoom(room, SERVER_EVENTS.ESCROW_SETTLED, {
              txHash: refundResult.txHash,
              outcome: 'refund',
            });
          } else {
            console.error(`[Stellar] CRITICAL: emergency_refund also failed: ${refundResult.error}`);
            this.emitEscrowFailed(room, 'Settlement failed. Funds may need manual recovery.');
          }
        }
      } else if (sessionId && outcome) {
        // Non-wagered game with Stellar session — fire-and-forget end_game
        callEndGame(sessionId, outcome)
          .then(result => {
            if (result.success && result.txHash) {
              this.emitToRoom(room, SERVER_EVENTS.ESCROW_SETTLED, {
                txHash: result.txHash,
                outcome,
              });
            }
          })
          .catch(err => {
            console.error('[GameManager] Stellar end_game (no wager) failed:', err);
          });
      }
    } catch (err) {
      console.error('[GameManager] Stellar settlement error (game will still end):', err);
    }

    this.roomStellarSessions.delete(room.id);

    // Build payouts based on actual on-chain result
    const potSize = wager * playerIds.length;
    const payouts: { playerId: string; amount: number; type: 'win' | 'refund' | 'fee' }[] = [];

    if (wager > 0) {
      if (wasEmergencyRefund) {
        // Emergency refund: both players get their wager back
        for (const pid of playerIds) {
          payouts.push({ playerId: pid, amount: wager, type: 'refund' });
        }
      } else {
        const isDraw = !room.gameState.winner || room.gameState.winner === 'draw';
        if (isDraw) {
          for (const pid of playerIds) {
            payouts.push({ playerId: pid, amount: wager, type: 'refund' });
          }
        } else {
          const platformFee = Math.floor(potSize * WAGER_CONFIG.PLATFORM_FEE_RATE);
          const winnerPayout = potSize - platformFee;
          payouts.push({ playerId: room.gameState.winner!, amount: winnerPayout, type: 'win' });
          if (platformFee > 0) {
            payouts.push({ playerId: 'platform', amount: platformFee, type: 'fee' });
          }
        }
      }
    }

    // Emit game ended FIRST (don't delay the client notification)
    const payload = {
      winner: room.gameState.winner,
      gameState: room.gameState,
      payouts,
      potSize,
    };

    for (const player of room.players) {
      this.io.to(player.id).emit(SERVER_EVENTS.GAME_ENDED, payload);
    }
    this.io.to(`spectate:${room.id}`).emit(SERVER_EVENTS.GAME_ENDED, payload);

    // Persist game result to MongoDB — await all pending ZK proof submissions first
    const platformFee = payouts.find(p => p.type === 'fee')?.amount ?? 0;
    const startGameTxHash = this.roomStartTxHashes.get(room.id);
    const duration = Date.now() - room.createdAt;
    const playerAddresses = room.players
      .filter(p => p.address)
      .map(p => ({ playerId: p.id, address: p.address! }));
    const roomIdForPersist = room.id;

    // Wait for all pending ZK proof submissions to complete (up to 30s timeout)
    const pendingProofs = this.roomZkPending.get(roomIdForPersist) ?? [];
    if (pendingProofs.length > 0) {
      console.log(`[GameManager] Waiting for ${pendingProofs.length} pending ZK proof(s) before persisting...`);
      await Promise.race([
        Promise.allSettled(pendingProofs),
        new Promise(resolve => setTimeout(resolve, 30_000)),
      ]);
    }

    const zkProofs = this.roomZkProofs.get(roomIdForPersist) ?? [];
    console.log(`[GameManager] Persisting GameResult for ${roomIdForPersist} with ${zkProofs.length} ZK proof(s)`);
    GameResultModel.create({
      roomId: roomIdForPersist,
      gameType: room.gameType,
      players: room.players.map(p => ({ playerId: p.id, displayName: p.displayName, playerType: p.type })),
      winner: room.gameState?.winner ?? null,
      wagerAmount: wager,
      potSize,
      platformFee,
      payouts,
      moveCount: room.gameState?.moveHistory.length ?? 0,
      stellarSessionId: sessionId,
      startGameTxHash,
      endGameTxHash,
      duration,
      zkProofs,
      playerAddresses,
    }).catch(err => {
      console.error('[GameManager] Failed to persist GameResult:', err);
    });
    // Cleanup maps
    this.roomZkProofs.delete(roomIdForPersist);
    this.roomZkPending.delete(roomIdForPersist);
    this.roomStartTxHashes.delete(roomIdForPersist);

    // Query on-chain balance and emit updates (non-blocking)
    for (const player of room.players) {
      if (player.address) {
        queryXlmBalance(player.address)
          .then(xlmBalance => {
            this.io.to(player.id).emit(SERVER_EVENTS.BALANCE_UPDATED, { balance: xlmBalance });
          })
          .catch(err => {
            console.error(`[GameManager] Failed to query balance for ${player.id}:`, err);
          });
      }
    }

    this.settlingRooms.delete(room.id);

    // Notify listeners (e.g., AutoMatchmaker for bot cleanup)
    this.notifyGameEnd(room.id);

    // Schedule room cleanup after 5 minutes
    this.scheduleRoomCleanup(room.id);
  }

  /**
   * Register a clientId → playerId mapping. Returns the previous playerId
   * if the identity changed (e.g., wallet switch), or null if unchanged.
   */
  trackClientIdentity(clientId: string, playerId: string): string | null {
    const previous = this.clientPlayerMap.get(clientId);
    this.clientPlayerMap.set(clientId, playerId);
    if (previous && previous !== playerId) {
      return previous;
    }
    return null;
  }

  /**
   * Get the current playerId for a given clientId.
   * Used by disconnect handler to check if the user reconnected with a different wallet.
   */
  getCurrentPlayerId(clientId: string): string | undefined {
    return this.clientPlayerMap.get(clientId);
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

  private emitToRoom(room: Room, event: string, data: unknown): void {
    for (const player of room.players) {
      this.io.to(player.id).emit(event, data);
    }
    this.io.to(`spectate:${room.id}`).emit(event, data);
  }

  private emitEscrowFailed(room: Room, message: string): void {
    console.error(`[GameManager] Escrow failed for room ${room.id}: ${message}`);
    this.emitToRoom(room, SERVER_EVENTS.ESCROW_FAILED, { message });
  }

  broadcastLobby(): void {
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
