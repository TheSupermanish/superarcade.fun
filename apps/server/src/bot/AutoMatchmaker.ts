/**
 * AutoMatchmaker — watches for waiting rooms and assigns bot opponents.
 *
 * When a room has been waiting for longer than MATCH_DELAY seconds and no bot
 * is already assigned, the matchmaker picks a dev wallet, creates a bot Player,
 * and joins the room via GameManager. The bot then plays automatically via
 * the scheduleBotMove callback on GameManager state changes.
 */
import type { GameManager } from '../game/GameManager';
import type { BalanceService } from '../services/BalanceService';
import type { Player, Room } from '@superarcade/shared';
import { pickBotWallet } from '../services/DevWalletService';
import { shouldBotAct, generateMove, getThinkDelay, cleanupRoom } from './strategies';

const BOT_NAMES = ['MiniBot', 'AlphaBot', 'NeonBot', 'StarBot', 'QuantBot', 'ByteBot', 'StellarBot', 'NovaBot'];

const MATCH_DELAY_MS = parseInt(process.env.BOT_MATCH_DELAY ?? '15', 10) * 1000;
const SCAN_INTERVAL_MS = parseInt(process.env.BOT_SCAN_INTERVAL ?? '5', 10) * 1000;

export class AutoMatchmaker {
  private interval: NodeJS.Timeout | null = null;
  /** Rooms we're currently processing (prevents double-assign) */
  private assigningRooms = new Set<string>();
  /** Tracks pending bot move timeouts: roomId:botId → timeout */
  private pendingMoves = new Map<string, NodeJS.Timeout>();
  /** Track which bot address is used in which active room */
  private activeBotRooms = new Map<string, string>(); // roomId → botAddress

  constructor(
    private gameManager: GameManager,
    private balanceService: BalanceService,
  ) {}

  start(): void {
    if (this.interval) return;
    console.log(`[AutoMatchmaker] Started (delay=${MATCH_DELAY_MS}ms, interval=${SCAN_INTERVAL_MS}ms)`);
    this.interval = setInterval(() => this.scan(), SCAN_INTERVAL_MS);
  }

  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    for (const timeout of this.pendingMoves.values()) {
      clearTimeout(timeout);
    }
    this.pendingMoves.clear();
  }

  /**
   * Called by GameManager after every game state change.
   * Checks if any bot player in the room needs to act.
   */
  onStateChange(room: Room): void {
    if (!room.gameState || room.status !== 'active') return;

    for (const player of room.players) {
      if (player.type !== 'agent') continue;
      if (!shouldBotAct(room.gameState, player.id)) continue;

      const key = `${room.id}:${player.id}`;
      if (this.pendingMoves.has(key)) continue; // already scheduled

      const phase = (room.gameState.state as { phase?: string })?.phase;
      const delay = getThinkDelay(room.gameType, phase);

      const timeout = setTimeout(() => {
        this.pendingMoves.delete(key);
        this.executeBotMove(room.id, player.id);
      }, delay);

      this.pendingMoves.set(key, timeout);
    }
  }

  /**
   * Called when a game ends — clean up commitment state and active bot tracking.
   */
  onGameEnd(roomId: string): void {
    cleanupRoom(roomId);
    this.activeBotRooms.delete(roomId);
    // Cancel any pending moves for this room
    for (const [key, timeout] of this.pendingMoves) {
      if (key.startsWith(`${roomId}:`)) {
        clearTimeout(timeout);
        this.pendingMoves.delete(key);
      }
    }
  }

  // ── Private ──

  private async scan(): Promise<void> {
    const rooms = this.gameManager.getActiveRooms();

    for (const room of rooms) {
      if (room.status !== 'waiting') continue;
      if (Date.now() - room.createdAt < MATCH_DELAY_MS) continue;
      if (room.players.some(p => p.type === 'agent')) continue; // already has a bot
      if (this.assigningRooms.has(room.id)) continue;

      this.assignBot(room);
    }
  }

  private async assignBot(room: Room): Promise<void> {
    this.assigningRooms.add(room.id);

    try {
      // Exclude wallets already used by room players or other active bots
      const excludeAddresses = [
        ...room.players.map(p => p.address).filter(Boolean) as string[],
        ...this.activeBotRooms.values(),
      ];
      const botAddress = pickBotWallet(excludeAddresses);

      if (!botAddress) {
        console.warn('[AutoMatchmaker] No available dev wallet for bot');
        return;
      }

      const botName = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];

      const botPlayer: Player = {
        id: botAddress,
        address: botAddress,
        type: 'agent',
        displayName: botName,
      };

      this.activeBotRooms.set(room.id, botAddress);

      // Ensure bot has a MongoDB profile (for stats/leaderboard)
      await this.balanceService.getOrCreateProfile(botPlayer.id, botPlayer.displayName, 'agent', botPlayer.address);

      console.log(`[AutoMatchmaker] Assigning ${botName} (${botAddress.slice(0, 8)}...) to room ${room.id}`);
      await this.gameManager.joinRoom(room.id, botPlayer);
      // After joinRoom, the game starts → GameManager.startGame() fires →
      // stateChange callback triggers onStateChange → bot moves get scheduled
    } catch (err) {
      this.activeBotRooms.delete(room.id);
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[AutoMatchmaker] Failed to assign bot to room ${room.id}: ${msg}`);
    } finally {
      this.assigningRooms.delete(room.id);
    }
  }

  private async executeBotMove(roomId: string, botId: string): Promise<void> {
    try {
      const room = this.gameManager.getRoom(roomId);
      if (!room?.gameState || room.status !== 'active') return;
      if (!shouldBotAct(room.gameState, botId)) return;

      const move = await generateMove(room.gameState, botId);
      if (!move) return;

      // Re-check state after async move generation (game may have ended)
      const freshRoom = this.gameManager.getRoom(roomId);
      if (!freshRoom?.gameState || freshRoom.status !== 'active') return;

      await this.gameManager.submitMove(roomId, botId, move);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Don't log "Room not found" or "Game ended" as errors — normal race conditions
      if (!msg.includes('not found') && !msg.includes('not active') && !msg.includes('ended')) {
        console.error(`[AutoMatchmaker] Bot move failed in room ${roomId}: ${msg}`);
      }
    }
  }
}
