"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import { useStellarWallet } from "@/hooks/useStellarWallet";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:1337";

const SocketContext = createContext<Socket | null>(null);

export function SocketProvider({ children }: { children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const walletAddress = useStellarWallet((s) => s.address);

  useEffect(() => {
    const s = io(SERVER_URL, {
      auth: {
        displayName: `Player-${Math.random().toString(36).slice(2, 8)}`,
        walletAddress: walletAddress || undefined,
      },
      transports: ["websocket", "polling"],
    });

    s.on("connect", () => {
      console.log("[Socket] Connected:", s.id);
      setSocket(s); // set only after id is assigned
    });
    s.on("disconnect", () => {
      console.log("[Socket] Disconnected");
    });

    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [walletAddress]);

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
