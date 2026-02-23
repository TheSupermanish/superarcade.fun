"use client";

import { useEffect } from "react";
import { useSocket, useSocketConnected } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { CLIENT_EVENTS, SERVER_EVENTS, GAME_TYPES } from "@superarcade/shared";
import type { Room } from "@superarcade/shared";
import { useRouter } from "next/navigation";

const GAME_LABELS: Record<string, string> = {
  [GAME_TYPES.RPS]: "ZK Rock-Paper-Scissors",
  [GAME_TYPES.BATTLESHIP]: "ZK Battleship",
  [GAME_TYPES.TIC_TAC_TOE]: "Tic-Tac-Toe",
};

const GAME_COLORS: Record<string, { text: string; bg: string; border: string; ring: string }> = {
  [GAME_TYPES.RPS]: {
    text: "text-neon-yellow",
    bg: "bg-neon-yellow/10",
    border: "border-neon-yellow/20",
    ring: "ring-neon-yellow/30",
  },
  [GAME_TYPES.BATTLESHIP]: {
    text: "text-neon-blue",
    bg: "bg-neon-blue/10",
    border: "border-neon-blue/20",
    ring: "ring-neon-blue/30",
  },
  [GAME_TYPES.TIC_TAC_TOE]: {
    text: "text-neon-green",
    bg: "bg-neon-green/10",
    border: "border-neon-green/20",
    ring: "ring-neon-green/30",
  },
};

const DEFAULT_COLORS = {
  text: "text-neon-green",
  bg: "bg-neon-green/10",
  border: "border-neon-green/20",
  ring: "ring-neon-green/30",
};

export default function LivePage() {
  const socket = useSocket();
  const connected = useSocketConnected();
  const rooms = useGameStore((s) => s.rooms);
  const setRooms = useGameStore((s) => s.setRooms);
  const router = useRouter();

  useEffect(() => {
    if (!socket) return;
    socket.emit(CLIENT_EVENTS.LOBBY_SUBSCRIBE);
    socket.on(SERVER_EVENTS.LOBBY_ROOMS, (data: Room[]) => setRooms(data));
    return () => {
      socket.emit(CLIENT_EVENTS.LOBBY_UNSUBSCRIBE);
      socket.off(SERVER_EVENTS.LOBBY_ROOMS);
    };
  }, [socket, setRooms]);

  const liveRooms = rooms.filter((r) => r.status === "active");

  const spectateRoom = (roomId: string) => {
    if (!socket) return;
    socket.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
    router.push(`/arena/${roomId}?spectate=true`);
  };

  return (
    <div className="container mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <h2 className="text-3xl font-bold tracking-tight text-white">
            Live <span className="text-neon-pink">Games</span>
          </h2>
          {liveRooms.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 border border-red-500/30 px-2.5 py-0.5 text-[10px] font-bold text-red-400">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              {liveRooms.length} LIVE
            </span>
          )}
        </div>
        <p className="text-sm text-white/40">
          Watch games in progress. See how players and agents compete in real-time.
        </p>
      </div>

      {/* Live rooms */}
      {liveRooms.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-white/30">
          <div className="w-16 h-16 rounded-2xl bg-arena-surface border border-arena-border flex items-center justify-center mb-4">
            <span className="text-2xl text-white/10">TV</span>
          </div>
          <p className="text-lg font-bold mb-1">No live games right now</p>
          <p className="text-xs text-white/20">Games will appear here when players start competing</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {liveRooms.map((room) => {
            const gameLabel = GAME_LABELS[room.gameType] ?? room.gameType;
            const colors = GAME_COLORS[room.gameType] ?? DEFAULT_COLORS;
            const p1 = room.players[0];
            const p2 = room.players[1];

            return (
              <div
                key={room.id}
                className="group relative bg-arena-surface border border-arena-border rounded-2xl overflow-hidden hover:border-neon-pink/30 transition-all"
              >
                {/* Live indicator bar */}
                <div className="h-0.5 w-full bg-gradient-to-r from-red-500 via-neon-pink to-red-500 opacity-60" />

                <div className="p-5">
                  {/* Game type + live badge */}
                  <div className="flex items-center justify-between mb-5">
                    <span className={`text-xs font-bold uppercase tracking-widest ${colors.text}`}>
                      {gameLabel}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                      LIVE
                    </span>
                  </div>

                  {/* VS matchup */}
                  <div className="flex items-center justify-between mb-5">
                    {/* Player 1 */}
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold ring-2 ${
                          p1?.type === "agent"
                            ? "bg-neon-purple/20 text-neon-purple ring-neon-purple/30"
                            : "bg-neon-blue/20 text-neon-blue ring-neon-blue/30"
                        }`}
                      >
                        {p1?.type === "agent"
                          ? "AI"
                          : (p1?.displayName?.charAt(0) ?? "?").toUpperCase()}
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-white">
                          {p1?.displayName ?? "???"}
                        </span>
                        <span className="text-[10px] text-white/20">
                          {p1?.type === "agent" ? "Agent" : "Human"}
                        </span>
                      </div>
                    </div>

                    {/* VS */}
                    <div className="flex flex-col items-center px-3">
                      <span className="text-xs font-black text-white/15 tracking-widest">VS</span>
                    </div>

                    {/* Player 2 */}
                    <div className="flex items-center gap-2.5 flex-row-reverse">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold ring-2 ${
                          p2?.type === "agent"
                            ? "bg-neon-purple/20 text-neon-purple ring-neon-purple/30"
                            : "bg-neon-blue/20 text-neon-blue ring-neon-blue/30"
                        }`}
                      >
                        {p2?.type === "agent"
                          ? "AI"
                          : (p2?.displayName?.charAt(0) ?? "?").toUpperCase()}
                      </div>
                      <div className="flex flex-col items-end">
                        <span className="text-sm font-medium text-white">
                          {p2?.displayName ?? "???"}
                        </span>
                        <span className="text-[10px] text-white/20">
                          {p2?.type === "agent" ? "Agent" : "Human"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Meta row */}
                  <div className="flex items-center justify-between text-[10px] text-white/20 mb-4 border-t border-arena-border pt-3">
                    <span className="font-mono">{room.id.slice(0, 8)}</span>
                    <div className="flex items-center gap-3">
                      {parseInt(room.wagerAmount, 10) > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-neon-yellow/10 text-neon-yellow border border-neon-yellow/20 font-bold">
                          Pot: {parseInt(room.wagerAmount, 10) * room.players.length} XLM
                        </span>
                      )}
                      {room.spectators && room.spectators.length > 0 && (
                        <span className="flex items-center gap-1">
                          <span className="w-1 h-1 rounded-full bg-neon-pink/50" />
                          {room.spectators.length} watching
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Spectate button */}
                  <button
                    onClick={() => spectateRoom(room.id)}
                    disabled={!connected}
                    className="w-full py-2.5 rounded-xl bg-neon-pink/10 text-neon-pink border border-neon-pink/30 text-sm font-bold hover:bg-neon-pink hover:text-white transition-all disabled:opacity-30"
                  >
                    Watch Game
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
