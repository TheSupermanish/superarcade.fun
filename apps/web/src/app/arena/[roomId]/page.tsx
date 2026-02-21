"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useSocket } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { TicTacToeBoard } from "@/components/game/TicTacToeBoard";
import { BattleshipBoard } from "@/components/game/BattleshipBoard";
import { CLIENT_EVENTS, SERVER_EVENTS, GAME_TYPES } from "@moltiply/shared";
import type { GameState } from "@moltiply/shared";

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

export default function ArenaPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const roomId = params.roomId as string;
  const isSpectator = searchParams.get("spectate") === "true";

  const socket = useSocket();
  const setGameState = useGameStore((s) => s.setGameState);
  const setPlayerId = useGameStore((s) => s.setPlayerId);
  const gameState = useGameStore((s) => s.gameState);
  const [waiting, setWaiting] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!socket) return;

    // socket.id may not be set yet if the handshake hasn't completed.
    // Set it now if available, and also on connect so we never miss it.
    if (socket.id) setPlayerId(socket.id);
    const onConnect = () => setPlayerId(socket.id ?? null);
    socket.on("connect", onConnect);

    const handleGameStarted = (state: GameState) => {
      setGameState(state);
      setWaiting(false);
    };

    const handleGameState = (state: GameState) => {
      setGameState(state);
      setWaiting(false);
    };

    const handleGameEnded = (data: { winner: string; gameState: GameState }) => {
      setGameState(data.gameState);
    };

    const handleError = (data: { message: string }) => {
      setError(data.message);
    };

    socket.on(SERVER_EVENTS.GAME_STARTED, handleGameStarted);
    socket.on(SERVER_EVENTS.GAME_STATE, handleGameState);
    socket.on(SERVER_EVENTS.GAME_ENDED, handleGameEnded);
    socket.on(SERVER_EVENTS.ROOM_ERROR, handleError);

    if (isSpectator) {
      socket.emit(CLIENT_EVENTS.ROOM_SPECTATE, { roomId });
    } else {
      // Rejoin the socket room so the server can reach this socket by roomId.
      // Also handles tab refresh — tries to join, server ignores if already joined.
      socket.emit(CLIENT_EVENTS.ROOM_JOIN, { roomId });
    }

    // Race condition fix: game:started may have fired before this page mounted
    // (Player 2 navigates to arena AFTER joining, but the event fires on join).
    // Fetch current state immediately as fallback.
    const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:1337";
    fetch(`${serverUrl}/api/games/${roomId}/state`)
      .then((r) => r.json())
      .then((data) => {
        if (data.gameState && data.gameState.status !== "waiting") {
          setGameState(data.gameState);
          setWaiting(false);
        }
      })
      .catch(() => {/* room not found — still waiting */});

    return () => {
      socket.off("connect", onConnect);
      socket.off(SERVER_EVENTS.GAME_STARTED, handleGameStarted);
      socket.off(SERVER_EVENTS.GAME_STATE, handleGameState);
      socket.off(SERVER_EVENTS.GAME_ENDED, handleGameEnded);
      socket.off(SERVER_EVENTS.ROOM_ERROR, handleError);
      setGameState(null);
      setPlayerId(null);
    };
  }, [socket, roomId, isSpectator, setGameState, setPlayerId]);

  return (
    <div className="max-w-4xl mx-auto px-6 py-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-xl font-bold">
            <span className="text-neon-green">
              {gameState?.gameType === GAME_TYPES.BATTLESHIP ? "BATTLESHIP" : "TIC-TAC-TOE"}
            </span> Arena
          </h1>
          <p className="text-xs text-white/30 mt-1">Room: {roomId}</p>
        </div>
        <div className="flex items-center gap-4">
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

      {/* Game area */}
      <div className="bg-arena-surface border border-arena-border rounded-2xl p-8 relative scanlines">
        {waiting && !gameState ? (
          <div className="flex flex-col items-center justify-center py-20 text-white/40">
            <div className="w-8 h-8 border-2 border-neon-green border-t-transparent rounded-full animate-spin mb-4" />
            <p className="text-sm">Waiting for opponent to join...</p>
            <p className="text-xs text-white/20 mt-2">Share this room link to invite someone</p>
          </div>
        ) : gameState?.gameType === GAME_TYPES.BATTLESHIP ? (
          <BattleshipBoard roomId={roomId} spectator={isSpectator} />
        ) : (
          <TicTacToeBoard roomId={roomId} spectator={isSpectator} />
        )}
      </div>

      {/* Move history */}
      {gameState && gameState.moveHistory.length > 0 && (
        <div className="mt-6 bg-arena-surface border border-arena-border rounded-xl p-4">
          <h3 className="text-xs uppercase tracking-widest text-white/40 mb-3">Move History</h3>
          <div className="flex flex-wrap gap-2">
            {gameState.moveHistory.map((move, i) => {
              const player = gameState.players.find(p => p.id === move.playerId);
              const data = move.data as Record<string, unknown>;

              // Battleship moves
              if (data.type === "shot") {
                const pos = data.position as number;
                const bSize = 5;
                const row = Math.floor(pos / bSize) + 1;
                const col = (pos % bSize) + 1;
                return (
                  <span key={i} className="text-xs px-2 py-1 bg-arena-bg rounded border border-arena-border text-white/50">
                    #{i + 1} {player?.displayName?.slice(0, 8)} &rarr; ({row},{col})
                  </span>
                );
              }
              if (data.type === "setup") {
                return (
                  <span key={i} className="text-xs px-2 py-1 bg-arena-bg rounded border border-neon-purple/30 text-neon-purple/60">
                    #{i + 1} {player?.displayName?.slice(0, 8)} placed ships
                  </span>
                );
              }

              // Tic-Tac-Toe moves
              const symbol = gameState.players.indexOf(player!) === 0 ? "X" : "O";
              const pos = (data as { position: number }).position;
              const row = Math.floor(pos / 3) + 1;
              const col = (pos % 3) + 1;
              return (
                <span key={i} className="text-xs px-2 py-1 bg-arena-bg rounded border border-arena-border text-white/50">
                  #{i + 1} {symbol} &rarr; ({row},{col})
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
