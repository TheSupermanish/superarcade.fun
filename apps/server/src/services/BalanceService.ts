import { PlayerProfileModel } from '../db/models/PlayerProfile';
import { TransactionModel } from '../db/models/Transaction';
import { WAGER_CONFIG } from '@moltiply/shared';

export class BalanceService {
  async getOrCreateProfile(
    playerId: string,
    displayName: string,
    type: 'human' | 'agent',
    walletAddress?: string
  ) {
    const initialBalance = type === 'agent'
      ? WAGER_CONFIG.AGENT_INITIAL_BALANCE
      : WAGER_CONFIG.INITIAL_BALANCE;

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
          balance: initialBalance,
          stats: { wins: 0, losses: 0, draws: 0, totalWagered: 0, totalWon: 0 },
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    // Record signup bonus if this was a new profile (balance equals initial)
    // Check if there's already a signup_bonus transaction to avoid duplicates
    const existingBonus = await TransactionModel.findOne({ playerId, type: 'signup_bonus' });
    if (!existingBonus && profile.balance === initialBalance) {
      await TransactionModel.create({
        playerId,
        type: 'signup_bonus',
        amount: initialBalance,
        balanceBefore: 0,
        balanceAfter: initialBalance,
      }).catch(() => { /* ignore duplicate */ });
    }

    return profile;
  }

  async getBalance(playerId: string): Promise<number> {
    const profile = await PlayerProfileModel.findOne({ playerId });
    return profile?.balance ?? 0;
  }

  async deductWager(playerId: string, amount: number, roomId: string): Promise<boolean> {
    if (amount <= 0) return true;

    // Atomic deduct — only succeeds if balance >= amount
    const result = await PlayerProfileModel.findOneAndUpdate(
      { playerId, balance: { $gte: amount } },
      {
        $inc: { balance: -amount, 'stats.totalWagered': amount },
      },
      { returnDocument: 'before' } // return pre-update doc for balanceBefore
    );

    if (!result) return false;

    await TransactionModel.create({
      playerId,
      type: 'wager_placed',
      amount: -amount,
      roomId,
      balanceBefore: result.balance,
      balanceAfter: result.balance - amount,
    });

    return true;
  }

  async creditWinnings(playerId: string, amount: number, roomId: string): Promise<void> {
    if (amount <= 0) return;

    const result = await PlayerProfileModel.findOneAndUpdate(
      { playerId },
      { $inc: { balance: amount, 'stats.totalWon': amount } },
      { returnDocument: 'before' }
    );

    if (result) {
      await TransactionModel.create({
        playerId,
        type: 'wager_won',
        amount,
        roomId,
        balanceBefore: result.balance,
        balanceAfter: result.balance + amount,
      });
    }
  }

  async refundWager(playerId: string, amount: number, roomId: string): Promise<void> {
    if (amount <= 0) return;

    const result = await PlayerProfileModel.findOneAndUpdate(
      { playerId },
      { $inc: { balance: amount } },
      { returnDocument: 'before' }
    );

    if (result) {
      await TransactionModel.create({
        playerId,
        type: 'wager_refunded',
        amount,
        roomId,
        balanceBefore: result.balance,
        balanceAfter: result.balance + amount,
      });
    }
  }

  async settleGame(
    roomId: string,
    wagerAmount: number,
    winnerId: string | null | undefined,
    playerIds: string[]
  ): Promise<{ playerId: string; amount: number; type: 'win' | 'refund' | 'fee' }[]> {
    const payouts: { playerId: string; amount: number; type: 'win' | 'refund' | 'fee' }[] = [];

    if (wagerAmount <= 0) return payouts;

    const isDraw = !winnerId || winnerId === 'draw';

    if (isDraw) {
      // Refund all players
      for (const pid of playerIds) {
        await this.refundWager(pid, wagerAmount, roomId);
        payouts.push({ playerId: pid, amount: wagerAmount, type: 'refund' });
      }
    } else {
      // Winner gets pot minus platform fee
      const potSize = wagerAmount * playerIds.length;
      const platformFee = Math.floor(potSize * WAGER_CONFIG.PLATFORM_FEE_RATE);
      const winnerPayout = potSize - platformFee;

      await this.creditWinnings(winnerId, winnerPayout, roomId);
      payouts.push({ playerId: winnerId, amount: winnerPayout, type: 'win' });

      if (platformFee > 0) {
        payouts.push({ playerId: 'platform', amount: platformFee, type: 'fee' });
      }
    }

    return payouts;
  }

  async updateStats(playerId: string, result: 'win' | 'loss' | 'draw'): Promise<void> {
    const incField = result === 'win' ? 'stats.wins' : result === 'loss' ? 'stats.losses' : 'stats.draws';
    await PlayerProfileModel.findOneAndUpdate(
      { playerId },
      { $inc: { [incField]: 1 } }
    );
  }
}
