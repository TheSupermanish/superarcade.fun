import mongoose, { Schema, type Document } from 'mongoose';

export interface IGameResult extends Document {
  roomId: string;
  gameType: string;
  players: { playerId: string; displayName: string; playerType: string }[];
  winner: string | null;
  wagerAmount: number;
  potSize: number;
  platformFee: number;
  payouts: { playerId: string; amount: number; type: 'win' | 'refund' | 'fee' }[];
  moveCount: number;
  stellarSessionId?: number;
  duration: number;
}

const GameResultSchema = new Schema<IGameResult>(
  {
    roomId: { type: String, required: true, index: true },
    gameType: { type: String, required: true },
    players: [
      {
        playerId: { type: String, required: true },
        displayName: { type: String, required: true },
        playerType: { type: String, required: true },
      },
    ],
    winner: { type: String, default: null },
    wagerAmount: { type: Number, default: 0 },
    potSize: { type: Number, default: 0 },
    platformFee: { type: Number, default: 0 },
    payouts: [
      {
        playerId: { type: String, required: true },
        amount: { type: Number, required: true },
        type: { type: String, enum: ['win', 'refund', 'fee'], required: true },
      },
    ],
    moveCount: { type: Number, default: 0 },
    stellarSessionId: { type: Number },
    duration: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const GameResultModel = mongoose.model<IGameResult>('GameResult', GameResultSchema);
