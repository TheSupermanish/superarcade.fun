"use client";

import { useRef, useEffect } from "react";
import { GAME_TYPES, STELLAR_TESTNET, BATTLESHIP_CONFIG } from "@superarcade/shared";
import type { GameState, RPSState, RPSChoice, BattleshipState, PokerState, PokerBetAction } from "@superarcade/shared";

const RPS_EMOJI: Record<RPSChoice, string> = {
  0: "\u{1FAA8}",
  1: "\u{1F4C4}",
  2: "\u2702\uFE0F",
};

const RPS_NAME: Record<RPSChoice, string> = {
  0: "Rock",
  1: "Paper",
  2: "Scissors",
};

// ─── Log Entry Types ─────────────────────────────────────────

interface LogEntry {
  id: string;
  type: "move" | "zk" | "chain" | "system" | "round";
  icon: string;
  color: string; // tailwind text color class
  label: string;
  detail?: string;
  href?: string;
  timestamp?: number;
}

// ─── Build Log Entries ───────────────────────────────────────

function buildLogEntries(
  gameState: GameState,
  playerId: string,
  onChainVerifications: Record<string, { txHash: string; circuitId: string }>,
): LogEntry[] {
  const entries: LogEntry[] = [];
  const players = gameState.players;

  const pName = (pid: string) => {
    if (pid === playerId) return "You";
    const p = players.find(p => p.id === pid);
    return p?.displayName ?? pid.slice(0, 8);
  };

  const pColor = (pid: string) =>
    pid === playerId ? "text-neon-green" : "text-neon-purple";

  // Game started entry
  entries.push({
    id: "sys-start",
    type: "system",
    icon: "\u25B6",
    color: "text-white/50",
    label: "Game started",
    detail: gameState.gameType === GAME_TYPES.RPS
      ? `Best of ${(gameState.state as RPSState).bestOf}`
      : gameState.gameType === GAME_TYPES.BATTLESHIP
        ? "5\u00D75 board"
        : gameState.gameType === GAME_TYPES.POKER
          ? "Heads-up Hold'em"
          : "3\u00D73 board",
    timestamp: gameState.createdAt,
  });

  // Process moves
  const rpsState = gameState.gameType === GAME_TYPES.RPS
    ? gameState.state as RPSState
    : null;

  for (let moveIdx = 0; moveIdx < gameState.moveHistory.length; moveIdx++) {
    const move = gameState.moveHistory[moveIdx];
    const data = move.data as Record<string, unknown>;
    const name = pName(move.playerId);
    const color = pColor(move.playerId);

    // ─── Poker Moves ───
    if (gameState.gameType === GAME_TYPES.POKER) {
      if (data.type === "seed_commit") {
        entries.push({
          id: `move-${moveIdx}`,
          type: "zk",
          icon: "\u{1F3B2}",
          color,
          label: `${name} committed seed`,
          detail: "Provable randomness",
          timestamp: move.timestamp,
        });
        continue;
      }
      if (data.type === "seed_reveal") {
        entries.push({
          id: `move-${moveIdx}`,
          type: "move",
          icon: "\u{1F331}",
          color,
          label: `${name} revealed seed`,
          detail: "Combining entropy",
          timestamp: move.timestamp,
        });
        continue;
      }
      if (data.type === "commit") {
        entries.push({
          id: `move-${moveIdx}`,
          type: "zk",
          icon: "\u{1F512}",
          color,
          label: `${name} committed hand`,
          detail: "ZK proof verified",
          timestamp: move.timestamp,
        });
        continue;
      }
      if (data.type === "bet") {
        const action = data.action as PokerBetAction;
        const amount = data.amount as number | undefined;
        const icons: Record<string, string> = {
          fold: "\u274C",
          check: "\u2714\uFE0F",
          call: "\u{1F4B0}",
          raise: "\u{1F4B5}",
        };
        entries.push({
          id: `move-${moveIdx}`,
          type: "move",
          icon: icons[action] ?? "\u{1F3B0}",
          color,
          label: `${name} ${action}${action === "raise" ? "d" : action === "call" ? "ed" : action === "check" ? "ed" : "ed"}`,
          detail: amount ? `${amount} XLM` : undefined,
          timestamp: move.timestamp,
        });
        continue;
      }
      if (data.type === "reveal") {
        entries.push({
          id: `move-${moveIdx}`,
          type: "move",
          icon: "\u{1F0CF}",
          color,
          label: `${name} revealed hand`,
          timestamp: move.timestamp,
        });
        continue;
      }
    }

    // ─── RPS Moves ───
    if (data.type === "commit") {
      entries.push({
        id: `move-${moveIdx}`,
        type: "zk",
        icon: "\u{1F512}",
        color,
        label: `${name} committed`,
        detail: "ZK proof verified",
        timestamp: move.timestamp,
      });
    } else if (data.type === "reveal") {
      const choice = data.choice as RPSChoice;
      entries.push({
        id: `move-${moveIdx}`,
        type: "move",
        icon: RPS_EMOJI[choice] ?? "?",
        color,
        label: `${name} revealed`,
        detail: RPS_NAME[choice],
        timestamp: move.timestamp,
      });

      // Check if this reveal completes a round (both revealed)
      // Count reveals for current round: if we have 2 reveals since last round entry
      const revealsInHistory = gameState.moveHistory
        .slice(0, gameState.moveHistory.indexOf(move) + 1)
        .filter(m => (m.data as Record<string, unknown>).type === "reveal").length;

      const roundIndex = Math.floor((revealsInHistory - 1) / 2);
      if (revealsInHistory % 2 === 0 && rpsState && rpsState.rounds[roundIndex]) {
        const round = rpsState.rounds[roundIndex];
        const roundWinner = round.winner;
        const isDraw = roundWinner === null;

        entries.push({
          id: `round-${roundIndex}`,
          type: "round",
          icon: isDraw ? "\u{1F91D}" : "\u{1F3C6}",
          color: isDraw ? "text-neon-yellow" : pColor(roundWinner!),
          label: `Round ${roundIndex + 1}`,
          detail: isDraw ? "Draw" : `${pName(roundWinner!)} wins`,
          timestamp: move.timestamp,
        });
      }
    }
    // ─── Battleship Moves ───
    else if (data.type === "setup") {
      entries.push({
        id: `move-${moveIdx}`,
        type: "zk",
        icon: "\u{1F6A2}",
        color,
        label: `${name} deployed fleet`,
        detail: "Board committed with ZK proof",
        timestamp: move.timestamp,
      });
    } else if (data.type === "shot") {
      const pos = data.position as number;
      const row = Math.floor(pos / BATTLESHIP_CONFIG.boardSize) + 1;
      const col = (pos % BATTLESHIP_CONFIG.boardSize) + 1;

      // Try to determine if it was a hit or miss from board state
      const bState = gameState.state as BattleshipState;
      const targetPlayerId = players.find(p => p.id !== move.playerId)?.id;
      const targetBoard = targetPlayerId ? bState.boards[targetPlayerId] : null;
      const cellState = targetBoard?.cells[pos];
      const isHit = cellState === "hit";
      const isMiss = cellState === "miss";

      entries.push({
        id: `move-${moveIdx}`,
        type: "move",
        icon: isHit ? "\u{1F4A5}" : isMiss ? "\u{1F30A}" : "\u{1F3AF}",
        color,
        label: `${name} fired`,
        detail: `(${row},${col})${isHit ? " \u2014 HIT" : isMiss ? " \u2014 miss" : ""}`,
        timestamp: move.timestamp,
      });
    }
    // ─── TicTacToe Moves ───
    else if (typeof data.position === "number") {
      const pos = data.position as number;
      const row = Math.floor(pos / 3) + 1;
      const col = (pos % 3) + 1;
      const playerIdx = players.findIndex(p => p.id === move.playerId);
      const symbol = playerIdx === 0 ? "X" : "O";

      entries.push({
        id: `move-${moveIdx}`,
        type: "move",
        icon: symbol,
        color,
        label: `${name} played`,
        detail: `${symbol} at (${row},${col})`,
        timestamp: move.timestamp,
      });
    }
  }

  // On-chain verifications
  for (const [pid, { txHash, circuitId }] of Object.entries(onChainVerifications)) {
    entries.push({
      id: `chain-${pid}`,
      type: "chain",
      icon: "\u26D3",
      color: "text-neon-green",
      label: `${pName(pid)} verified on-chain`,
      detail: `${circuitId} \u2022 ${txHash.slice(0, 8)}...`,
      href: `${STELLAR_TESTNET.explorerUrl}/tx/${txHash}`,
    });
  }

  // Game finished
  if (gameState.status === "finished") {
    const winner = gameState.winner;
    if (winner === "draw") {
      entries.push({
        id: "sys-end",
        type: "system",
        icon: "\u{1F91D}",
        color: "text-neon-yellow",
        label: "Game ended",
        detail: "Draw",
      });
    } else if (winner) {
      entries.push({
        id: "sys-end",
        type: "system",
        icon: "\u{1F3C6}",
        color: pColor(winner),
        label: "Game ended",
        detail: `${pName(winner)} wins!`,
      });
    }
  }

  return entries;
}

