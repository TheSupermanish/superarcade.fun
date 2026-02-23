"use client";

import { useEffect, useState } from "react";
import { RoomList } from "@/components/lobby/RoomList";
import { useSocket } from "@/lib/socket";
import { useSocketConnected } from "@/lib/socket";
import { useRouter } from "next/navigation";
import { CLIENT_EVENTS, GAME_TYPES, WAGER_CONFIG, STROOPS_PER_XLM } from "@moltiply/shared";
import type { Room } from "@moltiply/shared";
import { useStellarWallet } from "@/hooks/useStellarWallet";

interface GameCardData {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  color: string;
  colorHex: string;
  badge: string | null;
  image: string;
  stats: { stakes: string };
  disabled?: boolean;
}

const GAME_CARDS: GameCardData[] = [
  {
    id: GAME_TYPES.RPS,
    title: "Rock Paper Scissors",
    subtitle: "ZK commit-reveal best of 3",
    icon: "RPS",
    color: "neon-yellow",
    colorHex: "#facc15",
    badge: "ZK",
    image: "linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)",
    stats: { stakes: "Best of 3" },
  },
  {
    id: GAME_TYPES.BATTLESHIP,
    title: "Naval Warfare",
    subtitle: "Grid-based tactical ZK combat",
    icon: "BTS",
    color: "neon-blue",
    colorHex: "#3b82f6",
    badge: "ZK",
    image: "linear-gradient(135deg, #0c1445 0%, #1a1c5e 50%, #0d2137 100%)",
    stats: { stakes: "Winner Takes All" },
  },
  {
    id: GAME_TYPES.TIC_TAC_TOE,
    title: "Tic-Tac-Toe",
    subtitle: "Classic 3x3 strategy",
    icon: "TTT",
    color: "neon-green",
    colorHex: "#00ff88",
    badge: null,
    image: "linear-gradient(135deg, #0a1a0a 0%, #0d2818 50%, #0a1a12 100%)",
    stats: { stakes: "Casual" },
  },
  {
    id: GAME_TYPES.POKER,
    title: "Cyber Poker",
    subtitle: "No-limit hold'em with AI agents",
    icon: "PKR",
    color: "neon-pink",
    colorHex: "#ec4899",
    badge: "ZK",
    image: "linear-gradient(135deg, #1a0a1a 0%, #2d1230 50%, #1a0d1a 100%)",
    stats: { stakes: "High Stakes" },
  },
  {
    id: "auction",
    title: "Vickrey Auction",
    subtitle: "Sealed-bid second-price auction",
    icon: "AUC",
    color: "neon-purple",
    colorHex: "#a855f7",
    badge: "Soon",
    image: "linear-gradient(135deg, #1a0d25 0%, #251540 50%, #1a0d25 100%)",
    stats: { stakes: "High Value" },
    disabled: true,
  },
];

