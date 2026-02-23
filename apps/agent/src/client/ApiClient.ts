import type { GameState, Room } from '@superarcade/shared';

export class ApiClient {
  constructor(
    private baseUrl: string,
    private apiKey: string,
  ) {}

  async register(name: string, walletAddress?: string): Promise<{ apiKey: string; agentId: string }> {
    const res = await this.post('/api/agent/register', { name, walletAddress }, false);
    return res;
  }

  async getAvailableRooms(): Promise<Room[]> {
    const res = await this.get('/api/games/available');
    return res.rooms;
  }

  async createRoom(gameType: string, wagerAmount = '0'): Promise<{ roomId: string; room: Room }> {
    return this.post('/api/games/create', { gameType, wagerAmount });
  }

  async joinRoom(roomId: string): Promise<{ gameState: GameState }> {
    return this.post(`/api/games/${roomId}/join`, {});
  }

  async getState(roomId: string): Promise<{ gameState: GameState }> {
    return this.get(`/api/games/${roomId}/state`);
  }

  async submitMove(roomId: string, data: unknown): Promise<{ gameState: GameState }> {
    return this.post(`/api/games/${roomId}/move`, { data });
  }

  async forfeit(roomId: string): Promise<{ success: boolean }> {
    return this.post(`/api/games/${roomId}/forfeit`, {});
  }

  async checkAllowance(address: string): Promise<number> {
    const res = await this.get(`/api/games/allowance/${address}`);
    return res.allowance || 0;
  }

  async approveEscrow(agentSecret: string, amount?: number): Promise<{ success: boolean; txHash?: string; error?: string }> {
    return this.post('/api/games/agent-approve-escrow', { agentSecret, amount });
  }

  private async get(path: string): Promise<any> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: { 'x-api-key': this.apiKey },
    });
    return res.json();
  }

  private async post(path: string, body: unknown, auth = true): Promise<any> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(auth ? { 'x-api-key': this.apiKey } : {}),
      },
      body: JSON.stringify(body),
    });
    return res.json();
  }
}
