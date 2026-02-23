"use client";

import { create } from "zustand";
import type { GameState, Room, WagerPayout } from "@moltiply/shared";

interface GameStore {
  // Lobby state
  rooms: Room[];
  setRooms: (rooms: Room[]) => void;

  // Active game state
  currentRoom: Room | null;
  setCurrentRoom: (room: Room | null) => void;
  gameState: GameState | null;
  setGameState: (state: GameState | null) => void;

  // Wager state
  wagerAmount: number;
  setWagerAmount: (amount: number) => void;
  payouts: WagerPayout[];
  setPayouts: (payouts: WagerPayout[]) => void;
  potSize: number;
  setPotSize: (size: number) => void;

  // Player identity
  playerId: string | null;
  setPlayerId: (id: string | null) => void;
}

export const useGameStore = create<GameStore>((set) => ({
  rooms: [],
  setRooms: (rooms) => set({ rooms }),

  currentRoom: null,
  setCurrentRoom: (room) => set({ currentRoom: room }),
  gameState: null,
  setGameState: (state) => set({ gameState: state }),

  wagerAmount: 0,
  setWagerAmount: (amount) => set({ wagerAmount: amount }),
  payouts: [],
  setPayouts: (payouts) => set({ payouts }),
  potSize: 0,
  setPotSize: (size) => set({ potSize: size }),

  playerId: null,
  setPlayerId: (id) => set({ playerId: id }),
}));
