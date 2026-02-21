// Server-side Stellar/Soroban integration
// Calls start_game/end_game on the Battleship contract which in turn calls the Game Hub

import {
  Keypair,
  Networks,
  TransactionBuilder,
  Contract,
  nativeToScVal,
  Address,
  rpc,
} from '@stellar/stellar-sdk';
import { STELLAR_TESTNET } from '@moltiply/shared';

// Contract ID is set after deployment
const BATTLESHIP_CONTRACT_ID = process.env.BATTLESHIP_CONTRACT_ID || '';
const ADMIN_SECRET_KEY = process.env.STELLAR_ADMIN_SECRET || '';

interface StellarCallResult {
  success: boolean;
  txHash?: string;
  error?: string;
}

/**
 * Call start_game on the Battleship contract.
 * Fire-and-forget: logs errors but doesn't block game flow.
 */
export async function callStartGame(
  sessionId: number,
  player1Address: string,
  player2Address: string,
  player1Points: number = 100,
  player2Points: number = 100,
): Promise<StellarCallResult> {
  if (!BATTLESHIP_CONTRACT_ID || !ADMIN_SECRET_KEY) {
    console.log('[Stellar] Skipping start_game: no contract ID or admin key configured');
    return { success: false, error: 'Not configured' };
  }

  try {
    const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
    const adminKeypair = Keypair.fromSecret(ADMIN_SECRET_KEY);
    const adminAccount = await server.getAccount(adminKeypair.publicKey());

    // Build the contract call
    const contract = new Contract(BATTLESHIP_CONTRACT_ID);
    const tx = new TransactionBuilder(adminAccount, {
      fee: '100000',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        contract.call(
          'start_game',
          nativeToScVal(sessionId, { type: 'u32' }),
          new Address(player1Address).toScVal(),
          new Address(player2Address).toScVal(),
          nativeToScVal(player1Points, { type: 'i128' }),
          nativeToScVal(player2Points, { type: 'i128' }),
        )
      )
      .setTimeout(30)
      .build();

    // Simulate, then sign and send
    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      console.error('[Stellar] start_game simulation failed:', simulated);
      return { success: false, error: 'Simulation failed' };
    }

    const prepared = rpc.assembleTransaction(tx, simulated).build();
    prepared.sign(adminKeypair);

    const sendResult = await server.sendTransaction(prepared);
    console.log(`[Stellar] start_game tx sent: ${sendResult.hash}`);

    return { success: true, txHash: sendResult.hash };
  } catch (err) {
    console.error('[Stellar] start_game error:', err);
    return { success: false, error: String(err) };
  }
}

/**
 * Call end_game on the Battleship contract.
 * Fire-and-forget: logs errors but doesn't block game flow.
 */
export async function callEndGame(
  sessionId: number,
  player1Won: boolean,
): Promise<StellarCallResult> {
  if (!BATTLESHIP_CONTRACT_ID || !ADMIN_SECRET_KEY) {
    console.log('[Stellar] Skipping end_game: no contract ID or admin key configured');
    return { success: false, error: 'Not configured' };
  }

  try {
    const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
    const adminKeypair = Keypair.fromSecret(ADMIN_SECRET_KEY);
    const adminAccount = await server.getAccount(adminKeypair.publicKey());

    const contract = new Contract(BATTLESHIP_CONTRACT_ID);
    const tx = new TransactionBuilder(adminAccount, {
      fee: '100000',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        contract.call(
          'end_game',
          nativeToScVal(sessionId, { type: 'u32' }),
          nativeToScVal(player1Won, { type: 'bool' }),
        )
      )
      .setTimeout(30)
      .build();

    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      console.error('[Stellar] end_game simulation failed:', simulated);
      return { success: false, error: 'Simulation failed' };
    }

    const prepared = rpc.assembleTransaction(tx, simulated).build();
    prepared.sign(adminKeypair);

    const sendResult = await server.sendTransaction(prepared);
    console.log(`[Stellar] end_game tx sent: ${sendResult.hash}`);

    return { success: true, txHash: sendResult.hash };
  } catch (err) {
    console.error('[Stellar] end_game error:', err);
    return { success: false, error: String(err) };
  }
}
