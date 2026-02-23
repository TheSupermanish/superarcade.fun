"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import { useStellarWallet } from "@/hooks/useStellarWallet";
import { usePlayerBalance } from "@/hooks/usePlayerBalance";
import { useGameStore } from "@/hooks/useGameStore";
import { SERVER_EVENTS } from "@moltiply/shared";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";

function getOrCreateClientId(): string {
  if (typeof window === "undefined") return "ssr";
  const key = "moltiply-client-id";
  let id = localStorage.getItem(key);
  if (!id) {
    id = `player-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

const SocketContext = createContext<Socket | null>(null);

export function SocketProvider({ children }: { children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const walletAddress = useStellarWallet((s) => s.address);
  const setBalance = usePlayerBalance((s) => s.setBalance);
  const setPlayerId = useGameStore((s) => s.setPlayerId);

  useEffect(() => {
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
      // Set stable player ID immediately (same logic as server middleware)
      const stableId = walletAddress || clientId;
      setPlayerId(stableId);
      setSocket(s);
    });
    s.on("disconnect", () => {
      console.log("[Socket] Disconnected");
    });

    // Listen for balance updates (server also sends playerId for confirmation)
    s.on(SERVER_EVENTS.BALANCE_UPDATED, (data: { balance: number; playerId?: string }) => {
      setBalance(data.balance);
      // Server confirms the stable player ID — use it if available
      if (data.playerId) {
        setPlayerId(data.playerId);
      }
    });

    return () => {
      s.off(SERVER_EVENTS.BALANCE_UPDATED);
      s.disconnect();
      setSocket(null);
    };
  }, [walletAddress, setBalance, setPlayerId]);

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
