/**
 * Compute Poseidon commitment hashes for RPS moves.
 * Matches the server-side verification in RPSEngine.verifyReveal().
 */
import type { RPSChoice } from '@superarcade/shared';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let poseidonInstance: any = null;

async function getPoseidon() {
  if (!poseidonInstance) {
    // @ts-expect-error -- circomlibjs has no type declarations
    const { buildPoseidon } = await import('circomlibjs');
    poseidonInstance = await buildPoseidon();
  }
  return poseidonInstance;
}

export function randomSalt(): string {
  return String(Math.floor(Math.random() * 1e15));
}

export async function computeCommitment(choice: RPSChoice, salt: string): Promise<string> {
  const poseidon = await getPoseidon();
  const hash = poseidon([BigInt(choice), BigInt(salt)]);
  return poseidon.F.toObject(hash).toString();
}
