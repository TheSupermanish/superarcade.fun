"use client";

import { create } from "zustand";
import type { GameState, Room } from "@moltiply/shared";

interface GameStore {
  // Lobby state
  rooms: Room[];
  setRooms: (rooms: Room[]) => void;

  // Active game state
  currentRoom: Room | null;
  setCurrentRoom: (room: Room | null) => void;
  gameState: GameState | null;
  setGameState: (state: GameState | null) => void;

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

  playerId: null,
  setPlayerId: (id) => set({ playerId: id }),
}));
