import { io, type Socket } from 'socket.io-client';
import { CLIENT_EVENTS, SERVER_EVENTS } from '@superarcade/shared';
import type { GameState } from '@superarcade/shared';

type GameStateHandler = (state: GameState) => void;
type GameEndHandler = (data: { winner: string | null; gameState: GameState }) => void;

export class SocketClient {
  private socket: Socket | null = null;
  private _playerId: string | null = null;

  constructor(
    private serverUrl: string,
    private apiKey: string,
    private agentName: string,
  ) {}

  connect(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.socket = io(this.serverUrl, {
        auth: { apiKey: this.apiKey, displayName: this.agentName },
        transports: ['websocket'],
      });

      this.socket.on('connect', () => {
        this._playerId = this.socket!.id ?? null;
        console.log(`[Agent] Socket connected: ${this._playerId}`);
        resolve(this._playerId ?? '');
      });

      this.socket.on('connect_error', (err) => {
        reject(err);
      });
    });
  }

  get playerId(): string | null {
    return this._playerId;
  }

  joinRoom(roomId: string): Promise<void> {
    return new Promise((resolve) => {
      this.socket?.emit(CLIENT_EVENTS.ROOM_JOIN, { roomId }, () => resolve());
    });
  }

  spectateRoom(roomId: string): void {
    this.socket?.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
  }

  onGameStarted(handler: GameStateHandler): void {
    this.socket?.on(SERVER_EVENTS.GAME_STARTED, handler);
  }

  onGameState(handler: GameStateHandler): void {
    this.socket?.on(SERVER_EVENTS.GAME_STATE, handler);
  }

  onGameEnded(handler: GameEndHandler): void {
    this.socket?.on(SERVER_EVENTS.GAME_ENDED, handler);
  }

  offAll(): void {
    this.socket?.off(SERVER_EVENTS.GAME_STARTED);
    this.socket?.off(SERVER_EVENTS.GAME_STATE);
    this.socket?.off(SERVER_EVENTS.GAME_ENDED);
  }

  disconnect(): void {
    this.socket?.disconnect();
  }
}
