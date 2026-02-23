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
    if (!isGuest) {
      try {
        await disconnectWallet();
      } catch {
        // ignore
      }
    }
    set({ address: null, isGuest: false, devSlot: null, error: null });
  },

  checkConnection: async () => {
    // Auto-connect dev wallet immediately so UI never shows "no wallet"
    const devWallets = getDevWallets();
    const savedSlot = getSelectedSlot();
    const savedAddr = getDevWalletAddress();

    if (savedAddr && savedSlot !== null) {
      set({ address: savedAddr, isGuest: true, devSlot: savedSlot, devWallets });
    } else if (devWallets.length > 0) {
      const first = devWallets[0];
      selectDevSlot(first.slot);
      set({ address: first.address, isGuest: true, devSlot: first.slot, devWallets });
    }

    // Then check for external wallet (Freighter) with timeout
    try {
      const address = await Promise.race([
        getWalletAddress(),
        new Promise<null>((r) => setTimeout(() => r(null), 2000)),
      ]);
      if (address) {
        set({ address, isGuest: false, devSlot: null });
      }
    } catch {
      // Freighter not available — keep dev wallet
    }
  },

  initListener: () => {
    return onWalletStateChange((address) => {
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
