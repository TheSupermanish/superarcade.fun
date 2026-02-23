"use client";

import { useState, useEffect } from "react";
import { useSocket } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { CLIENT_EVENTS, STELLAR_TESTNET, POKER_CONFIG } from "@moltiply/shared";
import type {
  PokerState,
  PokerCommitMove,
  PokerBetMove,
  PokerRevealMove,
  PokerBetAction,
} from "@moltiply/shared";

// ─── Persistence ─────────────────────────────────────────────

function savePokerPending(data: { card1: number; card2: number; salt: string }) {
  try { sessionStorage.setItem('__poker_pending', JSON.stringify(data)); } catch {}
}
function loadPokerPending(): { card1: number; card2: number; salt: string } | null {
  try {
    const raw = sessionStorage.getItem('__poker_pending');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

// ─── Card Constants ──────────────────────────────────────────

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUIT_SYMBOLS = ["\u2663", "\u2666", "\u2665", "\u2660"];

// ─── Card Component ─────────────────────────────────────────

function PokerCard({ card, faceDown = false, size = "md" }: {
  card: number;
  faceDown?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const dims: Record<string, string> = {
    sm: "w-11 h-16",
    md: "w-14 h-20 sm:w-[60px] sm:h-[84px]",
    lg: "w-20 h-28 md:w-24 md:h-36",
  };
  const txt: Record<string, { rank: string; suit: string }> = {
    sm: { rank: "text-[10px]", suit: "text-sm" },
    md: { rank: "text-xs sm:text-sm", suit: "text-lg sm:text-xl" },
    lg: { rank: "text-base md:text-xl", suit: "text-2xl md:text-3xl" },
  };

  if (faceDown || card < 0) {
    return (
      <div className={`${dims[size]} rounded-lg bg-gradient-to-br from-neon-purple/30 to-[#1a1a40] border-2 border-neon-purple/25 flex items-center justify-center card-shadow`}>
        <span className={`${txt[size].suit} text-neon-purple/40`}>?</span>
      </div>
    );
  }

  const rank = card % 13;
  const suit = Math.floor(card / 13);
  const isRed = suit === 1 || suit === 2;
  const color = isRed ? "text-red-500" : "text-gray-900";

  return (
    <div className={`${dims[size]} rounded-lg bg-white flex flex-col items-center justify-between p-1 sm:p-1.5 card-shadow hover:-translate-y-1 transition-transform`}>
      <div className={`w-full text-left ${txt[size].rank} font-bold ${color} leading-none`}>{RANKS[rank]}</div>
      <div className={`${txt[size].suit} ${color}`}>{SUIT_SYMBOLS[suit]}</div>
      <div className={`w-full text-right ${txt[size].rank} font-bold ${color} leading-none`}>{RANKS[rank]}</div>
    </div>
  );
}

function PlaceholderCard() {
  return (
    <div className="w-14 h-20 sm:w-[60px] sm:h-[84px] rounded-lg bg-[#1a332a] border-2 border-dashed border-[#4a7a6a] opacity-40" />
  );
}

// ─── Props ──────────────────────────────────────────────────

interface Props {
  roomId: string;
  spectator?: boolean;
  onChainVerifications?: Record<string, { txHash: string; circuitId: string }>;
}

// ─── Main Component ─────────────────────────────────────────

export function PokerBoard({ roomId, spectator = false, onChainVerifications }: Props) {
  const gameState = useGameStore((s) => s.gameState);
  const playerId = useGameStore((s) => s.playerId);
  const socket = useSocket();

  const [provingState, setProvingState] = useState<"idle" | "proving" | "done" | "error">("idle");
  const [provingError, setProvingError] = useState<string | null>(null);
  const [commitmentHash, setCommitmentHash] = useState<string | null>(null);
  const [proofTime, setProofTime] = useState<number | null>(null);
  const [raiseAmount, setRaiseAmount] = useState(0);
  const [revealed, setRevealed] = useState(false);

  const state = gameState ? (gameState.state as PokerState) : null;
  const pid = playerId ?? "";
  const myState = state?.players[pid];
  const opponentId = state ? Object.keys(state.players).find((id) => id !== pid) ?? "" : "";
  const opponentState = state?.players[opponentId];
  const opponentName = gameState?.players.find((p) => p.id === opponentId)?.displayName ?? "Opponent";
  const minRaise = state ? state.currentBet + POKER_CONFIG.minRaise : 0;

  // Sync raise slider with minRaise
  useEffect(() => { setRaiseAmount(minRaise); }, [minRaise]);

  // Auto-reveal at showdown
  useEffect(() => {
    if (!socket || revealed || !state || state.phase !== "showdown") return;
    const my = state.players[pid];
    if (!my || my.revealed || my.folded) return;
    const pending = loadPokerPending();
    if (!pending) return;
    const move: PokerRevealMove = { type: "reveal", card1: pending.card1, card2: pending.card2, salt: pending.salt };
    socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
    setRevealed(true);
  }, [socket, roomId, revealed, state?.phase, pid, state]);

  // Loading state
  if (!gameState || !state) {
    return (
      <div className="flex items-center justify-center h-96 text-white/30">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-neon-green border-t-transparent rounded-full animate-spin" />
          <span className="text-sm">Waiting for game to start...</span>
        </div>
      </div>
    );
  }

  // ─── Betting logic ─────

  const isBettingPhase = ["preflop", "flop", "turn", "river"].includes(state.phase);
  const isMyTurn = isBettingPhase && myState && !myState.folded && !myState.hasActed && (() => {
    const isPreflop = state.phase === "preflop";
    if (isPreflop) {
      if (myState.isDealer && !myState.hasActed) return true;
      if (!myState.isDealer && state.players[state.dealerPlayerId]?.hasActed && !myState.hasActed) return true;
    } else {
      if (!myState.isDealer && !myState.hasActed) return true;
      if (myState.isDealer && opponentState?.hasActed && !myState.hasActed) return true;
    }
    return false;
  })();

  const canCheck = myState ? myState.currentBet >= state.currentBet : false;
  const callAmount = myState ? Math.min(state.currentBet - myState.currentBet, myState.chips) : 0;

  const potPresets = myState ? [
    { label: "MIN", value: minRaise },
    { label: "½ POT", value: Math.max(minRaise, Math.floor(state.pot / 2) + myState.currentBet) },
    { label: "POT", value: Math.max(minRaise, state.pot + myState.currentBet) },
    { label: "ALL IN", value: myState.chips + myState.currentBet },
  ] : [];

  // ─── Handlers ─────

  const handleCommit = async () => {
    if (!socket || myState?.committed || !myState) return;
    setProvingState("proving");
    setProvingError(null);
    try {
      // @ts-expect-error -- snarkjs has no type declarations
      const snarkjs = await import("snarkjs");
      // @ts-expect-error -- circomlibjs has no type declarations
      const { buildPoseidon } = await import("circomlibjs");
      const startTime = performance.now();
      const card1 = myState.holeCards[0];
      const card2 = myState.holeCards[1];
      // Guard: if cards are masked (-1), the REST spectator view overwrote our state
      if (card1 < 0 || card2 < 0 || card1 >= 52 || card2 >= 52) {
        console.error("Cannot commit: hole cards not visible", myState.holeCards);
        setProvingError(`Invalid cards: [${card1}, ${card2}]`);
        setProvingState("error");
        return;
      }
      const saltBytes = new Uint8Array(31);
      crypto.getRandomValues(saltBytes);
      let salt = BigInt(0);
      for (const b of saltBytes) salt = (salt << BigInt(8)) | BigInt(b);
      const poseidon = await buildPoseidon();
      const hash = poseidon([BigInt(card1), BigInt(card2), salt]);
      const commitment = poseidon.F.toObject(hash).toString();
      const input = { card1: String(card1), card2: String(card2), salt: salt.toString(), commitment };
      const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, "/zk/hand_commitment.wasm", "/zk/hand_commitment_final.zkey");
      const vkeyRes = await fetch("/zk/hand_commitment_vkey.json");
      const vkey = await vkeyRes.json();
      const valid = await snarkjs.groth16.verify(vkey, publicSignals, proof);
      setProofTime(Math.round(performance.now() - startTime));
      if (!valid) { setProvingError("Proof verification returned false"); setProvingState("error"); return; }
      setCommitmentHash(commitment);
      setProvingState("done");
      savePokerPending({ card1, card2, salt: salt.toString() });
      const move: PokerCommitMove = { type: "commit", commitmentHash: commitment, proof: JSON.stringify(proof) };
      socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
    } catch (err: any) {
      console.error("ZK proof generation failed:", err);
      setProvingError(err?.message || String(err));
      setProvingState("error");
    }
  };

  const submitBet = (action: PokerBetAction, amount?: number) => {
    if (!socket) return;
    const move: PokerBetMove = { type: "bet", action, amount };
    socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
  };

  // ─── Result info ─────

  const winner = gameState.winner;
  const isDraw = winner === "draw";
  const iWon = winner === pid;
  const isFinished = state.phase === "finished";
  const opponentWon = isFinished && !isDraw && !iWon;

  // ─── Spectator: deal phase ─────

  if (spectator && state.phase === "deal") {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-white/40">
        <div className="w-8 h-8 border-2 border-neon-green border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-sm">Players are committing their hands...</p>
      </div>
    );
  }

  // ─── RENDER ───────────────────────────────────────────────

  return (
    <div className="relative flex flex-col min-h-[540px] h-full">

      {/* ══════════════════ OPPONENT SEAT ══════════════════ */}
      <div className="flex flex-col items-center gap-1.5 pt-2 pb-3 shrink-0">
        <div className="relative">
          {/* Active glow */}
          {isBettingPhase && !isMyTurn && !opponentState?.folded && !opponentState?.hasActed && (
            <div className="absolute -inset-1 bg-neon-purple rounded-full blur-sm opacity-60 animate-pulse" />
          )}
          <div className={`relative w-14 h-14 rounded-full flex items-center justify-center border-[3px] transition-colors ${
            opponentState?.folded
              ? "bg-arena-surface border-red-900/50 opacity-40 grayscale"
              : isBettingPhase && !isMyTurn && !opponentState?.hasActed
                ? "bg-neon-purple/20 border-neon-purple"
                : "bg-arena-surface border-arena-border"
          }`}>
            <span className="text-lg font-bold text-white/70">{opponentName[0]?.toUpperCase()}</span>
          </div>
          {/* Chips badge */}
          <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-arena-bg px-2 py-0.5 rounded text-[10px] font-bold border border-arena-border whitespace-nowrap text-white/60">
            ${opponentState?.chips ?? 0}
          </div>
          {/* Fold badge */}
          {opponentState?.folded && (
            <div className="absolute -top-1 -right-2 bg-red-900/80 text-red-200 px-1.5 py-0.5 rounded text-[9px] font-bold border border-red-800">FOLD</div>
          )}
          {/* Dealer button */}
          {opponentState?.isDealer && (
            <div className="absolute -top-1 -left-1 w-5 h-5 bg-white rounded-full flex items-center justify-center text-black font-bold text-[10px] border-2 border-gray-300 shadow-md">D</div>
          )}
        </div>
        <span className="text-[11px] font-bold text-white/40 bg-black/40 px-3 py-0.5 rounded-full">{opponentName}</span>
        {/* Opponent cards — enlarge if they won */}
        <div className={`flex ${opponentWon ? "gap-2 mt-1" : "gap-1.5"}`}>
          <PokerCard card={opponentState?.revealed ? opponentState.holeCards[0] : -1} faceDown={!opponentState?.revealed} size={opponentWon ? "md" : "sm"} />
          <PokerCard card={opponentState?.revealed ? opponentState.holeCards[1] : -1} faceDown={!opponentState?.revealed} size={opponentWon ? "md" : "sm"} />
        </div>
        {/* Opponent bet/action */}
        <div className="h-4 flex items-center gap-2 text-[10px]">
          {opponentState && opponentState.currentBet > 0 && (
            <span className="text-neon-yellow font-bold">Bet: ${opponentState.currentBet}</span>
          )}
          {state.lastAction?.playerId === opponentId && (
            <span className="text-neon-purple font-bold">
              {state.lastAction.action.toUpperCase()}{state.lastAction.amount ? ` $${state.lastAction.amount}` : ""}
            </span>
          )}
        </div>
      </div>

      {/* ══════════════════ FELT TABLE ══════════════════ */}
      <div className="flex-1 flex items-center justify-center px-2 sm:px-4">
        <div className="relative w-full max-w-xl">
          <div className="poker-felt poker-table-shadow rounded-[50px] sm:rounded-[80px] md:rounded-[100px] border-[8px] sm:border-[12px] border-[#252033] py-6 sm:py-8 px-4 sm:px-8 flex flex-col items-center gap-2.5">
            {/* Table branding watermark */}
            <div className="absolute top-1/4 opacity-[0.04] pointer-events-none text-5xl text-white select-none">
              M
            </div>

            {/* Pot */}
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-[8px] sm:text-[9px] font-bold text-white/20 uppercase tracking-[0.2em]">Total Pot</span>
              <div className="bg-black/40 backdrop-blur-sm px-4 sm:px-5 py-1 sm:py-1.5 rounded-full border border-white/10 shadow-lg">
                <span className="text-base sm:text-lg font-bold text-white tracking-tight">${state.pot}</span>
              </div>
            </div>

            {/* Community cards */}
            <div className="flex gap-1 sm:gap-1.5 my-1 sm:my-2">
              {state.communityCards.map((card, i) => (
                <PokerCard key={i} card={card} size="md" />
              ))}
              {Array.from({ length: Math.max(0, 5 - state.communityCards.length) }).map((_, i) => (
                <PlaceholderCard key={`ph-${i}`} />
              ))}
            </div>

            {/* Phase / bet info */}
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-[9px] sm:text-[10px] text-white/15 font-mono uppercase tracking-wider">
                {state.phase === "deal" ? "Dealing" : state.phase === "showdown" ? "Showdown" : state.phase === "finished" ? "Game Over" : state.phase}
              </span>
              {isBettingPhase && state.currentBet > 0 && (
                <span className="text-[9px] text-white/20">Current bet: ${state.currentBet}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════════ PLAYER AREA ══════════════════ */}
      <div className="shrink-0 pt-1 pb-2">
        <div className="flex flex-col items-center gap-3">

          {/* Your hole cards — shrink if you lost, glow if you won */}
          {myState && !spectator && (
            <div className={`flex items-end transition-all cursor-default ${
              opponentWon ? "gap-1.5" : "-space-x-4 hover:-space-x-2"
            } ${isFinished && iWon ? "drop-shadow-[0_0_20px_rgba(0,255,136,0.5)]" : ""}`}>
              <div className={opponentWon ? "" : "transform -rotate-6 origin-bottom-right hover:rotate-0 transition-transform duration-300"}>
                <PokerCard card={myState.holeCards[0]} size={opponentWon ? "sm" : "lg"} />
              </div>
              <div className={opponentWon ? "" : "transform rotate-3 origin-bottom-left hover:rotate-0 transition-transform duration-300 relative z-10"}>
                <PokerCard card={myState.holeCards[1]} size={opponentWon ? "sm" : "lg"} />
              </div>
            </div>
          )}
          {/* Spectator sees card backs */}
          {spectator && (
            <div className="flex items-end gap-2">
              <PokerCard card={-1} faceDown size="lg" />
              <PokerCard card={-1} faceDown size="lg" />
            </div>
          )}

          {/* Player info bar */}
          <div className="flex items-center gap-3 text-xs">
            <span className="text-neon-green font-bold">{spectator ? "SPECTATING" : "YOU"}</span>
            {!spectator && myState && (
              <>
                <span className="text-white/30">${myState.chips}</span>
                {myState.currentBet > 0 && <span className="text-neon-yellow">Bet: ${myState.currentBet}</span>}
                {myState.isDealer && (
                  <span className="bg-white/90 text-black px-1.5 py-0.5 rounded text-[9px] font-bold leading-none">D</span>
                )}
                {myState.folded && <span className="text-red-400 font-bold">FOLDED</span>}
              </>
            )}
          </div>

          {/* ── DEAL: ZK commit controls ── */}
          {state.phase === "deal" && !spectator && (
            <div className="flex flex-col items-center gap-3 w-full max-w-md">
              {!myState?.committed && provingState === "idle" && (
                <button
                  onClick={handleCommit}
                  className="px-8 py-3 bg-neon-green text-arena-bg font-bold rounded-xl hover:shadow-[0_0_30px_rgba(0,255,136,0.4)] transition-all text-sm tracking-wider"
                >
                  COMMIT HAND
                </button>
              )}
              {provingState === "proving" && (
                <div className="flex flex-col items-center gap-2 p-3 rounded-xl border border-neon-green/30 bg-neon-green/5">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-neon-green border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm text-neon-green font-bold tracking-wider">GENERATING ZK PROOF...</span>
                  </div>
                  <p className="text-[10px] text-white/25">Proving cards valid without revealing them</p>
                </div>
              )}
              {provingState === "done" && commitmentHash && (
                <div className="flex flex-col items-center gap-1 p-3 rounded-xl border border-neon-green/40 bg-neon-green/5">
                  <span className="text-neon-green font-bold text-sm">ZK COMMITTED</span>
                  <p className="text-[10px] text-white/30 font-mono">{commitmentHash.slice(0, 12)}...{commitmentHash.slice(-8)}</p>
                  {proofTime && <p className="text-[10px] text-white/15">Groth16 proof in {(proofTime / 1000).toFixed(1)}s</p>}
                  {onChainVerifications?.[pid] && (
                    <a
                      href={`${STELLAR_TESTNET.explorerUrl}/tx/${onChainVerifications[pid].txHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 mt-1 text-[10px] text-neon-green/70 hover:text-neon-green"
                    >
                      <div className="w-1.5 h-1.5 rounded-full bg-neon-green" />
                      Verified on Stellar
                    </a>
                  )}
                </div>
              )}
              {provingState === "error" && (
                <div className="flex flex-col items-center gap-1 p-3 rounded-xl border border-red-500/40 bg-red-500/5">
                  <span className="text-red-400 font-bold text-sm">PROOF FAILED</span>
                  {provingError && <span className="text-red-400/70 text-[10px] max-w-[250px] text-center break-all">{provingError}</span>}
                  <button onClick={() => setProvingState("idle")} className="text-xs text-white/50 underline mt-1">Try again</button>
                </div>
              )}
              {(myState?.committed || provingState === "done") && (
                <div className="flex items-center gap-2 text-[11px]">
                  <div className="w-2 h-2 rounded-full bg-neon-green" />
                  <span className="text-neon-green/70">You committed</span>
                  <span className="text-white/10">|</span>
                  {Object.entries(state.players).some(([id, ps]) => id !== pid && ps.committed) ? (
                    <>
                      <div className="w-2 h-2 rounded-full bg-neon-purple" />
                      <span className="text-neon-purple/70">Opponent committed</span>
                    </>
                  ) : (
                    <>
                      <div className="w-2 h-2 rounded-full bg-white/20 animate-pulse" />
                      <span className="text-white/30">Waiting for opponent...</span>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ── BETTING: action controls ── */}
          {isBettingPhase && isMyTurn && !spectator && !myState?.folded && (
            <div className="flex flex-col items-center gap-3 w-full max-w-lg">
              {/* Raise presets + slider */}
              <div className="w-full bg-arena-surface border border-arena-border p-3 rounded-xl flex flex-wrap items-center gap-2">
                {potPresets.map((preset) => (
                  <button
                    key={preset.label}
                    onClick={() => setRaiseAmount(preset.value)}
                    className={`px-2 sm:px-2.5 py-1 rounded text-[10px] font-bold transition-colors whitespace-nowrap ${
                      raiseAmount === preset.value
                        ? "bg-neon-purple/20 text-neon-purple border border-neon-purple/40"
                        : "bg-arena-hover text-white/40 hover:text-white/60"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                {myState && (
                  <div className="flex-1 min-w-[120px] flex flex-col gap-0.5">
                    <input
                      type="range"
                      min={minRaise}
                      max={myState.chips + myState.currentBet}
                      step={10}
                      value={raiseAmount}
                      onChange={(e) => setRaiseAmount(Number(e.target.value))}
                      className="w-full h-1.5 bg-arena-border rounded-lg appearance-none cursor-pointer accent-neon-purple"
                    />
                    <div className="flex justify-between text-[9px] text-white/20 font-mono px-0.5">
                      <span>${minRaise}</span>
                      <span className="text-neon-purple font-bold">${raiseAmount}</span>
                      <span>${myState.chips + myState.currentBet}</span>
                    </div>
                  </div>
                )}
              </div>
              {/* Action buttons */}
              <div className="flex gap-2 sm:gap-3 w-full">
                <button
                  onClick={() => submitBet("fold")}
                  className="flex-1 h-12 sm:h-14 rounded-xl bg-arena-surface border border-red-900/40 hover:bg-red-900/15 text-white/50 hover:text-red-400 font-bold text-sm sm:text-base transition-all"
                >
                  FOLD
                </button>
                {canCheck ? (
                  <button
                    onClick={() => submitBet("check")}
                    className="flex-1 h-12 sm:h-14 rounded-xl bg-arena-surface border border-green-900/40 hover:bg-green-900/15 text-white/50 hover:text-neon-green font-bold text-sm sm:text-base transition-all"
                  >
                    CHECK
                  </button>
                ) : (
                  <button
                    onClick={() => submitBet("call")}
                    className="flex-1 h-12 sm:h-14 rounded-xl bg-arena-surface border border-green-900/40 hover:bg-green-900/15 text-white/50 hover:text-neon-green font-bold text-sm sm:text-base transition-all"
                  >
                    CALL ${callAmount}
                  </button>
                )}
                <button
                  onClick={() => submitBet("raise", raiseAmount)}
                  disabled={myState != null && raiseAmount > myState.chips + myState.currentBet}
                  className="flex-1 flex-grow h-12 sm:h-14 rounded-xl bg-neon-purple hover:bg-neon-purple/90 text-white font-bold text-sm sm:text-base transition-all shadow-[0_0_20px_rgba(168,85,247,0.3)] hover:shadow-[0_0_30px_rgba(168,85,247,0.5)] disabled:opacity-30 disabled:shadow-none"
                >
                  RAISE ${raiseAmount}
                </button>
              </div>
            </div>
          )}

          {/* BETTING: waiting */}
          {isBettingPhase && !isMyTurn && !myState?.folded && !spectator && (
            <div className="flex items-center gap-2 text-sm text-white/30">
              <div className="w-3 h-3 border-2 border-neon-purple border-t-transparent rounded-full animate-spin" />
              <span>Waiting for opponent...</span>
            </div>
          )}

          {/* SHOWDOWN: reveal status */}
          {state.phase === "showdown" && !spectator && (
            <div className="flex flex-col items-center gap-2">
              <span className="text-sm text-neon-purple font-bold tracking-wider">SHOWDOWN</span>
              <div className="flex items-center gap-2 text-[11px]">
                <div className={`w-2 h-2 rounded-full ${myState?.revealed ? "bg-neon-green" : "bg-white/20 animate-pulse"}`} />
                <span className={myState?.revealed ? "text-neon-green/70" : "text-white/30"}>
                  {myState?.revealed ? "You revealed" : myState?.folded ? "You folded" : "Revealing..."}
                </span>
                <span className="text-white/10">|</span>
                <div className={`w-2 h-2 rounded-full ${opponentState?.revealed ? "bg-neon-purple" : "bg-white/20 animate-pulse"}`} />
                <span className={opponentState?.revealed ? "text-neon-purple/70" : "text-white/30"}>
                  {opponentState?.revealed ? `${opponentName} revealed` : opponentState?.folded ? `${opponentName} folded` : "Waiting..."}
                </span>
              </div>
            </div>
          )}

          {/* FINISHED: result */}
          {state.phase === "finished" && (
            <div className="flex flex-col items-center gap-3 py-2">
              {isDraw ? (
                <h2 className="text-3xl sm:text-5xl font-black text-neon-yellow tracking-widest drop-shadow-[0_0_30px_rgba(250,204,21,0.4)]">SPLIT POT</h2>
              ) : iWon ? (
                <h2 className="text-3xl sm:text-5xl font-black text-neon-green tracking-widest animate-pulse drop-shadow-[0_0_30px_rgba(0,255,136,0.4)]">YOU WIN!</h2>
              ) : spectator ? (
                <h2 className="text-3xl sm:text-5xl font-black text-neon-purple tracking-widest drop-shadow-[0_0_30px_rgba(168,85,247,0.4)]">
                  {gameState.players.find((p) => p.id === winner)?.displayName ?? "Unknown"} WINS
                </h2>
              ) : (
                <h2 className="text-3xl sm:text-5xl font-black text-red-400 tracking-widest drop-shadow-[0_0_30px_rgba(248,113,113,0.4)]">
                  {opponentName} WINS
                </h2>
              )}
              {state.handResult && (
                <span className="text-base sm:text-lg text-neon-yellow font-bold">{state.handResult.winnerHand}</span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
