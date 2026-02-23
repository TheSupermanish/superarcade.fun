/**
 * set-vkeys.ts
 *
 * Uploads verification keys to the deployed ZK Verifier contract.
 * Reads vkeys-soroban.json (produced by export-vkeys.ts) and calls
 * set_vkey(circuit_id, VerificationKey) for each circuit using the stellar CLI.
 *
 * Environment:
 *   ZK_VERIFIER_CONTRACT_ID - deployed ZK Verifier contract ID
 *   STELLAR_ADMIN_SECRET    - admin secret key
 *
 * Usage:
 *   ZK_VERIFIER_CONTRACT_ID=C... STELLAR_ADMIN_SECRET=S... npx tsx packages/contracts/scripts/set-vkeys.ts
 */

import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { execSync } from 'child_process';

// ─── Config ──────────────────────────────────────────────────

const ZK_VERIFIER_CONTRACT_ID = process.env.ZK_VERIFIER_CONTRACT_ID;
const ADMIN_SECRET = process.env.STELLAR_ADMIN_SECRET;

if (!ZK_VERIFIER_CONTRACT_ID) {
  console.error('ERROR: ZK_VERIFIER_CONTRACT_ID not set');
  process.exit(1);
}
if (!ADMIN_SECRET) {
  console.error('ERROR: STELLAR_ADMIN_SECRET not set');
  process.exit(1);
}

// ─── Types ───────────────────────────────────────────────────

interface ExportedVKey {
  circuit_id: string;
  alpha_g1: string;
  neg_beta_g2: string;
  neg_gamma_g2: string;
  neg_delta_g2: string;
  ic: string[];
}

// ─── Main ────────────────────────────────────────────────────

const vkeysPath = join(__dirname, '../build/vkeys-soroban.json');
const vkeys: ExportedVKey[] = JSON.parse(readFileSync(vkeysPath, 'utf-8'));
const tmpDir = join(__dirname, '../build/tmp');
mkdirSync(tmpDir, { recursive: true });

console.log(`Setting ${vkeys.length} verification keys on ZK Verifier ${ZK_VERIFIER_CONTRACT_ID}...`);

for (const vkey of vkeys) {
  console.log(`\n  Setting vkey for circuit: ${vkey.circuit_id}`);
  console.log(`    IC points: ${vkey.ic.length}`);

  // Write the vk JSON to a temp file for --vk-file-path
  const vkJson = JSON.stringify({
    alpha_g1: vkey.alpha_g1,
    ic: vkey.ic,
    neg_beta_g2: vkey.neg_beta_g2,
    neg_delta_g2: vkey.neg_delta_g2,
    neg_gamma_g2: vkey.neg_gamma_g2,
  });

  const vkFile = join(tmpDir, `vk-${vkey.circuit_id}.json`);
  writeFileSync(vkFile, vkJson);

  const cmd = [
    'stellar contract invoke',
    `--id ${ZK_VERIFIER_CONTRACT_ID}`,
    `--source "${ADMIN_SECRET}"`,
    '--network testnet',
    '--',
    'set_vkey',
    `--circuit_id ${vkey.circuit_id}`,
    `--vk-file-path "${vkFile}"`,
  ].join(' ');

  try {
    const output = execSync(cmd, {
      encoding: 'utf-8',
      timeout: 120_000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    console.log(`    Success: ${output.trim() || 'OK'}`);
  } catch (err: any) {
    // stellar CLI outputs to stderr for info messages
    const stderr = err.stderr?.toString() || '';
    const stdout = err.stdout?.toString() || '';
    if (stderr.includes('Submitted') || stderr.includes('✅') || stdout.includes('null') || stdout.includes('()')) {
      console.log(`    Success (from stderr): ${vkey.circuit_id}`);
    } else {
      console.error(`    Error setting ${vkey.circuit_id}:`);
      console.error(`    stdout: ${stdout}`);
      console.error(`    stderr: ${stderr}`);
      process.exit(1);
    }
  }
}

console.log('\nAll verification keys set successfully.');
