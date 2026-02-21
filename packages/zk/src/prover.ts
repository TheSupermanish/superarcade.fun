// Browser-side ZK proof generation using snarkjs
// Generates board commitment proofs for Battleship

import * as snarkjs from 'snarkjs';

export interface BoardCommitmentInput {
  board: number[]; // 25 cells, 0 = empty, 1 = ship
  salt: bigint;    // random salt
}

export interface BoardCommitmentProof {
  proof: snarkjs.Groth16Proof;
  publicSignals: string[];
  commitment: string;
}

const ZK_BASE_PATH = '/zk';

/**
 * Generate a board commitment proof.
 * Proves the board is valid (binary cells, correct ship count) and
 * produces a Poseidon hash commitment without revealing positions.
 */
export async function generateBoardCommitmentProof(
  input: BoardCommitmentInput
): Promise<BoardCommitmentProof> {
  const wasmPath = `${ZK_BASE_PATH}/board_commitment.wasm`;
  const zkeyPath = `${ZK_BASE_PATH}/board_commitment_final.zkey`;

  const circuitInput = {
    board: input.board.map(String),
    salt: input.salt.toString(),
    commitment: '0', // placeholder — will be computed by the circuit
    totalShipCells: '6',
  };

  // First, compute the commitment hash to include as public input
  // We need to pre-compute it to pass as input
  const commitment = await computeBoardCommitment(input.board, input.salt);
  circuitInput.commitment = commitment;

  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    circuitInput,
    wasmPath,
    zkeyPath
  );

  return {
    proof,
    publicSignals,
    commitment,
  };
}

/**
 * Verify a board commitment proof client-side.
 */
export async function verifyBoardCommitmentProof(
  proof: snarkjs.Groth16Proof,
  publicSignals: string[]
): Promise<boolean> {
  const vkeyPath = `${ZK_BASE_PATH}/board_commitment_vkey.json`;
  const vkeyResponse = await fetch(vkeyPath);
  const vkey = await vkeyResponse.json();

  return snarkjs.groth16.verify(vkey, publicSignals, proof);
}

/**
 * Compute the Poseidon hash commitment for a board.
 * Uses the same algorithm as the circom circuit.
 */
async function computeBoardCommitment(board: number[], salt: bigint): Promise<string> {
  // Use snarkjs/ffjavascript to compute Poseidon
  // @ts-expect-error - circomlibjs types
  const { buildPoseidon } = await import('circomlibjs');
  const poseidon = await buildPoseidon();

  // Hash first 16 cells
  const hash1 = poseidon(board.slice(0, 16));

  // Hash remaining 9 cells + salt + hash1
  const inputs2 = [...board.slice(16, 25), salt, poseidon.F.toObject(hash1)];
  const hash2 = poseidon(inputs2);

  return poseidon.F.toObject(hash2).toString();
}

/**
 * Generate a random salt for board commitment.
 */
export function generateSalt(): bigint {
  const bytes = new Uint8Array(31); // 248 bits, fits in BN254 field
  crypto.getRandomValues(bytes);
  let salt = BigInt(0);
  for (const b of bytes) {
    salt = (salt << BigInt(8)) | BigInt(b);
  }
  return salt;
}
