import { nanoid } from 'nanoid';
import type {
  GameState,
  Move,
  Player,
  RPSState,
  RPSCommitMove,
  RPSRevealMove,
  RPSChoice,
  RPSRoundResult,
} from '@superarcade/shared';
import { GAME_TYPES, RPS_CONFIG } from '@superarcade/shared';
import { BaseEngine } from './BaseEngine';

// poseidon hash check – lazy-loaded
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let poseidonInstance: any = null;

async function getPoseidon() {
  if (!poseidonInstance) {
    // @ts-expect-error -- circomlibjs has no type declarations
    const { buildPoseidon } = await import('circomlibjs');
    poseidonInstance = await buildPoseidon();
  }
  return poseidonInstance;
}

/**
 * Determines round winner.
 * Rock(0) beats Scissors(2), Scissors(2) beats Paper(1), Paper(1) beats Rock(0).
 * Returns playerId of winner, or null for draw.
 */
function determineRoundWinner(
  p1Id: string,
  p1Choice: RPSChoice,
  p2Id: string,
  p2Choice: RPSChoice
): string | null {
  if (p1Choice === p2Choice) return null;
  // (winner + 1) % 3 === loser
  if ((p1Choice + 1) % 3 === p2Choice) return p2Id;
  return p1Id;
}

export class RPSEngine extends BaseEngine {
  readonly gameType = GAME_TYPES.RPS;
  readonly minPlayers = 2;
  readonly maxPlayers = 2;
  readonly turnTimeLimit = RPS_CONFIG.commitTimeLimit;

