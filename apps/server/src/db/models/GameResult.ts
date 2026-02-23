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
  startGameTxHash?: string;
  endGameTxHash?: string;
  duration: number;
  zkProofs: { playerId: string; circuitId: string; commitmentHash: string; txHash: string }[];
  playerAddresses: { playerId: string; address: string }[];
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
    startGameTxHash: { type: String },
    endGameTxHash: { type: String },
    duration: { type: Number, default: 0 },
    zkProofs: [
      {
        playerId: { type: String, required: true },
        circuitId: { type: String, required: true },
        commitmentHash: { type: String, required: true },
        txHash: { type: String, required: true },
      },
    ],
    playerAddresses: [
      {
        playerId: { type: String, required: true },
        address: { type: String, required: true },
      },
    ],
  },
  { timestamps: true }
);

export const GameResultModel = mongoose.model<IGameResult>('GameResult', GameResultSchema);
