"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSocketConnected } from "@/lib/socket";
import { useStellarWallet } from "@/hooks/useStellarWallet";
import { usePlayerBalance } from "@/hooks/usePlayerBalance";


export function Navbar() {
  const connected = useSocketConnected();
  const {
    address,
    isConnecting,
    isGuest,
    devSlot,
    devWallets,
    disconnect,
    switchDevWallet,
    checkConnection,
    initListener,
    connectDevWallet,
    selectWallet,
    wallets,
    openModal,
  } = useStellarWallet();
  const balance = usePlayerBalance((s) => s.balance);
  const [dropupOpen, setDropupOpen] = useState(false);
  const dropupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    checkConnection();
    const cleanup = initListener();
    return cleanup;
  }, [checkConnection, initListener]);

  // Close dropup on click outside
  useEffect(() => {
    if (!dropupOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (dropupRef.current && !dropupRef.current.contains(e.target as Node)) {
        setDropupOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [dropupOpen]);

  // Populate wallet list when dropup opens
  useEffect(() => {
    if (dropupOpen) openModal().then(() => useStellarWallet.setState({ modalOpen: false }));
  }, [dropupOpen, openModal]);

  const shortAddress = address
    ? `${address.slice(0, 4)}...${address.slice(-4)}`
    : null;

  const handleCycleWallet = () => {
    if (!devWallets.length || devSlot === null) return;
    const currentIdx = devWallets.findIndex((w) => w.slot === devSlot);
    const nextIdx = (currentIdx + 1) % devWallets.length;
    switchDevWallet(devWallets[nextIdx].slot);
  };

  const handleGuestConnect = () => {
    const dw = devWallets.length > 0 ? devWallets : [];
    if (dw.length > 0) {
      connectDevWallet(dw[0].slot);
    }
    setDropupOpen(false);
  };

  const handleFreighterConnect = async () => {
    const freighter = wallets.find((w) => w.isAvailable);
    if (freighter) {
      await selectWallet(freighter.id);
    }
    setDropupOpen(false);
  };

  const freighterWallet = wallets.find((w) => w.name.toLowerCase().includes("freighter"));

  return (
    <>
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

          {/* Balance — only show when wallet is connected */}
          {balance !== null && address && (
            <span className="px-3 py-1.5 rounded-lg border border-neon-green/30 bg-neon-green/10 text-neon-green text-xs font-bold">
              {balance} XLM
            </span>
          )}

          {/* Stellar Wallet */}
          {address ? (
            <div className="flex items-center gap-1">
              <button
                onClick={disconnect}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors ${
                  isGuest
                    ? "border-neon-green/30 bg-neon-green/10 hover:border-neon-green/50"
                    : "border-neon-purple/30 bg-neon-purple/10 hover:border-neon-purple/50"
                }`}
              >
                <div className={`w-2 h-2 rounded-full ${isGuest ? "bg-neon-green" : "bg-neon-purple"}`} />
                {isGuest && devSlot !== null && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-neon-green/20 text-neon-green font-bold">
                    DEV {devSlot}
                  </span>
                )}
                <span className={`font-mono text-xs ${isGuest ? "text-neon-green" : "text-neon-purple"}`}>
                  {shortAddress}
                </span>
              </button>
              {isGuest && devWallets.length > 1 && (
                <button
                  onClick={handleCycleWallet}
                  title="Switch dev wallet"
                  className="px-2 py-1.5 rounded-lg border border-neon-green/20 text-neon-green/60 hover:text-neon-green hover:border-neon-green/40 hover:bg-neon-green/5 transition-all text-xs"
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
            <div className="relative" ref={dropupRef}>
              <button
                onClick={() => setDropupOpen((v) => !v)}
                disabled={isConnecting}
                className="px-4 py-1.5 rounded-lg border border-neon-green/30 text-neon-green text-xs font-bold hover:bg-neon-green/10 hover:border-neon-green/50 transition-all disabled:opacity-50 flex items-center gap-2"
              >
                {isConnecting ? "CONNECTING..." : "CONNECT WALLET"}
                <svg
                  className={`w-3 h-3 transition-transform ${dropupOpen ? "rotate-180" : ""}`}
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 7.5L6 4.5L9 7.5" />
                </svg>
              </button>

              {/* Dropup menu */}
              {dropupOpen && (
                <div className="absolute bottom-full right-0 mb-2 w-64 rounded-xl border border-arena-border bg-arena-bg/95 backdrop-blur-md shadow-[0_0_30px_rgba(0,0,0,0.5)] overflow-hidden">
                  <div className="px-4 pt-3 pb-2">
                    <p className="text-[10px] uppercase tracking-widest text-white/30 font-medium">
                      Select Wallet
                    </p>
                  </div>

                  <div className="px-2 pb-2 flex flex-col gap-1">
                    {/* Guest Wallet */}
                    <button
                      onClick={handleGuestConnect}
                      className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg border border-neon-green/20 bg-neon-green/5 hover:border-neon-green/50 hover:bg-neon-green/10 transition-all"
                    >
                      <div className="w-8 h-8 rounded-lg bg-neon-green/20 flex items-center justify-center shrink-0">
                        <svg className="w-4 h-4 text-neon-green" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                        </svg>
                      </div>
                      <div className="flex flex-col items-start">
                        <span className="text-sm font-bold text-neon-green">Guest Wallet</span>
                        <span className="text-[10px] text-white/30">Play instantly — no extension</span>
                      </div>
                      <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-neon-green/15 text-neon-green border border-neon-green/20 font-bold">
                        1-Click
                      </span>
                    </button>

                    {/* Freighter */}
                    <button
                      onClick={handleFreighterConnect}
                      disabled={!freighterWallet?.isAvailable}
                      className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg border transition-all ${
                        freighterWallet?.isAvailable
                          ? "border-neon-purple/20 hover:border-neon-purple/50 hover:bg-neon-purple/10"
                          : "border-arena-border/30 opacity-50"
                      }`}
                    >
                      <div className="w-8 h-8 rounded-lg bg-neon-purple/20 flex items-center justify-center shrink-0">
                        {freighterWallet?.icon ? (
                          <img src={freighterWallet.icon} alt="Freighter" className="w-5 h-5 rounded" />
                        ) : (
                          <span className="text-neon-purple text-xs font-bold">F</span>
                        )}
                      </div>
                      <div className="flex flex-col items-start">
                        <span className="text-sm font-medium text-white">Freighter</span>
                        <span className="text-[10px] text-white/30">Browser extension wallet</span>
                      </div>
                      <span className="ml-auto">
                        {freighterWallet?.isAvailable ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-neon-purple/15 text-neon-purple border border-neon-purple/20 font-bold">
                            Ready
                          </span>
                        ) : (
                          <a
                            href={freighterWallet?.url || "https://www.freighter.app/"}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-white/40 border border-white/10 hover:text-white hover:border-white/30 transition-colors"
                          >
                            Install
                          </a>
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </nav>
    </>
  );
}
