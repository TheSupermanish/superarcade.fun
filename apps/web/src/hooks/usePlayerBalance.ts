"use client";

import { create } from "zustand";

interface PlayerBalanceStore {
  balance: number | null;
  setBalance: (balance: number) => void;
  fetchBalance: (playerId: string) => Promise<void>;
}

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";

export const usePlayerBalance = create<PlayerBalanceStore>((set) => ({
  balance: null,
  setBalance: (balance) => set({ balance }),
  fetchBalance: async (playerId: string) => {
    try {
      const res = await fetch(`${SERVER_URL}/api/player/${encodeURIComponent(playerId)}/balance`);
      const data = await res.json();
      if (typeof data.balance === "number") {
        set({ balance: data.balance });
      }
    } catch {
      // Ignore fetch errors
    }
  },
}));
