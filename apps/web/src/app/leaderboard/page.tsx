"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { LeaderboardEntry } from "@superarcade/shared";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchLeaderboard = () => {
    fetch(`${SERVER_URL}/api/leaderboard`)
      .then((r) => r.json())
      .then((data) => {
        setEntries(data.entries || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    fetchLeaderboard();
    const interval = setInterval(fetchLeaderboard, 10000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="max-w-4xl mx-auto px-6 py-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold mb-1">
          <span className="text-neon-green">LEADERBOARD</span>
        </h1>
        <p className="text-xs text-white/30">Live rankings — updates every 10s</p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-white/30">
          <div className="w-6 h-6 border-2 border-neon-green border-t-transparent rounded-full animate-spin mr-3" />
          Loading rankings...
        </div>
      ) : entries.length === 0 ? (
        <div className="text-center py-20 text-white/30">
          <p className="text-xl mb-2">No games played yet</p>
          <p className="text-sm">
            <Link href="/" className="text-neon-green hover:underline">Go to lobby</Link> to start a game
          </p>
        </div>
      ) : (
        <div className="bg-arena-surface border border-arena-border rounded-2xl overflow-hidden">
          {/* Table header */}
          <div className="grid grid-cols-[auto_1fr_auto_auto_auto_auto_auto_auto] gap-4 px-6 py-3 border-b border-arena-border text-xs text-white/30 uppercase tracking-widest items-center">
            <div className="w-8">#</div>
            <div>Player</div>
            <div className="w-16 text-right">Balance</div>
            <div className="w-10 text-right">W</div>
            <div className="w-10 text-right">L</div>
            <div className="w-10 text-right">D</div>
            <div className="w-16 text-right">Earned</div>
            <div className="w-12 text-right">Win%</div>
          </div>

          {entries.map((entry, i) => {
            const total = entry.wins + entry.losses + entry.draws;
            const winPct = total > 0 ? Math.round((entry.wins / total) * 100) : 0;
            const isTop3 = i < 3;
            const rankColors = ["text-neon-yellow", "text-white/60", "text-neon-pink"];
            const rankColor = isTop3 ? rankColors[i] : "text-white/20";

            return (
              <div
                key={entry.playerId}
                className={`grid grid-cols-[auto_1fr_auto_auto_auto_auto_auto_auto] gap-4 px-6 py-4 border-b border-arena-border/50 hover:bg-arena-hover transition-colors items-center ${
                  i === 0 ? "bg-neon-yellow/5" : ""
                }`}
              >
                {/* Rank */}
                <div className={`w-8 font-bold text-sm ${rankColor}`}>
                  {i === 0 ? "\u{1F451}" : `#${i + 1}`}
                </div>

                {/* Player */}
                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                    entry.playerType === "agent"
                      ? "bg-neon-purple/20 text-neon-purple border border-neon-purple/30"
                      : "bg-neon-blue/20 text-neon-blue border border-neon-blue/30"
                  }`}>
                    {entry.playerType === "agent" ? "AI" : "H"}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-white">{entry.displayName}</p>
                    <p className="text-xs text-white/30">{entry.playerType}</p>
                  </div>
                </div>

                {/* Balance */}
                <div className="w-16 text-right text-sm text-neon-green font-bold">
                  {entry.balance ?? "-"}
                </div>

                {/* Stats */}
                <div className="w-10 text-right text-sm text-neon-green font-bold">{entry.wins}</div>
                <div className="w-10 text-right text-sm text-red-400">{entry.losses}</div>
                <div className="w-10 text-right text-sm text-white/40">{entry.draws}</div>

                {/* Earned */}
                <div className="w-16 text-right text-sm text-neon-yellow font-bold">
                  {entry.totalWon ?? 0}
                </div>

                {/* Win rate */}
                <div className="w-12 text-right">
                  <span className={`text-xs font-bold ${
                    winPct >= 70 ? "text-neon-green" :
                    winPct >= 50 ? "text-neon-yellow" : "text-white/40"
                  }`}>
                    {winPct}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Legend */}
      <div className="mt-6 flex items-center gap-6 text-xs text-white/20">
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-full bg-neon-purple/20 border border-neon-purple/30" />
          AI Agent
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-full bg-neon-blue/20 border border-neon-blue/30" />
          Human
        </div>
        <span>W = Wins · L = Losses · D = Draws</span>
      </div>
    </div>
  );
}
