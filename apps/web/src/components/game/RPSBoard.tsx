"use client";

import { useState, useCallback, useRef, useEffect } from "react";
// useRef still used by lastRoundCountRef
import { useSocket } from "@/lib/socket";
import { useGameStore } from "@/hooks/useGameStore";
import { CLIENT_EVENTS, STELLAR_TESTNET } from "@moltiply/shared";
import type { RPSState, RPSCommitMove, RPSRevealMove, RPSChoice } from "@moltiply/shared";

const CHOICE_LABELS: Record<RPSChoice, { emoji: string; name: string }> = {
  0: { emoji: "\u{1FAA8}", name: "ROCK" },
  1: { emoji: "\u{1F4C4}", name: "PAPER" },
  2: { emoji: "\u2702\uFE0F", name: "SCISSORS" },
};

// Persist pending reveal data in sessionStorage so it survives page refreshes
function savePendingReveal(data: { choice: RPSChoice; salt: string }) {
  try { sessionStorage.setItem('__rps_pending', JSON.stringify(data)); } catch {}
}
function loadPendingReveal(): { choice: RPSChoice; salt: string } | null {
  try {
    const raw = sessionStorage.getItem('__rps_pending');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function clearPendingReveal() {
  try { sessionStorage.removeItem('__rps_pending'); } catch {}
}

interface Props {
  roomId: string;
  spectator?: boolean;
  onChainVerifications?: Record<string, { txHash: string; circuitId: string }>;
}

// ─── Commit Phase ────────────────────────────────────────────

function CommitPhase({ roomId, playerId, state, onChainVerifications }: {
  roomId: string;
  playerId: string;
  state: RPSState;
  onChainVerifications?: Record<string, { txHash: string; circuitId: string }>;
}) {
  const socket = useSocket();
  const [selected, setSelected] = useState<RPSChoice | null>(null);
  const [provingState, setProvingState] = useState<'idle' | 'proving' | 'done' | 'error'>('idle');
  const [commitmentHash, setCommitmentHash] = useState<string | null>(null);
  const [proofTime, setProofTime] = useState<number | null>(null);

  const myCommitted = state.committed[playerId];
  const opponentCommitted = Object.entries(state.committed).some(
    ([pid, v]) => pid !== playerId && v
  );

  const handleCommit = async (choice: RPSChoice) => {
    if (!socket || myCommitted) return;
    setSelected(choice);
    setProvingState('proving');

    try {
      // @ts-expect-error -- snarkjs has no type declarations
      const snarkjs = await import('snarkjs');
      // @ts-expect-error -- circomlibjs has no type declarations
      const { buildPoseidon } = await import('circomlibjs');

      const startTime = performance.now();

      // Generate random salt
      const saltBytes = new Uint8Array(31);
      crypto.getRandomValues(saltBytes);
      let salt = BigInt(0);
      for (const b of saltBytes) {
        salt = (salt << BigInt(8)) | BigInt(b);
      }

      // Compute Poseidon commitment: Poseidon(choice, salt)
      const poseidon = await buildPoseidon();
      const hash = poseidon([BigInt(choice), salt]);
      const commitment = poseidon.F.toObject(hash).toString();

      // Generate Groth16 proof
      const circuitInput = {
        choice: String(choice),
        salt: salt.toString(),
        commitment,
      };

      const { proof, publicSignals } = await snarkjs.groth16.fullProve(
        circuitInput,
        '/zk/choice_commitment.wasm',
        '/zk/choice_commitment_final.zkey'
      );

      // Verify locally
      const vkeyRes = await fetch('/zk/choice_commitment_vkey.json');
      const vkey = await vkeyRes.json();
      const valid = await snarkjs.groth16.verify(vkey, publicSignals, proof);

      const elapsed = Math.round(performance.now() - startTime);
      setProofTime(elapsed);

      if (!valid) {
        setProvingState('error');
        return;
      }

      setCommitmentHash(commitment);
      setProvingState('done');

      // Store choice + salt for auto-reveal later (persisted in sessionStorage)
      savePendingReveal({ choice, salt: salt.toString() });

      // Submit commitment
      const move: RPSCommitMove = {
        type: 'commit',
        commitmentHash: commitment,
        proof: JSON.stringify(proof),
      };
      socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
    } catch (err) {
      console.error('ZK proof generation failed:', err);
      setProvingState('error');
    }
  };

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-lg font-bold text-neon-green mb-1">
          ROUND {state.currentRound + 1} — CHOOSE YOUR WEAPON
        </h2>
        <p className="text-xs text-white/40">
          Your choice is hidden with a ZK commitment until both players reveal
        </p>
      </div>

      {/* Score display */}
      {state.rounds.length > 0 && <ScoreBar state={state} playerId={playerId} />}

      {/* Choice buttons */}
      {!myCommitted && provingState !== 'proving' && provingState !== 'done' && (
        <div className="flex items-center gap-4">
          {([0, 1, 2] as RPSChoice[]).map(choice => (
            <button
              key={choice}
              onClick={() => handleCommit(choice)}
              className={`flex flex-col items-center gap-2 px-6 py-5 rounded-2xl border-2 transition-all duration-200 hover:scale-105 active:scale-95 ${
                selected === choice
                  ? "border-neon-green bg-neon-green/20 shadow-[0_0_30px_rgba(0,255,136,0.3)]"
                  : "border-arena-border bg-arena-surface/50 hover:border-neon-green/40 hover:bg-neon-green/5"
              }`}
            >
              <span className="text-4xl">{CHOICE_LABELS[choice].emoji}</span>
              <span className="text-xs font-bold tracking-widest text-white/70">
                {CHOICE_LABELS[choice].name}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* ZK Proof Status */}
      {provingState === 'proving' && (
        <div className="flex flex-col items-center gap-2 p-4 rounded-xl border border-neon-green/30 bg-neon-green/5">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 border-2 border-neon-green border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-neon-green font-bold tracking-wider">GENERATING ZK PROOF...</span>
          </div>
          <p className="text-xs text-white/30">Proving your choice is valid without revealing it</p>
        </div>
      )}

      {provingState === 'done' && commitmentHash && (
        <div className="flex flex-col items-center gap-1 p-3 rounded-xl border border-neon-green/40 bg-neon-green/5">
          <div className="flex items-center gap-2">
            <span className="text-neon-green font-bold text-sm">ZK COMMITTED</span>
          </div>
          <p className="text-[10px] text-white/40 font-mono break-all max-w-xs text-center">
            {commitmentHash.slice(0, 12)}...{commitmentHash.slice(-8)}
          </p>
          {proofTime && (
            <p className="text-[10px] text-white/20">Groth16 proof in {(proofTime / 1000).toFixed(1)}s</p>
          )}
          {onChainVerifications?.[playerId] ? (
            <a
              href={`${STELLAR_TESTNET.explorerUrl}/tx/${onChainVerifications[playerId].txHash}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 mt-1 text-[10px] text-neon-green/80 hover:text-neon-green transition-colors"
            >
              <div className="w-1.5 h-1.5 rounded-full bg-neon-green" />
              Verified on Stellar
              <span className="font-mono text-white/20">{onChainVerifications[playerId].txHash.slice(0, 8)}...</span>
            </a>
          ) : (
            <p className="text-[10px] text-white/15 mt-1">Pending on-chain verification...</p>
          )}
        </div>
      )}

      {provingState === 'error' && (
        <div className="flex flex-col items-center gap-1 p-3 rounded-xl border border-red-500/40 bg-red-500/5">
          <span className="text-red-400 font-bold text-sm">PROOF FAILED</span>
          <button
            onClick={() => { setProvingState('idle'); setSelected(null); }}
            className="text-xs text-white/50 underline mt-1"
          >
            Try again
          </button>
        </div>
      )}

      {/* Waiting status */}
      {(myCommitted || provingState === 'done') && (
        <div className="flex items-center gap-3 text-sm">
          <div className="w-2 h-2 rounded-full bg-neon-green" />
          <span className="text-neon-green/80">You committed</span>
          <span className="text-white/20">|</span>
          {opponentCommitted ? (
            <>
              <div className="w-2 h-2 rounded-full bg-neon-purple" />
              <span className="text-neon-purple/80">Opponent committed</span>
            </>
          ) : (
            <>
              <div className="w-2 h-2 rounded-full bg-white/20 animate-pulse" />
              <span className="text-white/40">Waiting for opponent...</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Reveal Phase ────────────────────────────────────────────

function RevealPhase({ roomId, playerId, state }: {
  roomId: string;
  playerId: string;
  state: RPSState;
}) {
  const socket = useSocket();
  const [revealed, setRevealed] = useState(false);

  const myRevealed = playerId in state.revealedChoices;
  const opponentId = Object.keys(state.committed).find(pid => pid !== playerId) ?? '';
  const opponentRevealed = opponentId in state.revealedChoices;

  // Auto-reveal on mount using stored choice + salt
  useEffect(() => {
    if (!socket || revealed || myRevealed) return;

    const pending = loadPendingReveal();
    if (!pending) return;

    const move: RPSRevealMove = {
      type: 'reveal',
      choice: pending.choice,
      salt: pending.salt,
    };

    socket.emit(CLIENT_EVENTS.GAME_MOVE, { roomId, data: move });
    setRevealed(true);
  }, [socket, roomId, revealed, myRevealed]);

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="text-center">
        <h2 className="text-lg font-bold text-neon-purple mb-1">REVEALING CHOICES...</h2>
        <p className="text-xs text-white/40">Both players committed — now revealing</p>
      </div>

      {state.rounds.length > 0 && <ScoreBar state={state} playerId={playerId} />}

      <div className="flex items-center gap-6">
        <div className="flex flex-col items-center gap-2">
          <div className={`w-16 h-16 rounded-2xl border-2 flex items-center justify-center ${
            myRevealed ? "border-neon-green bg-neon-green/10" : "border-neon-green/30 bg-neon-green/5"
          }`}>
            {myRevealed ? (
              <span className="text-3xl">{CHOICE_LABELS[state.revealedChoices[playerId]].emoji}</span>
            ) : (
              <div className="w-5 h-5 border-2 border-neon-green border-t-transparent rounded-full animate-spin" />
            )}
          </div>
          <span className="text-xs text-neon-green font-bold">YOU</span>
        </div>

        <span className="text-white/20 text-lg font-bold">VS</span>

        <div className="flex flex-col items-center gap-2">
          <div className={`w-16 h-16 rounded-2xl border-2 flex items-center justify-center ${
            opponentRevealed ? "border-neon-purple bg-neon-purple/10" : "border-neon-purple/30 bg-neon-purple/5"
          }`}>
            {opponentRevealed ? (
              <span className="text-3xl">{CHOICE_LABELS[state.revealedChoices[opponentId]].emoji}</span>
            ) : (
              <div className="w-5 h-5 border-2 border-neon-purple border-t-transparent rounded-full animate-spin" />
            )}
          </div>
          <span className="text-xs text-neon-purple font-bold">OPPONENT</span>
        </div>
      </div>
    </div>
  );
}

// ─── Round Result Display ────────────────────────────────────

function RoundResult({ state, playerId, onNext }: {
  state: RPSState;
  playerId: string;
  onNext: () => void;
}) {
  const lastRound = state.rounds[state.rounds.length - 1];
  const players = Object.keys(state.scores);
  const isP1 = players[0] === playerId;
  const myChoice = isP1 ? lastRound.p1Choice : lastRound.p2Choice;
  const opChoice = isP1 ? lastRound.p2Choice : lastRound.p1Choice;

  const iWon = lastRound.winner === playerId;
  const isDraw = lastRound.winner === null;

  // Auto-proceed after 3 seconds
  useEffect(() => {
    const timer = setTimeout(onNext, 3000);
    return () => clearTimeout(timer);
  }, [onNext]);

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="text-center">
        {isDraw ? (
          <h2 className="text-2xl font-bold text-yellow-400 tracking-widest">DRAW!</h2>
        ) : iWon ? (
          <h2 className="text-2xl font-bold text-neon-green tracking-widest animate-pulse">YOU WIN THE ROUND!</h2>
        ) : (
          <h2 className="text-2xl font-bold text-red-400 tracking-widest">YOU LOSE THE ROUND</h2>
        )}
      </div>

      <div className="flex items-center gap-8">
        <div className="flex flex-col items-center gap-2">
          <div className={`w-20 h-20 rounded-2xl border-2 flex items-center justify-center ${
            iWon ? "border-neon-green bg-neon-green/20" : isDraw ? "border-yellow-400 bg-yellow-400/10" : "border-red-400 bg-red-400/10"
          }`}>
            <span className="text-4xl">{CHOICE_LABELS[myChoice].emoji}</span>
          </div>
          <span className="text-xs font-bold text-neon-green">{CHOICE_LABELS[myChoice].name}</span>
        </div>

        <span className="text-white/30 text-2xl font-bold">VS</span>

        <div className="flex flex-col items-center gap-2">
          <div className={`w-20 h-20 rounded-2xl border-2 flex items-center justify-center ${
            !iWon && !isDraw ? "border-neon-purple bg-neon-purple/20" : isDraw ? "border-yellow-400 bg-yellow-400/10" : "border-red-400 bg-red-400/10"
          }`}>
            <span className="text-4xl">{CHOICE_LABELS[opChoice].emoji}</span>
          </div>
          <span className="text-xs font-bold text-neon-purple">{CHOICE_LABELS[opChoice].name}</span>
        </div>
      </div>

      <ScoreBar state={state} playerId={playerId} />

      <div className="text-xs text-white/30 animate-pulse">Next round starting...</div>
    </div>
  );
}

// ─── Score Bar ───────────────────────────────────────────────

function ScoreBar({ state, playerId }: { state: RPSState; playerId: string }) {
  const players = Object.keys(state.scores);
  const myScore = state.scores[playerId] ?? 0;
  const opScore = players.find(p => p !== playerId)
    ? state.scores[players.find(p => p !== playerId)!] ?? 0
    : 0;
  const winsNeeded = Math.ceil(state.bestOf / 2);

  return (
    <div className="flex items-center gap-4 px-4 py-2 rounded-xl border border-arena-border bg-arena-surface/50">
      <div className="flex items-center gap-2">
        <span className="text-neon-green font-bold text-lg">{myScore}</span>
        <div className="flex gap-1">
          {Array.from({ length: winsNeeded }, (_, i) => (
            <div key={i} className={`w-2 h-2 rounded-full ${i < myScore ? "bg-neon-green" : "bg-arena-border"}`} />
          ))}
        </div>
      </div>
      <span className="text-white/20 text-xs font-bold">SCORE</span>
      <div className="flex items-center gap-2">
        <div className="flex gap-1">
          {Array.from({ length: winsNeeded }, (_, i) => (
            <div key={i} className={`w-2 h-2 rounded-full ${i < opScore ? "bg-neon-purple" : "bg-arena-border"}`} />
          ))}
        </div>
        <span className="text-neon-purple font-bold text-lg">{opScore}</span>
      </div>
    </div>
  );
}

// ─── Finished State ──────────────────────────────────────────

function GameFinished({ state, playerId, players, spectator }: {
  state: RPSState;
  playerId: string;
  players: { id: string; displayName: string }[];
  spectator: boolean;
}) {
  const gameState = useGameStore((s) => s.gameState);
  const winner = gameState?.winner;
  const isDraw = winner === 'draw';
  const iWon = !spectator && winner === playerId;
  const winnerName = players.find(p => p.id === winner)?.displayName;

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="text-center">
        {isDraw ? (
          <h2 className="text-3xl font-bold text-yellow-400 tracking-widest">DRAW!</h2>
        ) : spectator ? (
          <h2 className="text-3xl font-bold text-neon-green tracking-widest">
            {winnerName ? `${winnerName} WINS!` : "GAME OVER"}
          </h2>
        ) : iWon ? (
          <h2 className="text-3xl font-bold text-neon-green tracking-widest animate-pulse">YOU WIN!</h2>
        ) : (
          <h2 className="text-3xl font-bold text-red-400 tracking-widest">
            {winnerName ? `${winnerName} WINS!` : "YOU LOSE"}
          </h2>
        )}
      </div>

      <ScoreBar state={state} playerId={playerId} />

      {/* Round history */}
      <div className="flex flex-col gap-2 w-full max-w-xs">
        {state.rounds.map((round, i) => {
          const isP1 = Object.keys(state.scores)[0] === playerId;
          const myC = isP1 ? round.p1Choice : round.p2Choice;
          const opC = isP1 ? round.p2Choice : round.p1Choice;
          const rWon = round.winner === playerId;
          const rDraw = round.winner === null;

          return (
            <div key={i} className={`flex items-center justify-between px-3 py-2 rounded-lg border ${
              rWon ? "border-neon-green/30 bg-neon-green/5" : rDraw ? "border-yellow-400/30 bg-yellow-400/5" : "border-red-400/30 bg-red-400/5"
            }`}>
              <span className="text-xs text-white/40">Round {i + 1}</span>
              <div className="flex items-center gap-2">
                <span className="text-lg">{CHOICE_LABELS[myC].emoji}</span>
                <span className="text-xs text-white/20">vs</span>
                <span className="text-lg">{CHOICE_LABELS[opC].emoji}</span>
              </div>
              <span className={`text-xs font-bold ${
                rWon ? "text-neon-green" : rDraw ? "text-yellow-400" : "text-red-400"
              }`}>
                {rWon ? "W" : rDraw ? "D" : "L"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────

export function RPSBoard({ roomId, spectator = false, onChainVerifications }: Props) {
  const gameState = useGameStore((s) => s.gameState);
  const playerId = useGameStore((s) => s.playerId);
  const [showingResult, setShowingResult] = useState(false);
  const lastRoundCountRef = useRef(0);

  if (!gameState) {
    return (
      <div className="flex items-center justify-center h-80 text-white/30">
        Waiting for game to start...
      </div>
    );
  }

  const state = gameState.state as RPSState;
  const pid = playerId ?? "";

  // Show round result for 3 seconds when a new round completes
  useEffect(() => {
    if (state.rounds.length > lastRoundCountRef.current && state.phase !== 'finished') {
      setShowingResult(true);
      lastRoundCountRef.current = state.rounds.length;
    }
  }, [state.rounds.length, state.phase]);

  const handleResultDone = useCallback(() => {
    setShowingResult(false);
    // Clean up pending reveal data for next round
    clearPendingReveal();
  }, []);

  if (spectator) {
    if (state.phase === 'commit') {
      return (
        <div className="flex flex-col items-center justify-center py-20 text-white/40">
          <div className="w-8 h-8 border-2 border-neon-green border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-sm">Players are making their choices...</p>
          <p className="text-xs text-white/20 mt-1">Round {state.currentRound + 1} of {state.bestOf}</p>
          {state.rounds.length > 0 && (
            <div className="mt-4">
              <ScoreBar state={state} playerId={gameState.players[0]?.id ?? ""} />
            </div>
          )}
        </div>
      );
    }
    if (state.phase === 'reveal') {
      return (
        <div className="flex flex-col items-center justify-center py-20 text-white/40">
          <div className="w-8 h-8 border-2 border-neon-purple border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-sm">Players are revealing choices...</p>
        </div>
      );
    }
  }

  if (state.phase === 'finished') {
    return (
      <GameFinished
        state={state}
        playerId={pid}
        players={gameState.players}
        spectator={spectator}
      />
    );
  }

  // Show round result between rounds
  if (showingResult && state.rounds.length > 0) {
    return (
      <RoundResult
        state={state}
        playerId={pid}
        onNext={handleResultDone}
      />
    );
  }

  if (state.phase === 'commit') {
    return (
      <CommitPhase
        roomId={roomId}
        playerId={pid}
        state={state}
        onChainVerifications={onChainVerifications}
      />
    );
  }

  if (state.phase === 'reveal') {
    return (
      <RevealPhase
        roomId={roomId}
        playerId={pid}
        state={state}
      />
    );
  }

  return null;
}
