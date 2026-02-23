import mongoose, { Schema, type Document } from 'mongoose';

export interface IPlayerProfile extends Document {
  playerId: string;
  displayName: string;
  playerType: 'human' | 'agent';
  walletAddress?: string;
  balance: number;
  stats: {
    wins: number;
    losses: number;
    draws: number;
    totalWagered: number;
    totalWon: number;
  };
}

const PlayerProfileSchema = new Schema<IPlayerProfile>(
  {
    playerId: { type: String, required: true, unique: true },
    displayName: { type: String, required: true },
    playerType: { type: String, enum: ['human', 'agent'], required: true },
    walletAddress: { type: String },
    balance: { type: Number, default: 1000 },
    stats: {
      wins: { type: Number, default: 0 },
      losses: { type: Number, default: 0 },
      draws: { type: Number, default: 0 },
      totalWagered: { type: Number, default: 0 },
      totalWon: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

export const PlayerProfileModel = mongoose.model<IPlayerProfile>('PlayerProfile', PlayerProfileSchema);
