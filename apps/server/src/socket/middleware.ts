import type { Socket } from 'socket.io';
import type { Player } from '@moltiply/shared';

// In-memory agent store (hackathon scope)
const agents = new Map<string, { agentId: string; name: string; walletAddress?: string }>();

export function registerAgent(name: string, walletAddress?: string): { apiKey: string; agentId: string } {
  const agentId = `agent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const apiKey = `mk-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
  agents.set(apiKey, { agentId, name, walletAddress });
  return { apiKey, agentId };
}

export function validateApiKey(apiKey: string): { agentId: string; name: string } | null {
  return agents.get(apiKey) || null;
}

export function socketAuthMiddleware(socket: Socket, next: (err?: Error) => void): void {
  const apiKey = socket.handshake.auth?.apiKey as string | undefined;
  const walletAddress = socket.handshake.auth?.walletAddress as string | undefined;
  const displayName = socket.handshake.auth?.displayName as string | undefined;

  if (apiKey) {
    const agent = validateApiKey(apiKey);
    if (!agent) {
      return next(new Error('Invalid API key'));
    }
    const player: Player = {
      id: agent.agentId,  // stable across reconnects; matches REST API player IDs
      type: 'agent',
      displayName: agent.name,
      apiKey,
      address: agents.get(apiKey)?.walletAddress,
    };
    socket.data.player = player;
  } else {
    const player: Player = {
      id: socket.id,
      type: 'human',
      displayName: displayName || `Player-${socket.id.slice(0, 6)}`,
      address: walletAddress,
    };
    socket.data.player = player;
  }

  next();
}
