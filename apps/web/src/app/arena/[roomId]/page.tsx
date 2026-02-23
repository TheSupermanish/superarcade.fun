"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useSocket } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { TicTacToeBoard } from "@/components/game/TicTacToeBoard";
import { BattleshipBoard } from "@/components/game/BattleshipBoard";
import { RPSBoard } from "@/components/game/RPSBoard";
import { PokerBoard } from "@/components/game/PokerBoard";
import { GameActivityLog } from "@/components/game/GameActivityLog";
import Link from "next/link";
import { CLIENT_EVENTS, SERVER_EVENTS, GAME_TYPES, STELLAR_TESTNET, DEFAULT_APPROVAL_AMOUNT } from "@superarcade/shared";
import type { GameState, WagerPayout, Room } from "@superarcade/shared";
import { useStellarWallet } from "@/hooks/useStellarWallet";

function TurnTimer({ turnStartedAt, turnTimeLimit }: { turnStartedAt: number; turnTimeLimit: number }) {
  const [secondsLeft, setSecondsLeft] = useState(turnTimeLimit);

  useEffect(() => {
    const update = () => {
      const elapsed = (Date.now() - turnStartedAt) / 1000;
      setSecondsLeft(Math.max(0, Math.ceil(turnTimeLimit - elapsed)));
    };
    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [turnStartedAt, turnTimeLimit]);

  const pct = (secondsLeft / turnTimeLimit) * 100;
  const urgent = secondsLeft <= 10;

  return (
    <div className="flex items-center gap-3">
      <div className="relative w-32 h-1.5 bg-arena-border rounded-full overflow-hidden">
        <div
          className={`absolute left-0 top-0 h-full rounded-full transition-all duration-250 ${
            urgent ? "bg-red-500" : secondsLeft <= 20 ? "bg-neon-yellow" : "bg-neon-green"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={`text-sm font-bold tabular-nums ${
        urgent ? "text-red-400 animate-pulse" : "text-white/50"
      }`}>
        {secondsLeft}s
      </span>
    </div>
  );
}

function EscrowOverlay({ status, message }: { status: string; message: string | null }) {
  // Only show full overlay for locking (before game starts)
  // Settlement status is shown inline below the game results
  if (status !== 'locking') return null;

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-arena-bg/80 backdrop-blur-sm rounded-2xl">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-2 border-neon-green/30 border-t-neon-green rounded-full animate-spin" />
        <p className="text-sm text-white/70 font-medium">
          {message || 'Locking XLM escrow on Stellar...'}
        </p>
        <p className="text-xs text-white/30">This may take 5-10 seconds</p>
      </div>
    </div>
  );
}

function SettlementBanner({ status, message }: { status: string; message: string | null }) {
  if (status !== 'settling') return null;

  return (
    <div className="mt-4 flex items-center gap-3 px-4 py-3 rounded-xl border border-neon-green/20 bg-neon-green/5">
      <div className="w-4 h-4 border-2 border-neon-green/30 border-t-neon-green rounded-full animate-spin shrink-0" />
      <p className="text-sm text-white/60">
        {message || 'Settling payout on Stellar...'}
      </p>
      <p className="text-xs text-white/20 ml-auto shrink-0">5-10s</p>
    </div>
  );
}

function RoomCodeShare({ roomId, onLeave }: { roomId: string; onLeave: () => void }) {
  const [copied, setCopied] = useState(false);

  const copyCode = useCallback(() => {
    navigator.clipboard.writeText(roomId).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [roomId]);

  const copyLink = useCallback(() => {
    const url = `${window.location.origin}/arena/${roomId}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [roomId]);

  return (
    <div className="flex flex-col items-center justify-center py-16 px-4">
      {/* Spinner */}
      <div className="relative mb-8">
        <div className="w-16 h-16 rounded-full border-2 border-arena-border flex items-center justify-center">
          <div className="w-12 h-12 border-2 border-neon-green/30 border-t-neon-green rounded-full animate-spin" />
        </div>
        <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-neon-yellow/20 border border-neon-yellow/40 flex items-center justify-center">
          <span className="text-[10px]">2P</span>
        </div>
      </div>

      <p className="text-sm text-white/50 mb-1">Waiting for opponent...</p>
      <p className="text-xs text-white/20 mb-8">Share the code below to invite someone</p>

      {/* Room code */}
      <div className="w-full max-w-sm">
        <label className="text-[10px] uppercase tracking-widest text-white/30 mb-2 block text-center">Room Code</label>
        <button
          onClick={copyCode}
          className="group w-full relative flex items-center justify-center gap-3 px-5 py-4 rounded-xl bg-arena-bg border border-arena-border hover:border-neon-green/40 transition-all cursor-pointer"
        >
          <span className="text-lg font-bold tracking-wider text-white/90 font-mono select-all">
            {roomId}
          </span>
          <span className={`absolute right-3 text-[10px] px-2 py-0.5 rounded-full transition-all ${
            copied
              ? "bg-neon-green/20 text-neon-green border border-neon-green/30"
              : "bg-white/5 text-white/30 border border-white/10 group-hover:text-neon-green group-hover:border-neon-green/30"
          }`}>
            {copied ? "Copied!" : "Copy"}
          </span>
        </button>
      </div>

      {/* Share link button */}
      <button
        onClick={copyLink}
        className="mt-3 flex items-center gap-2 px-4 py-2 rounded-lg text-xs text-white/40 hover:text-neon-green hover:bg-neon-green/5 transition-all"
      >
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
        </svg>
        Copy invite link
      </button>

      {/* Leave room button */}
      <button
        onClick={onLeave}
        className="mt-6 flex items-center gap-2 px-4 py-2 rounded-lg text-xs text-red-400/60 hover:text-red-400 hover:bg-red-400/5 border border-transparent hover:border-red-400/20 transition-all"
      >
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
        </svg>
        Leave Room
      </button>
    </div>
  );
}

export default function ArenaPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const roomId = params.roomId as string;
  const isSpectator = searchParams.get("spectate") === "true";

  const socket = useSocket();
  const setGameState = useGameStore((s) => s.setGameState);
  const gameState = useGameStore((s) => s.gameState);
  const playerId = useGameStore((s) => s.playerId);
  const currentRoom = useGameStore((s) => s.currentRoom);
  const setCurrentRoom = useGameStore((s) => s.setCurrentRoom);
  const escrowStatus = useGameStore((s) => s.escrowStatus);
  const escrowMessage = useGameStore((s) => s.escrowMessage);
  const setEscrowStatus = useGameStore((s) => s.setEscrowStatus);
  const setEscrowMessage = useGameStore((s) => s.setEscrowMessage);
  const { address, isGuest, allowance, approving, approveEscrow } = useStellarWallet();
  const [waiting, setWaiting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payouts, setPayouts] = useState<WagerPayout[]>([]);
  const [potSize, setPotSize] = useState(0);
  const [onChainVerifications, setOnChainVerifications] = useState<
    Record<string, { txHash: string; circuitId: string }>
  >({});
  const [txHashes, setTxHashes] = useState<{ label: string; hash: string }[]>([]);
  // Track if we've received state via socket to prevent REST fetch from overwriting
  const hasSocketState = useRef(false);
  const joinRetries = useRef(0);
  // Track escrow/fatal errors to prevent reconnect retry storm
  const hasEscrowError = useRef(false);
  useEffect(() => {
    if (!socket) return;
    hasSocketState.current = false;
    joinRetries.current = 0;
    hasEscrowError.current = false;

    const handleGameStarted = (state: GameState) => {
      hasSocketState.current = true;
      setGameState(state);
      setWaiting(false);
      setError(null);
      setEscrowStatus('idle');
      setEscrowMessage(null);
    };

    const handleGameState = (state: GameState) => {
      hasSocketState.current = true;
      setGameState(state);
      setWaiting(false);
      setError(null);
    };

    const handleGameEnded = (data: { winner: string; gameState: GameState; payouts?: WagerPayout[]; potSize?: number }) => {
      setGameState(data.gameState);
      if (data.payouts) setPayouts(data.payouts);
      if (data.potSize) setPotSize(data.potSize);
      setEscrowStatus('idle');
      setEscrowMessage(null);
    };

    const handleGameTimeout = (data: { playerId: string }) => {
      console.log('[Arena] Game timeout for player:', data.playerId);
      // The server will follow up with GAME_ENDED, but if it doesn't arrive
      // within 10s (e.g., Stellar settlement blocking), force a state refresh
      const timeoutFallback = setTimeout(() => {
        if (isSpectator) {
          socket.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
        } else {
          socket.emit(CLIENT_EVENTS.ROOM_JOIN, { roomId });
        }
      }, 10_000);
      // Clear fallback if GAME_ENDED arrives in time
      const onEnded = () => clearTimeout(timeoutFallback);
      socket.once(SERVER_EVENTS.GAME_ENDED, onEnded);
    };

    const handleError = (data: { message: string }) => {
      if (data.message.toLowerCase().includes("not found")) {
        // Retry once after a delay — handles socket reconnection race conditions
        if (joinRetries.current < 2) {
          joinRetries.current++;
          setTimeout(() => {
            if (isSpectator) {
              socket.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
            } else {
              socket.emit(CLIENT_EVENTS.ROOM_JOIN, { roomId });
            }
          }, 2000);
          return;
        }
      }
      // "Room is not accepting players" — game already active, fall back to spectate
      if (data.message.toLowerCase().includes("not accepting")) {
        socket.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
        return;
      }
      // Flag escrow/approval errors to prevent reconnect retry storm
      if (data.message.toLowerCase().includes("escrow") || data.message.toLowerCase().includes("approv")) {
        hasEscrowError.current = true;
      }
      // Show all errors (escrow failures, balance issues, etc.)
      setError(data.message);
      setWaiting(false);
    };

    const handleZkVerifiedOnchain = (data: { playerId: string; txHash: string; circuitId: string }) => {
      setOnChainVerifications(prev => ({
        ...prev,
        [data.playerId]: { txHash: data.txHash, circuitId: data.circuitId },
      }));
      setTxHashes(prev => [...prev, { label: `ZK Proof (${data.circuitId})`, hash: data.txHash }]);
    };

    const handleEscrowStarted = (data: { txHash: string }) => {
      setTxHashes(prev => [...prev, { label: "Escrow Started", hash: data.txHash }]);
    };

    const handleEscrowSettled = (data: { txHash: string }) => {
      setTxHashes(prev => [...prev, { label: "Escrow Settled", hash: data.txHash }]);
    };

    // Handle ESCROW_FAILED — this fires to ALL players (including room creator)
    // unlike ROOM_ERROR which only goes to the joiner
    const handleEscrowFailed = (data: { message?: string }) => {
      hasEscrowError.current = true;
      const msg = data.message ?? 'Escrow operation failed';
      setError(msg);
      setWaiting(false);
      setEscrowStatus('idle');
      setEscrowMessage(null);
    };

    const handleRoomUpdated = (room: Room) => {
      setCurrentRoom(room);
    };

    socket.on(SERVER_EVENTS.ROOM_UPDATED, handleRoomUpdated);
    socket.on(SERVER_EVENTS.GAME_STARTED, handleGameStarted);
    socket.on(SERVER_EVENTS.GAME_STATE, handleGameState);
    socket.on(SERVER_EVENTS.GAME_ENDED, handleGameEnded);
    socket.on(SERVER_EVENTS.GAME_TIMEOUT, handleGameTimeout);
    socket.on(SERVER_EVENTS.ROOM_ERROR, handleError);
    socket.on(SERVER_EVENTS.ESCROW_FAILED, handleEscrowFailed);
    socket.on(SERVER_EVENTS.ZK_VERIFIED_ONCHAIN, handleZkVerifiedOnchain);
    socket.on(SERVER_EVENTS.ESCROW_STARTED, handleEscrowStarted);
    socket.on(SERVER_EVENTS.ESCROW_SETTLED, handleEscrowSettled);

    // Join room or spectate — only emit once (handleReconnect covers reconnects)
    const emitJoin = () => {
      if (hasEscrowError.current) return;
      if (isSpectator) {
        socket.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
      } else {
        socket.emit(CLIENT_EVENTS.ROOM_JOIN, { roomId });
      }
    };

    // Re-join on reconnect (socket.io auto-reconnects but doesn't replay emits)
    socket.on("connect", emitJoin);

    // Initial join — only if already connected (avoids double-join with "connect" handler)
    if (socket.connected) {
      emitJoin();
    }

    const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";
    fetch(`${serverUrl}/api/games/${roomId}/state`)
      .then((r) => r.json())
      .then((data) => {
        if (!hasSocketState.current && data.gameState && data.gameState.status !== "waiting") {
          setGameState(data.gameState);
          setWaiting(false);
        }
      })
      .catch(() => {/* room not found — still waiting */});

    return () => {
      socket.off(SERVER_EVENTS.ROOM_UPDATED, handleRoomUpdated);
      socket.off(SERVER_EVENTS.GAME_STARTED, handleGameStarted);
      socket.off(SERVER_EVENTS.GAME_STATE, handleGameState);
      socket.off(SERVER_EVENTS.GAME_ENDED, handleGameEnded);
      socket.off(SERVER_EVENTS.GAME_TIMEOUT, handleGameTimeout);
      socket.off(SERVER_EVENTS.ROOM_ERROR, handleError);
      socket.off(SERVER_EVENTS.ESCROW_FAILED, handleEscrowFailed);
      socket.off(SERVER_EVENTS.ZK_VERIFIED_ONCHAIN, handleZkVerifiedOnchain);
      socket.off(SERVER_EVENTS.ESCROW_STARTED, handleEscrowStarted);
      socket.off(SERVER_EVENTS.ESCROW_SETTLED, handleEscrowSettled);
      socket.off("connect", emitJoin);
      setGameState(null);
      setCurrentRoom(null);
      setEscrowStatus('idle');
      setEscrowMessage(null);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, roomId, isSpectator, setGameState]);

  // No automatic ROOM_LEAVE on unmount. Rooms stay alive as long as they have
  // players. Cleanup happens via:
  // 1. Explicit "Leave Room" button (handleLeaveRoom below)
  // 2. "One game at a time" check — creating/joining a new room auto-leaves the old one
  // 3. Disconnect handler (2-min grace) — handles tab close / navigation away

  const handleLeaveRoom = useCallback(() => {
    if (socket) {
      socket.emit(CLIENT_EVENTS.ROOM_LEAVE, { roomId });
    }
    router.push("/");
  }, [socket, roomId, router]);

  // Fallback for playerId when store value is null (timing issue with REST fetch vs socket connect)
  const effectivePlayerId = playerId
    ?? (typeof window !== 'undefined' ? sessionStorage.getItem('superarcade-client-id') : null)
    ?? "";

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/")}
            className="flex items-center justify-center w-8 h-8 rounded-lg bg-arena-surface border border-arena-border text-white/40 hover:text-neon-green hover:border-neon-green/30 transition-all"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-xl font-bold">
              <span className="text-neon-green">
                {(() => {
                  const gt = gameState?.gameType ?? currentRoom?.gameType;
                  if (gt === GAME_TYPES.RPS) return "ZK RPS";
                  if (gt === GAME_TYPES.BATTLESHIP) return "BATTLESHIP";
                  if (gt === GAME_TYPES.POKER) return "ZK POKER";
                  if (gt === GAME_TYPES.TIC_TAC_TOE) return "TIC-TAC-TOE";
                  return "GAME";
                })()}
              </span> Arena
            </h1>
            <p className="text-xs text-white/30 mt-1">Room: {roomId}</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          {potSize > 0 && (
            <span className="px-3 py-1.5 rounded-lg border border-neon-yellow/30 bg-neon-yellow/10 text-neon-yellow text-xs font-bold">
              Pot: {potSize} XLM
            </span>
          )}
          {gameState?.status === "active" && escrowStatus !== 'settling' && escrowStatus !== 'locking' && (
            <TurnTimer
              turnStartedAt={gameState.turnStartedAt}
              turnTimeLimit={gameState.turnTimeLimit}
            />
          )}
          {isSpectator && (
            <span className="text-xs bg-neon-purple/20 text-neon-purple px-3 py-1 rounded-full border border-neon-purple/30">
              SPECTATOR MODE
            </span>
          )}
        </div>
      </div>

      {/* Main content: Game board + Activity log */}
      <div className="flex flex-col lg:flex-row gap-4 items-stretch">
        {/* Game area */}
        <div className={`flex-1 min-w-0 rounded-2xl relative ${
          gameState?.gameType === GAME_TYPES.POKER
            ? "bg-[#110e16] border border-[#252033] overflow-hidden"
            : "bg-arena-surface border border-arena-border p-8 scanlines"
        }`}>
          <EscrowOverlay status={escrowStatus} message={escrowMessage} />
          {error && !gameState ? (
            <div className="flex flex-col items-center justify-center py-16">
              <p className="text-white/40 text-sm text-center max-w-md">{error}</p>
              {error.toLowerCase().includes("approv") && address && !isGuest && (
                <button
                  onClick={async () => {
                    try {
                      await approveEscrow(DEFAULT_APPROVAL_AMOUNT);
                      setError(null);
                      setWaiting(true);
                      hasEscrowError.current = false;
                      // Re-join after approval
                      if (socket) {
                        socket.emit(CLIENT_EVENTS.ROOM_JOIN, { roomId });
                      }
                    } catch {
                      // error set in wallet store
                    }
                  }}
                  disabled={approving}
                  className="mt-4 px-5 py-2.5 rounded-xl bg-yellow-500/80 text-arena-bg font-bold text-sm hover:shadow-[0_0_20px_rgba(234,179,8,0.3)] transition-all disabled:opacity-50"
                >
                  {approving ? "Approving..." : "Approve XLM for Contract"}
                </button>
              )}
              <button
                onClick={() => router.push("/")}
                className="mt-3 px-5 py-2.5 rounded-xl bg-neon-green text-arena-bg font-bold text-sm hover:shadow-[0_0_20px_rgba(0,255,136,0.3)] transition-all"
              >
                Back to Lobby
              </button>
            </div>
          ) : waiting && !gameState ? (
            <RoomCodeShare roomId={roomId} onLeave={handleLeaveRoom} />
          ) : gameState?.gameType === GAME_TYPES.POKER ? (
            <PokerBoard roomId={roomId} spectator={isSpectator} onChainVerifications={onChainVerifications} />
          ) : gameState?.gameType === GAME_TYPES.RPS ? (
            <RPSBoard roomId={roomId} spectator={isSpectator} onChainVerifications={onChainVerifications} />
          ) : gameState?.gameType === GAME_TYPES.BATTLESHIP ? (
            <BattleshipBoard roomId={roomId} spectator={isSpectator} onChainVerifications={onChainVerifications} />
          ) : (
            <TicTacToeBoard roomId={roomId} spectator={isSpectator} />
          )}
        </div>

        {/* Activity log sidebar */}
        {gameState && (
          <div className="w-full lg:w-64 shrink-0 bg-arena-surface border border-arena-border rounded-2xl overflow-hidden flex flex-col h-64 lg:h-auto lg:max-h-[600px]">
            <GameActivityLog
              gameState={gameState}
              playerId={effectivePlayerId}
              onChainVerifications={onChainVerifications}
            />
          </div>
        )}
      </div>

      {/* Settlement banner (shown inline below game, not as overlay) */}
      <SettlementBanner status={escrowStatus} message={escrowMessage} />

      {/* Post-game actions */}
      {gameState?.status === "finished" && (
        <div className="mt-6 flex items-center gap-3">
          <Link
            href="/"
            className="px-5 py-2.5 rounded-xl bg-neon-green text-arena-bg font-bold text-sm hover:shadow-[0_0_20px_rgba(0,255,136,0.3)] transition-all"
          >
            Back to Lobby
          </Link>
          <Link
            href="/rooms"
            className="px-5 py-2.5 rounded-xl border border-arena-border text-white/60 font-bold text-sm hover:bg-white/5 transition-colors"
          >
            Browse Rooms
          </Link>
          <Link
            href={`/verify?roomId=${roomId}`}
            className="px-5 py-2.5 rounded-xl border border-neon-green/20 text-neon-green/80 font-bold text-sm hover:bg-neon-green/5 hover:border-neon-green/40 transition-all flex items-center gap-2"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
            Verify Game
          </Link>
        </div>
      )}

      {/* Payout card */}
      {gameState?.status === "finished" && payouts.length > 0 && (() => {
        const uniquePlayers = gameState.players.filter((p, i, arr) => arr.findIndex(x => x.id === p.id) === i);
        const wager = potSize > 0 ? Math.floor(potSize / uniquePlayers.length) : 0;
        const winnerPayout = payouts.find(p => p.type === 'win');
        const losers = gameState.winner && gameState.winner !== 'draw'
          ? uniquePlayers.filter(p => p.id !== gameState.winner)
          : [];

        return (
          <div className="mt-6 bg-arena-surface border border-neon-green/20 rounded-xl p-4">
            <h3 className="text-xs uppercase tracking-widest text-neon-green/60 mb-3">Payouts</h3>
            <div className="flex flex-wrap gap-3">
              {/* Winner */}
              {winnerPayout && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-neon-green/10 border-neon-green/30 text-neon-green">
                  <span className="text-sm font-medium">
                    {winnerPayout.playerId === effectivePlayerId ? "You" : gameState.players.find(p => p.id === winnerPayout.playerId)?.displayName ?? winnerPayout.playerId.slice(0, 8)}
                  </span>
                  <span className="text-xs font-bold">+{winnerPayout.amount} XLM</span>
                  <span className="text-[10px] opacity-60">WON</span>
                </div>
              )}
              {/* Losers */}
              {losers.map((loser, i) => (
                <div key={`l-${i}`} className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-red-500/10 border-red-500/30 text-red-400">
                  <span className="text-sm font-medium">
                    {loser.id === effectivePlayerId ? "You" : loser.displayName}
                  </span>
                  <span className="text-xs font-bold">-{wager} XLM</span>
                  <span className="text-[10px] opacity-60">LOST</span>
                </div>
              ))}
              {/* Refunds (draws) */}
              {payouts.filter(p => p.type === 'refund').map((payout, i) => (
                <div key={`r-${i}`} className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-neon-yellow/10 border-neon-yellow/30 text-neon-yellow">
                  <span className="text-sm font-medium">
                    {payout.playerId === effectivePlayerId ? "You" : gameState.players.find(p => p.id === payout.playerId)?.displayName ?? payout.playerId.slice(0, 8)}
                  </span>
                  <span className="text-xs font-bold">{payout.amount} XLM</span>
                  <span className="text-[10px] opacity-60">REFUND</span>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* On-chain transactions */}
      {txHashes.length > 0 && (
        <div className="mt-4 bg-arena-surface border border-arena-border rounded-xl p-4">
          <h3 className="text-xs uppercase tracking-widest text-white/30 mb-3">On-Chain Transactions</h3>
          <div className="flex flex-col gap-2">
            {txHashes.map((tx, i) => (
              <a
                key={i}
                href={`${STELLAR_TESTNET.explorerUrl}/tx/${tx.hash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-arena-border hover:border-neon-green/30 hover:bg-neon-green/5 transition-all group"
              >
                <div className="w-1.5 h-1.5 rounded-full bg-neon-green shrink-0" />
                <span className="text-xs text-white/50 group-hover:text-neon-green transition-colors">{tx.label}</span>
                <span className="ml-auto text-[10px] font-mono text-white/20 group-hover:text-white/40 transition-colors">
                  {tx.hash.slice(0, 8)}...{tx.hash.slice(-6)}
                </span>
                <svg className="w-3 h-3 text-white/20 group-hover:text-neon-green transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
