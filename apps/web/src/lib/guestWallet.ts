const STORAGE_KEY = "moltiply-dev-wallet-slot";
const WALLET_COUNT = 5;

export interface DevWallet {
  slot: number;
  address: string;
}

export function getDevWallets(): DevWallet[] {
  const wallets: DevWallet[] = [];
  for (let i = 1; i <= WALLET_COUNT; i++) {
    const address =
      process.env[`NEXT_PUBLIC_DEV_WALLET_${i}_ADDRESS`] ?? "";
    if (address) {
      wallets.push({ slot: i, address });
    }
  }
  return wallets;
}

export function isDevWalletAvailable(): boolean {
  return getDevWallets().length > 0;
}

export function getSelectedSlot(): number | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  const slot = parseInt(raw, 10);
  return isNaN(slot) ? null : slot;
}

export function selectWallet(slot: number): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, String(slot));
}

export function getDevWalletAddress(): string | null {
  const slot = getSelectedSlot();
  if (slot === null) return null;
  const wallets = getDevWallets();
  const found = wallets.find((w) => w.slot === slot);
  return found?.address ?? null;
}

export function clearDevWallet(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_KEY);
}
