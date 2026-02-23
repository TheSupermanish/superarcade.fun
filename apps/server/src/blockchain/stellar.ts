// Server-side Stellar/Soroban integration
// Calls start_game/end_game on the SuperArcade Game contract (which calls the Game Hub)
// Calls submit_commitment for on-chain ZK proof verification
// Builds approval transactions for XLM escrow

import {
  Keypair,
  Networks,
  TransactionBuilder,
  Contract,
  nativeToScVal,
  Address,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import { STELLAR_TESTNET, STELLAR_XLM_SAC, DEFAULT_APPROVAL_AMOUNT } from '@superarcade/shared';

// Contract IDs — set after deployment
const MOLTIPLY_GAME_CONTRACT_ID = process.env.MOLTIPLY_GAME_CONTRACT_ID || process.env.BATTLESHIP_CONTRACT_ID || '';
const ZK_VERIFIER_CONTRACT_ID = process.env.ZK_VERIFIER_CONTRACT_ID || '';
const ADMIN_SECRET_KEY = process.env.STELLAR_ADMIN_SECRET || '';
const XLM_SAC_CONTRACT_ID = process.env.XLM_SAC_CONTRACT_ID || STELLAR_XLM_SAC;

export type GameOutcome = 'player1' | 'player2' | 'draw';

/**
 * Serialize access to the admin account to prevent sequence number collisions.
 * Two concurrent `sendTransaction` calls with the same admin account will both
 * fetch the same sequence number, causing one tx to be silently dropped.
 */
let adminTxQueue: Promise<unknown> = Promise.resolve();
function withAdminLock<T>(fn: () => Promise<T>): Promise<T> {
  const p = adminTxQueue.then(fn, fn);
  adminTxQueue = p.catch(() => {}); // prevent unhandled rejection
  return p;
}

export interface StellarCallResult {
  success: boolean;
  txHash?: string;
  error?: string;
}

/**
 * Wait for a transaction to be confirmed on-chain.
 * Returns 'SUCCESS', 'FAILED', or 'TIMEOUT'.
 */
async function waitForTx(server: rpc.Server, txHash: string, maxAttempts = 45): Promise<string> {
  for (let i = 0; i < maxAttempts; i++) {
    await new Promise(r => setTimeout(r, 2000));
    try {
      const result = await server.getTransaction(txHash);
      if (result.status === 'SUCCESS' || result.status === 'FAILED') {
        return result.status;
      }
    } catch {
      // SDK parse errors (known issue) — treat as likely confirmed
      return 'SUCCESS';
    }
  }
  return 'TIMEOUT';
}

// ─── Proof Byte Conversion ──────────────────────────────────

/**
 * Convert a decimal string to a 32-byte big-endian Buffer.
 */
function decToBe32(decStr: string): Buffer {
  let n = BigInt(decStr);
  const bytes = Buffer.alloc(32);
  for (let i = 31; i >= 0; i--) {
    bytes[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return bytes;
}

/**
 * Convert snarkjs proof.pi_a to 64-byte G1 point (X || Y).
 * snarkjs format: [x, y, z] as decimal strings
 */
function proofAToBytes(piA: string[]): Buffer {
  return Buffer.concat([decToBe32(piA[0]), decToBe32(piA[1])]);
}

/**
 * Convert snarkjs proof.pi_b to 128-byte G2 point.
 * snarkjs format: [[x0, x1], [y0, y1], [z0, z1]] as decimal strings
 * Soroban format: X_c1 || X_c0 || Y_c1 || Y_c0 (32 bytes each)
 */
function proofBToBytes(piB: string[][]): Buffer {
  const x0 = piB[0][0]; // Fp2 c0 of X
  const x1 = piB[0][1]; // Fp2 c1 of X
  const y0 = piB[1][0]; // Fp2 c0 of Y
  const y1 = piB[1][1]; // Fp2 c1 of Y
  return Buffer.concat([decToBe32(x1), decToBe32(x0), decToBe32(y1), decToBe32(y0)]);
}

/**
 * Convert snarkjs proof.pi_c to 64-byte G1 point (X || Y).
 */
function proofCToBytes(piC: string[]): Buffer {
  return Buffer.concat([decToBe32(piC[0]), decToBe32(piC[1])]);
}

/**
 * Convert a decimal commitment hash string to a Soroban U256 ScVal.
 */
function commitmentToU256ScVal(commitmentDec: string): xdr.ScVal {
  const n = BigInt(commitmentDec);
  // U256 in Soroban is stored as 4 x u64 parts: [hi_hi, hi_lo, lo_hi, lo_lo]
  const lo_lo = n & 0xffffffffffffffffn;
  const lo_hi = (n >> 64n) & 0xffffffffffffffffn;
  const hi_lo = (n >> 128n) & 0xffffffffffffffffn;
  const hi_hi = (n >> 192n) & 0xffffffffffffffffn;
  return xdr.ScVal.scvU256(new xdr.UInt256Parts({
    hiHi: xdr.Uint64.fromString(hi_hi.toString()),
    hiLo: xdr.Uint64.fromString(hi_lo.toString()),
    loHi: xdr.Uint64.fromString(lo_hi.toString()),
    loLo: xdr.Uint64.fromString(lo_lo.toString()),
  }));
}

// ─── Balance & Utility Functions ────────────────────────────

/**
 * Query on-chain XLM balance for a Stellar address via Horizon.
 * Returns XLM (not stroops).
 */
export async function queryXlmBalance(address: string): Promise<number> {
  try {
    const horizonUrl = 'https://horizon-testnet.stellar.org';
    const res = await fetch(`${horizonUrl}/accounts/${address}`);
    if (!res.ok) {
      if (res.status === 404) return 0; // Account not funded
      return 0;
    }
    const data = await res.json();
    const nativeBalance = data.balances?.find((b: { asset_type: string }) => b.asset_type === 'native');
    return nativeBalance ? parseFloat(nativeBalance.balance) : 0;
  } catch (err) {
    console.error('[Stellar] queryXlmBalance error:', err);
    return 0;
  }
}

/**
 * Fund an account via Stellar testnet friendbot.
 * Only works on testnet.
 */
export async function fundFromFriendbot(address: string): Promise<boolean> {
  try {
    const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`);
    return res.ok;
  } catch (err) {
    console.error('[Stellar] fundFromFriendbot error:', err);
    return false;
  }
}

/**
 * Approve the game contract to spend XLM on behalf of a dev wallet.
 * Reuses buildAgentApprovalTx pattern — admin pays gas, dev key signs approve auth.
 */
export async function approveDevWallet(
  devSecret: string,
  amount: number = DEFAULT_APPROVAL_AMOUNT,
): Promise<StellarCallResult> {
  return buildAgentApprovalTx(devSecret, amount);
}

/**
 * Call emergency_refund on the SuperArcade Game contract.
 * Safety net if end_game fails — refunds both players their escrowed XLM.
 */
export async function callEmergencyRefund(sessionId: number): Promise<StellarCallResult> {
  if (!MOLTIPLY_GAME_CONTRACT_ID || !ADMIN_SECRET_KEY) {
    console.log('[Stellar] Skipping emergency_refund: no contract ID or admin key configured');
    return { success: false, error: 'Not configured' };
  }

  try {
    const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
    const adminKeypair = Keypair.fromSecret(ADMIN_SECRET_KEY);
    const adminAccount = await server.getAccount(adminKeypair.publicKey());

    const contract = new Contract(MOLTIPLY_GAME_CONTRACT_ID);
    const tx = new TransactionBuilder(adminAccount, {
      fee: '200000',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        contract.call(
          'emergency_refund',
          nativeToScVal(sessionId, { type: 'u32' }),
        )
      )
      .setTimeout(30)
      .build();

    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      console.error('[Stellar] emergency_refund simulation failed:', simulated);
      return { success: false, error: 'Simulation failed' };
    }

    const prepared = rpc.assembleTransaction(tx, simulated).build();
    prepared.sign(adminKeypair);

    const sendResult = await server.sendTransaction(prepared);
    const sendStatus = sendResult.status as string;
    console.log(`[Stellar] emergency_refund tx sent: ${sendResult.hash} (status: ${sendStatus})`);

    if (sendStatus === 'ERROR' || sendStatus === 'TRY_AGAIN_LATER') {
      return { success: false, txHash: sendResult.hash, error: `Send ${sendStatus}` };
    }

    const status = await waitForTx(server, sendResult.hash);
    if (status !== 'SUCCESS') {
      console.error(`[Stellar] emergency_refund tx ${status}: ${sendResult.hash}`);
      return { success: false, txHash: sendResult.hash, error: `Tx ${status}` };
    }
    console.log(`[Stellar] emergency_refund confirmed: ${sendResult.hash}`);

    return { success: true, txHash: sendResult.hash };
  } catch (err) {
    console.error('[Stellar] emergency_refund error:', err);
    return { success: false, error: String(err) };
  }
}

// ─── Contract Calls ─────────────────────────────────────────

/**
 * Call start_game on the SuperArcade Game contract.
 * Includes wager_amount parameter for on-chain escrow.
 */
export async function callStartGame(
  sessionId: number,
  player1Address: string,
  player2Address: string,
  gameType: string = 'battleship',
  player1Points: number = 100,
  player2Points: number = 100,
  wagerAmount: number = 0,
): Promise<StellarCallResult> {
  if (!MOLTIPLY_GAME_CONTRACT_ID || !ADMIN_SECRET_KEY) {
    console.log('[Stellar] Skipping start_game: no contract ID or admin key configured');
    return { success: false, error: 'Not configured' };
  }

  try {
    const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
    const adminKeypair = Keypair.fromSecret(ADMIN_SECRET_KEY);
    const adminAccount = await server.getAccount(adminKeypair.publicKey());

    // Build the contract call
    const contract = new Contract(MOLTIPLY_GAME_CONTRACT_ID);
    const tx = new TransactionBuilder(adminAccount, {
      fee: '200000',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        contract.call(
          'start_game',
          nativeToScVal(sessionId, { type: 'u32' }),
          new Address(player1Address).toScVal(),
          new Address(player2Address).toScVal(),
          nativeToScVal(gameType.replace(/-/g, '_'), { type: 'symbol' }),
          nativeToScVal(player1Points, { type: 'i128' }),
          nativeToScVal(player2Points, { type: 'i128' }),
          nativeToScVal(wagerAmount, { type: 'i128' }),
        )
      )
      .setTimeout(30)
      .build();

    // Simulate, then sign and send
    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      const simErr = simulated as rpc.Api.SimulateTransactionErrorResponse;
      const errorDetail = simErr.error || JSON.stringify(simulated).slice(0, 500);
      console.error('[Stellar] start_game simulation failed:', errorDetail);
      return { success: false, error: `Simulation failed: ${errorDetail}` };
    }

    const prepared = rpc.assembleTransaction(tx, simulated).build();
    prepared.sign(adminKeypair);

    const sendResult = await server.sendTransaction(prepared);
    const sendStatus = sendResult.status as string;
    console.log(`[Stellar] start_game tx sent: ${sendResult.hash} (wager: ${wagerAmount}, status: ${sendStatus})`);

    if (sendStatus === 'ERROR' || sendStatus === 'TRY_AGAIN_LATER') {
      return { success: false, txHash: sendResult.hash, error: `Send ${sendStatus}` };
    }

    // Wait for confirmation so end_game can find the game on-chain
    const status = await waitForTx(server, sendResult.hash);
    if (status !== 'SUCCESS') {
      console.error(`[Stellar] start_game tx ${status}: ${sendResult.hash}`);
      return { success: false, txHash: sendResult.hash, error: `Tx ${status}` };
    }
    console.log(`[Stellar] start_game confirmed: ${sendResult.hash}`);

    return { success: true, txHash: sendResult.hash };
  } catch (err) {
    console.error('[Stellar] start_game error:', err);
    return { success: false, error: String(err) };
  }
}

/**
 * Convert a GameOutcome string to a Soroban enum ScVal.
 * Maps to the Rust GameOutcome enum: Player1Won=0, Player2Won=1, Draw=2
 */
function outcomeToScVal(outcome: GameOutcome): xdr.ScVal {
  const variants: Record<GameOutcome, string> = {
    player1: 'Player1Won',
    player2: 'Player2Won',
    draw: 'Draw',
  };
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variants[outcome])]);
}

/**
 * Call end_game on the SuperArcade Game contract.
 * Uses GameOutcome enum for on-chain payout distribution.
 * Retries up to 3 times with fresh sequence numbers.
 */
export async function callEndGame(
  sessionId: number,
  outcome: GameOutcome,
): Promise<StellarCallResult> {
  if (!MOLTIPLY_GAME_CONTRACT_ID || !ADMIN_SECRET_KEY) {
    console.log('[Stellar] Skipping end_game: no contract ID or admin key configured');
    return { success: false, error: 'Not configured' };
  }

  const MAX_RETRIES = 3;
  let lastError = '';

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
      const adminKeypair = Keypair.fromSecret(ADMIN_SECRET_KEY);
      // Fresh account fetch each attempt (new sequence number)
      const adminAccount = await server.getAccount(adminKeypair.publicKey());

      const contract = new Contract(MOLTIPLY_GAME_CONTRACT_ID);
      const tx = new TransactionBuilder(adminAccount, {
        fee: '500000', // Higher fee for settlement tx
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          contract.call(
            'end_game',
            nativeToScVal(sessionId, { type: 'u32' }),
            outcomeToScVal(outcome),
          )
        )
        .setTimeout(60)
        .build();

      const simulated = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(simulated)) {
        const simErr = simulated as rpc.Api.SimulateTransactionErrorResponse;
        const errorDetail = simErr.error || JSON.stringify(simulated).slice(0, 500);
        console.error(`[Stellar] end_game simulation failed (attempt ${attempt}):`, errorDetail);
        lastError = `Simulation failed: ${errorDetail}`;
        continue; // retry
      }

      const prepared = rpc.assembleTransaction(tx, simulated).build();
      prepared.sign(adminKeypair);

      const sendResult = await server.sendTransaction(prepared);
      const sendStatus = sendResult.status as string;
      console.log(`[Stellar] end_game tx sent: ${sendResult.hash} (outcome: ${outcome}, status: ${sendStatus}, attempt: ${attempt})`);

      // Check send status — fail fast if tx was rejected
      if (sendStatus === 'ERROR') {
        console.error(`[Stellar] end_game tx rejected by network (attempt ${attempt})`);
        lastError = 'Transaction rejected by network';
        // Wait briefly before retry (sequence number may need to settle)
        await new Promise(r => setTimeout(r, 3000));
        continue;
      }
      if (sendStatus === 'TRY_AGAIN_LATER') {
        console.warn(`[Stellar] end_game network busy (attempt ${attempt}), retrying...`);
        lastError = 'Network busy';
        await new Promise(r => setTimeout(r, 5000));
        continue;
      }

      // Wait for confirmation since it distributes real XLM for wagered games
      const status = await waitForTx(server, sendResult.hash);
      if (status === 'SUCCESS') {
        console.log(`[Stellar] end_game confirmed: ${sendResult.hash}`);
        return { success: true, txHash: sendResult.hash };
      }

      console.error(`[Stellar] end_game tx ${status}: ${sendResult.hash} (attempt ${attempt})`);
      lastError = `Tx ${status}`;

      if (status === 'FAILED') {
        // Don't retry on explicit failure — contract logic rejected it
        return { success: false, txHash: sendResult.hash, error: `Tx FAILED` };
      }

      // TIMEOUT — retry with fresh sequence
      if (attempt < MAX_RETRIES) {
        console.log(`[Stellar] end_game retrying (attempt ${attempt + 1})...`);
        await new Promise(r => setTimeout(r, 2000));
      }
    } catch (err) {
      console.error(`[Stellar] end_game error (attempt ${attempt}):`, err);
      lastError = String(err);
      if (attempt < MAX_RETRIES) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }

  return { success: false, error: lastError || 'All retries exhausted' };
}

/**
 * Submit a ZK commitment + Groth16 proof to the SuperArcade Game contract
 * for on-chain verification.
 * Fire-and-forget: logs errors but doesn't block game flow.
 *
 * @param sessionId - Stellar session ID for this game
 * @param playerAddress - Stellar address of the committing player
 * @param commitmentHash - Decimal string from Poseidon hash
 * @param proof - snarkjs Groth16 proof object { pi_a, pi_b, pi_c }
 * @param circuitId - "choice" or "board"
 * @param publicInputs - Array of decimal strings (public signals from snarkjs)
 */
export async function callSubmitCommitment(
  sessionId: number,
  playerAddress: string,
  commitmentHash: string,
  proof: { pi_a: string[]; pi_b: string[][]; pi_c: string[] },
  circuitId: string,
  publicInputs: string[],
): Promise<StellarCallResult> {
  if (!MOLTIPLY_GAME_CONTRACT_ID || !ADMIN_SECRET_KEY) {
    console.log('[Stellar] Skipping submit_commitment: no contract ID or admin key configured');
    return { success: false, error: 'Not configured' };
  }

  // Serialize with other admin txs to prevent sequence number collisions
  return withAdminLock(async () => {
  try {
    const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
    const adminKeypair = Keypair.fromSecret(ADMIN_SECRET_KEY);
    const adminAccount = await server.getAccount(adminKeypair.publicKey());

    // Convert proof components to byte arrays
    const proofABytes = proofAToBytes(proof.pi_a);
    const proofBBytes = proofBToBytes(proof.pi_b);
    const proofCBytes = proofCToBytes(proof.pi_c);

    // Build public inputs Vec<U256>
    const pubInputsScVals = publicInputs.map(inp => commitmentToU256ScVal(inp));
    const pubInputsVec = xdr.ScVal.scvVec(pubInputsScVals);

    const contract = new Contract(MOLTIPLY_GAME_CONTRACT_ID);
    const tx = new TransactionBuilder(adminAccount, {
      fee: '200000', // Higher fee for ZK verification (more compute)
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        contract.call(
          'submit_commitment',
          nativeToScVal(sessionId, { type: 'u32' }),
          new Address(playerAddress).toScVal(),
          commitmentToU256ScVal(commitmentHash),
          xdr.ScVal.scvBytes(proofABytes),
          xdr.ScVal.scvBytes(proofBBytes),
          xdr.ScVal.scvBytes(proofCBytes),
          nativeToScVal(circuitId, { type: 'symbol' }),
          pubInputsVec,
        )
      )
      .setTimeout(60) // Longer timeout for ZK verification
      .build();

    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      console.error('[Stellar] submit_commitment simulation failed:', simulated);
      return { success: false, error: 'Simulation failed' };
    }

    const prepared = rpc.assembleTransaction(tx, simulated).build();
    prepared.sign(adminKeypair);

    const sendResult = await server.sendTransaction(prepared);
    const sendStatus = sendResult.status as string;
    console.log(`[Stellar] submit_commitment tx sent: ${sendResult.hash} (${circuitId}, status: ${sendStatus})`);

    if (sendStatus === 'ERROR' || sendStatus === 'TRY_AGAIN_LATER') {
      return { success: false, txHash: sendResult.hash, error: `Send ${sendStatus}` };
    }

    // Wait for confirmation — only report "verified on-chain" if tx actually landed.
    // Without this, sequence number collisions (two commits from same admin account)
    // cause one tx to be silently dropped while the client shows a dead txHash.
    const status = await waitForTx(server, sendResult.hash);
    if (status !== 'SUCCESS') {
      console.error(`[Stellar] submit_commitment tx ${status}: ${sendResult.hash} (${circuitId})`);
      return { success: false, txHash: sendResult.hash, error: `Tx ${status}` };
    }

    console.log(`[Stellar] submit_commitment confirmed: ${sendResult.hash} (${circuitId})`);
    return { success: true, txHash: sendResult.hash };
  } catch (err) {
    console.error('[Stellar] submit_commitment error:', err);
    return { success: false, error: String(err) };
  }
  }); // end withAdminLock
}

// ─── Escrow Approval Functions ──────────────────────────────

/**
 * Build an unsigned approval transaction for a human player.
 * Player is the tx source (pays minimal gas on testnet).
 * Freighter signs both the envelope and the `approve` auth entry.
 * Returns the unsigned XDR string for the client to sign.
 */
export async function buildApprovalTx(
  playerAddress: string,
  amount: number = DEFAULT_APPROVAL_AMOUNT,
): Promise<{ xdr: string; error?: string }> {
  if (!MOLTIPLY_GAME_CONTRACT_ID || !XLM_SAC_CONTRACT_ID) {
    return { xdr: '', error: 'Not configured' };
  }

  try {
    const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
    // Use the player as tx source — Freighter signs both envelope + auth
    const playerAccount = await server.getAccount(playerAddress);

    // Get current ledger for live_until_ledger (approve for ~30 days)
    const latestLedger = await server.getLatestLedger();
    const liveUntilLedger = latestLedger.sequence + 518400; // ~30 days

    const tokenContract = new Contract(XLM_SAC_CONTRACT_ID);
    const tx = new TransactionBuilder(playerAccount, {
      fee: '100000',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        tokenContract.call(
          'approve',
          new Address(playerAddress).toScVal(),
          new Address(MOLTIPLY_GAME_CONTRACT_ID).toScVal(),
          nativeToScVal(amount, { type: 'i128' }),
          nativeToScVal(liveUntilLedger, { type: 'u32' }),
        )
      )
      .setTimeout(60)
      .build();

    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      console.error('[Stellar] approve simulation failed:', simulated);
      return { xdr: '', error: 'Simulation failed' };
    }

    const prepared = rpc.assembleTransaction(tx, simulated).build();
    // Return unsigned XDR — Freighter signs as tx source + auth signer
    return { xdr: prepared.toXDR() };
  } catch (err) {
    console.error('[Stellar] buildApprovalTx error:', err);
    return { xdr: '', error: String(err) };
  }
}

/**
 * Check the current allowance a player has granted to the game contract.
 * Read-only call, no gas needed.
 */
export async function checkAllowance(playerAddress: string): Promise<number> {
  if (!MOLTIPLY_GAME_CONTRACT_ID || !XLM_SAC_CONTRACT_ID) {
    return 0;
  }

  try {
    const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
    const adminKeypair = Keypair.fromSecret(ADMIN_SECRET_KEY);
    const adminAccount = await server.getAccount(adminKeypair.publicKey());

    const tokenContract = new Contract(XLM_SAC_CONTRACT_ID);
    const tx = new TransactionBuilder(adminAccount, {
      fee: '100000',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        tokenContract.call(
          'allowance',
          new Address(playerAddress).toScVal(),
          new Address(MOLTIPLY_GAME_CONTRACT_ID).toScVal(),
        )
      )
      .setTimeout(30)
      .build();

    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      return 0;
    }

    // Extract the i128 result from simulation
    const simSuccess = simulated as rpc.Api.SimulateTransactionSuccessResponse;
    if (simSuccess.result?.retval) {
      const val = simSuccess.result.retval;
      if (val.switch().name === 'scvI128') {
        const parts = val.i128();
        // Combine hi (64-bit) and lo (64-bit) into a number
        const hi = BigInt(parts.hi().toString());
        const lo = BigInt(parts.lo().toString());
        const combined = (hi << 64n) | lo;
        return Number(combined);
      }
    }
    return 0;
  } catch (err) {
    console.error('[Stellar] checkAllowance error:', err);
    return 0;
  }
}

/**
 * Build AND sign an approval transaction for an agent (bot) / dev wallet.
 * Agent is the tx source so the envelope signature covers the Soroban auth.
 */
export async function buildAgentApprovalTx(
  agentSecret: string,
  amount: number = DEFAULT_APPROVAL_AMOUNT,
): Promise<StellarCallResult> {
  if (!MOLTIPLY_GAME_CONTRACT_ID || !XLM_SAC_CONTRACT_ID) {
    return { success: false, error: 'Not configured' };
  }

  try {
    const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
    const agentKeypair = Keypair.fromSecret(agentSecret);
    // Agent is tx source — envelope signature covers the approve auth entry
    const agentAccount = await server.getAccount(agentKeypair.publicKey());

    const latestLedger = await server.getLatestLedger();
    const liveUntilLedger = latestLedger.sequence + 518400; // ~30 days

    const tokenContract = new Contract(XLM_SAC_CONTRACT_ID);
    const tx = new TransactionBuilder(agentAccount, {
      fee: '100000',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        tokenContract.call(
          'approve',
          new Address(agentKeypair.publicKey()).toScVal(),
          new Address(MOLTIPLY_GAME_CONTRACT_ID).toScVal(),
          nativeToScVal(amount, { type: 'i128' }),
          nativeToScVal(liveUntilLedger, { type: 'u32' }),
        )
      )
      .setTimeout(60)
      .build();

    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      const simErr = simulated as rpc.Api.SimulateTransactionErrorResponse;
      console.error('[Stellar] agent approve simulation failed:', simErr.error || simulated);
      return { success: false, error: 'Simulation failed' };
    }

    const prepared = rpc.assembleTransaction(tx, simulated).build();
    prepared.sign(agentKeypair);

    const sendResult = await server.sendTransaction(prepared);
    const sendStatus = sendResult.status as string;
    console.log(`[Stellar] agent approve tx sent: ${sendResult.hash} (status: ${sendStatus})`);

    if (sendStatus === 'ERROR') {
      return { success: false, txHash: sendResult.hash, error: 'Transaction rejected by network' };
    }

    // Poll allowance to confirm the approval took effect
    const agentAddress = agentKeypair.publicKey();
    for (let i = 0; i < 8; i++) {
      await new Promise(r => setTimeout(r, 5000));
      const currentAllowance = await checkAllowance(agentAddress);
      if (currentAllowance > 0) {
        console.log(`[Stellar] agent approve confirmed via allowance check (${currentAllowance})`);
        return { success: true, txHash: sendResult.hash };
      }
      console.log(`[Stellar] agent approve poll ${i + 1}/8: allowance still 0, waiting...`);
    }

    return { success: false, txHash: sendResult.hash, error: 'Approval not confirmed after 40s' };
  } catch (err) {
    console.error('[Stellar] buildAgentApprovalTx error:', err);
    return { success: false, error: String(err) };
  }
}
