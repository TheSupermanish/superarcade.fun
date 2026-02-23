const STORAGE_KEY = "superarcade-dev-wallet-slot";

export interface DevWallet {
  slot: number;
  address: string;
}

const DEV_WALLETS: DevWallet[] = [
  { slot: 1, address: "GA5OGPAWDW3RZYGJ5SEDBFVGJU66VVHFGECWWAE7VU23WZNVPYSYVUWX" },
  { slot: 2, address: "GANPR5N6YWGL7ONJNGIABQSA54BKAZTPSCKWULN2QSVITC26XVBDHTWQ" },
  { slot: 3, address: "GBXSEEWRNHHPQOGE3OVYFQ3GIEK6H2MZ2JHSUB5VXQ5UIGVXHFI7CHLV" },
  { slot: 4, address: "GCEWBZFNNNF5ZEIZNKFQ47LYDRRVSHHDYB7STPLXWI4JQZC73DQ3WQJ3" },
  { slot: 5, address: "GBWABAURFYUDVMZAA7LQHTEANLXVYTFOFOJX2D4AHSLDWGF7SWWQLPML" },
];

export function getDevWallets(): DevWallet[] {
  return DEV_WALLETS;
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
