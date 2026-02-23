"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSocket, useSocketConnected } from "@/lib/socket";
import { useStellarWallet } from "@/hooks/useStellarWallet";
import { usePlayerBalance } from "@/hooks/usePlayerBalance";
import { useGameStore } from "@/hooks/useGameStore";
import { CLIENT_EVENTS, SERVER_EVENTS, STROOPS_PER_XLM } from "@superarcade/shared";
import type { Room } from "@superarcade/shared";

import type { ReactNode } from "react";

const NAV_ITEMS: { href: string; label: string; icon: ReactNode }[] = [
  {
    href: "/",
    label: "Games",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="6" y1="11" x2="10" y2="11" /><line x1="8" y1="9" x2="8" y2="13" />
        <line x1="15" y1="12" x2="15.01" y2="12" /><line x1="18" y1="10" x2="18.01" y2="10" />
        <path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z" />
      </svg>
    ),
  },
  {
    href: "/rooms",
    label: "Rooms",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
        <polyline points="10 17 15 12 10 7" />
        <line x1="15" y1="12" x2="3" y2="12" />
      </svg>
    ),
  },
  {
    href: "/live",
    label: "Live",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
      </svg>
    ),
  },
  {
    href: "/agent",
    label: "Agents",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="11" width="18" height="10" rx="2" />
        <circle cx="12" cy="5" r="2" />
        <path d="M12 7v4" />
        <line x1="8" y1="16" x2="8" y2="16" />
        <line x1="16" y1="16" x2="16" y2="16" />
      </svg>
    ),
  },
  {
    href: "/leaderboard",
    label: "Leaderboard",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    ),
  },
  {
    href: "/verify",
    label: "Verify",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    ),
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const socket = useSocket();
  const connected = useSocketConnected();
  const [joinId, setJoinId] = useState("");
  const {
    address,
    isConnecting,
    isGuest,
    devSlot,
    devWallets,
    allowance,
    approving,
    disconnect,
    switchDevWallet,
    openModal,
    approveEscrow,
    refreshAllowance,
  } = useStellarWallet();
  const balance = usePlayerBalance((s) => s.balance);
  const rooms = useGameStore((s) => s.rooms);
  const setRooms = useGameStore((s) => s.setRooms);

  // Subscribe to lobby rooms for quick join
  useEffect(() => {
    if (!socket) return;
    socket.emit(CLIENT_EVENTS.LOBBY_SUBSCRIBE);
    socket.on(SERVER_EVENTS.LOBBY_ROOMS, (data: Room[]) => setRooms(data));
    return () => {
      socket.emit(CLIENT_EVENTS.LOBBY_UNSUBSCRIBE);
      socket.off(SERVER_EVENTS.LOBBY_ROOMS);
    };
  }, [socket, setRooms]);

  // Refresh allowance when wallet connects
  useEffect(() => {
    if (address && !isGuest) {
      refreshAllowance();
    }
  }, [address, isGuest, refreshAllowance]);

  const waitingRooms = rooms.filter(
    (r) => r.status === "waiting" && r.players.length < r.maxPlayers
  ).slice(0, 3); // Show max 3 in sidebar

  const handleApprove = async (amountXlm: number) => {
    try {
      await approveEscrow(amountXlm * STROOPS_PER_XLM);
    } catch {
      // error set in store
    }
  };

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

  const shortAddress = address
    ? `${address.slice(0, 4)}...${address.slice(-4)}`
    : null;

  // Hide sidebar on arena pages
  const isArena = pathname.startsWith("/arena");
  if (isArena) return null;

  return (
    <aside className="hidden w-64 flex-col border-r border-arena-border bg-arena-bg md:flex shrink-0 z-20">
      <div className="flex h-full flex-col justify-between p-4">
        <div className="flex flex-col gap-6">
          {/* Brand */}
          <Link href="/" className="flex items-center gap-3 px-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-neon-green/30 to-neon-green/10 text-neon-green glow-green">
              <span className="text-xl font-black">S</span>
            </div>
            <div className="flex flex-col">
              <h1 className="text-lg font-bold leading-none tracking-tight text-white">SuperArcade</h1>
              <span className="text-[10px] font-medium text-neon-green/60 uppercase tracking-widest">ZK Gaming</span>
            </div>
          </Link>

          {/* Navigation */}
          <nav className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-all ${
                    isActive
                      ? "bg-neon-green/10 text-white border border-neon-green/20 shadow-[0_0_10px_rgba(0,255,136,0.08)]"
                      : "text-white/40 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                    isActive ? "bg-neon-green/20 text-neon-green" : "bg-arena-surface text-white/30"
                  }`}>
                    {item.icon}
                  </span>
                  <span className="text-sm font-medium">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Join by Room ID */}
          <div>
            <p className="text-[10px] uppercase tracking-widest text-white/20 px-2 mb-2">
              Join Game
            </p>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={joinId}
                onChange={(e) => setJoinId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && joinId.trim()) {
                    router.push(`/arena/${joinId.trim()}`);
                    setJoinId("");
                  }
                }}
                placeholder="Room ID"
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-arena-surface border border-arena-border text-xs text-white placeholder:text-white/20 focus:outline-none focus:border-neon-green/40"
              />
              <button
                onClick={() => {
                  if (joinId.trim()) {
                    router.push(`/arena/${joinId.trim()}`);
                    setJoinId("");
                  }
                }}
                disabled={!joinId.trim()}
                className="shrink-0 px-3 py-2 rounded-lg bg-neon-green/10 text-neon-green border border-neon-green/20 text-[10px] font-bold hover:bg-neon-green/20 transition-all disabled:opacity-30"
              >
                Join
              </button>
            </div>
          </div>

          {/* Quick Join */}
          {waitingRooms.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-white/20 px-2 mb-2">
                Quick Join
              </p>
              <div className="flex flex-col gap-1.5">
                {waitingRooms.map((room) => {
                  const wager = parseInt(room.wagerAmount, 10) || 0;
                  const needsWallet = wager > 0 && !address;
                  const needsApproval = wager > 0 && !isGuest && address && allowance < wager;

                  return (
                    <div
                      key={room.id}
                      className="flex items-center gap-2 rounded-xl bg-arena-surface border border-arena-border p-2.5 hover:border-neon-green/20 transition-all"
                    >
                      <div className="flex flex-col flex-1 min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-white/40 truncate">
                          {room.gameType.replace(/-/g, " ")}
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] text-white/20">
                            {room.players.length}/{room.maxPlayers}
                          </span>
                          {wager > 0 && (
                            <span className="text-[10px] font-bold text-neon-yellow">
                              {wager} XLM
                            </span>
                          )}
                        </div>
                      </div>
                      {needsWallet ? (
                        <button
                          onClick={openModal}
                          className="shrink-0 px-2 py-1 rounded-lg bg-neon-purple/10 text-neon-purple border border-neon-purple/20 text-[10px] font-bold hover:bg-neon-purple/20 transition-all"
                        >
                          Wallet
                        </button>
                      ) : needsApproval ? (
                        <button
                          onClick={() => handleApprove(wager)}
                          disabled={approving}
                          className="shrink-0 px-2 py-1 rounded-lg bg-yellow-500/10 text-yellow-400 border border-yellow-500/20 text-[10px] font-bold hover:bg-yellow-500/20 transition-all disabled:opacity-50"
                        >
                          {approving ? "..." : "Approve"}
                        </button>
                      ) : (
                        <button
                          onClick={() => joinRoom(room.id)}
                          disabled={!connected}
                          className="shrink-0 px-2 py-1 rounded-lg bg-neon-green/10 text-neon-green border border-neon-green/20 text-[10px] font-bold hover:bg-neon-green/20 transition-all disabled:opacity-30"
                        >
                          Join
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col gap-4">
          {/* Balance — only show when wallet is connected */}
          {balance !== null && address && (
            <div className="rounded-xl bg-gradient-to-r from-neon-green/10 to-arena-bg p-4 border border-neon-green/20">
              <div className="text-[10px] text-white/30 font-medium uppercase tracking-wider mb-1">Balance</div>
              <div className="text-lg font-bold text-neon-green">{balance} <span className="text-xs text-neon-green/60">XLM</span></div>
            </div>
          )}

          {/* System Status */}
          <div className="rounded-xl bg-gradient-to-r from-arena-surface to-arena-bg p-4 border border-arena-border">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] text-white/30 font-medium uppercase tracking-wider">System Status</span>
              <span className={`flex h-2 w-2 rounded-full ${
                connected ? "bg-neon-green shadow-[0_0_8px_rgba(0,255,136,0.6)]" : "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)]"
              }`} />
            </div>
            <div className="h-1.5 w-full rounded-full bg-black/40 overflow-hidden">
              <div className={`h-full rounded-full transition-all duration-500 ${
                connected ? "w-full bg-neon-green" : "w-[15%] bg-red-500"
              }`} />
            </div>
            <p className="mt-2 text-[10px] text-white/30">
              {connected ? "Connected & Live" : "Connecting..."}
            </p>
          </div>

          {/* Wallet */}
          {address ? (
            <div className="flex w-full items-center gap-3 border-t border-arena-border pt-4">
              <button onClick={disconnect} className="flex items-center gap-3 flex-1 min-w-0">
                <div className={`h-9 w-9 rounded-full flex items-center justify-center ring-2 shrink-0 ${
                  isGuest
                    ? "bg-neon-green/20 ring-neon-green/30"
                    : "bg-neon-purple/20 ring-neon-purple/30"
                }`}>
                  <span className={`font-bold text-xs ${isGuest ? "text-neon-green" : "text-neon-purple"}`}>
                    {isGuest && devSlot !== null ? devSlot : "W"}
                  </span>
                </div>
                <div className="flex flex-col items-start min-w-0">
                  <p className="text-xs font-semibold text-white truncate w-full">{shortAddress}</p>
                  <p className={`text-[10px] ${isGuest ? "text-neon-green" : "text-neon-purple"}`}>
                    {isGuest && devSlot !== null ? `DEV ${devSlot}` : "Stellar Testnet"}
                  </p>
                </div>
              </button>
              {isGuest && devWallets.length > 1 && (
                <button
                  onClick={() => {
                    if (devSlot === null) return;
                    const idx = devWallets.findIndex((w) => w.slot === devSlot);
                    const next = (idx + 1) % devWallets.length;
                    switchDevWallet(devWallets[next].slot);
                  }}
                  title="Switch dev wallet"
                  className="h-8 w-8 rounded-lg border border-neon-green/20 flex items-center justify-center text-neon-green/60 hover:text-neon-green hover:border-neon-green/40 hover:bg-neon-green/5 transition-all shrink-0"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 1l4 4-4 4" />
                    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                    <path d="M7 23l-4-4 4-4" />
                    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
                  </svg>
                </button>
              )}
            </div>
          ) : (
            <button
              onClick={openModal}
              disabled={isConnecting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-neon-green px-4 py-3 text-sm font-bold text-arena-bg transition-all hover:shadow-[0_0_20px_rgba(0,255,136,0.4)] disabled:opacity-50"
            >
              {isConnecting ? "CONNECTING..." : "CONNECT WALLET"}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
