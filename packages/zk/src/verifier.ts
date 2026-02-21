// ZK proof verification helpers
import * as snarkjs from 'snarkjs';

export interface VerificationResult {
  valid: boolean;
  commitment: string;
  totalShipCells: string;
}

/**
 * Verify a board commitment proof and extract public signals.
 */
export async function verifyAndExtract(
  proof: snarkjs.Groth16Proof,
  publicSignals: string[],
  vkey: object
): Promise<VerificationResult> {
  const valid = await snarkjs.groth16.verify(vkey, publicSignals, proof);

  return {
    valid,
    commitment: publicSignals[0],    // board hash commitment
    totalShipCells: publicSignals[1], // should be "6"
  };
}
