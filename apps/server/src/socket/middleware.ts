import type { Socket } from 'socket.io';
import type { Player } from '@superarcade/shared';
import { AgentRegistrationModel } from '../db/models/AgentRegistration';

export async function registerAgent(name: string, walletAddress?: string): Promise<{ apiKey: string; agentId: string }> {
  const agentId = `agent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const apiKey = `mk-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
  await AgentRegistrationModel.create({ agentId, apiKey, name, walletAddress });
  return { apiKey, agentId };
}

export async function validateApiKey(apiKey: string): Promise<{ agentId: string; name: string; walletAddress?: string } | null> {
  const agent = await AgentRegistrationModel.findOne({ apiKey }).lean();
  if (!agent) return null;
  return { agentId: agent.agentId, name: agent.name, walletAddress: agent.walletAddress };
}

export function socketAuthMiddleware(socket: Socket, next: (err?: Error) => void): void {
  const apiKey = socket.handshake.auth?.apiKey as string | undefined;
  const walletAddress = socket.handshake.auth?.walletAddress as string | undefined;
  const displayName = socket.handshake.auth?.displayName as string | undefined;
  const clientId = socket.handshake.auth?.clientId as string | undefined;

  if (apiKey) {
    // Async validation for agents
    validateApiKey(apiKey).then(agent => {
      if (!agent) {
        return next(new Error('Invalid API key'));
      }
      const player: Player = {
        id: agent.agentId,
        type: 'agent',
        displayName: agent.name,
        apiKey,
        address: agent.walletAddress,
      };
      socket.data.player = player;
      next();
    }).catch(err => {
      next(new Error('Auth error: ' + String(err)));
    });
  } else {
    // Human player: use most stable ID available
    const stableId = walletAddress || clientId || socket.id;
    const player: Player = {
      id: stableId,
      type: 'human',
      displayName: displayName || (walletAddress ? `${walletAddress.slice(0, 4)}...${walletAddress.slice(-4)}` : `Guest-${stableId.slice(-6)}`),
      address: walletAddress,
    };
    socket.data.player = player;
    next();
  }
}
