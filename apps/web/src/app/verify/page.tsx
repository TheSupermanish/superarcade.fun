"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { STELLAR_TESTNET, GAME_TYPES } from "@superarcade/shared";
import { useStellarWallet } from "@/hooks/useStellarWallet";

interface ZkProof {
  playerId: string;
  circuitId: string;
  commitmentHash: string;
  txHash: string;
}

interface PlayerAddress {
  playerId: string;
  address: string;
}

interface GameResult {
  roomId: string;
  gameType: string;
  players: { playerId: string; displayName: string; playerType: string }[];
  winner: string | null;
  wagerAmount: number;
  potSize: number;
  platformFee: number;
  payouts: { playerId: string; amount: number; type: "win" | "refund" | "fee" }[];
  moveCount: number;
  stellarSessionId?: number;
  startGameTxHash?: string;
  endGameTxHash?: string;
  duration: number;
  zkProofs: ZkProof[];
  playerAddresses: PlayerAddress[];
  createdAt: string;
}

type GameSummary = Pick<
  GameResult,
  "roomId" | "gameType" | "players" | "winner" | "wagerAmount" | "potSize" | "duration" | "zkProofs" | "createdAt"
>;

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";

const CIRCUIT_LABELS: Record<string, string> = {
  choice: "Choice Commitment",
  board: "Board Commitment",
  hand: "Hand Commitment",
  seed: "Seed Commitment",
};

const CIRCUIT_EXPLAINERS: Record<string, string> = {
  choice:
    "Each player commits to their choice (Rock, Paper, or Scissors) before seeing the opponent's move. The ZK proof mathematically guarantees the committed choice wasn't changed after the fact — no cheating possible.",
  board:
    "Each player commits to their ship placement before the game begins. The ZK proof verifies the board follows the rules (correct ship sizes, within bounds) without revealing positions to the opponent.",
  hand:
    "Each player commits to their selected cards before the reveal phase. The ZK proof ensures the chosen cards were locked in before seeing opponent's selections — preventing last-second switches.",
  seed:
    "Both players contribute a secret random seed before cards are dealt. The ZK proof verifies each player's seed was committed honestly, ensuring the combined shuffle is truly random and neither player could manipulate the deck.",
};

const GAME_TYPE_LABELS: Record<string, string> = {
  [GAME_TYPES.TIC_TAC_TOE]: "Tic-Tac-Toe",
  [GAME_TYPES.RPS]: "ZK RPS",
  [GAME_TYPES.BATTLESHIP]: "ZK Battleship",
  [GAME_TYPES.POKER]: "ZK Poker",
};