export default function HomePage() {
  const socket = useSocket();
  const connected = useSocketConnected();
  const router = useRouter();
  const [creating, setCreating] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [wager, setWager] = useState("10");
  const { address, isGuest, allowance, approving, approveEscrow, refreshAllowance, openModal } = useStellarWallet();

  // Refresh allowance when wallet connects
  useEffect(() => {
    if (address && !isGuest) {
      refreshAllowance();
    }
  }, [address, isGuest, refreshAllowance]);

  const wagerNum = parseInt(wager, 10) || 0;
  const needsApproval = wagerNum > 0 && !isGuest && address && allowance < wagerNum;
  const needsWallet = wagerNum > 0 && !address;

  const handleApprove = async () => {
    try {
      await approveEscrow(wagerNum * STROOPS_PER_XLM);
    } catch {
      // error is set in the store
    }
  };

  const createAndJoin = (gameType: string) => {
    if (!socket || creating) return;
    // Need wallet for wagered games
    if (needsWallet) {
      openModal();
      return;
    }
    // Need approval for wagered games with external wallet
    if (needsApproval) return;

    setCreating(gameType);

    socket.emit(
      CLIENT_EVENTS.ROOM_CREATE,
      { gameType, wagerAmount: wager },
      (res: { success: boolean; room?: Room; error?: string }) => {
        setCreating(null);
        if (res.success && res.room) {
          router.push(`/arena/${res.room.id}`);
        }
      }
    );
  };

  const filters = [
    { id: "all", label: "All Games" },
    { id: "zk", label: "ZK Games" },
    { id: "strategy", label: "Strategy" },
    { id: "coming", label: "Coming Soon" },
  ];

  const filteredCards = GAME_CARDS.filter((card) => {
    if (filter === "all") return true;
    if (filter === "zk") return card.badge === "ZK";
    if (filter === "strategy") return !card.disabled;
    if (filter === "coming") return card.disabled;
    return true;
  });

  return (
    <div className="container mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      {/* Page Header & Stats */}
      <div className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white md:text-4xl">
            Games <span className="text-neon-green">Marketplace</span>
          </h2>
          <p className="mt-2 text-sm text-white/40">
            Discover arenas, deploy agents, and compete with zero-knowledge proofs.
          </p>
        </div>

        {/* Stats */}
        <div className="flex flex-wrap gap-3">
          <div className="flex min-w-[130px] flex-col rounded-xl bg-arena-surface border border-arena-border p-3.5">
            <span className="text-[10px] font-medium text-white/30 uppercase tracking-wider">Status</span>
            <div className="mt-1 flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${connected ? "bg-neon-green animate-pulse" : "bg-red-500"}`} />
              <span className="text-sm font-bold text-white">{connected ? "Online" : "Offline"}</span>
            </div>
          </div>
          <div className="flex min-w-[130px] flex-col rounded-xl bg-arena-surface border border-arena-border p-3.5">
            <span className="text-[10px] font-medium text-white/30 uppercase tracking-wider">Games</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-sm font-bold text-white">4 Live</span>
              <span className="text-[10px] font-bold text-neon-green">+1 Soon</span>
            </div>
          </div>
        </div>
      </div>

      {/* Featured Hero */}
      <section className="relative mb-10 overflow-hidden rounded-2xl bg-arena-surface border border-arena-border group">
        <div
          className="absolute inset-0 transition-transform duration-700 group-hover:scale-105 opacity-30"
          style={{
            backgroundImage: `linear-gradient(rgba(0,255,136,0.15) 1px, transparent 1px), linear-gradient(90deg, rgba(0,255,136,0.15) 1px, transparent 1px)`,
            backgroundSize: "40px 40px",
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-arena-bg via-arena-bg/80 to-transparent" />
        <div className="relative z-10 flex flex-col items-start justify-center px-6 py-10 md:min-h-[320px] md:px-12 md:py-14">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-neon-green/30 bg-neon-green/10 px-3 py-1">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-neon-green opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-neon-green" />
            </span>
            <span className="text-[10px] font-bold uppercase tracking-widest text-neon-green">New: ZK Rock-Paper-Scissors</span>
          </div>

          <h1 className="max-w-2xl text-3xl font-black uppercase leading-none tracking-tight text-white md:text-5xl">
            ZK-Powered <br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-neon-green to-neon-blue">
              Gaming Arena
            </span>
          </h1>

          <p className="mt-5 max-w-lg text-sm text-white/50 leading-relaxed">
            Commit your moves with Poseidon hashes. Prove validity with Groth16.
            No one can cheat, no one can see your strategy. Pure cryptographic competition.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            {needsWallet ? (
              <button
                onClick={openModal}
                className="flex items-center gap-2 rounded-xl bg-neon-purple px-7 py-3.5 text-sm font-bold text-white shadow-[0_0_20px_rgba(168,85,247,0.3)] transition-all hover:shadow-[0_0_30px_rgba(168,85,247,0.5)] hover:-translate-y-0.5"
              >
                CONNECT WALLET TO PLAY
              </button>
            ) : needsApproval ? (
              <button
                onClick={handleApprove}
                disabled={approving}
                className="flex items-center gap-2 rounded-xl bg-yellow-500 px-7 py-3.5 text-sm font-bold text-arena-bg shadow-[0_0_20px_rgba(234,179,8,0.3)] transition-all hover:shadow-[0_0_30px_rgba(234,179,8,0.5)] hover:-translate-y-0.5 disabled:opacity-50"
              >
                {approving ? "APPROVING..." : `APPROVE XLM TO PLAY`}
              </button>
            ) : (
              <button
                onClick={() => createAndJoin(GAME_TYPES.RPS)}
                disabled={!connected || creating === GAME_TYPES.RPS}
                className="flex items-center gap-2 rounded-xl bg-neon-green px-7 py-3.5 text-sm font-bold text-arena-bg shadow-[0_0_20px_rgba(0,255,136,0.3)] transition-all hover:shadow-[0_0_30px_rgba(0,255,136,0.5)] hover:-translate-y-0.5 disabled:opacity-50 disabled:hover:translate-y-0"
              >
                {creating === GAME_TYPES.RPS ? "CREATING..." : wager !== "0" ? `PLAY ZK RPS · ${wager} XLM` : "PLAY ZK RPS"}
              </button>
            )}
            <div className="flex flex-col px-4 border-l border-white/10">
              <span className="text-[10px] uppercase text-white/30 tracking-wider">Proof System</span>
              <span className="text-sm font-bold text-white">Groth16 + Poseidon</span>
            </div>
          </div>
        </div>
      </section>

      {/* Filters */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 overflow-x-auto pb-2 sm:pb-0">
          {filters.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                filter === f.id
                  ? "bg-white text-arena-bg"
                  : "border border-arena-border bg-transparent text-white/40 hover:bg-white/5 hover:text-white"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Wager Selector */}
      <div className="mb-6 flex items-center gap-3">
        <span className="text-[10px] font-medium text-white/30 uppercase tracking-wider">Wager</span>
        <div className="flex items-center gap-1.5">
          {WAGER_CONFIG.PRESETS.map((amount) => (
            <button
              key={amount}
              onClick={() => setWager(String(amount))}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                wager === String(amount)
                  ? "bg-neon-green text-arena-bg shadow-[0_0_12px_rgba(0,255,136,0.3)]"
                  : "border border-arena-border bg-transparent text-white/40 hover:bg-white/5 hover:text-white"
              }`}
            >
              {amount === 0 ? "Free" : `${amount} XLM`}
            </button>
          ))}
        </div>
      </div>

      {/* Approval Banner */}
      {needsApproval && (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-yellow-500/30 bg-yellow-500/5 px-4 py-3">
          <div className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
          <span className="text-xs text-yellow-400 flex-1">
            You need to approve XLM spending before playing wagered games.
          </span>
          <button
            onClick={handleApprove}
            disabled={approving}
            className="px-4 py-1.5 rounded-lg bg-yellow-500 text-arena-bg text-xs font-bold hover:shadow-[0_0_15px_rgba(234,179,8,0.4)] transition-all disabled:opacity-50"
          >
            {approving ? "APPROVING..." : "APPROVE XLM"}
          </button>
        </div>
      )}

      {/* Game Cards Grid */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filteredCards.map((card) => (
          <GameCard
            key={card.id}
            card={card}
            creating={creating === card.id}
            wager={wager}
            onPlay={() => createAndJoin(card.id)}
            disabled={!!card.disabled || !connected}
            needsApproval={!!needsApproval}
            needsWallet={!!needsWallet}
            approving={approving}
            onApprove={handleApprove}
            onConnectWallet={openModal}
          />
        ))}
      </div>

      {/* Active Rooms */}
      <div className="mt-14">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Active Rooms</h2>
          <span className="text-[10px] text-white/20 uppercase tracking-widest">
            RPS &bull; Battleship &bull; Tic-Tac-Toe &bull; Poker
          </span>
        </div>
        <RoomList />
      </div>

      {/* Footer */}
      <div className="mt-16 border-t border-arena-border pt-8 flex flex-col md:flex-row justify-between items-center text-white/20 text-xs">
        <p>Moltiply.fun &mdash; ZK Gaming on Stellar</p>
        <div className="flex gap-6 mt-4 md:mt-0">
          <a className="hover:text-white transition-colors" href="/agent">API Docs</a>
          <a className="hover:text-white transition-colors" href="/leaderboard">Leaderboard</a>
        </div>
      </div>
    </div>
  );
}

function GameCard({
  card,
  creating,
  wager,
  onPlay,
  disabled,
  needsApproval,
  needsWallet,
  approving,
  onApprove,
  onConnectWallet,
}: {
  card: GameCardData;
  creating: boolean;
  wager: string;
  onPlay: () => void;
  disabled: boolean;
  needsApproval: boolean;
  needsWallet: boolean;
  approving: boolean;
  onApprove: () => void;
  onConnectWallet: () => void;
}) {
  const isComingSoon = !!card.disabled;
  const isWagered = wager !== "0";

  return (
    <div
      className={`group relative flex flex-col overflow-hidden rounded-2xl bg-arena-surface border transition-all ${
        isComingSoon
          ? "border-arena-border opacity-60 hover:opacity-80"
          : `border-arena-border hover:border-${card.color}/40 hover:shadow-[0_0_20px_${card.colorHex}15] hover:-translate-y-1`
      }`}
      style={
        !isComingSoon
          ? { ["--hover-border" as string]: `${card.colorHex}66` }
          : undefined
      }
    >
      {/* Image area */}
      <div className="relative h-40 w-full overflow-hidden">
        {card.badge && (
          <div className={`absolute top-3 left-3 z-10 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide backdrop-blur-md ${
            card.badge === "ZK"
              ? "bg-neon-green/20 text-neon-green border border-neon-green/30"
              : "bg-white/10 text-white/60 border border-white/10"
          }`}>
            {card.badge}
          </div>
        )}
        <div
          className="h-full w-full transition-transform duration-500 group-hover:scale-110 flex items-center justify-center"
          style={{ background: card.image as string }}
        >
          <span className={`text-5xl font-black tracking-tighter ${
            isComingSoon ? "text-white/10" : `text-${card.color}/20`
          }`} style={{ color: isComingSoon ? undefined : `${card.colorHex}33` }}>
            {card.icon}
          </span>
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-arena-surface to-transparent" />
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col p-4">
        <div className="mb-3">
          <h3
            className={`text-base font-bold text-white transition-colors ${
              !isComingSoon ? "group-hover:text-neon-green" : ""
            }`}
            style={!isComingSoon ? { ["--gc" as string]: card.colorHex } : undefined}
          >
            {card.title}
          </h3>
          <p className="text-[11px] text-white/30 mt-0.5">{card.subtitle}</p>
        </div>

        <div className="mt-auto flex flex-col gap-3">
          <div className="flex items-center justify-between border-t border-arena-border pt-3">
            <div className="flex flex-col">
              <span className="text-[9px] text-white/20 uppercase tracking-wider">Mode</span>
              <span className="text-xs font-bold text-white">{card.stats.stakes}</span>
            </div>
          </div>

          {isComingSoon ? (
            <button
              disabled
              className="mt-1 w-full cursor-not-allowed rounded-lg border border-arena-border bg-transparent py-2 text-xs font-medium text-white/30"
            >
              Coming Soon
            </button>
          ) : isWagered && needsWallet ? (
            <button
              onClick={onConnectWallet}
              className="mt-1 w-full rounded-lg bg-neon-purple/20 py-2 text-xs font-bold text-neon-purple transition-all hover:bg-neon-purple/30 border border-neon-purple/30"
            >
              Connect Wallet
            </button>
          ) : isWagered && needsApproval ? (
            <button
              onClick={onApprove}
              disabled={approving}
              className="mt-1 w-full rounded-lg bg-yellow-500/20 py-2 text-xs font-bold text-yellow-400 transition-all hover:bg-yellow-500/30 border border-yellow-500/30 disabled:opacity-50"
            >
              {approving ? "Approving..." : `Approve XLM`}
            </button>
          ) : (
            <button
              onClick={onPlay}
              disabled={disabled || creating}
              className="mt-1 w-full rounded-lg bg-white/5 py-2 text-xs font-bold text-white transition-all hover:bg-neon-green hover:text-arena-bg disabled:opacity-40 disabled:hover:bg-white/5 disabled:hover:text-white"
            >
              {creating ? "Creating..." : isWagered ? `Play ${wager} XLM` : "New Game"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
