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
import { CLIENT_EVENTS, SERVER_EVENTS, GAME_TYPES } from "@moltiply/shared";
import type { GameState, WagerPayout } from "@moltiply/shared";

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

function RoomCodeShare({ roomId }: { roomId: string }) {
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
  const [waiting, setWaiting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payouts, setPayouts] = useState<WagerPayout[]>([]);
  const [potSize, setPotSize] = useState(0);
  const [onChainVerifications, setOnChainVerifications] = useState<
    Record<string, { txHash: string; circuitId: string }>
  >({});
  // Track if we've received state via socket to prevent REST fetch from overwriting
  const hasSocketState = useRef(false);

  useEffect(() => {
    if (!socket) return;
    hasSocketState.current = false;

    const handleGameStarted = (state: GameState) => {
      hasSocketState.current = true;
      setGameState(state);
      setWaiting(false);
    };

    const handleGameState = (state: GameState) => {
      hasSocketState.current = true;
      setGameState(state);
      setWaiting(false);
    };

    const handleGameEnded = (data: { winner: string; gameState: GameState; payouts?: WagerPayout[]; potSize?: number }) => {
      setGameState(data.gameState);
      if (data.payouts) setPayouts(data.payouts);
      if (data.potSize) setPotSize(data.potSize);
    };

    const handleError = (data: { message: string }) => {
      setError(data.message);
    };

    const handleZkVerifiedOnchain = (data: { playerId: string; txHash: string; circuitId: string }) => {
      setOnChainVerifications(prev => ({
        ...prev,
        [data.playerId]: { txHash: data.txHash, circuitId: data.circuitId },
      }));
    };

    socket.on(SERVER_EVENTS.GAME_STARTED, handleGameStarted);
    socket.on(SERVER_EVENTS.GAME_STATE, handleGameState);
    socket.on(SERVER_EVENTS.GAME_ENDED, handleGameEnded);
    socket.on(SERVER_EVENTS.ROOM_ERROR, handleError);
    socket.on(SERVER_EVENTS.ZK_VERIFIED_ONCHAIN, handleZkVerifiedOnchain);

    if (isSpectator) {
      socket.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
    } else {
      socket.emit(CLIENT_EVENTS.ROOM_JOIN, { roomId });
    }

    const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";
    fetch(`${serverUrl}/api/games/${roomId}/state`)
      .then((r) => r.json())
      .then((data) => {
        // Only use REST state if socket hasn't delivered player-specific state yet.
        // The REST endpoint returns a spectator view (cards hidden) which would
        // overwrite the correct player view from socket events.
        if (!hasSocketState.current && data.gameState && data.gameState.status !== "waiting") {
          setGameState(data.gameState);
          setWaiting(false);
        }
      })
      .catch(() => {/* room not found — still waiting */});

    return () => {
      socket.off(SERVER_EVENTS.GAME_STARTED, handleGameStarted);
      socket.off(SERVER_EVENTS.GAME_STATE, handleGameState);
      socket.off(SERVER_EVENTS.GAME_ENDED, handleGameEnded);
      socket.off(SERVER_EVENTS.ROOM_ERROR, handleError);
      socket.off(SERVER_EVENTS.ZK_VERIFIED_ONCHAIN, handleZkVerifiedOnchain);
      setGameState(null);
    };
  }, [socket, roomId, isSpectator, setGameState]);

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
                {gameState?.gameType === GAME_TYPES.RPS
                  ? "ZK RPS"
                  : gameState?.gameType === GAME_TYPES.BATTLESHIP
                    ? "BATTLESHIP"
                    : gameState?.gameType === GAME_TYPES.POKER
                      ? "ZK POKER"
                      : "TIC-TAC-TOE"}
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
          {gameState?.status === "active" && (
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

      {error && (
        <div className="mb-4 p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 text-sm">
          {error}
        </div>
      )}

      {/* Main content: Game board + Activity log */}
      <div className="flex flex-col lg:flex-row gap-4 items-stretch">
        {/* Game area */}
        <div className={`flex-1 min-w-0 rounded-2xl relative ${
          gameState?.gameType === GAME_TYPES.POKER
            ? "bg-[#110e16] border border-[#252033] overflow-hidden"
            : "bg-arena-surface border border-arena-border p-8 scanlines"
        }`}>
          {waiting && !gameState ? (
            <RoomCodeShare roomId={roomId} />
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
              playerId={playerId ?? ""}
              onChainVerifications={onChainVerifications}
            />
          </div>
        )}
      </div>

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
        </div>
      )}

      {/* Payout card */}
      {gameState?.status === "finished" && payouts.length > 0 && (
        <div className="mt-6 bg-arena-surface border border-neon-green/20 rounded-xl p-4">
          <h3 className="text-xs uppercase tracking-widest text-neon-green/60 mb-3">Payouts</h3>
          <div className="flex flex-wrap gap-3">
            {payouts.filter(p => p.type !== 'fee').map((payout, i) => {
              const player = gameState.players.find(p => p.id === payout.playerId);
              return (
                <div key={i} className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                  payout.type === 'win'
                    ? 'bg-neon-green/10 border-neon-green/30 text-neon-green'
                    : 'bg-neon-yellow/10 border-neon-yellow/30 text-neon-yellow'
                }`}>
                  <span className="text-sm font-medium">{player?.displayName ?? payout.playerId.slice(0, 8)}</span>
                  <span className="text-xs font-bold">
                    {payout.type === 'win' ? '+' : ''}{payout.amount} XLM
                  </span>
                  <span className="text-[10px] opacity-60">
                    {payout.type === 'win' ? 'WON' : 'REFUND'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
