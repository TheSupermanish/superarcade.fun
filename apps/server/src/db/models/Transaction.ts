import mongoose, { Schema, type Document } from 'mongoose';

export interface ITransaction extends Document {
  playerId: string;
  type: 'wager_placed' | 'wager_won' | 'wager_refunded' | 'signup_bonus';
  amount: number;
  roomId?: string;
  balanceBefore: number;
  balanceAfter: number;
}

const TransactionSchema = new Schema<ITransaction>(
  {
    playerId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ['wager_placed', 'wager_won', 'wager_refunded', 'signup_bonus'],
      required: true,
    },
    amount: { type: Number, required: true },
    roomId: { type: String },
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
  },
  { timestamps: true }
);

export const TransactionModel = mongoose.model<ITransaction>('Transaction', TransactionSchema);
