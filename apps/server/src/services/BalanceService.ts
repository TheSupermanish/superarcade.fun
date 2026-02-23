import { PlayerProfileModel } from '../db/models/PlayerProfile';
import { queryXlmBalance } from '../blockchain/stellar';

export class BalanceService {
  async getOrCreateProfile(
    playerId: string,
    displayName: string,
    type: 'human' | 'agent',
    walletAddress?: string
  ) {
    // Use findOneAndUpdate with upsert to avoid duplicate key race condition
    const updateFields: Record<string, unknown> = { displayName };
    if (walletAddress) updateFields.walletAddress = walletAddress;

    const profile = await PlayerProfileModel.findOneAndUpdate(
      { playerId },
      {
        $set: updateFields,
        $setOnInsert: {
          playerId,
          playerType: type,
          balance: 0, // Balance is now on-chain, this field is vestigial
          stats: { wins: 0, losses: 0, draws: 0, totalWagered: 0, totalWon: 0 },
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    return profile;
  }

  /**
   * Get player balance — queries on-chain XLM if wallet address exists.
   */
  async getBalance(playerId: string): Promise<number> {
    const profile = await PlayerProfileModel.findOne({ playerId });
    if (profile?.walletAddress) {
      return queryXlmBalance(profile.walletAddress);
    }
    return 0;
  }

  async updateStats(playerId: string, result: 'win' | 'loss' | 'draw'): Promise<void> {
    const incField = result === 'win' ? 'stats.wins' : result === 'loss' ? 'stats.losses' : 'stats.draws';
    await PlayerProfileModel.findOneAndUpdate(
      { playerId },
      { $inc: { [incField]: 1 } }
    );
  }
}
