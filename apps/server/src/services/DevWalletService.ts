import { Keypair } from '@stellar/stellar-sdk';
import { checkAllowance, approveDevWallet } from '../blockchain/stellar';
import { DEFAULT_APPROVAL_AMOUNT } from '@superarcade/shared';

// Maps public address → secret key for server-held dev wallets
const devWalletMap = new Map<string, string>();

/**
 * Load DEV_WALLET_1_SECRET..DEV_WALLET_5_SECRET from env.
 * Derives public addresses from secrets and stores the mapping.
 * Then kicks off background approval for any wallets that need it.
 */
export function initDevWallets(): void {
  for (let i = 1; i <= 5; i++) {
    const secret = process.env[`DEV_WALLET_${i}_SECRET`];
    if (!secret) continue;
    try {
      const keypair = Keypair.fromSecret(secret);
      devWalletMap.set(keypair.publicKey(), secret);
      console.log(`[DevWallet] Loaded dev wallet ${i}: ${keypair.publicKey().slice(0, 8)}...`);
    } catch {
      console.warn(`[DevWallet] Invalid DEV_WALLET_${i}_SECRET, skipping`);
    }
  }
  console.log(`[DevWallet] ${devWalletMap.size} dev wallets initialized`);

  // Pre-approve all dev wallets in background (fire-and-forget)
  if (devWalletMap.size > 0) {
    preApproveAllDevWallets().catch(err => {
      console.error('[DevWallet] Pre-approval error:', err);
    });
  }
}

/**
 * Check allowance for each dev wallet and approve if needed.
 * Runs in background at startup — no rush, just needs to finish before first game.
 */
async function preApproveAllDevWallets(): Promise<void> {
  const MIN_ALLOWANCE = 1_000_000; // 0.1 XLM in stroops — just check if any allowance exists

  for (const [address, secret] of devWalletMap) {
    try {
      const allowance = await checkAllowance(address);
      if (allowance >= MIN_ALLOWANCE) {
        console.log(`[DevWallet] ${address.slice(0, 8)}... already approved (allowance: ${allowance})`);
        continue;
      }

      console.log(`[DevWallet] Pre-approving ${address.slice(0, 8)}...`);
      const result = await approveDevWallet(secret, DEFAULT_APPROVAL_AMOUNT);
      if (result.success) {
        console.log(`[DevWallet] ${address.slice(0, 8)}... approved (tx: ${result.txHash})`);
      } else {
        console.warn(`[DevWallet] ${address.slice(0, 8)}... approval failed: ${result.error}`);
      }
    } catch (err) {
      console.warn(`[DevWallet] ${address.slice(0, 8)}... approval error:`, err);
    }
  }
  console.log('[DevWallet] Pre-approval complete');
}

export function isDevWallet(address: string): boolean {
  return devWalletMap.has(address);
}

export function getDevWalletSecret(address: string): string | null {
  return devWalletMap.get(address) ?? null;
}

/** Get all dev wallet addresses. */
export function getDevWalletAddresses(): string[] {
  return Array.from(devWalletMap.keys());
}

/**
 * Pick a dev wallet for a bot, excluding the given addresses.
 * Returns null if no wallet is available.
 */
export function pickBotWallet(excludeAddresses: string[]): string | null {
  for (const address of devWalletMap.keys()) {
    if (!excludeAddresses.includes(address)) return address;
  }
  return null;
}
