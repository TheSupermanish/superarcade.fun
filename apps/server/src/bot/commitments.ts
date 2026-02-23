/**
 * Poseidon commitment hashes for bot players (RPS + Poker).
 * Mirrors the agent's RPSCommitment.ts and PokerCommitment.ts.
 */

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

export async function computeRPSCommitment(choice: 0 | 1 | 2, salt: string): Promise<string> {
  const poseidon = await getPoseidon();
  const hash = poseidon([BigInt(choice), BigInt(salt)]);
  return poseidon.F.toObject(hash).toString();
}

export async function computeHandCommitment(card1: number, card2: number, salt: string): Promise<string> {
  const poseidon = await getPoseidon();
  const hash = poseidon([BigInt(card1), BigInt(card2), BigInt(salt)]);
  return poseidon.F.toObject(hash).toString();
}

export async function computeSeedCommitment(seed: string): Promise<string> {
  const poseidon = await getPoseidon();
  const hash = poseidon([BigInt(seed)]);
  return poseidon.F.toObject(hash).toString();
}
