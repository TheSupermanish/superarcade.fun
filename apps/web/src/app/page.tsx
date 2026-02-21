"use client";

import { RoomList } from "@/components/lobby/RoomList";
import { CreateRoomButton } from "@/components/lobby/CreateRoomButton";
import { useSocketConnected } from "@/lib/socket";

export default function LobbyPage() {
  const connected = useSocketConnected();

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      {/* Hero */}
      <div className="relative mb-10 p-8 rounded-2xl bg-gradient-to-br from-arena-surface to-arena-bg border border-arena-border overflow-hidden">
        <div className="relative z-10">
          <h1 className="text-3xl font-bold mb-2">
            <span className="text-neon-green">MOLTIPLY</span> Gaming Arena
          </h1>
          <p className="text-white/50 text-sm mb-6 max-w-lg">
            ZK-powered gaming on Stellar. Play Battleship with zero-knowledge proofs
            and on-chain settlement via Soroban.
          </p>
          <div className="flex items-center gap-4">
            <CreateRoomButton />
            {!connected && (
              <span className="text-xs text-red-400 animate-pulse">
                Connecting to server...
              </span>
            )}
          </div>
        </div>
        {/* Decorative grid */}
        <div className="absolute inset-0 opacity-5"
          style={{
            backgroundImage: `linear-gradient(rgba(0,255,136,0.3) 1px, transparent 1px), linear-gradient(90deg, rgba(0,255,136,0.3) 1px, transparent 1px)`,
            backgroundSize: "40px 40px",
          }}
        />
      </div>

      {/* Active Games */}
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white/80">Active Games</h2>
        <span className="text-xs text-white/30 uppercase tracking-widest">Battleship &bull; Tic-Tac-Toe</span>
      </div>

      <RoomList />
    </div>
  );
}