function TxLink({ label, hash }: { label: string; hash: string }) {
  return (
    <a
      href={`${STELLAR_TESTNET.explorerUrl}/tx/${hash}`}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-2 px-3 py-2 rounded-lg border border-arena-border hover:border-neon-green/30 hover:bg-neon-green/5 transition-all group"
    >
      <div className="w-1.5 h-1.5 rounded-full bg-neon-green shrink-0" />
      <span className="text-xs text-white/50 group-hover:text-neon-green transition-colors">
        {label}
      </span>
      <span className="ml-auto text-[10px] font-mono text-white/20 group-hover:text-white/40 transition-colors">
        {hash.slice(0, 8)}...{hash.slice(-6)}
      </span>
      <svg
        className="w-3 h-3 text-white/20 group-hover:text-neon-green transition-colors shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
        />
      </svg>
    </a>
  );
}

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${secs}s`;
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function GameRow({ game, onClick }: { game: GameSummary; onClick: () => void }) {
  const winnerPlayer = game.winner && game.winner !== "draw"
    ? game.players.find((p) => p.playerId === game.winner)
    : null;
  const hasZk = game.zkProofs && game.zkProofs.length > 0;

  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-arena-bg border border-arena-border hover:border-neon-green/20 hover:bg-neon-green/[0.02] transition-all text-left group"
    >
      {/* Game type */}
      <span className="shrink-0 px-2 py-1 rounded-lg bg-neon-green/10 text-neon-green text-[10px] font-bold border border-neon-green/20">
        {GAME_TYPE_LABELS[game.gameType] ?? game.gameType}
      </span>

      {/* Players + outcome */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-white/60 truncate">{game.players[0]?.displayName}</span>
          <span className="text-white/20">vs</span>
          <span className="text-white/60 truncate">{game.players[1]?.displayName ?? "?"}</span>
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          {winnerPlayer && (
            <span className="text-[10px] text-neon-green/60">
              {winnerPlayer.displayName} won
            </span>
          )}
          {game.winner === "draw" && (
            <span className="text-[10px] text-neon-yellow/60">Draw</span>
          )}
          {game.wagerAmount > 0 && (
            <span className="text-[10px] text-neon-yellow font-bold">
              {game.wagerAmount} XLM
            </span>
          )}
        </div>
      </div>

      {/* ZK badge */}
      {hasZk && (
        <span className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-neon-green/10 text-neon-green border border-neon-green/20">
          <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          ZK
        </span>
      )}

      {/* Time */}
      <span className="shrink-0 text-[10px] text-white/20">{timeAgo(game.createdAt)}</span>

      {/* Arrow */}
      <svg className="w-3.5 h-3.5 text-white/10 group-hover:text-neon-green/40 transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<div className="max-w-3xl mx-auto px-6 py-8 text-white/30">Loading...</div>}>
      <VerifyContent />
    </Suspense>
  );
}

function VerifyContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { address } = useStellarWallet();
  const [query, setQuery] = useState(searchParams.get("roomId") ?? "");
  const [result, setResult] = useState<GameResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  // Recent games + player history
  const [recentGames, setRecentGames] = useState<GameSummary[]>([]);
  const [playerGames, setPlayerGames] = useState<GameSummary[]>([]);
  const [historyTab, setHistoryTab] = useState<"recent" | "mine">("recent");

  const fetchResult = useCallback(async (roomId: string) => {
    if (!roomId.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setSearched(true);
    try {
      const res = await fetch(`${SERVER_URL}/api/games/${encodeURIComponent(roomId.trim())}/verify`);
      if (res.status === 404) {
        setError("No game found with this Room ID");
        return;
      }
      if (!res.ok) {
        setError("Failed to fetch game data");
        return;
      }
      const data = await res.json();
      setResult(data);
    } catch {
      setError("Could not connect to server");
    } finally {
      setLoading(false);
    }
  }, []);

  // Auto-fetch if roomId is in URL
  useEffect(() => {
    const roomId = searchParams.get("roomId");
    if (roomId) {
      setQuery(roomId);
      fetchResult(roomId);
    }
  }, [searchParams, fetchResult]);

  // Fetch recent games on mount
  useEffect(() => {
    fetch(`${SERVER_URL}/api/games/recent`)
      .then((r) => r.json())
      .then((data) => setRecentGames(data.games ?? []))
      .catch(() => {});
  }, []);

  // Fetch player game history when wallet is connected
  useEffect(() => {
    if (!address) {
      setPlayerGames([]);
      return;
    }
    fetch(`${SERVER_URL}/api/games/player/${encodeURIComponent(address)}/history`)
      .then((r) => r.json())
      .then((data) => setPlayerGames(data.games ?? []))
      .catch(() => {});
  }, [address]);

  const selectGame = (roomId: string) => {
    setQuery(roomId);
    fetchResult(roomId);
    // Update URL without full navigation
    window.history.replaceState(null, "", `/verify?roomId=${roomId}`);
  };

  const clearResult = () => {
    setResult(null);
    setSearched(false);
    setError(null);
    setQuery("");
    window.history.replaceState(null, "", "/verify");
  };

  const playerName = (playerId: string) => {
    const p = result?.players.find((pl) => pl.playerId === playerId);
    return p?.displayName ?? playerId.slice(0, 8);
  };

  const playerAddr = (playerId: string) => {
    return result?.playerAddresses?.find((pa) => pa.playerId === playerId)?.address;
  };

  const hasZkProofs = result?.zkProofs && result.zkProofs.length > 0;
  const zkGameTypes: string[] = [GAME_TYPES.RPS, GAME_TYPES.BATTLESHIP, GAME_TYPES.POKER];
  const isZkGameType = result ? zkGameTypes.includes(result.gameType) : false;
  const uniqueCircuits = result?.zkProofs
    ? [...new Set(result.zkProofs.map((p) => p.circuitId))]
    : [];

  const showHistory = !searched && !loading;
  const hasPlayerGames = playerGames.length > 0;

  return (
    <div className="max-w-3xl mx-auto px-6 py-8">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neon-green/10 border border-neon-green/20">
            <svg
              className="w-5 h-5 text-neon-green"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Game Verification</h1>
            <p className="text-xs text-white/30">
              Verify any game was played fairly with on-chain ZK proofs
            </p>
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="mb-6">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") fetchResult(query);
            }}
            placeholder="Enter Room ID..."
            className="flex-1 px-4 py-3 rounded-xl bg-arena-surface border border-arena-border text-sm text-white placeholder:text-white/20 focus:outline-none focus:border-neon-green/40 transition-colors"
          />
          {searched && (
            <button
              onClick={clearResult}
              className="px-3 py-3 rounded-xl bg-arena-surface border border-arena-border text-white/40 hover:text-white hover:border-white/20 transition-all"
              title="Clear"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
          <button
            onClick={() => fetchResult(query)}
            disabled={loading || !query.trim()}
            className="px-5 py-3 rounded-xl bg-neon-green/10 text-neon-green border border-neon-green/20 text-sm font-bold hover:bg-neon-green/20 transition-all disabled:opacity-30"
          >
            {loading ? (
              <div className="w-4 h-4 border-2 border-neon-green/30 border-t-neon-green rounded-full animate-spin" />
            ) : (
              "Verify"
            )}
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && searched && (
        <div className="rounded-xl bg-arena-surface border border-arena-border p-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 border border-red-500/20 mx-auto mb-4">
            <svg className="w-5 h-5 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </div>
          <p className="text-sm text-white/50">{error}</p>
        </div>
      )}

      {/* Game history — shown before any search */}
      {showHistory && (
        <div>
          {/* Tabs */}
          {hasPlayerGames && (
            <div className="flex gap-1 mb-4">
              <button
                onClick={() => setHistoryTab("recent")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  historyTab === "recent"
                    ? "bg-neon-green/10 text-neon-green border border-neon-green/20"
                    : "text-white/30 hover:text-white/50 border border-transparent"
                }`}
              >
                Recent Games
              </button>
              <button
                onClick={() => setHistoryTab("mine")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  historyTab === "mine"
                    ? "bg-neon-green/10 text-neon-green border border-neon-green/20"
                    : "text-white/30 hover:text-white/50 border border-transparent"
                }`}
              >
                Your Games
              </button>
            </div>
          )}

          {/* Game list */}
          {(() => {
            const games = historyTab === "mine" && hasPlayerGames ? playerGames : recentGames;
            if (games.length === 0) {
              return (
                <div className="rounded-xl bg-arena-surface border border-arena-border p-12 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-neon-green/5 border border-neon-green/10 mx-auto mb-4">
                    <svg
                      className="w-7 h-7 text-neon-green/40"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <path d="M9 12l2 2 4-4" />
                    </svg>
                  </div>
                  <p className="text-sm text-white/40 mb-1">No completed games yet</p>
                  <p className="text-xs text-white/20">
                    Play a game and come back to verify it was fair
                  </p>
                </div>
              );
            }
            return (
              <div className="flex flex-col gap-2">
                {!hasPlayerGames && (
                  <p className="text-[10px] uppercase tracking-widest text-white/20 px-1 mb-1">
                    Recent Games
                  </p>
                )}
                {games.map((game) => (
                  <GameRow
                    key={game.roomId}
                    game={game}
                    onClick={() => selectGame(game.roomId)}
                  />
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* Detailed result */}
      {result && (
        <div className="flex flex-col gap-5">
          {/* Section 1: Game Summary */}
          <section className="rounded-xl bg-arena-surface border border-arena-border p-5">
            <h2 className="text-[10px] uppercase tracking-widest text-white/30 mb-4">
              Game Summary
            </h2>

            {/* Game type badge */}
            <div className="flex items-center gap-3 mb-5">
              <span className="px-3 py-1.5 rounded-lg bg-neon-green/10 border border-neon-green/20 text-neon-green text-xs font-bold">
                {GAME_TYPE_LABELS[result.gameType] ?? result.gameType}
              </span>
              <span className="text-xs text-white/20">Room: {result.roomId}</span>
            </div>

            {/* VS Layout */}
            <div className="flex items-center gap-4 mb-5">
              {result.players.map((player, i) => {
                const addr = playerAddr(player.playerId);
                const isWinner =
                  result.winner && result.winner !== "draw" && result.winner === player.playerId;
                const isDraw = result.winner === "draw";
                return (
                  <div key={i} className="flex-1">
                    <div
                      className={`rounded-xl p-4 border ${
                        isWinner
                          ? "bg-neon-green/5 border-neon-green/30"
                          : isDraw
                          ? "bg-neon-yellow/5 border-neon-yellow/20"
                          : "bg-arena-bg border-arena-border"
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <div
                          className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold ${
                            player.playerType === "agent"
                              ? "bg-neon-purple/20 text-neon-purple ring-1 ring-neon-purple/30"
                              : "bg-neon-green/20 text-neon-green ring-1 ring-neon-green/30"
                          }`}
                        >
                          {player.playerType === "agent" ? "AI" : "P" + (i + 1)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">
                            {player.displayName}
                          </p>
                          {addr && (
                            <p className="text-[10px] font-mono text-white/20 truncate">
                              {addr.slice(0, 6)}...{addr.slice(-4)}
                            </p>
                          )}
                        </div>
                      </div>
                      {isWinner && (
                        <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-bold bg-neon-green/20 text-neon-green border border-neon-green/30">
                          WINNER
                        </span>
                      )}
                      {isDraw && (
                        <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-bold bg-neon-yellow/20 text-neon-yellow border border-neon-yellow/30">
                          DRAW
                        </span>
                      )}
                      {!isWinner && !isDraw && result.winner && (
                        <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/20 text-red-400 border border-red-500/30">
                          LOST
                        </span>
                      )}
                    </div>
                    {i === 0 && result.players.length > 1 && (
                      <div className="flex justify-center -my-2 relative z-10">
                        <span className="text-xs font-bold text-white/20 bg-arena-surface px-2">
                          VS
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Meta */}
            <div className="flex flex-wrap gap-4 text-xs text-white/30">
              <span>
                Duration: <span className="text-white/50">{formatDuration(result.duration)}</span>
              </span>
              <span>
                Moves: <span className="text-white/50">{result.moveCount}</span>
              </span>
              <span>
                Played:{" "}
                <span className="text-white/50">
                  {new Date(result.createdAt).toLocaleDateString(undefined, {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </span>
            </div>
          </section>

          {/* Section 2: Financial Settlement */}
          {result.wagerAmount > 0 && (
            <section className="rounded-xl bg-arena-surface border border-neon-green/20 p-5">
              <h2 className="text-[10px] uppercase tracking-widest text-neon-green/60 mb-4">
                Financial Settlement
              </h2>

              <div className="flex flex-wrap gap-4 mb-4 text-xs">
                <div className="flex flex-col gap-1">
                  <span className="text-white/30">Wager per player</span>
                  <span className="text-white font-bold">{result.wagerAmount} XLM</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-white/30">Total pot</span>
                  <span className="text-neon-yellow font-bold">{result.potSize} XLM</span>
                </div>
                {result.platformFee > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-white/30">Platform fee (5%)</span>
                    <span className="text-white/50 font-bold">{result.platformFee} XLM</span>
                  </div>
                )}
              </div>

              {/* Payout breakdown */}
              <div className="flex flex-wrap gap-2">
                {result.payouts
                  .filter((p) => p.type !== "fee")
                  .map((payout, i) => (
                    <div
                      key={i}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                        payout.type === "win"
                          ? "bg-neon-green/10 border-neon-green/30 text-neon-green"
                          : payout.type === "refund"
                          ? "bg-neon-yellow/10 border-neon-yellow/30 text-neon-yellow"
                          : "bg-red-500/10 border-red-500/30 text-red-400"
                      }`}
                    >
                      <span className="text-sm font-medium">{playerName(payout.playerId)}</span>
                      <span className="text-xs font-bold">
                        {payout.type === "win" ? "+" : ""}
                        {payout.amount} XLM
                      </span>
                      <span className="text-[10px] opacity-60 uppercase">{payout.type}</span>
                    </div>
                  ))}
                {/* Show losers */}
                {result.winner && result.winner !== "draw" && (
                  <>
                    {result.players
                      .filter((p) => p.playerId !== result.winner)
                      .map((loser, i) => (
                        <div
                          key={`l-${i}`}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-red-500/10 border-red-500/30 text-red-400"
                        >
                          <span className="text-sm font-medium">{loser.displayName}</span>
                          <span className="text-xs font-bold">-{result.wagerAmount} XLM</span>
                          <span className="text-[10px] opacity-60">LOST</span>
                        </div>
                      ))}
                  </>
                )}
              </div>
            </section>
          )}

          {/* Section 3: On-Chain Transactions */}
          {(result.startGameTxHash || result.endGameTxHash) && (
            <section className="rounded-xl bg-arena-surface border border-arena-border p-5">
              <h2 className="text-[10px] uppercase tracking-widest text-white/30 mb-4">
                On-Chain Transactions
              </h2>
              <div className="flex flex-col gap-2 mb-4">
                {result.startGameTxHash && (
                  <TxLink label="Escrow Start" hash={result.startGameTxHash} />
                )}
                {result.endGameTxHash && (
                  <TxLink label="Escrow Settled" hash={result.endGameTxHash} />
                )}
              </div>
              <div className="flex flex-wrap gap-3 text-[10px] text-white/20">
                <span>
                  Game Hub:{" "}
                  <a
                    href={`${STELLAR_TESTNET.explorerUrl}/contract/${STELLAR_TESTNET.gameHubContractId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono hover:text-neon-green transition-colors"
                  >
                    {STELLAR_TESTNET.gameHubContractId.slice(0, 8)}...
                  </a>
                </span>
                <span>
                  ZK Verifier:{" "}
                  <a
                    href={`${STELLAR_TESTNET.explorerUrl}/contract/${STELLAR_TESTNET.zkVerifierContractId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono hover:text-neon-green transition-colors"
                  >
                    {STELLAR_TESTNET.zkVerifierContractId.slice(0, 8)}...
                  </a>
                </span>
              </div>
            </section>
          )}

          {/* Section 4: ZK Proof Verifications */}
          {hasZkProofs ? (
            <section className="rounded-xl bg-gradient-to-b from-neon-green/5 to-arena-surface border border-neon-green/20 p-5">
              <div className="flex items-center gap-2 mb-4">
                <svg
                  className="w-4 h-4 text-neon-green"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
                <h2 className="text-[10px] uppercase tracking-widest text-neon-green/60">
                  ZK Proof Verifications
                </h2>
              </div>
              <div className="flex flex-col gap-3">
                {result.zkProofs.map((proof, i) => (
                  <div
                    key={i}
                    className="rounded-xl bg-arena-bg border border-arena-border p-4"
                  >
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">
                          {playerName(proof.playerId)}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white/5 text-white/40 border border-white/10">
                          {CIRCUIT_LABELS[proof.circuitId] ?? proof.circuitId}
                        </span>
                      </div>
                      <span className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-neon-green/10 text-neon-green border border-neon-green/20">
                        <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        Verified On-Chain
                      </span>
                    </div>
                    <div className="mb-3">
                      <p className="text-[10px] text-white/20 mb-1">Commitment Hash</p>
                      <p className="text-[11px] font-mono text-white/40 break-all leading-relaxed">
                        {proof.commitmentHash}
                      </p>
                    </div>
                    <div className="mb-3">
                      <p className="text-[10px] text-white/20 mb-1">Verifier Contract</p>
                      <a
                        href={`${STELLAR_TESTNET.explorerUrl}/contract/${STELLAR_TESTNET.zkVerifierContractId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-mono text-white/30 hover:text-neon-green transition-colors"
                      >
                        {STELLAR_TESTNET.zkVerifierContractId}
                      </a>
                    </div>
                    <TxLink label="Verification Tx" hash={proof.txHash} />
                  </div>
                ))}
              </div>
            </section>
          ) : searched && result && isZkGameType ? (
            <section className="rounded-xl bg-arena-surface border border-arena-border p-5 text-center">
              <p className="text-sm text-white/40">
                No ZK proof data recorded for this game. This game may have been played before
                on-chain proof verification was enabled.
              </p>
            </section>
          ) : searched && result && !isZkGameType ? (
            <section className="rounded-xl bg-arena-surface border border-arena-border p-5 text-center">
              <p className="text-sm text-white/40">
                This game type does not use ZK proofs. Only RPS, Battleship, and Poker games
                generate cryptographic commitments.
              </p>
            </section>
          ) : null}

          {/* Section 5: What This Proves */}
          {hasZkProofs && uniqueCircuits.length > 0 && (
            <section className="rounded-xl bg-arena-surface border border-arena-border p-5">
              <h2 className="text-[10px] uppercase tracking-widest text-white/30 mb-4">
                What This Proves
              </h2>
              <div className="flex flex-col gap-4 mb-6">
                {uniqueCircuits.map((circuitId) => (
                  <div key={circuitId}>
                    <h3 className="text-sm font-bold text-white mb-1">
                      {CIRCUIT_LABELS[circuitId] ?? circuitId}
                    </h3>
                    <p className="text-xs text-white/40 leading-relaxed">
                      {CIRCUIT_EXPLAINERS[circuitId] ??
                        "This circuit verifies a cryptographic commitment was made honestly."}
                    </p>
                  </div>
                ))}
              </div>

              {/* How to verify independently */}
              <div className="border-t border-arena-border pt-4">
                <h3 className="text-xs font-bold text-white mb-3">How to Verify Independently</h3>
                <ol className="flex flex-col gap-2.5 text-xs text-white/40 leading-relaxed list-decimal list-inside">
                  <li>
                    <span className="text-white/50">Click any &quot;Verification Tx&quot; link above</span> — this opens the transaction on Stellar Explorer
                  </li>
                  <li>
                    <span className="text-white/50">Check the invoked contract</span> — confirm it matches the ZK Verifier contract:
                    <span className="font-mono text-[10px] text-white/30 ml-1 break-all">{STELLAR_TESTNET.zkVerifierContractId}</span>
                  </li>
                  <li>
                    <span className="text-white/50">Check the transaction succeeded</span> — a successful tx means the on-chain Groth16 verifier mathematically confirmed the proof is valid. If the proof were invalid, the contract would reject it and the tx would fail.
                  </li>
                  <li>
                    <span className="text-white/50">Match the commitment hash</span> — the commitment hash in the tx args should match the one shown on this page. This links the on-chain proof to this specific game move.
                  </li>
                </ol>
                <p className="mt-3 text-[10px] text-white/20 leading-relaxed">
                  The ZK verifier contract is open source and deployed immutably on Stellar. It uses Groth16 proof verification — the same cryptographic scheme used in Zcash and Ethereum rollups. No one, including the platform, can forge a valid proof.
                </p>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
