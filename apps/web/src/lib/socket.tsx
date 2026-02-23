"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import { useStellarWallet } from "@/hooks/useStellarWallet";
import { usePlayerBalance } from "@/hooks/usePlayerBalance";
import { useGameStore } from "@/hooks/useGameStore";
import { SERVER_EVENTS } from "@superarcade/shared";
// NOTE: usePlayerBalance and useGameStore are accessed via .getState() inside socket
// handlers to avoid putting function references in the useEffect dependency array.

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";

function getOrCreateClientId(): string {
  if (typeof window === "undefined") return "ssr";
  // Use sessionStorage so each tab gets its own clientId.
  // This prevents the ghost cleanup from treating two tabs with different
  // dev wallets as the same user switching wallets (which causes the room
  // slot to be transferred back and forth between them).
  const key = "superarcade-client-id";
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = `player-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(key, id);
  }
  return id;
}

const SocketContext = createContext<Socket | null>(null);

export function SocketProvider({ children }: { children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const walletAddress = useStellarWallet((s) => s.address);
  const walletReady = useStellarWallet((s) => s._initialized);
  const prevWalletRef = useRef(walletAddress);

  // When walletAddress changes, immediately clear the socket so components
  // can't use the stale socket (which will be disconnected by the effect cleanup).
  // This prevents a race condition where room is created on the old socket
  // right before it disconnects.
  if (prevWalletRef.current !== walletAddress) {
    prevWalletRef.current = walletAddress;
    if (socket) {
      setSocket(null);
    }
  }

  // One-time wallet initialization — runs once on app mount.
  // checkConnection synchronously loads the dev wallet from localStorage and sets
  // _initialized=true in one atomic set(), so the socket effect below sees the
  // correct walletAddress on its FIRST run (no Guest→Wallet oscillation).
  useEffect(() => {
    useStellarWallet.getState().checkConnection();
    const cleanup = useStellarWallet.getState().initListener();
    return cleanup;
  }, []);

  useEffect(() => {
    // Wait for wallet initialization before creating socket.
    // This prevents creating a Guest socket that's immediately torn down
    // when checkConnection loads the dev wallet from localStorage.
    if (!walletReady) return;

    const clientId = getOrCreateClientId();

    const displayName = walletAddress
      ? `${walletAddress.slice(0, 4)}...${walletAddress.slice(-4)}`
      : `Guest-${clientId.slice(-6)}`;

    const s = io(SERVER_URL, {
      auth: {
        displayName,
        walletAddress: walletAddress || undefined,
        clientId,
      },
      transports: ["websocket", "polling"],
    });

    s.on("connect", () => {
      console.log("[Socket] Connected:", s.id);
      const stableId = walletAddress || clientId;
      useGameStore.getState().setPlayerId(stableId);
      setSocket(s);
    });
    s.on("disconnect", () => {
      console.log("[Socket] Disconnected");
    });

    s.on(SERVER_EVENTS.BALANCE_UPDATED, (data: { balance: number; playerId?: string }) => {
      usePlayerBalance.getState().setBalance(data.balance);
      if (data.playerId) {
        useGameStore.getState().setPlayerId(data.playerId);
      }
    });

    s.on(SERVER_EVENTS.ESCROW_LOCKING, (data: { message?: string }) => {
      useGameStore.getState().setEscrowStatus('locking');
      useGameStore.getState().setEscrowMessage(data.message ?? 'Locking XLM escrow on Stellar...');
    });

    s.on(SERVER_EVENTS.ESCROW_SETTLING, (data: { message?: string }) => {
      useGameStore.getState().setEscrowStatus('settling');
      useGameStore.getState().setEscrowMessage(data.message ?? 'Settling payout on Stellar...');
    });

    s.on(SERVER_EVENTS.ESCROW_FAILED, (data: { message?: string }) => {
      useGameStore.getState().setEscrowStatus('failed');
      useGameStore.getState().setEscrowMessage(data.message ?? 'Escrow operation failed');
    });

    s.on(SERVER_EVENTS.ESCROW_STARTED, () => {
      useGameStore.getState().setEscrowStatus('locked');
      useGameStore.getState().setEscrowMessage(null);
    });

    return () => {
      s.off(SERVER_EVENTS.BALANCE_UPDATED);
      s.off(SERVER_EVENTS.ESCROW_LOCKING);
      s.off(SERVER_EVENTS.ESCROW_SETTLING);
      s.off(SERVER_EVENTS.ESCROW_FAILED);
      s.off(SERVER_EVENTS.ESCROW_STARTED);
      s.disconnect();
      setSocket(null);
    };
  // Only recreate socket when walletAddress changes or wallet becomes ready.
  // Store setters are accessed via getState() to avoid dependency on function references.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress, walletReady]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}

export function useSocket(): Socket | null {
  return useContext(SocketContext);
}

export function useSocketConnected(): boolean {
  const socket = useSocket();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!socket) return;
    setConnected(socket.connected);

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [socket]);

  return connected;
}
