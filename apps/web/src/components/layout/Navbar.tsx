"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useSocketConnected } from "@/lib/socket";
import { useStellarWallet } from "@/hooks/useStellarWallet";

export function Navbar() {
  const connected = useSocketConnected();
  const { address, isConnecting, connect, disconnect, checkConnection } = useStellarWallet();

  useEffect(() => {
    checkConnection();
  }, [checkConnection]);

  const shortAddress = address
    ? `${address.slice(0, 4)}...${address.slice(-4)}`
    : null;

  return (
    <nav className="fixed top-0 left-0 right-0 z-50 h-16 bg-arena-surface/80 backdrop-blur-md border-b border-arena-border flex items-center px-6">
      <Link href="/" className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-neon-green/20 flex items-center justify-center">
          <span className="text-neon-green font-bold text-sm">M</span>
        </div>
        <span className="text-lg font-bold tracking-wider">
          <span className="text-neon-green">MOLTIPLY</span>
          <span className="text-white/40">.fun</span>
        </span>
      </Link>

      <div className="flex items-center gap-6 ml-10">
        <Link href="/" className="text-sm text-white/60 hover:text-white transition-colors">
          Lobby
        </Link>
        <Link href="/leaderboard" className="text-sm text-white/60 hover:text-white transition-colors">
          Leaderboard
        </Link>
        <Link href="/agent" className="text-sm text-white/60 hover:text-neon-purple transition-colors">
          Agents
        </Link>
      </div>

      <div className="ml-auto flex items-center gap-4">
        <div className="flex items-center gap-2 text-xs">
          <div className={`w-2 h-2 rounded-full ${connected ? "bg-neon-green animate-pulse" : "bg-red-500"}`} />
          <span className="text-white/40">{connected ? "LIVE" : "OFFLINE"}</span>
        </div>

        {/* Stellar Wallet */}
        {address ? (
          <button
            onClick={disconnect}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-neon-purple/30 bg-neon-purple/10 text-sm hover:border-neon-purple/50 transition-colors"
          >
            <div className="w-2 h-2 rounded-full bg-neon-purple" />
            <span className="text-neon-purple font-mono text-xs">{shortAddress}</span>
          </button>
        ) : (
          <button
            onClick={connect}
            disabled={isConnecting}
            className="px-4 py-1.5 rounded-lg border border-neon-green/30 text-neon-green text-xs font-bold hover:bg-neon-green/10 hover:border-neon-green/50 transition-all disabled:opacity-50"
          >
            {isConnecting ? "CONNECTING..." : "CONNECT WALLET"}
          </button>
        )}
      </div>
    </nav>
  );
}
