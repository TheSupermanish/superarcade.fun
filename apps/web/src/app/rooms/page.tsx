"use client";

import { useEffect, useState } from "react";
import { useSocket, useSocketConnected } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { CreateRoomButton } from "@/components/lobby/CreateRoomButton";
import { CLIENT_EVENTS, SERVER_EVENTS, GAME_TYPES, STROOPS_PER_XLM } from "@superarcade/shared";
import type { Room } from "@superarcade/shared";
import { useRouter } from "next/navigation";
import { useStellarWallet } from "@/hooks/useStellarWallet";

const GAME_LABELS: Record<string, string> = {
  [GAME_TYPES.RPS]: "ZK Rock-Paper-Scissors",
  [GAME_TYPES.BATTLESHIP]: "ZK Battleship",
  [GAME_TYPES.TIC_TAC_TOE]: "Tic-Tac-Toe",
  [GAME_TYPES.POKER]: "ZK Poker",
};

const GAME_COLORS: Record<string, string> = {
  [GAME_TYPES.RPS]: "neon-yellow",
  [GAME_TYPES.BATTLESHIP]: "neon-blue",
  [GAME_TYPES.TIC_TAC_TOE]: "neon-green",
  [GAME_TYPES.POKER]: "neon-pink",
};

export default function RoomsPage() {
  const socket = useSocket();
  const connected = useSocketConnected();
  const rooms = useGameStore((s) => s.rooms);
  const setRooms = useGameStore((s) => s.setRooms);
  const router = useRouter();
  const { address, isGuest, allowance, approving, approveEscrow, refreshAllowance, openModal } = useStellarWallet();

  // Refresh allowance when wallet connects
  useEffect(() => {
    if (address && !isGuest) {
      refreshAllowance();
    }
  }, [address, isGuest, refreshAllowance]);

  useEffect(() => {
    if (!socket) return;
    socket.emit(CLIENT_EVENTS.LOBBY_SUBSCRIBE);
    socket.on(SERVER_EVENTS.LOBBY_ROOMS, (data: Room[]) => setRooms(data));
    return () => {
      socket.emit(CLIENT_EVENTS.LOBBY_UNSUBSCRIBE);
      socket.off(SERVER_EVENTS.LOBBY_ROOMS);
    };
  }, [socket, setRooms]);

  const [joinRoomId, setJoinRoomId] = useState("");
  const [joinError, setJoinError] = useState("");

  const handleApprove = async (amountXlm: number) => {
    try {
      await approveEscrow(amountXlm * STROOPS_PER_XLM);
    } catch {
      // error is set in the store
    }
  };

  const joinByRoomId = () => {
    const id = joinRoomId.trim();
    if (!id || !socket) return;
    setJoinError("");
    socket.emit(
      CLIENT_EVENTS.ROOM_JOIN,
      { roomId: id },
      (res: { success: boolean; room?: Room; error?: string }) => {
        if (res.success) {
          router.push(`/arena/${id}`);
        } else {
          setJoinError(res.error || "Failed to join room");
        }
      }
    );
  };

  const waitingRooms = rooms.filter(
    (r) => r.status === "waiting" && r.players.length < r.maxPlayers
  );

  const joinRoom = (roomId: string) => {
    if (!socket) return;
    socket.emit(
      CLIENT_EVENTS.ROOM_JOIN,
      { roomId },
      (res: { success: boolean; room?: Room }) => {
        if (res.success) router.push(`/arena/${roomId}`);
      }
    );
  };

  const getRoomNeedsApproval = (room: Room) => {
    const wager = parseInt(room.wagerAmount, 10) || 0;
    return wager > 0 && !isGuest && address && allowance < wager;
  };

  const getRoomNeedsWallet = (room: Room) => {
    const wager = parseInt(room.wagerAmount, 10) || 0;
    return wager > 0 && !address;
  };

  return (
    <div className="container mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      {/* Header */}
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white">
            Open <span className="text-neon-green">Rooms</span>
          </h2>
          <p className="mt-2 text-sm text-white/40">
            Join a waiting room to start playing, or create your own.
          </p>
        </div>
        <CreateRoomButton />
      </div>

      {/* Join by Room ID */}
      <div className="mb-6 flex items-center gap-3">
        <input
          type="text"
          value={joinRoomId}
          onChange={(e) => {
            setJoinRoomId(e.target.value);
            setJoinError("");
          }}
          onKeyDown={(e) => e.key === "Enter" && joinByRoomId()}
          placeholder="Paste a Room ID..."
          className="h-10 flex-1 max-w-xs rounded-xl bg-arena-surface border border-arena-border px-4 text-sm text-white placeholder:text-white/20 focus:outline-none focus:border-neon-green/50"
        />
        <button
          onClick={joinByRoomId}
          disabled={!connected || !joinRoomId.trim()}
          className="h-10 px-5 rounded-xl bg-neon-green/10 text-neon-green border border-neon-green/30 text-sm font-bold hover:bg-neon-green hover:text-arena-bg transition-all disabled:opacity-30 disabled:cursor-not-allowed"
        >
          Join
        </button>
        {joinError && (
          <span className="text-xs text-red-400">{joinError}</span>
        )}
      </div>

      {/* Connection warning */}
      {!connected && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3">
          <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          <span className="text-xs text-red-400">Connecting to server...</span>
        </div>
      )}

      {/* Rooms list */}
      {waitingRooms.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-white/30">
          <div className="w-16 h-16 rounded-2xl bg-arena-surface border border-arena-border flex items-center justify-center mb-4">
            <span className="text-2xl text-white/10">R</span>
          </div>
          <p className="text-lg font-bold mb-1">No open rooms</p>
          <p className="text-xs text-white/20">Create a room and wait for someone to join</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {waitingRooms.map((room) => {
            const gameLabel = GAME_LABELS[room.gameType] ?? room.gameType;
            const color = GAME_COLORS[room.gameType] ?? "neon-green";

            return (
              <div
                key={room.id}
                className="group bg-arena-surface border border-arena-border rounded-2xl p-5 hover:border-neon-green/30 transition-all"
              >
                {/* Game type + status */}
                <div className="flex items-center justify-between mb-4">
                  <span className={`text-xs font-bold uppercase tracking-widest text-${color}/80`}>
                    {gameLabel}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded-full bg-neon-yellow/10 text-neon-yellow border border-neon-yellow/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-neon-yellow animate-pulse" />
                    WAITING
                  </span>
                </div>

                {/* Players */}
                <div className="flex items-center gap-3 mb-4">
                  {room.players.map((p) => (
                    <div key={p.id} className="flex items-center gap-2">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                          p.type === "agent"
                            ? "bg-neon-purple/20 text-neon-purple ring-1 ring-neon-purple/30"
                            : "bg-neon-blue/20 text-neon-blue ring-1 ring-neon-blue/30"
                        }`}
                      >
                        {p.type === "agent" ? "AI" : p.displayName.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm text-white/80">{p.displayName}</span>
                        <span className="text-[10px] text-white/20">
                          {p.type === "agent" ? "Agent" : "Human"}
                        </span>
                      </div>
                    </div>
                  ))}

                  {/* Empty slot */}
                  {room.players.length < room.maxPlayers && (
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full border-2 border-dashed border-white/10 flex items-center justify-center">
                        <span className="text-xs text-white/15">?</span>
                      </div>
                      <span className="text-xs text-white/20">Waiting...</span>
                    </div>
                  )}
                </div>

                {/* Meta */}
                <div className="flex items-center justify-between text-[10px] text-white/20 mb-4">
                  <span>
                    {room.players.length}/{room.maxPlayers} players
                  </span>
                  {parseInt(room.wagerAmount, 10) > 0 ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-neon-yellow/10 text-neon-yellow border border-neon-yellow/20 text-[10px] font-bold">
                      {room.wagerAmount} XLM
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-white/5 text-white/30 border border-white/10 text-[10px]">
                      Free
                    </span>
                  )}
                </div>

                {/* Join button */}
                {getRoomNeedsWallet(room) ? (
                  <button
                    onClick={openModal}
                    className="w-full py-2.5 rounded-xl bg-neon-purple/10 text-neon-purple border border-neon-purple/30 text-sm font-bold hover:bg-neon-purple/20 transition-all"
                  >
                    Connect Wallet
                  </button>
                ) : getRoomNeedsApproval(room) ? (
                  <button
                    onClick={() => handleApprove(parseInt(room.wagerAmount, 10) || 0)}
                    disabled={approving}
                    className="w-full py-2.5 rounded-xl bg-yellow-500/10 text-yellow-400 border border-yellow-500/30 text-sm font-bold hover:bg-yellow-500/20 transition-all disabled:opacity-50"
                  >
                    {approving ? "Approving..." : `Approve ${room.wagerAmount} XLM`}
                  </button>
                ) : (
                  <button
                    onClick={() => joinRoom(room.id)}
                    disabled={!connected}
                    className="w-full py-2.5 rounded-xl bg-neon-green/10 text-neon-green border border-neon-green/30 text-sm font-bold hover:bg-neon-green hover:text-arena-bg transition-all disabled:opacity-30"
                  >
                    Join Room
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
