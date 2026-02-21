// Stellar / Freighter wallet utilities
import { STELLAR_TESTNET } from '@moltiply/shared';

/**
 * Check if Freighter wallet extension is available.
 */
export function isFreighterAvailable(): boolean {
  return typeof window !== 'undefined' && !!(window as any).freighterApi;
}

/**
 * Connect to Freighter wallet and get the public key.
 */
export async function connectFreighter(): Promise<string> {
  if (!isFreighterAvailable()) {
    throw new Error('Freighter wallet extension not found. Please install it from https://freighter.app');
  }

  const freighterApi = (window as any).freighterApi;

  // Request access
  const accessResult = await freighterApi.requestAccess();
  if (accessResult.error) {
    throw new Error(`Freighter access denied: ${accessResult.error}`);
  }

  // Get address
  const addressResult = await freighterApi.getAddress();
  if (addressResult.error) {
    throw new Error(`Failed to get address: ${addressResult.error}`);
  }

  return addressResult.address;
}

/**
 * Get the currently connected Freighter address (if any).
 */
export async function getFreighterAddress(): Promise<string | null> {
  if (!isFreighterAvailable()) return null;

  try {
    const freighterApi = (window as any).freighterApi;
    const result = await freighterApi.getAddress();
    return result.error ? null : result.address;
  } catch {
    return null;
  }
}

/**
 * Get the Stellar testnet configuration.
 */
export function getStellarConfig() {
  return STELLAR_TESTNET;
}
