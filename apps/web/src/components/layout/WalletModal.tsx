"use client";

import { useEffect, useRef } from "react";
import { useStellarWallet } from "@/hooks/useStellarWallet";
import type { WalletOption } from "@/hooks/useStellarWallet";

export function WalletModal() {
  const {
    modalOpen,
    closeModal,
    wallets,
    selectWallet,
    connectDevWallet,
    devWallets,
    isConnecting,
    error,
  } = useStellarWallet();
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (modalOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [modalOpen]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    if (modalOpen) window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [modalOpen, closeModal]);

  if (!modalOpen) return null;

  const available = wallets.filter((w) => w.isAvailable);
  const notInstalled = wallets.filter((w) => !w.isAvailable);

  const truncate = (addr: string) =>
    `${addr.slice(0, 4)}...${addr.slice(-4)}`;

  return (
    <div
      ref={backdropRef}
      onClick={(e) => e.target === backdropRef.current && closeModal()}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-sm mx-4 rounded-2xl border border-arena-border bg-arena-bg shadow-[0_0_60px_rgba(0,255,136,0.08)]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4">
          <h2 className="text-lg font-bold tracking-wider text-white">
            <span className="text-neon-green">CONNECT</span> WALLET
          </h2>
          <button
            onClick={closeModal}
            className="w-8 h-8 rounded-lg border border-arena-border flex items-center justify-center text-white/40 hover:text-white hover:border-white/30 transition-colors"
          >
            x
          </button>
        </div>

        <div className="px-6 pb-2">
          <p className="text-xs text-white/30">
            Select a wallet to connect to Stellar Testnet
          </p>
        </div>

        {/* Error */}
        {error && (
          <div className="mx-6 mb-3 p-2 rounded-lg bg-red-500/10 border border-red-500/30">
            <p className="text-xs text-red-400">{error}</p>
          </div>
        )}

        {/* Wallet List */}
        <div className="px-4 pb-4 max-h-80 overflow-y-auto">
          {/* Quick Start — Dev Wallet Pool */}
          {devWallets.length > 0 && (
            <div className="mb-3">
              <p className="text-[10px] uppercase tracking-widest text-white/20 px-2 mb-2">
                Quick Start
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {devWallets.map((dw) => (
                  <button
                    key={dw.slot}
                    onClick={() => connectDevWallet(dw.slot)}
                    disabled={isConnecting}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-neon-green/30 bg-neon-green/5 hover:border-neon-green/60 hover:bg-neon-green/10 transition-all cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
                  >
                    <span className="w-5 h-5 rounded-md bg-neon-green/20 flex items-center justify-center text-[10px] font-bold text-neon-green shrink-0">
                      {dw.slot}
                    </span>
                    <span className="font-mono text-xs text-neon-green truncate">
                      {truncate(dw.address)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-white/20 px-2 mt-1.5">
                Pre-funded testnet wallets — no extension needed
              </p>
            </div>
          )}

          {/* Available wallets */}
          {available.length > 0 && (
            <div className="mb-3">
              <p className="text-[10px] uppercase tracking-widest text-white/20 px-2 mb-2">
                External Wallets
              </p>
              <div className="flex flex-col gap-1">
                {available.map((wallet) => (
                  <WalletButton
                    key={wallet.id}
                    wallet={wallet}
                    onClick={() => selectWallet(wallet.id)}
                    isConnecting={isConnecting}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Not installed */}
          {notInstalled.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-white/20 px-2 mb-2">
                Not Installed
              </p>
              <div className="flex flex-col gap-1">
                {notInstalled.map((wallet) => (
                  <WalletButton
                    key={wallet.id}
                    wallet={wallet}
                    isConnecting={false}
                  />
                ))}
              </div>
            </div>
          )}

          {wallets.length === 0 && devWallets.length === 0 && (
            <div className="py-8 text-center">
              <div className="w-6 h-6 border-2 border-neon-green border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-xs text-white/30">Loading wallets...</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 pb-5 pt-2 border-t border-arena-border">
          <p className="text-[10px] text-white/20 text-center">
            Powered by Stellar Wallets Kit
          </p>
        </div>
      </div>
    </div>
  );
}

function WalletButton({
  wallet,
  onClick,
  isConnecting,
}: {
  wallet: WalletOption;
  onClick?: () => void;
  isConnecting: boolean;
}) {
  const handleClick = () => {
    if (wallet.isAvailable && onClick) {
      onClick();
    } else if (!wallet.isAvailable && wallet.url) {
      window.open(wallet.url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <button
      onClick={handleClick}
      disabled={isConnecting}
      className={`flex items-center gap-3 w-full px-3 py-3 rounded-xl border transition-all ${
        wallet.isAvailable
          ? "border-arena-border/50 hover:border-neon-green/40 hover:bg-neon-green/5 cursor-pointer"
          : "border-arena-border/30 opacity-50 cursor-pointer hover:opacity-70"
      } ${isConnecting ? "opacity-50 pointer-events-none" : ""}`}
    >
      {/* Wallet icon */}
      {wallet.icon ? (
        <img
          src={wallet.icon}
          alt={wallet.name}
          className="w-8 h-8 rounded-lg"
        />
      ) : (
        <div className="w-8 h-8 rounded-lg bg-arena-border/50 flex items-center justify-center">
          <span className="text-white/40 text-xs font-bold">
            {wallet.name.charAt(0)}
          </span>
        </div>
      )}

      {/* Name */}
      <span
        className={`text-sm font-medium ${
          wallet.isAvailable ? "text-white" : "text-white/40"
        }`}
      >
        {wallet.name}
      </span>

      {/* Status badge */}
      <span className="ml-auto">
        {wallet.isAvailable ? (
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-neon-green/10 text-neon-green border border-neon-green/20">
            Ready
          </span>
        ) : (
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-white/30 border border-white/10">
            Install
          </span>
        )}
      </span>
    </button>
  );
}
