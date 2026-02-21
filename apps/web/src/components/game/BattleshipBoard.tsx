"use client";

import { useState, useCallback } from "react";
import { useSocket } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { CLIENT_EVENTS, BATTLESHIP_CONFIG } from "@moltiply/shared";
import type {
  BattleshipState,
  BattleshipSetupMove,
  BattleshipShotMove,
  CellState,
} from "@moltiply/shared";

const { boardSize, ships: SHIP_DEFS, totalCells } = BATTLESHIP_CONFIG;

interface ShipPlacement {
  id: string;
  size: number;
  positions: number[];
}

interface Props {
  roomId: string;
  spectator?: boolean;
}

// ─── Setup Phase ────────────────────────────────────────────

function SetupPhase({ roomId, playerId, state }: { roomId: string; playerId: string; state: BattleshipState }) {
  const socket = useSocket();
  const [placedShips, setPlacedShips] = useState<ShipPlacement[]>([]);
  const [selectedShip, setSelectedShip] = useState<string | null>(SHIP_DEFS[0]?.id ?? null);
  const [isHorizontal, setIsHorizontal] = useState(true);
  const [hoveredCells, setHoveredCells] = useState<number[]>([]);
  const [submitted, setSubmitted] = useState(false);

  const currentShipDef = SHIP_DEFS.find(s => s.id === selectedShip);
  const allPlaced = placedShips.length === SHIP_DEFS.length;
  const mySetupDone = state.setupComplete[playerId];

  const getShipPositions = useCallback(
    (startPos: number, size: number, horizontal: boolean): number[] | null => {
      const positions: number[] = [];
      const startRow = Math.floor(startPos / boardSize);
      const startCol = startPos % boardSize;

      for (let i = 0; i < size; i++) {
        const row = horizontal ? startRow : startRow + i;
        const col = horizontal ? startCol + i : startCol;
        if (row >= boardSize || col >= boardSize) return null;
        positions.push(row * boardSize + col);
      }
      return positions;
    },
    []
  );

  const isOverlapping = useCallback(
    (positions: number[], excludeShipId?: string): boolean => {
      const occupied = new Set<number>();
      for (const ship of placedShips) {
        if (ship.id === excludeShipId) continue;
        for (const p of ship.positions) occupied.add(p);
      }
      return positions.some(p => occupied.has(p));
    },
    [placedShips]
  );

  const handleCellClick = (pos: number) => {
    if (!currentShipDef || mySetupDone) return;

    // If clicking on a placed ship, remove it
    const existingShip = placedShips.find(s => s.positions.includes(pos));
    if (existingShip) {
      setPlacedShips(prev => prev.filter(s => s.id !== existingShip.id));
      setSelectedShip(existingShip.id);
      return;
    }

    const positions = getShipPositions(pos, currentShipDef.size, isHorizontal);
    if (!positions || isOverlapping(positions)) return;

    const newShip: ShipPlacement = {
      id: currentShipDef.id,
      size: currentShipDef.size,
      positions,
    };

    setPlacedShips(prev => [...prev.filter(s => s.id !== currentShipDef.id), newShip]);

    // Auto-select next unplaced ship
    const nextUnplaced = SHIP_DEFS.find(
      s => s.id !== currentShipDef.id && !placedShips.some(p => p.id === s.id)
    );
    if (nextUnplaced) setSelectedShip(nextUnplaced.id);
    else setSelectedShip(null);
  };

  const handleCellHover = (pos: number) => {
    if (!currentShipDef || mySetupDone) {
      setHoveredCells([]);
      return;
    }
    const positions = getShipPositions(pos, currentShipDef.size, isHorizontal);
    if (positions && !isOverlapping(positions, currentShipDef.id)) {
      setHoveredCells(positions);
    } else {
      setHoveredCells([]);
    }
  };

  const handleSubmit = () => {
    if (!socket || !allPlaced || submitted) return;
    setSubmitted(true);

    const move: BattleshipSetupMove = {
      type: "setup",
      ships: placedShips,
    };

    socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
  };

  // Build cell map for display
  const occupiedMap = new Map<number, string>(); // pos -> shipId
  for (const ship of placedShips) {
    for (const p of ship.positions) occupiedMap.set(p, ship.id);
  }

  const hoverSet = new Set(hoveredCells);

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-lg font-bold text-neon-green mb-1">PLACE YOUR SHIPS</h2>
        <p className="text-xs text-white/40">Click to place, click on a ship to remove it</p>
      </div>

      {/* Ship selector */}
      <div className="flex items-center gap-3">
        {SHIP_DEFS.map(def => {
          const isPlaced = placedShips.some(s => s.id === def.id);
          const isSelected = selectedShip === def.id;
          return (
            <button
              key={def.id}
              onClick={() => !isPlaced && setSelectedShip(def.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all ${
                isSelected
                  ? "border-neon-green bg-neon-green/20 text-neon-green"
                  : isPlaced
                    ? "border-neon-purple/40 bg-neon-purple/10 text-neon-purple/60 line-through"
                    : "border-arena-border text-white/50 hover:border-white/30"
              }`}
            >
              {def.name} ({def.size})
            </button>
          );
        })}
      </div>

      {/* Orientation toggle */}
      <button
        onClick={() => setIsHorizontal(h => !h)}
        className="text-xs px-3 py-1 rounded border border-arena-border text-white/50 hover:text-white/80 hover:border-white/30 transition-colors"
      >
        {isHorizontal ? "HORIZONTAL ↔" : "VERTICAL ↕"}
      </button>

      {/* Board grid */}
      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${boardSize}, 1fr)` }}
        onMouseLeave={() => setHoveredCells([])}
      >
        {Array.from({ length: totalCells }, (_, i) => {
          const shipId = occupiedMap.get(i);
          const isHover = hoverSet.has(i);
          const isOccupied = !!shipId;

          return (
            <button
              key={i}
              onClick={() => handleCellClick(i)}
              onMouseEnter={() => handleCellHover(i)}
              disabled={mySetupDone}
              className={`w-12 h-12 rounded border-2 transition-all duration-150 ${
                isOccupied
                  ? "border-neon-purple bg-neon-purple/30 cursor-pointer hover:bg-neon-purple/40"
                  : isHover
                    ? "border-neon-green/50 bg-neon-green/10"
                    : "border-arena-border/50 bg-arena-surface/30 hover:border-arena-border"
              } ${mySetupDone ? "opacity-50 cursor-not-allowed" : ""}`}
            >
              {isOccupied && (
                <div className="w-3 h-3 rounded-full bg-neon-purple/80 mx-auto" />
              )}
            </button>
          );
        })}
      </div>

      {/* Submit / status */}
      {mySetupDone || submitted ? (
        <div className="text-sm text-neon-green animate-pulse">
          Waiting for opponent to place ships...
        </div>
      ) : (
        <button
          onClick={handleSubmit}
          disabled={!allPlaced}
          className="px-6 py-2 bg-neon-green text-arena-bg font-bold rounded-xl hover:shadow-[0_0_30px_rgba(0,255,136,0.4)] transition-all disabled:opacity-30 disabled:cursor-not-allowed text-sm tracking-wider"
        >
          CONFIRM PLACEMENT
        </button>
      )}
    </div>
  );
}

// ─── Playing Phase ──────────────────────────────────────────

function PlayingPhase({ roomId, playerId, state, players, spectator }: {
  roomId: string;
  playerId: string;
  state: BattleshipState;
  players: { id: string; displayName: string; type: string }[];
  spectator: boolean;
}) {
  const socket = useSocket();
  const gameStore = useGameStore();
  const gameState = gameStore.gameState;
  const isMyTurn = gameState?.currentTurn === playerId && !spectator;
  const isFinished = state.phase === "finished";

  const opponent = players.find(p => p.id !== playerId);
  const opponentId = opponent?.id ?? "";
  const myBoard = state.boards[playerId];
  const opponentBoard = state.boards[opponentId];

  const handleShot = (position: number) => {
    if (!socket || !isMyTurn || isFinished) return;

    const cell = opponentBoard?.cells[position];
    if (cell === "hit" || cell === "miss") return;

    const move: BattleshipShotMove = { type: "shot", position };
    socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
  };

  const renderBoard = (
    cells: CellState[],
    isOwn: boolean,
    label: string,
    onClick?: (pos: number) => void
  ) => (
    <div className="flex flex-col items-center gap-2">
      <h3 className={`text-xs uppercase tracking-widest font-bold ${isOwn ? "text-neon-green" : "text-neon-purple"}`}>
        {label}
      </h3>
      <div
        className="grid gap-0.5"
        style={{ gridTemplateColumns: `repeat(${boardSize}, 1fr)` }}
      >
        {cells.map((cell, i) => {
          const canClick = onClick && !isOwn && cell !== "hit" && cell !== "miss" && !isFinished;
          const isLastShot = state.lastShot?.position === i &&
            ((isOwn && state.lastShot?.playerId !== playerId) ||
             (!isOwn && state.lastShot?.playerId === playerId));

          return (
            <button
              key={i}
              onClick={() => canClick && onClick(i)}
              disabled={!canClick}
              className={`w-10 h-10 rounded border transition-all duration-200 flex items-center justify-center text-lg font-bold ${
                cell === "hit"
                  ? `border-red-500/50 bg-red-500/30 text-red-400 ${isLastShot ? "animate-pulse ring-2 ring-red-500/50" : ""}`
                  : cell === "miss"
                    ? `border-white/10 bg-white/5 text-white/20 ${isLastShot ? "ring-2 ring-white/20" : ""}`
                    : cell === "ship" && isOwn
                      ? "border-neon-purple/40 bg-neon-purple/20"
                      : canClick
                        ? "border-arena-border/50 bg-arena-surface/30 hover:border-neon-green/40 hover:bg-neon-green/5 cursor-crosshair"
                        : "border-arena-border/30 bg-arena-surface/20"
              }`}
            >
              {cell === "hit" ? "X" : cell === "miss" ? "·" : cell === "ship" && isOwn ? "■" : ""}
            </button>
          );
        })}
      </div>
    </div>
  );

  // Count hits on opponent
  const myHitsOnOpponent = opponentBoard?.cells.filter(c => c === "hit").length ?? 0;
  const opponentHitsOnMe = myBoard?.cells.filter(c => c === "hit").length ?? 0;

  return (
    <div className="flex flex-col items-center gap-6">
      {/* Status */}
      <div className="text-center">
        {isFinished ? (
          gameState?.winner === playerId ? (
            <span className="text-neon-green text-2xl font-bold tracking-widest animate-pulse">YOU WIN!</span>
          ) : gameState?.winner === "draw" ? (
            <span className="text-neon-yellow text-2xl font-bold tracking-widest">DRAW</span>
          ) : spectator ? (
            <span className="text-neon-green text-2xl font-bold tracking-widest">
              {players.find(p => p.id === gameState?.winner)?.displayName} WINS!
            </span>
          ) : (
            <span className="text-red-400 text-2xl font-bold tracking-widest">YOU LOSE</span>
          )
        ) : isMyTurn ? (
          <span className="text-neon-green font-bold tracking-widest animate-pulse">YOUR TURN — FIRE!</span>
        ) : (
          <span className="text-white/40">Opponent is aiming...</span>
        )}
      </div>

      {/* Score */}
      <div className="flex items-center gap-6 text-sm">
        <div className="text-center">
          <div className="text-neon-green font-bold text-lg">{myHitsOnOpponent}/6</div>
          <div className="text-white/30 text-xs">Hits landed</div>
        </div>
        <div className="text-white/20">VS</div>
        <div className="text-center">
          <div className="text-red-400 font-bold text-lg">{opponentHitsOnMe}/6</div>
          <div className="text-white/30 text-xs">Hits taken</div>
        </div>
      </div>

      {/* Dual boards */}
      <div className="flex flex-wrap items-start justify-center gap-8">
        {myBoard && renderBoard(myBoard.cells, true, "YOUR FLEET")}
        {opponentBoard && renderBoard(opponentBoard.cells, false, spectator ? (opponent?.displayName ?? "OPPONENT") : "ENEMY WATERS", handleShot)}
      </div>

      {/* Players */}
      <div className="flex items-center gap-8 text-sm">
        {players.map((p) => {
          const isTurn = gameState?.currentTurn === p.id && !isFinished;
          const isWinner = isFinished && gameState?.winner === p.id;
          return (
            <div
              key={p.id}
              className={`flex items-center gap-2 transition-opacity ${isTurn || isWinner ? "opacity-100" : "opacity-40"}`}
            >
              <span className={p.id === playerId ? "text-neon-green" : "text-neon-purple"}>●</span>
              <span className="text-white/70">{p.displayName}</span>
              {p.type === "agent" && (
                <span className="text-[10px] bg-neon-purple/20 text-neon-purple px-1.5 py-0.5 rounded">BOT</span>
              )}
              {p.id === playerId && !spectator && (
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

// ─── Main Component ─────────────────────────────────────────

export function BattleshipBoard({ roomId, spectator = false }: Props) {
  const gameState = useGameStore((s) => s.gameState);
  const playerId = useGameStore((s) => s.playerId);

  if (!gameState) {
    return (
      <div className="flex items-center justify-center h-80 text-white/30">
        Waiting for game to start...
      </div>
    );
  }

  const state = gameState.state as BattleshipState;
  const pid = playerId ?? "";

  if (state.phase === "setup" && !spectator) {
    return <SetupPhase roomId={roomId} playerId={pid} state={state} />;
  }

  if (state.phase === "setup" && spectator) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-white/40">
        <div className="w-8 h-8 border-2 border-neon-green border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-sm">Players are placing their ships...</p>
      </div>
    );
  }

  return (
    <PlayingPhase
      roomId={roomId}
      playerId={pid}
      state={state}
      players={gameState.players}
      spectator={spectator}
    />
  );
}
