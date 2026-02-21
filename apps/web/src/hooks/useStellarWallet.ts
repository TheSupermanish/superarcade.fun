"use client";

import { create } from "zustand";
import { connectFreighter, getFreighterAddress, isFreighterAvailable } from "@/lib/stellar";

interface StellarWalletStore {
  address: string | null;
  isConnecting: boolean;
  error: string | null;
  isFreighterInstalled: boolean;

  connect: () => Promise<void>;
  disconnect: () => void;
  checkConnection: () => Promise<void>;
}

export const useStellarWallet = create<StellarWalletStore>((set) => ({
  address: null,
  isConnecting: false,
  error: null,
  isFreighterInstalled: false,

  connect: async () => {
    set({ isConnecting: true, error: null });
    try {
      const address = await connectFreighter();
      set({ address, isConnecting: false, isFreighterInstalled: true });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to connect wallet",
        isConnecting: false,
      });
    }
  },

  disconnect: () => {
    set({ address: null, error: null });
  },

  checkConnection: async () => {
    const installed = isFreighterAvailable();
    set({ isFreighterInstalled: installed });
    if (installed) {
      const address = await getFreighterAddress();
      if (address) set({ address });
    }
  },
}));
