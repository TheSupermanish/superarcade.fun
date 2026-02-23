/**
 * Generate dev wallets for testing, fund via friendbot, and output secrets.
 * Run: npx tsx scripts/setup-dev-wallets.ts
 *
 * Outputs:
 * - Addresses for apps/web/src/lib/guestWallet.ts
 * - Secrets for apps/server/.env
 */

import { Keypair } from '@stellar/stellar-sdk';

const NUM_WALLETS = 5;

async function fundFromFriendbot(address: string): Promise<boolean> {
  try {
    const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`);
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  console.log('Generating dev wallets...\n');

  const wallets: { slot: number; address: string; secret: string }[] = [];

  for (let i = 1; i <= NUM_WALLETS; i++) {
    const keypair = Keypair.random();
    const address = keypair.publicKey();
    const secret = keypair.secret();

    process.stdout.write(`Wallet ${i}: ${address.slice(0, 8)}... `);
    const funded = await fundFromFriendbot(address);
    console.log(funded ? 'funded' : 'FUND FAILED');

    wallets.push({ slot: i, address, secret });
  }

  console.log('\n--- apps/server/.env (add these lines) ---\n');
  for (const w of wallets) {
    console.log(`DEV_WALLET_${w.slot}_SECRET=${w.secret}`);
  }

  console.log('\n--- apps/web/src/lib/guestWallet.ts (replace DEV_WALLETS) ---\n');
  console.log('const DEV_WALLETS: DevWallet[] = [');
  for (const w of wallets) {
    console.log(`  { slot: ${w.slot}, address: "${w.address}" },`);
  }
  console.log('];');

  console.log('\n--- apps/web/.env.local (replace addresses) ---\n');
  for (const w of wallets) {
    console.log(`NEXT_PUBLIC_DEV_WALLET_${w.slot}_ADDRESS=${w.address}`);
  }
}

main().catch(console.error);
