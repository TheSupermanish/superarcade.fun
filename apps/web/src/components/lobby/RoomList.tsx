"use client";

import { useEffect, useState } from "react";
import { useSocket } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { CLIENT_EVENTS, SERVER_EVENTS, STROOPS_PER_XLM } from "@superarcade/shared";
import type { Room } from "@superarcade/shared";
import { useRouter } from "next/navigation";
import { useStellarWallet } from "@/hooks/useStellarWallet";

export function RoomList() {
  const socket = useSocket();
  const rooms = useGameStore((s) => s.rooms);
  const setRooms = useGameStore((s) => s.setRooms);
  const playerId = useGameStore((s) => s.playerId);
  const router = useRouter();
  const { address, isGuest, allowance, approving, approveEscrow, openModal } = useStellarWallet();

  useEffect(() => {
    if (!socket) return;

    socket.emit(CLIENT_EVENTS.LOBBY_SUBSCRIBE);
    socket.on(SERVER_EVENTS.LOBBY_ROOMS, (data: Room[]) => {
      setRooms(data);
    });

    return () => {
      socket.emit(CLIENT_EVENTS.LOBBY_UNSUBSCRIBE);
      socket.off(SERVER_EVENTS.LOBBY_ROOMS);
    };
  }, [socket, setRooms]);

  const handleApprove = async (amountXlm: number) => {
    try {
      await approveEscrow(amountXlm * STROOPS_PER_XLM);
    } catch {
      // error is set in the store
    }
  };

  const [joiningRoomId, setJoiningRoomId] = useState<string | null>(null);

  const joinRoom = (roomId: string) => {
    if (!socket || joiningRoomId) return;
    setJoiningRoomId(roomId);
    socket.emit(CLIENT_EVENTS.ROOM_JOIN, { roomId }, (res: { success: boolean; room?: Room }) => {
      if (res.success) {
        router.push(`/arena/${roomId}`);
      } else {
        setJoiningRoomId(null);
      }
    });
  };

  const spectateRoom = (roomId: string) => {
    if (!socket) return;
    socket.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
    router.push(`/arena/${roomId}?spectate=true`);
  };

  const getRoomWager = (room: Room) => parseInt(room.wagerAmount, 10) || 0;
  const roomNeedsWallet = (room: Room) => getRoomWager(room) > 0 && !address;
  const roomNeedsApproval = (room: Room) => getRoomWager(room) > 0 && !isGuest && address && allowance < getRoomWager(room);

  if (rooms.length === 0) {
    return (
      <div className="text-center py-20 text-white/30">
        <p className="text-2xl mb-2">No active games</p>
        <p className="text-sm">Create a room to start playing</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {rooms.map((room) => (
        <div
          key={room.id}
          className="bg-arena-surface border border-arena-border rounded-xl p-5 hover:border-neon-green/30 transition-all"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase tracking-widest text-neon-green/80">
                {room.gameType}
              </span>
              {room.wagerAmount && room.wagerAmount !== "0" && (
                <span className="text-xs px-2 py-0.5 rounded bg-neon-yellow/10 text-neon-yellow border border-neon-yellow/20 font-bold">
                  {room.wagerAmount} XLM
                </span>
              )}
            </div>
            <span className={`text-xs px-2 py-0.5 rounded-full ${
              room.status === "waiting"
                ? "bg-neon-yellow/10 text-neon-yellow"
                : "bg-neon-green/10 text-neon-green"
            }`}>
              {room.status === "waiting" ? "WAITING" : "LIVE"}
            </span>
          </div>

          <div className="flex items-center gap-2 mb-3">
            {room.players.map((p) => (
              <div key={p.id} className="flex items-center gap-1.5">
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                  p.type === "agent"
                    ? "bg-neon-purple/20 text-neon-purple"
                    : "bg-neon-blue/20 text-neon-blue"
                }`}>
                  {p.type === "agent" ? "A" : "H"}
                </div>
                <span className="text-sm text-white/70">{p.displayName}</span>
              </div>
            ))}
            {room.players.length < room.maxPlayers && (
              <div className="w-6 h-6 rounded-full border border-dashed border-white/20 flex items-center justify-center text-xs text-white/20">
                ?
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-xs text-white/30 mb-4">
            <span>{room.players.length}/{room.maxPlayers} players</span>
            {room.spectators && <span>{room.spectators.length} watching</span>}
          </div>

          <div className="flex gap-2">
            {room.players.some(p => p.id === playerId) ? (
              <button
                onClick={() => router.push(`/arena/${room.id}`)}
                className="flex-1 py-2 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-lg text-sm font-bold hover:bg-neon-green/20 transition-colors"
              >
                Rejoin
              </button>
            ) : room.status === "waiting" && room.players.length < room.maxPlayers ? (
              roomNeedsWallet(room) ? (
                <button
                  onClick={openModal}
                  className="flex-1 py-2 bg-neon-purple/10 text-neon-purple border border-neon-purple/30 rounded-lg text-sm hover:bg-neon-purple/20 transition-colors"
                >
                  Connect Wallet
                </button>
              ) : roomNeedsApproval(room) ? (
                <button
                  onClick={() => handleApprove(getRoomWager(room))}
                  disabled={approving}
                  className="flex-1 py-2 bg-yellow-500/10 text-yellow-400 border border-yellow-500/30 rounded-lg text-sm hover:bg-yellow-500/20 transition-colors disabled:opacity-50"
                >
                  {approving ? "Approving..." : `Approve ${room.wagerAmount} XLM`}
                </button>
              ) : (
                <button
                  onClick={() => joinRoom(room.id)}
                  disabled={joiningRoomId === room.id}
                  className="flex-1 py-2 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-lg text-sm hover:bg-neon-green/20 transition-colors disabled:opacity-50"
                >
                  {joiningRoomId === room.id ? "Joining..." : "Join"}
                </button>
              )
            ) : room.status === "active" ? (
              <button
                onClick={() => spectateRoom(room.id)}
                className="flex-1 py-2 bg-neon-purple/10 text-neon-purple border border-neon-purple/30 rounded-lg text-sm hover:bg-neon-purple/20 transition-colors"
              >
                Watch
              </button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
