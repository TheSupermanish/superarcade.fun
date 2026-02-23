"use client";

import { useSocket } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { CLIENT_EVENTS } from "@superarcade/shared";
import type { TicTacToeState } from "@superarcade/shared";

const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function getWinningCells(board: (string | null)[]): number[] {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[b] === board[c]) {
      return [a, b, c];
    }
  }
  return [];
}

interface Props {
  roomId: string;
  spectator?: boolean;
}

export function TicTacToeBoard({ roomId, spectator = false }: Props) {
  const socket = useSocket();
  const gameState = useGameStore((s) => s.gameState);
  const playerId = useGameStore((s) => s.playerId);

  if (!gameState) {
    return (
      <div className="flex items-center justify-center h-80 text-white/30">
        Waiting for game to start...
      </div>
    );
  }

  const state = gameState.state as TicTacToeState;
  const isMyTurn = gameState.currentTurn === playerId && !spectator;
  const isFinished = gameState.status === "finished";
  const winningCells = isFinished ? getWinningCells(state.board) : [];

  const iWon = isFinished && gameState.winner === playerId;
  const iLost = isFinished && gameState.winner !== playerId && gameState.winner !== "draw";

  // Map player IDs to symbols (X/O) and colors
  const playerSymbols: Record<string, { symbol: string; color: string; glowClass: string }> = {};
  gameState.players.forEach((p, i) => {
    playerSymbols[p.id] = i === 0
      ? { symbol: "X", color: "text-neon-green", glowClass: "glow-green" }
      : { symbol: "O", color: "text-neon-purple", glowClass: "glow-purple" };
  });

  const handleCellClick = (position: number) => {
    if (!socket || !isMyTurn || isFinished) return;
    if (state.board[position] !== null) return;

    socket.emit(CLIENT_EVENTS.GAME_MOVE, {
      roomId,
      data: { position },
    });
  };

  // Result message for the current player
  const resultMessage = () => {
    if (spectator) {
      if (gameState.winner === "draw") {
        return <span className="text-neon-yellow text-2xl font-bold tracking-widest">DRAW!</span>;
      }
      const winner = gameState.players.find(p => p.id === gameState.winner);
      const info = winner ? playerSymbols[winner.id] : null;
      return (
        <span className={`text-2xl font-bold tracking-widest ${info?.color}`}>
          {winner?.displayName} WINS!
        </span>
      );
    }
    if (gameState.winner === "draw") {
      return <span className="text-neon-yellow text-2xl font-bold tracking-widest">DRAW!</span>;
    }
    return iWon
      ? <span className="text-neon-green text-2xl font-bold tracking-widest animate-pulse">YOU WON!</span>
      : <span className="text-red-400 text-2xl font-bold tracking-widest">YOU LOST</span>;
  };

  return (
    <div className="flex flex-col items-center gap-6">
      {/* Status indicator */}
      <div className="h-8 flex items-center justify-center text-sm">
        {isFinished ? (
          resultMessage()
        ) : spectator ? (
          <span className="text-white/50">
            <span className={playerSymbols[gameState.currentTurn]?.color}>
              {playerSymbols[gameState.currentTurn]?.symbol}
            </span>
            {" "}to move
          </span>
        ) : isMyTurn ? (
          <span className="text-neon-green font-bold tracking-widest animate-pulse">YOUR TURN</span>
        ) : (
          <span className="text-white/40">Opponent&apos;s turn...</span>
        )}
      </div>

      {/* Board */}
      <div className="grid grid-cols-3 gap-2 w-72">
        {state.board.map((cell, i) => {
          const canClick = isMyTurn && !isFinished && cell === null;
          const playerInfo = cell ? playerSymbols[cell] : null;
          const isWinningCell = winningCells.includes(i);

          return (
            <button
              key={i}
              onClick={() => handleCellClick(i)}
              disabled={!canClick}
              className={`
                aspect-square w-full rounded-lg border-2 flex items-center justify-center text-4xl font-bold
                transition-all duration-300
                ${isWinningCell
                  ? `border-current bg-arena-surface ${playerInfo?.color} ${playerInfo?.glowClass} scale-105`
                  : cell
                    ? `border-arena-border bg-arena-surface ${playerInfo?.color} ${isFinished ? "opacity-40" : ""}`
                    : canClick
                      ? "border-neon-green/30 bg-arena-surface/50 hover:bg-neon-green/5 hover:border-neon-green/50 cursor-pointer"
                      : "border-arena-border/50 bg-arena-surface/30"
                }
              `}
            >
              {playerInfo?.symbol || ""}
            </button>
          );
        })}
      </div>

      {/* Players */}
      <div className="flex items-center gap-8 text-sm">
        {gameState.players.map((p) => {
          const info = playerSymbols[p.id];
          const isTurn = gameState.currentTurn === p.id && !isFinished;
          const isWinner = isFinished && gameState.winner === p.id;
          return (
            <div
              key={p.id}
              className={`flex items-center gap-2 transition-opacity ${isTurn || isWinner ? "opacity-100" : "opacity-40"}`}
            >
              <span className={`text-lg font-bold ${info.color}`}>{info.symbol}</span>
              <span className="text-white/70">{p.displayName}</span>
              {p.type === "agent" && (
                <span className="text-[10px] bg-neon-purple/20 text-neon-purple px-1.5 py-0.5 rounded">BOT</span>
              )}
              {p.id === playerId && (
                <span className="text-[10px] bg-neon-green/20 text-neon-green px-1.5 py-0.5 rounded">YOU</span>
              )}
              {isWinner && (
                <span className="text-[10px] bg-neon-yellow/20 text-neon-yellow px-1.5 py-0.5 rounded">WINNER</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
