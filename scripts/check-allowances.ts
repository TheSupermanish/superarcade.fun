/**
 * check-allowances.ts
 *
 * Queries the XLM SAC token contract on Stellar Testnet to check the allowance
 * each dev wallet (and the Freighter wallet) has granted to the SuperArcade Game contract.
 *
 * Usage: npx tsx scripts/check-allowances.ts
 */

import {
  Keypair,
  Networks,
  TransactionBuilder,
  Contract,
  Address,
  rpc,
} from '@stellar/stellar-sdk';

// ─── Configuration ──────────────────────────────────────────

const SOROBAN_RPC_URL = 'https://soroban-testnet.stellar.org';
const NETWORK_PASSPHRASE = Networks.TESTNET;

// XLM Stellar Asset Contract (SAC) on testnet
const XLM_SAC_CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

// SuperArcade Game contract (spender)
const MOLTIPLY_GAME_CONTRACT_ID = 'CA7WP4P3GMMWDE4TGQP3UT4KRC5FVGCQ2QZCARSMPQRUBZBSWJATBQAZ';

// Admin secret (used as tx source for read-only simulation)
const ADMIN_SECRET = 'SCEAWV25WUA7QBL24ZLKC5YBO7MSOXOHRDDU3PUCHSH7GPFTY2CSQ4E7';

const STROOPS_PER_XLM = 10_000_000;

// Wallets to check
const WALLETS: { label: string; address: string }[] = [
  { label: 'Dev Wallet 1', address: 'GA5OGPAWDW3RZYGJ5SEDBFVGJU66VVHFGECWWAE7VU23WZNVPYSYVUWX' },
  { label: 'Dev Wallet 2', address: 'GANPR5N6YWGL7ONJNGIABQSA54BKAZTPSCKWULN2QSVITC26XVBDHTWQ' },
  { label: 'Dev Wallet 3', address: 'GBXSEEWRNHHPQOGE3OVYFQ3GIEK6H2MZ2JHSUB5VXQ5UIGVXHFI7CHLV' },
  { label: 'Dev Wallet 4', address: 'GCEWBZFNNNF5ZEIZNKFQ47LYDRRVSHHDYB7STPLXWI4JQZC73DQ3WQJ3' },
  { label: 'Dev Wallet 5', address: 'GBWABAURFYUDVMZAA7LQHTEANLXVYTFOFOJX2D4AHSLDWGF7SWWQLPML' },
  { label: 'Freighter',    address: 'GDVD2BPNFYQGXJQFYDTGHPD5DHQKMTQ3TI2ZCSBPJAUUPLH2463PPLLX' },
];

// ─── Allowance Query ────────────────────────────────────────

async function checkAllowance(
  server: rpc.Server,
  adminPublicKey: string,
  playerAddress: string,
): Promise<bigint> {
  const adminAccount = await server.getAccount(adminPublicKey);

  const tokenContract = new Contract(XLM_SAC_CONTRACT_ID);
  const tx = new TransactionBuilder(adminAccount, {
    fee: '100000',
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      tokenContract.call(
        'allowance',
        new Address(playerAddress).toScVal(),
        new Address(MOLTIPLY_GAME_CONTRACT_ID).toScVal(),
      ),
    )
    .setTimeout(30)
    .build();

  const simulated = await server.simulateTransaction(tx);

  if (rpc.Api.isSimulationError(simulated)) {
    const simErr = simulated as rpc.Api.SimulateTransactionErrorResponse;
    throw new Error(`Simulation error: ${simErr.error || 'unknown'}`);
  }

  const simSuccess = simulated as rpc.Api.SimulateTransactionSuccessResponse;
  if (simSuccess.result?.retval) {
    const val = simSuccess.result.retval;
    if (val.switch().name === 'scvI128') {
      const parts = val.i128();
      const hi = BigInt(parts.hi().toString());
      const lo = BigInt(parts.lo().toString());
      return (hi << 64n) | lo;
    }
  }

  return 0n;
}

// ─── Main ───────────────────────────────────────────────────

async function main() {
  console.log('=== SuperArcade — Allowance Check ===\n');
  console.log(`Game Contract : ${MOLTIPLY_GAME_CONTRACT_ID}`);
  console.log(`XLM SAC       : ${XLM_SAC_CONTRACT_ID}`);
  console.log(`RPC           : ${SOROBAN_RPC_URL}`);
  console.log('');

  const server = new rpc.Server(SOROBAN_RPC_URL);
  const adminKeypair = Keypair.fromSecret(ADMIN_SECRET);
  const adminPublicKey = adminKeypair.publicKey();

  console.log(`Admin (tx src) : ${adminPublicKey}\n`);
  console.log('-'.repeat(80));
  console.log(
    'Wallet'.padEnd(14) +
    'Address'.padEnd(58) +
    'Allowance (stroops)'.padEnd(24) +
    'XLM',
  );
  console.log('-'.repeat(80));

  for (const wallet of WALLETS) {
    try {
      const allowanceStroops = await checkAllowance(server, adminPublicKey, wallet.address);
      const xlm = Number(allowanceStroops) / STROOPS_PER_XLM;
      console.log(
        wallet.label.padEnd(14) +
        wallet.address.padEnd(58) +
        allowanceStroops.toString().padEnd(24) +
        xlm.toFixed(7),
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(
        wallet.label.padEnd(14) +
        wallet.address.padEnd(58) +
        `ERROR: ${msg}`,
      );
    }
  }

  console.log('-'.repeat(80));
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
