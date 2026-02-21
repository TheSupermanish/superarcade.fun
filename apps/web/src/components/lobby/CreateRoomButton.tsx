"use client";

import { useState } from "react";
import { useSocket } from "@/lib/socket";
import { CLIENT_EVENTS, GAME_TYPES } from "@moltiply/shared";
import type { Room } from "@moltiply/shared";
import { useRouter } from "next/navigation";

const GAME_OPTIONS = [
  { value: GAME_TYPES.TIC_TAC_TOE, label: "Tic-Tac-Toe" },
  { value: GAME_TYPES.BATTLESHIP, label: "ZK Battleship" },
] as const;

export function CreateRoomButton() {
  const socket = useSocket();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [gameType, setGameType] = useState<string>(GAME_TYPES.BATTLESHIP);

  const createRoom = () => {
    if (!socket || creating) return;
    setCreating(true);

    socket.emit(
      CLIENT_EVENTS.ROOM_CREATE,
      { gameType, wagerAmount: "0" },
      (res: { success: boolean; room?: Room; error?: string }) => {
        setCreating(false);
        if (res.success && res.room) {
          router.push(`/arena/${res.room.id}`);
        }
      }
    );
  };

  return (
    <div className="flex items-center gap-3">
      <select
        value={gameType}
        onChange={(e) => setGameType(e.target.value)}
        className="px-3 py-3 bg-arena-surface border border-arena-border rounded-xl text-sm text-white/80 focus:outline-none focus:border-neon-green/50 appearance-none cursor-pointer"
      >
        {GAME_OPTIONS.map(opt => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <button
        onClick={createRoom}
        disabled={creating}
        className="px-6 py-3 bg-neon-green text-arena-bg font-bold rounded-xl hover:shadow-[0_0_30px_rgba(0,255,136,0.4)] transition-all disabled:opacity-50 text-sm tracking-wider"
      >
        {creating ? "CREATING..." : "+ NEW GAME"}
      </button>
    </div>
  );
}
