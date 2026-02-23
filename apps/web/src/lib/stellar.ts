// Stellar wallet connection — Freighter only
import { FreighterModule } from '@creit-tech/stellar-wallets-kit/modules/freighter';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { Server } from '@stellar/stellar-sdk/rpc';
import { STELLAR_TESTNET, STROOPS_PER_XLM } from '@superarcade/shared';

const freighter = new FreighterModule();

export interface SupportedWallet {
  id: string;
  name: string;
  icon: string;
  isAvailable: boolean;
  url: string;
}

/**
 * Get the list of supported wallets (Freighter only) with availability info.
 */
export async function getSupportedWallets(): Promise<SupportedWallet[]> {
  if (typeof window === 'undefined') return [];

  let isAvailable = false;
  try {
    isAvailable = await freighter.isAvailable();
  } catch {
    // not installed
  }

  return [
    {
      id: freighter.productId,
      name: freighter.productName,
      icon: freighter.productIcon,
      isAvailable,
      url: freighter.productUrl,
    },
  ];
}

/**
 * Connect with Freighter and get the address (triggers requestAccess popup).
 */
export async function connectWithWallet(_walletId: string): Promise<string> {
  if (typeof window === 'undefined') {
    throw new Error('Cannot connect wallet on server side');
  }

  const { address } = await freighter.getAddress({});
  return address;
}

/**
 * Get the currently connected address (if any), without triggering a popup.
 */
export async function getWalletAddress(): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  try {
    const isAvailable = await freighter.isAvailable();
    if (!isAvailable) return null;
    const { address } = await freighter.getAddress({ skipRequestAccess: true });
    return address || null;
  } catch {
    return null;
  }
}

/**
 * Disconnect the current wallet.
 */
export async function disconnectWallet(): Promise<void> {
  // Freighter doesn't have a programmatic disconnect
}

/**
 * Listen for wallet state changes.
 * Freighter doesn't emit events, so this is a no-op that returns a cleanup function.
 */
export function onWalletStateChange(_callback: (address: string | undefined) => void): () => void {
  return () => {};
}

/**
 * Get the Stellar testnet configuration.
 */
export function getStellarConfig() {
  return STELLAR_TESTNET;
}

/**
 * Approve XLM escrow — signs an unsigned approval XDR via Freighter, then submits.
 * Uses the Stellar SDK's Server.sendTransaction() for proper JSON-RPC format.
 * Returns the transaction hash on success.
 */
export async function approveEscrow(unsignedXdr: string): Promise<string> {
  if (typeof window === 'undefined') {
    throw new Error('Cannot approve escrow on server side');
  }

  const { signedTxXdr } = await freighter.signTransaction(unsignedXdr, {
    networkPassphrase: STELLAR_TESTNET.networkPassphrase,
    address: (await freighter.getAddress({})).address,
  });

  // Reconstruct Transaction from signed XDR and submit via SDK
  const signedTx = TransactionBuilder.fromXDR(
    signedTxXdr,
    STELLAR_TESTNET.networkPassphrase,
  );

  const server = new Server(STELLAR_TESTNET.rpcUrl);
  const response = await server.sendTransaction(signedTx);

  if (response.status === 'ERROR') {
    throw new Error('Transaction submission failed');
  }

  return response.hash;
}

/**
 * Check the current XLM allowance for a player address (in XLM, not stroops).
 */
export async function fetchAllowance(address: string): Promise<number> {
  const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:23337';
  const res = await fetch(`${serverUrl}/api/games/allowance/${address}`);
  const data = await res.json();
  return (data.allowance || 0) / STROOPS_PER_XLM;
}