  createInitialState(players: Player[], roomId: string): GameState<RPSState> {
    const committed: Record<string, boolean> = {};
    const commitments: Record<string, string> = {};
    const scores: Record<string, number> = {};
    const revealedChoices: Record<string, RPSChoice> = {};

    for (const p of players) {
      committed[p.id] = false;
      commitments[p.id] = '';
      scores[p.id] = 0;
    }

    return {
      gameId: nanoid(),
      gameType: this.gameType,
      roomId,
      players,
      currentTurn: '', // simultaneous — no specific turn
      state: {
        phase: 'commit',
        bestOf: RPS_CONFIG.bestOf,
        currentRound: 0,
        commitments,
        committed,
        revealedChoices,
        rounds: [],
        scores,
      },
      status: 'active',
      winner: null,
      moveHistory: [],
      turnTimeLimit: RPS_CONFIG.commitTimeLimit,
      turnStartedAt: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  validateMove(gameState: GameState<RPSState>, playerId: string, move: Move): string | null {
    const state = gameState.state;
    if (gameState.status !== 'active') return 'Game is not active';

    const isPlayer = gameState.players.some(p => p.id === playerId);
    if (!isPlayer) return 'Not a player in this game';

    const moveData = move.data as RPSCommitMove | RPSRevealMove;

    if (moveData.type === 'commit') {
      if (state.phase !== 'commit') return 'Not in commit phase';
      if (state.committed[playerId]) return 'You already committed';
      if (!moveData.commitmentHash) return 'Missing commitment hash';
      if (!moveData.proof) return 'Missing ZK proof';
      return null;
    }

    if (moveData.type === 'reveal') {
      if (state.phase !== 'reveal') return 'Not in reveal phase';
      if (playerId in state.revealedChoices) return 'You already revealed';
      const choice = moveData.choice;
      if (choice !== 0 && choice !== 1 && choice !== 2) return 'Invalid choice';
      if (!moveData.salt) return 'Missing salt';
      return null;
    }

    return 'Unknown move type';
  }

  applyMove(gameState: GameState<RPSState>, playerId: string, move: Move): GameState<RPSState> {
    const moveData = move.data as RPSCommitMove | RPSRevealMove;

    if (moveData.type === 'commit') {
      return this.applyCommit(gameState, playerId, moveData, move);
    }
    return this.applyReveal(gameState, playerId, moveData as RPSRevealMove, move);
  }

  private applyCommit(
    gameState: GameState<RPSState>,
    playerId: string,
    commit: RPSCommitMove,
    move: Move
  ): GameState<RPSState> {
    const newState = structuredClone(gameState);
    newState.state.commitments[playerId] = commit.commitmentHash;
    newState.state.committed[playerId] = true;
    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    // Check if both players have committed
    const allCommitted = Object.values(newState.state.committed).every(Boolean);
    if (allCommitted) {
      newState.state.phase = 'reveal';
      newState.turnTimeLimit = RPS_CONFIG.revealTimeLimit;
      newState.turnStartedAt = Date.now();
    }

    return newState;
  }

  private applyReveal(
    gameState: GameState<RPSState>,
    playerId: string,
    reveal: RPSRevealMove,
    move: Move
  ): GameState<RPSState> {
    const newState = structuredClone(gameState);

    // Verify commitment hash matches: Poseidon(choice, salt) === stored hash
    // Note: async verification is done before calling applyMove in the game manager
    // Here we do a synchronous store of the revealed choice
    newState.state.revealedChoices[playerId] = reveal.choice;
    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    // Check if both players have revealed
    const revealedCount = Object.keys(newState.state.revealedChoices).length;
    if (revealedCount === 2) {
      const [p1, p2] = newState.players;
      const p1Choice = newState.state.revealedChoices[p1.id];
      const p2Choice = newState.state.revealedChoices[p2.id];

      const roundWinner = determineRoundWinner(p1.id, p1Choice, p2.id, p2Choice);

      const roundResult: RPSRoundResult = {
        p1Choice,
        p2Choice,
        winner: roundWinner,
      };
      newState.state.rounds.push(roundResult);

      if (roundWinner) {
        newState.state.scores[roundWinner] += 1;
      }

      // Check if someone won best-of-3 (first to 2 wins)
      const winsNeeded = Math.ceil(newState.state.bestOf / 2);
      const gameWinner = Object.entries(newState.state.scores).find(
        ([, wins]) => wins >= winsNeeded
      );

      if (gameWinner) {
        newState.state.phase = 'finished';
        newState.status = 'finished';
        newState.winner = gameWinner[0];
      } else {
        // No winner yet — keep playing until someone reaches 2 wins
        // (draws don't count, so game continues past 3 rounds if needed)
        // Next round — reset to commit phase
        newState.state.currentRound += 1;
        newState.state.phase = 'commit';
        for (const p of newState.players) {
          newState.state.committed[p.id] = false;
          newState.state.commitments[p.id] = '';
        }
        newState.state.revealedChoices = {};
        newState.turnTimeLimit = RPS_CONFIG.commitTimeLimit;
        newState.turnStartedAt = Date.now();
      }
    }

    return newState;
  }

  /**
   * Verify that revealed choice + salt match the committed hash.
   * Called asynchronously before applyMove.
   */
  async verifyReveal(
    commitmentHash: string,
    choice: RPSChoice,
    salt: string
  ): Promise<boolean> {
    try {
      const poseidon = await getPoseidon();
      const hash = poseidon([BigInt(choice), BigInt(salt)]);
      const computed = poseidon.F.toObject(hash).toString();
      return computed === commitmentHash;
    } catch {
      return false;
    }
  }

  checkWinner(gameState: GameState<RPSState>): string | null {
    return gameState.winner ?? null;
  }

  getPlayerView(gameState: GameState<RPSState>, playerId: string): GameState<RPSState> {
    const view = structuredClone(gameState);

    // During commit phase: hide opponent's commitment hash
    if (view.state.phase === 'commit') {
      for (const pid of Object.keys(view.state.commitments)) {
        if (pid !== playerId && view.state.committed[pid]) {
          view.state.commitments[pid] = 'hidden';
        }
      }
    }

    // During reveal phase: hide opponent's choice until both have revealed
    if (view.state.phase === 'reveal') {
      const revealedCount = Object.keys(view.state.revealedChoices).length;
      if (revealedCount < 2) {
        for (const pid of Object.keys(view.state.revealedChoices)) {
          if (pid !== playerId) {
            delete view.state.revealedChoices[pid];
          }
        }
      }
    }

    return view;
  }

  getSpectatorView(gameState: GameState<RPSState>): GameState<RPSState> {
    const view = structuredClone(gameState);

    // Hide all commitments during commit phase
    if (view.state.phase === 'commit') {
      for (const pid of Object.keys(view.state.commitments)) {
        if (view.state.committed[pid]) {
          view.state.commitments[pid] = 'hidden';
        }
      }
    }

    // Hide choices during reveal until both revealed
    if (view.state.phase === 'reveal') {
      const revealedCount = Object.keys(view.state.revealedChoices).length;
      if (revealedCount < 2) {
        view.state.revealedChoices = {};
      }
    }

    return view;
  }

  handleTimeout(state: GameState<RPSState>, playerId: string): GameState<RPSState> {
    const newState = structuredClone(state);
    const otherPlayer = state.players.find(p => p.id !== playerId)!;

    if (newState.state.phase === 'commit') {
      // If one player committed and the other didn't, committed player wins
      const p1Committed = newState.state.committed[state.players[0].id];
      const p2Committed = newState.state.committed[state.players[1].id];

      if (p1Committed && !p2Committed) {
        newState.winner = state.players[0].id;
      } else if (!p1Committed && p2Committed) {
        newState.winner = state.players[1].id;
      } else {
        // Neither committed — draw
        newState.winner = 'draw';
      }
    } else if (newState.state.phase === 'reveal') {
      // If one player revealed and the other didn't, revealed player wins
      const p1Revealed = state.players[0].id in newState.state.revealedChoices;
      const p2Revealed = state.players[1].id in newState.state.revealedChoices;

      if (p1Revealed && !p2Revealed) {
        newState.winner = state.players[0].id;
      } else if (!p1Revealed && p2Revealed) {
        newState.winner = state.players[1].id;
      } else {
        newState.winner = 'draw';
      }
    } else {
      // Fallback: other player wins
      newState.winner = otherPlayer.id;
    }

    newState.state.phase = 'finished';
    newState.status = 'finished';
    return newState;
  }
}
