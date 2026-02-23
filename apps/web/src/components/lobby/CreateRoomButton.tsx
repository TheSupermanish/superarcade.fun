"use client";

import { useState, useEffect } from "react";
import { useSocket } from "@/lib/socket";
import { CLIENT_EVENTS, GAME_TYPES, WAGER_CONFIG, STROOPS_PER_XLM } from "@moltiply/shared";
import type { Room } from "@moltiply/shared";
import { useRouter } from "next/navigation";
import { usePlayerBalance } from "@/hooks/usePlayerBalance";
import { useStellarWallet } from "@/hooks/useStellarWallet";

const GAME_OPTIONS = [
  { value: GAME_TYPES.TIC_TAC_TOE, label: "Tic-Tac-Toe" },
  { value: GAME_TYPES.RPS, label: "ZK Rock-Paper-Scissors" },
  { value: GAME_TYPES.BATTLESHIP, label: "ZK Battleship" },
  { value: GAME_TYPES.POKER, label: "ZK Poker" },
] as const;

export function CreateRoomButton() {
  const socket = useSocket();
  const router = useRouter();
  const balance = usePlayerBalance((s) => s.balance);
  const { address, isGuest, allowance, approving, approveEscrow, refreshAllowance } = useStellarWallet();
  const [creating, setCreating] = useState(false);
  const [gameType, setGameType] = useState<string>(GAME_TYPES.BATTLESHIP);
  const [wagerAmount, setWagerAmount] = useState(0);

  // Refresh allowance when wallet connects
  useEffect(() => {
    if (address && !isGuest) {
      refreshAllowance();
    }
  }, [address, isGuest, refreshAllowance]);

  const needsApproval = wagerAmount > 0 && !isGuest && allowance < wagerAmount;

  const handleApprove = async () => {
    try {
      await approveEscrow(wagerAmount * STROOPS_PER_XLM);
    } catch {
      // error is set in the store
    }
  };

  const createRoom = () => {
    if (!socket || creating) return;
    setCreating(true);

    socket.emit(
      CLIENT_EVENTS.ROOM_CREATE,
      { gameType, wagerAmount: String(wagerAmount) },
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
      <select
        value={wagerAmount}
        onChange={(e) => setWagerAmount(Number(e.target.value))}
        className="px-3 py-3 bg-arena-surface border border-arena-border rounded-xl text-sm text-white/80 focus:outline-none focus:border-neon-green/50 appearance-none cursor-pointer"
      >
        {WAGER_CONFIG.PRESETS.map(preset => (
          <option
            key={preset}
            value={preset}
            disabled={balance !== null && balance < preset}
          >
            {preset === 0 ? "Free" : `${preset} XLM`}
          </option>
        ))}
      </select>
      {needsApproval ? (
        <button
          onClick={handleApprove}
          disabled={approving}
          className="px-6 py-3 bg-yellow-500 text-arena-bg font-bold rounded-xl hover:shadow-[0_0_30px_rgba(234,179,8,0.4)] transition-all disabled:opacity-50 text-sm tracking-wider"
        >
          {approving ? "APPROVING..." : "APPROVE XLM"}
        </button>
      ) : (
        <button
          onClick={createRoom}
          disabled={creating || (balance !== null && balance < wagerAmount)}
          className="px-6 py-3 bg-neon-green text-arena-bg font-bold rounded-xl hover:shadow-[0_0_30px_rgba(0,255,136,0.4)] transition-all disabled:opacity-50 text-sm tracking-wider"
        >
          {creating ? "CREATING..." : "+ NEW GAME"}
        </button>
      )}
    </div>
  );
}
