"use client";

import { useState, useEffect, useRef } from "react";
import { useSocket } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { CLIENT_EVENTS, STELLAR_TESTNET } from "@superarcade/shared";
import type {
  PokerState,
  PokerCommitMove,
  PokerBetMove,
  PokerRevealMove,
  PokerSeedCommitMove,
  PokerSeedRevealMove,
  PokerBetAction,
} from "@superarcade/shared";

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

function saveSeedPending(data: { seed: string; commitment: string }) {
  try { sessionStorage.setItem('__poker_seed_pending', JSON.stringify(data)); } catch {}
}
function loadSeedPending(): { seed: string; commitment: string } | null {
  try {
    const raw = sessionStorage.getItem('__poker_seed_pending');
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

  // Seed phase state
  const [seedState, setSeedState] = useState<"idle" | "proving" | "committed" | "error">("idle");
  const [seedError, setSeedError] = useState<string | null>(null);
  const [seedRevealed, setSeedRevealed] = useState(false);
  const seedProvingRef = useRef(false);
  const [seedCommitmentValue, setSeedCommitmentValue] = useState<string | null>(null);
  const [seedProofTime, setSeedProofTime] = useState<number | null>(null);

  // Seed animation — visual replay of provable randomness steps.
  // Always plays when a poker game has seed activity, ensuring users see
  // each step even when phases transition faster than rendering.
  const [seedAnimPhase, setSeedAnimPhase] = useState<
    'proving' | 'committed' | 'combining' | 'dealt' | 'done' | null
  >(null);
  const seedAnimStarted = useRef(false);

  const state = gameState ? (gameState.state as PokerState) : null;
  const pid = playerId ?? "";
  const myState = state?.players[pid];
  const opponentId = state ? Object.keys(state.players).find((id) => id !== pid) ?? "" : "";
  const opponentState = state?.players[opponentId];
  const opponentName = gameState?.players.find((p) => p.id === opponentId)?.displayName ?? "Opponent";
  const minRaise = state ? state.currentBet + (state.blinds?.big ?? 2) : 0;

  // Sync raise slider with minRaise
  useEffect(() => { setRaiseAmount(minRaise); }, [minRaise]);

  // Auto seed commit during seeding phase
  // Uses a ref to prevent re-entry — setSeedState("proving") would otherwise
  // trigger a cleanup→re-run cycle that cancels the in-flight proof via the
  // closure's `cancelled` flag before the proof finishes.
  useEffect(() => {
    if (!socket || spectator || !state || state.phase !== "seeding") return;
    // Already committed on server
    if (state.seedCommitments?.[pid]) {
      setSeedState("committed");
      return;
    }
    // Already proving or finished — skip
    if (seedState !== "idle" || seedProvingRef.current) return;

    seedProvingRef.current = true;
    setSeedState("proving");
    setSeedError(null);

    (async () => {
      try {
        const startTime = performance.now();
        // @ts-expect-error -- snarkjs has no type declarations
        const snarkjs = await import("snarkjs");
        // @ts-expect-error -- circomlibjs has no type declarations
        const { buildPoseidon } = await import("circomlibjs");

        // Generate random seed (31 bytes to stay in BN254 field)
        const seedBytes = new Uint8Array(31);
        crypto.getRandomValues(seedBytes);
        let seed = BigInt(0);
        for (const b of seedBytes) seed = (seed << BigInt(8)) | BigInt(b);

        const poseidon = await buildPoseidon();
        const hash = poseidon([seed]);
        const commitment = poseidon.F.toObject(hash).toString();

        // Generate Groth16 proof
        const input = { seed: seed.toString(), commitment };
        const { proof, publicSignals } = await snarkjs.groth16.fullProve(
          input,
          "/zk/seed_commitment.wasm",
          "/zk/seed_commitment_final.zkey"
        );

        // Verify locally
        const vkeyRes = await fetch("/zk/seed_commitment_vkey.json");
        const vkey = await vkeyRes.json();
        const valid = await snarkjs.groth16.verify(vkey, publicSignals, proof);
        if (!valid) throw new Error("Seed proof verification failed");

        setSeedProofTime(Math.round(performance.now() - startTime));
        setSeedCommitmentValue(commitment);

        // Save seed for revealing later
        saveSeedPending({ seed: seed.toString(), commitment });
        setSeedState("committed");

        // Submit to server
        const move: PokerSeedCommitMove = {
          type: "seed_commit",
          seedCommitment: commitment,
          proof: JSON.stringify(proof),
        };
        socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
      } catch (err: any) {
        console.error("Seed commitment failed:", err);
        setSeedError(err?.message || String(err));
        setSeedState("error");
      } finally {
        seedProvingRef.current = false;
      }
    })();
  }, [socket, roomId, spectator, state?.phase, pid, seedState, state?.seedCommitments]);

  // Auto seed reveal during revealing phase
  useEffect(() => {
    if (!socket || spectator || seedRevealed || !state || state.phase !== "revealing") return;
    if (state.seedsRevealed?.[pid]) { setSeedRevealed(true); return; }

    const pending = loadSeedPending();
    if (!pending) return;

    const move: PokerSeedRevealMove = { type: "seed_reveal", seed: pending.seed };
    socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
    setSeedRevealed(true);
  }, [socket, roomId, spectator, seedRevealed, state?.phase, pid, state?.seedsRevealed]);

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

  // Start seed animation when game has seed-related activity
  useEffect(() => {
    if (!state || seedAnimStarted.current || spectator) return;
    const hasSeedActivity = state.phase === 'seeding' || state.phase === 'revealing' ||
      !!state.deckSeed || Object.keys(state.seedCommitments ?? {}).length > 0;
    if (hasSeedActivity) {
      seedAnimStarted.current = true;
      setSeedAnimPhase('proving');
    }
  }, [state, spectator]);

  // Auto-advance seed animation steps with minimum display durations
  useEffect(() => {
    if (!seedAnimPhase || seedAnimPhase === 'done') return;
    let delay: number;
    let next: 'proving' | 'committed' | 'combining' | 'dealt' | 'done';
    if (seedAnimPhase === 'proving') { delay = 1500; next = 'committed'; }
    else if (seedAnimPhase === 'committed') { delay = 800; next = 'combining'; }
    else if (seedAnimPhase === 'combining') { delay = 1200; next = 'dealt'; }
    else if (seedAnimPhase === 'dealt') {
      // Wait for real game to progress past seeding before dismissing
      if (state && !['seeding', 'revealing'].includes(state.phase)) {
        delay = 1000; next = 'done';
      } else {
        delay = 10000; next = 'done'; // Safety: dismiss after 10s max
      }
    }
    else return;
    const timer = setTimeout(() => setSeedAnimPhase(next!), delay);
    return () => clearTimeout(timer);
  }, [seedAnimPhase, state?.phase]);

  const showSeedAnim = seedAnimPhase !== null && seedAnimPhase !== 'done';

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

  // ─── Spectator: seed/deal phases ─────

  if (spectator && (state.phase === "seeding" || state.phase === "revealing")) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-white/40">
        <div className="w-8 h-8 border-2 border-neon-purple border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-sm font-bold tracking-wider text-neon-purple/70">
          {state.phase === "seeding" ? "Players generating provable randomness..." : "Combining entropy..."}
        </p>
        <p className="text-[10px] text-white/20 mt-1 max-w-xs text-center">
          {state.phase === "seeding"
            ? "Each player generates a random seed and commits it with a ZK proof"
            : "Seeds are revealed and combined to derive a provably fair deck"}
        </p>

        {/* Step indicator */}
        <div className="flex items-center gap-2 mt-5 text-[9px] text-white/20">
          <div className={`flex items-center gap-1 px-2 py-1 rounded-full border ${
            state.phase === "seeding" ? "border-neon-purple/40 text-neon-purple/70 bg-neon-purple/5" : "border-neon-green/30 text-neon-green/60"
          }`}>
            <span>1. Seed</span>
          </div>
          <span className="text-white/10">&rarr;</span>
          <div className={`flex items-center gap-1 px-2 py-1 rounded-full border ${
            state.phase === "revealing" ? "border-neon-purple/40 text-neon-purple/70 bg-neon-purple/5" : "border-white/10"
          }`}>
            <span>2. Combine</span>
          </div>
          <span className="text-white/10">&rarr;</span>
          <div className="flex items-center gap-1 px-2 py-1 rounded-full border border-white/10">
            <span>3. Deal</span>
          </div>
        </div>

        <div className="flex items-center gap-4 mt-4 text-[11px]">
          {gameState.players.map((p) => {
            const hasCommitted = state.phase === "seeding"
              ? !!state.seedCommitments?.[p.id]
              : !!state.seedsRevealed?.[p.id];
            return (
              <div key={p.id} className="flex items-center gap-1.5">
                <div className={`w-2 h-2 rounded-full ${hasCommitted ? "bg-neon-green" : "bg-white/20 animate-pulse"}`} />
                <span className={hasCommitted ? "text-neon-green/70" : "text-white/30"}>
                  {p.displayName}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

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
            {opponentState?.chips ?? 0} XLM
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
            <span className="text-neon-yellow font-bold">Bet: {opponentState.currentBet} XLM</span>
          )}
          {state.lastAction?.playerId === opponentId && (
            <span className="text-neon-purple font-bold">
              {state.lastAction.action.toUpperCase()}{state.lastAction.amount ? ` ${state.lastAction.amount} XLM` : ""}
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
                <span className="text-base sm:text-lg font-bold text-white tracking-tight">{state.pot} XLM</span>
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
                {state.phase === "seeding" ? "Generating Provable Randomness" : state.phase === "revealing" ? "Combining Player Seeds" : state.phase === "deal" ? "Commit Hand Proofs" : state.phase === "showdown" ? "Showdown" : state.phase === "finished" ? "Game Over" : state.phase}
              </span>
              {isBettingPhase && state.currentBet > 0 && (
                <span className="text-[9px] text-white/20">Current bet: {state.currentBet} XLM</span>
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
                <span className="text-white/30">{myState.chips} XLM</span>
                {myState.currentBet > 0 && <span className="text-neon-yellow">Bet: {myState.currentBet} XLM</span>}
                {myState.isDealer && (
                  <span className="bg-white/90 text-black px-1.5 py-0.5 rounded text-[9px] font-bold leading-none">D</span>
                )}
                {myState.folded && <span className="text-red-400 font-bold">FOLDED</span>}
              </>
            )}
          </div>

          {/* ── SEED ANIMATION: visual replay of provable randomness flow ── */}
          {showSeedAnim && !spectator && (
            <div className="flex flex-col items-center gap-3 w-full max-w-md">
              {/* Step progress indicator */}
              <div className="flex items-center gap-1 text-[9px]">
                {([
                  { key: 'proving', label: 'Seed' },
                  { key: 'committed', label: 'Commit' },
                  { key: 'combining', label: 'Combine' },
                  { key: 'dealt', label: 'Deal' },
                ] as const).map((step, i) => {
                  const order = ['proving', 'committed', 'combining', 'dealt', 'done'] as const;
                  const currentIdx = order.indexOf(seedAnimPhase ?? 'done');
                  const stepIdx = order.indexOf(step.key);
                  const isActive = stepIdx === currentIdx;
                  const isDone = stepIdx < currentIdx;
                  return (
                    <div key={step.key} className="flex items-center gap-1">
                      {i > 0 && <span className="text-white/10 mx-0.5">&rarr;</span>}
                      <span className={`px-2 py-0.5 rounded-full border transition-all duration-300 ${
                        isActive
                          ? 'border-neon-purple/40 text-neon-purple bg-neon-purple/10'
                          : isDone
                            ? 'border-neon-green/30 text-neon-green/60'
                            : 'border-white/10 text-white/20'
                      }`}>{step.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Step content */}
              {seedAnimPhase === 'proving' && (
                <div className="flex flex-col items-center gap-2 p-4 rounded-xl border border-neon-purple/30 bg-neon-purple/5">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-neon-purple border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm text-neon-purple font-bold tracking-wider">GENERATING PROVABLE RANDOMNESS...</span>
                  </div>
                  <div className="flex items-center gap-3 text-[9px] text-white/15 mt-1">
                    <span>1. Random seed</span>
                    <span className="text-white/10">&rarr;</span>
                    <span>2. Poseidon hash</span>
                    <span className="text-white/10">&rarr;</span>
                    <span>3. Groth16 proof</span>
                  </div>
                </div>
              )}
              {seedAnimPhase === 'committed' && (
                <div className="flex flex-col items-center gap-1.5 p-3 rounded-xl border border-neon-green/40 bg-neon-green/5">
                  <span className="text-neon-green font-bold text-sm">SEEDS COMMITTED</span>
                  <span className="text-[10px] text-white/25">Both players locked in random contributions</span>
                </div>
              )}
              {seedAnimPhase === 'combining' && (
                <div className="flex flex-col items-center gap-2 p-4 rounded-xl border border-neon-purple/30 bg-neon-purple/5">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-neon-purple border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm text-neon-purple font-bold tracking-wider">COMBINING ENTROPY...</span>
                  </div>
                  <p className="text-[10px] text-white/25">Deriving provably fair deck from both seeds</p>
                </div>
              )}
              {seedAnimPhase === 'dealt' && (
                <div className="w-full p-3 rounded-xl border border-neon-purple/20 bg-neon-purple/5">
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-neon-green" />
                    <span className="text-[10px] font-bold text-neon-green/80 uppercase tracking-wider">Provable Deck Generated</span>
                  </div>
                  {state?.deckSeed && (
                    <div className="text-[9px] text-neon-green/50 font-mono truncate">
                      Deck seed: {state.deckSeed.slice(0, 20)}...
                    </div>
                  )}
                  <p className="text-[9px] text-white/15 mt-1">
                    Deck shuffled deterministically via Poseidon hash chain
                  </p>
                </div>
              )}
            </div>
          )}

          {/* ── SEEDING: auto-generate + commit seed ── */}
          {state.phase === "seeding" && !spectator && seedAnimPhase === null && (
            <div className="flex flex-col items-center gap-3 w-full max-w-md">
              {seedState === "proving" && (
                <div className="flex flex-col items-center gap-2 p-4 rounded-xl border border-neon-purple/30 bg-neon-purple/5">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-neon-purple border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm text-neon-purple font-bold tracking-wider">GENERATING PROVABLE RANDOMNESS...</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 mt-1">
                    <p className="text-[10px] text-white/25">Creating ZK proof of random seed commitment</p>
                    <div className="flex items-center gap-3 text-[9px] text-white/15 mt-1">
                      <span>1. Generate random seed</span>
                      <span className="text-white/10">&rarr;</span>
                      <span>2. Poseidon hash</span>
                      <span className="text-white/10">&rarr;</span>
                      <span>3. Groth16 proof</span>
                    </div>
                  </div>
                </div>
              )}
              {seedState === "committed" && (
                <div className="flex flex-col items-center gap-1.5 p-3 rounded-xl border border-neon-green/40 bg-neon-green/5">
                  <span className="text-neon-green font-bold text-sm">SEED COMMITTED</span>
                  {seedCommitmentValue && (
                    <p className="text-[10px] text-white/30 font-mono">
                      {seedCommitmentValue.slice(0, 12)}...{seedCommitmentValue.slice(-8)}
                    </p>
                  )}
                  <div className="flex items-center gap-3 text-[10px] text-white/20">
                    <span>Your random contribution is locked in</span>
                    {seedProofTime && (
                      <span className="text-neon-green/40">Groth16 in {(seedProofTime / 1000).toFixed(1)}s</span>
                    )}
                  </div>
                </div>
              )}
              {seedState === "error" && (
                <div className="flex flex-col items-center gap-1 p-3 rounded-xl border border-red-500/40 bg-red-500/5">
                  <span className="text-red-400 font-bold text-sm">SEED PROOF FAILED</span>
                  {seedError && <span className="text-red-400/70 text-[10px] max-w-[250px] text-center break-all">{seedError}</span>}
                  <button onClick={() => setSeedState("idle")} className="text-xs text-white/50 underline mt-1">Retry</button>
                </div>
              )}
              <div className="flex items-center gap-2 text-[11px]">
                <div className={`w-2 h-2 rounded-full ${seedState === "committed" ? "bg-neon-green" : "bg-white/20 animate-pulse"}`} />
                <span className={seedState === "committed" ? "text-neon-green/70" : "text-white/30"}>
                  {seedState === "committed" ? "You committed" : "Generating..."}
                </span>
                <span className="text-white/10">|</span>
                {state.seedCommitments && Object.keys(state.seedCommitments).some(id => id !== pid) ? (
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
            </div>
          )}

          {/* ── REVEALING: auto-reveal seed ── */}
          {state.phase === "revealing" && !spectator && seedAnimPhase === null && (
            <div className="flex flex-col items-center gap-3 w-full max-w-md">
              <div className="flex flex-col items-center gap-2 p-4 rounded-xl border border-neon-purple/30 bg-neon-purple/5">
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-neon-purple border-t-transparent rounded-full animate-spin" />
                  <span className="text-sm text-neon-purple font-bold tracking-wider">COMBINING ENTROPY...</span>
                </div>
                <p className="text-[10px] text-white/25">Revealing seeds to derive provably fair deck</p>
                {seedCommitmentValue && (
                  <p className="text-[9px] text-white/15 font-mono mt-1">
                    Your seed: {seedCommitmentValue.slice(0, 10)}...
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <div className={`w-2 h-2 rounded-full ${seedRevealed || state.seedsRevealed?.[pid] ? "bg-neon-green" : "bg-white/20 animate-pulse"}`} />
                <span className={seedRevealed || state.seedsRevealed?.[pid] ? "text-neon-green/70" : "text-white/30"}>
                  {seedRevealed || state.seedsRevealed?.[pid] ? "You revealed" : "Revealing..."}
                </span>
                <span className="text-white/10">|</span>
                {state.seedsRevealed && Object.keys(state.seedsRevealed).some(id => id !== pid) ? (
                  <>
                    <div className="w-2 h-2 rounded-full bg-neon-purple" />
                    <span className="text-neon-purple/70">Opponent revealed</span>
                  </>
                ) : (
                  <>
                    <div className="w-2 h-2 rounded-full bg-white/20 animate-pulse" />
                    <span className="text-white/30">Waiting for opponent...</span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ── DEAL: provable setup summary + ZK commit controls ── */}
          {state.phase === "deal" && !spectator && !showSeedAnim && (
            <div className="flex flex-col items-center gap-3 w-full max-w-md">
              {/* Provable setup summary */}
              {state.deckSeed && (
                <div className="w-full p-3 rounded-xl border border-neon-purple/20 bg-neon-purple/5">
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-neon-green" />
                    <span className="text-[10px] font-bold text-neon-green/80 uppercase tracking-wider">Provable Deck Generated</span>
                    {seedProofTime && (
                      <span className="ml-auto text-[9px] text-white/15">seed proof: {(seedProofTime / 1000).toFixed(1)}s</span>
                    )}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {seedCommitmentValue && (
                      <div className="text-[9px] text-white/25 font-mono truncate">
                        Your seed: {seedCommitmentValue.slice(0, 16)}...
                      </div>
                    )}
                    <div className="text-[9px] text-neon-green/50 font-mono truncate">
                      Deck seed: {state.deckSeed.slice(0, 20)}...
                    </div>
                    <p className="text-[9px] text-white/15 mt-1">
                      Deck shuffled deterministically from both players&apos; seeds via Poseidon hash chain
                    </p>
                  </div>
                </div>
              )}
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
          {isBettingPhase && isMyTurn && !spectator && !myState?.folded && !showSeedAnim && (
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
                      step={1}
                      value={raiseAmount}
                      onChange={(e) => setRaiseAmount(Number(e.target.value))}
                      className="w-full h-1.5 bg-arena-border rounded-lg appearance-none cursor-pointer accent-neon-purple"
                    />
                    <div className="flex justify-between text-[9px] text-white/20 font-mono px-0.5">
                      <span>{minRaise} XLM</span>
                      <span className="text-neon-purple font-bold">{raiseAmount} XLM</span>
                      <span>{myState.chips + myState.currentBet} XLM</span>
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
                    CALL {callAmount} XLM
                  </button>
                )}
                <button
                  onClick={() => submitBet("raise", raiseAmount)}
                  disabled={myState != null && raiseAmount > myState.chips + myState.currentBet}
                  className="flex-1 flex-grow h-12 sm:h-14 rounded-xl bg-neon-purple hover:bg-neon-purple/90 text-white font-bold text-sm sm:text-base transition-all shadow-[0_0_20px_rgba(168,85,247,0.3)] hover:shadow-[0_0_30px_rgba(168,85,247,0.5)] disabled:opacity-30 disabled:shadow-none"
                >
                  RAISE {raiseAmount} XLM
                </button>
              </div>
            </div>
          )}

          {/* BETTING: waiting */}
          {isBettingPhase && !isMyTurn && !myState?.folded && !spectator && !showSeedAnim && (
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
              {spectator ? (
                isDraw ? (
                  <h2 className="text-3xl sm:text-5xl font-black text-neon-yellow tracking-widest drop-shadow-[0_0_30px_rgba(250,204,21,0.4)]">DRAW!</h2>
                ) : (
                  <h2 className="text-3xl sm:text-5xl font-black text-neon-purple tracking-widest drop-shadow-[0_0_30px_rgba(168,85,247,0.4)]">
                    {gameState.players.find((p) => p.id === winner)?.displayName ?? "Unknown"} WINS!
                  </h2>
                )
              ) : isDraw ? (
                <h2 className="text-3xl sm:text-5xl font-black text-neon-yellow tracking-widest drop-shadow-[0_0_30px_rgba(250,204,21,0.4)]">DRAW!</h2>
              ) : iWon ? (
                <h2 className="text-3xl sm:text-5xl font-black text-neon-green tracking-widest animate-pulse drop-shadow-[0_0_30px_rgba(0,255,136,0.4)]">YOU WON!</h2>
              ) : (
                <h2 className="text-3xl sm:text-5xl font-black text-red-400 tracking-widest drop-shadow-[0_0_30px_rgba(248,113,113,0.4)]">YOU LOST</h2>
              )}
              {state.handResult && (
                <span className="text-base sm:text-lg text-neon-yellow font-bold">{state.handResult.winnerHand}</span>
              )}
              {/* Provable randomness verification */}
              {state.deckSeed && state.seedsRevealed && (
                <div className="mt-2 p-3 rounded-xl border border-neon-purple/20 bg-neon-purple/5 max-w-sm w-full">
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-neon-purple" />
                    <span className="text-[10px] font-bold text-neon-purple/80 uppercase tracking-wider">Provable Randomness</span>
                  </div>
                  {Object.entries(state.seedsRevealed).map(([seedPid, seedVal]) => (
                    <div key={seedPid} className="text-[9px] text-white/30 font-mono truncate">
                      {seedPid === pid ? "You" : opponentName}: {String(seedVal).slice(0, 16)}...
                    </div>
                  ))}
                  <div className="text-[9px] text-neon-green/60 font-mono mt-1 truncate">
                    Deck seed: {state.deckSeed.slice(0, 20)}...
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
