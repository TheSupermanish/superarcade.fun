/**
 * export-vkeys.ts
 *
 * Converts snarkjs verification key JSON files into the byte format
 * needed by the Soroban ZK Verifier contract.
 *
 * BN254 point formats (CAP-0074):
 *   G1: 64 bytes = be_bytes(X) || be_bytes(Y)
 *   G2: 128 bytes = be_bytes(X_c1) || be_bytes(X_c0) || be_bytes(Y_c1) || be_bytes(Y_c0)
 *
 * G2 negation: negate the Y coordinate (p - Y mod p for each Fp element)
 *
 * Usage:
 *   npx tsx packages/contracts/scripts/export-vkeys.ts
 */

import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';

// BN254 field modulus
const FIELD_MODULUS = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;

// Convert a decimal string to a 32-byte big-endian hex string
function toBe32Hex(decStr: string): string {
  const n = BigInt(decStr);
  return n.toString(16).padStart(64, '0');
}

// Negate a field element: p - x mod p
function negateField(decStr: string): string {
  const n = BigInt(decStr);
  if (n === 0n) return '0';
  const neg = FIELD_MODULUS - n;
  return neg.toString();
}

// Convert a G1 point [x, y, z] to 64-byte hex (X || Y)
function g1ToHex(point: string[]): string {
  // snarkjs uses projective coordinates; z=1 means affine
  return toBe32Hex(point[0]) + toBe32Hex(point[1]);
}

// Convert a G2 point [[x0, x1], [y0, y1], [z0, z1]] to 128-byte hex
// Soroban format: X_c1 || X_c0 || Y_c1 || Y_c0
function g2ToHex(point: string[][]): string {
  const x0 = point[0][0]; // Fp2 component c0 of X
  const x1 = point[0][1]; // Fp2 component c1 of X
  const y0 = point[1][0]; // Fp2 component c0 of Y
  const y1 = point[1][1]; // Fp2 component c1 of Y
  return toBe32Hex(x1) + toBe32Hex(x0) + toBe32Hex(y1) + toBe32Hex(y0);
}

// Convert a G2 point and negate the Y coordinate
// Soroban format: X_c1 || X_c0 || neg(Y_c1) || neg(Y_c0)
function g2NegToHex(point: string[][]): string {
  const x0 = point[0][0];
  const x1 = point[0][1];
  const y0 = point[1][0];
  const y1 = point[1][1];
  return toBe32Hex(x1) + toBe32Hex(x0) + toBe32Hex(negateField(y1)) + toBe32Hex(negateField(y0));
}

interface VKeyJson {
  protocol: string;
  curve: string;
  nPublic: number;
  vk_alpha_1: string[];
  vk_beta_2: string[][];
  vk_gamma_2: string[][];
  vk_delta_2: string[][];
  IC: string[][];
}

interface ExportedVKey {
  circuit_id: string;
  alpha_g1: string;
  neg_beta_g2: string;
  neg_gamma_g2: string;
  neg_delta_g2: string;
  ic: string[];
}

function exportVKey(vkeyPath: string, circuitId: string): ExportedVKey {
  const raw = readFileSync(vkeyPath, 'utf-8');
  const vk: VKeyJson = JSON.parse(raw);

  console.log(`\n=== ${circuitId} ===`);
  console.log(`  Protocol: ${vk.protocol}, Curve: ${vk.curve}, Public inputs: ${vk.nPublic}`);
  console.log(`  IC points: ${vk.IC.length}`);

  const result: ExportedVKey = {
    circuit_id: circuitId,
    alpha_g1: g1ToHex(vk.vk_alpha_1),
    neg_beta_g2: g2NegToHex(vk.vk_beta_2),
    neg_gamma_g2: g2NegToHex(vk.vk_gamma_2),
    neg_delta_g2: g2NegToHex(vk.vk_delta_2),
    ic: vk.IC.map(pt => g1ToHex(pt)),
  };

  console.log(`  alpha_g1: ${result.alpha_g1.slice(0, 16)}...`);
  console.log(`  neg_beta_g2: ${result.neg_beta_g2.slice(0, 16)}...`);
  console.log(`  neg_gamma_g2: ${result.neg_gamma_g2.slice(0, 16)}...`);
  console.log(`  neg_delta_g2: ${result.neg_delta_g2.slice(0, 16)}...`);
  for (let i = 0; i < result.ic.length; i++) {
    console.log(`  IC[${i}]: ${result.ic[i].slice(0, 16)}...`);
  }

  return result;
}

// ─── Main ───────────────────────────────────────────────────

const vkeyDir = join(__dirname, '../../../apps/web/public/zk');
const outDir = join(__dirname, '../build');

const circuits = [
  { path: join(vkeyDir, 'choice_commitment_vkey.json'), id: 'choice' },
  { path: join(vkeyDir, 'board_commitment_vkey.json'), id: 'board' },
  { path: join(vkeyDir, 'hand_commitment_vkey.json'), id: 'hand' },
  { path: join(vkeyDir, 'seed_commitment_vkey.json'), id: 'seed' },
];

console.log('Exporting verification keys for Soroban ZK Verifier...');

const exported: ExportedVKey[] = [];

for (const circuit of circuits) {
  try {
    const vkey = exportVKey(circuit.path, circuit.id);
    exported.push(vkey);
  } catch (err) {
    console.error(`Failed to export ${circuit.id}:`, err);
    process.exit(1);
  }
}

// Write output
mkdirSync(outDir, { recursive: true });

const outPath = join(outDir, 'vkeys-soroban.json');
writeFileSync(outPath, JSON.stringify(exported, null, 2));

console.log(`\nExported ${exported.length} verification keys to: ${outPath}`);
console.log('\nUse these hex values in the deploy script to call set_vkey on the ZK verifier contract.');