// ─── Component ───────────────────────────────────────────────

interface Props {
  gameState: GameState;
  playerId: string;
  onChainVerifications: Record<string, { txHash: string; circuitId: string }>;
}

export function GameActivityLog({ gameState, playerId, onChainVerifications }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const entries = buildLogEntries(gameState, playerId, onChainVerifications);

  // Auto-scroll to bottom when new entries appear
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries.length]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-arena-border">
        <div className="w-1.5 h-1.5 rounded-full bg-neon-green animate-pulse" />
        <h3 className="text-[11px] uppercase tracking-widest font-bold text-white/50">
          Activity Log
        </h3>
        <span className="ml-auto text-[10px] text-white/20 tabular-nums">
          {entries.length}
        </span>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-2 space-y-1 scrollbar-thin"
      >
        {entries.length === 0 ? (
          <div className="flex items-center justify-center h-full text-white/20 text-xs">
            Waiting for activity...
          </div>
        ) : (
          entries.map((entry) => (
            <LogEntryRow key={entry.id} entry={entry} />
          ))
        )}
      </div>
    </div>
  );
}

function LogEntryRow({ entry }: { entry: LogEntry }) {
  const typeBg = {
    move: "bg-arena-bg",
    zk: "bg-neon-green/5",
    chain: "bg-neon-green/10",
    system: "bg-white/[0.02]",
    round: "bg-neon-yellow/5",
  }[entry.type];

  const content = (
    <div
      className={`flex items-start gap-2 px-2 py-1.5 rounded-lg ${typeBg} ${
        entry.href ? "hover:bg-white/5 cursor-pointer transition-colors" : ""
      }`}
    >
      <span className="text-sm leading-none mt-0.5 shrink-0 w-5 text-center">{entry.icon}</span>
      <div className="flex-1 min-w-0">
        <div className={`text-[11px] font-medium ${entry.color} leading-tight`}>
          {entry.label}
        </div>
        {entry.detail && (
          <div className="text-[10px] text-white/30 leading-tight mt-0.5 truncate">
            {entry.detail}
          </div>
        )}
      </div>
      {entry.type === "chain" && (
        <div className="w-1.5 h-1.5 rounded-full bg-neon-green shrink-0 mt-1.5" />
      )}
    </div>
  );

  if (entry.href) {
    return (
      <a href={entry.href} target="_blank" rel="noopener noreferrer">
        {content}
      </a>
    );
  }

  return content;
}
