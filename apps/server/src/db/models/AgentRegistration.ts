import mongoose, { Schema, type Document } from 'mongoose';

export interface IAgentRegistration extends Document {
  agentId: string;
  apiKey: string;
  name: string;
  walletAddress?: string;
}

const AgentRegistrationSchema = new Schema<IAgentRegistration>(
  {
    agentId: { type: String, required: true, unique: true },
    apiKey: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    walletAddress: { type: String },
  },
  { timestamps: true }
);

export const AgentRegistrationModel = mongoose.model<IAgentRegistration>(
  'AgentRegistration',
  AgentRegistrationSchema
);
