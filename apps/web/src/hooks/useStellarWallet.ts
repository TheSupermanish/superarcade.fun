"use client";

import { create } from "zustand";
import {
  connectWithWallet,
  disconnectWallet,
  getWalletAddress,
  getSupportedWallets,
  onWalletStateChange,
  approveEscrow as approveEscrowLib,
  fetchAllowance,
} from "@/lib/stellar";
import {
  getDevWallets,
  getDevWalletAddress,
  getSelectedSlot,
  selectWallet as selectDevSlot,
  clearDevWallet,
  type DevWallet,
} from "@/lib/guestWallet";

export interface WalletOption {
  id: string;
  name: string;
  icon: string;
  isAvailable: boolean;
  url: string;
}

interface StellarWalletStore {
  address: string | null;
  isConnecting: boolean;
  isGuest: boolean;
  devSlot: number | null;
  devWallets: DevWallet[];
  error: string | null;
  modalOpen: boolean;
  wallets: WalletOption[];
  allowance: number;
  approving: boolean;
  _initialized: boolean;

  openModal: () => Promise<void>;
  closeModal: () => void;
  selectWallet: (walletId: string) => Promise<void>;
  connectDevWallet: (slot: number) => void;
  switchDevWallet: (slot: number) => void;
  disconnect: () => Promise<void>;
  checkConnection: () => Promise<void>;
  initListener: () => () => void;
  approveEscrow: (amount: number) => Promise<string>;
  refreshAllowance: () => Promise<void>;
}

export const useStellarWallet = create<StellarWalletStore>((set, get) => ({
  address: null,
  isConnecting: false,
  isGuest: false,
  devSlot: null,
  devWallets: [],
  error: null,
  modalOpen: false,
  wallets: [],
  allowance: 0,
  approving: false,
  _initialized: false,

  openModal: async () => {
    const devWallets = getDevWallets();
    set({ modalOpen: true, error: null, devWallets });
    try {
      const supported = await getSupportedWallets();
      set({
        wallets: supported.map((w) => ({
          id: w.id,
          name: w.name,
          icon: w.icon,
          isAvailable: w.isAvailable,
          url: w.url,
        })),
      });
    } catch {
      // wallets list failed, show empty
    }
  },

  closeModal: () => {
    set({ modalOpen: false, error: null });
  },

  selectWallet: async (walletId: string) => {
    set({ isConnecting: true, error: null });
    try {
      const address = await connectWithWallet(walletId);
      set({ address, isGuest: false, devSlot: null, isConnecting: false, modalOpen: false });
    } catch (err: any) {
      const message =
        err?.message || (err instanceof Error ? err.message : "Connection failed");
      set({ error: message, isConnecting: false });
    }
  },

  connectDevWallet: (slot: number) => {
    const wallets = getDevWallets();
    const wallet = wallets.find((w) => w.slot === slot);
    if (!wallet) return;
    selectDevSlot(slot);
    set({
      address: wallet.address,
      isGuest: true,
      devSlot: slot,
      modalOpen: false,
      error: null,
    });
  },

  switchDevWallet: (slot: number) => {
    const wallets = getDevWallets();
    const wallet = wallets.find((w) => w.slot === slot);
    if (!wallet) return;
    selectDevSlot(slot);
    set({ address: wallet.address, devSlot: slot });
  },

  disconnect: async () => {
    const { isGuest } = get();
    if (isGuest) {
      clearDevWallet();
    } else {
      try {
        await disconnectWallet();
      } catch {
        // ignore
      }
    }
    set({ address: null, isGuest: false, devSlot: null, error: null });
  },

  checkConnection: async () => {
    // Only run once on app initialization to prevent wallet address oscillation
    // when components mount/unmount (e.g., Sidebar→Navbar layout switches).
    if (get()._initialized) return;

    const devWallets = getDevWallets();

    // 1. Set dev wallet IMMEDIATELY (sync localStorage read) and mark _initialized
    //    in one atomic set(). SocketProvider waits for _initialized before creating
    //    the socket, so this ensures the FIRST socket uses the correct identity.
    const savedSlot = getSelectedSlot();
    const savedAddr = getDevWalletAddress();
    if (savedAddr && savedSlot !== null) {
      set({ address: savedAddr, isGuest: true, devSlot: savedSlot, devWallets, _initialized: true });
    } else {
      set({ devWallets, _initialized: true });
    }

    // 2. Then check Freighter (async, up to 2s) — upgrades to real wallet if available.
    //    This may cause one socket reconnection, but only on initial page load.
    try {
      const address = await Promise.race([
        getWalletAddress(),
        new Promise<null>((r) => setTimeout(() => r(null), 2000)),
      ]);
      if (address) {
        set({ address, isGuest: false, devSlot: null });
      }
    } catch {
      // Freighter not available — keep dev wallet (already set above)
    }
  },

  initListener: () => {
    return onWalletStateChange((address) => {
      // Don't let Freighter state-change events override an explicitly-selected dev wallet.
      // Users switch away from dev wallets via the wallet modal, not via Freighter events.
      if (get().isGuest) return;
      set({ address: address || null });
    });
  },

  approveEscrow: async (amount: number) => {
    const { address, isGuest } = get();
    if (!address || isGuest) throw new Error("No wallet connected");

    set({ approving: true, error: null });
    try {
      const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";
      const res = await fetch(`${serverUrl}/api/games/approve-escrow`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ walletAddress: address, amount }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);

      const txHash = await approveEscrowLib(data.xdr);
      // Optimistic update: assume approval succeeded (amount is in stroops)
      const approvedXlm = amount / 10_000_000;
      set({ approving: false, allowance: approvedXlm });
      // Also refresh from chain after tx confirms (~8s) to get exact value
      setTimeout(() => get().refreshAllowance(), 8000);
      return txHash;
    } catch (err: any) {
      set({ approving: false, error: err?.message || "Approval failed" });
      throw err;
    }
  },

  refreshAllowance: async () => {
    const { address } = get();
    if (!address) return;
    try {
      const allowance = await fetchAllowance(address);
      set({ allowance });
    } catch {
      // ignore
    }
  },
}));
