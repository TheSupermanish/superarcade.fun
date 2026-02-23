import { nanoid } from 'nanoid';
import type {
  GameState,
  Move,
  Player,
  PokerState,
  PokerPlayerState,
  PokerPhase,
  PokerCommitMove,
  PokerBetMove,
  PokerRevealMove,
  PokerSeedCommitMove,
  PokerSeedRevealMove,
  PokerBetAction,
} from '@superarcade/shared';
import { GAME_TYPES, POKER_CONFIG } from '@superarcade/shared';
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

// ─── Card Utilities ─────────────────────────────────────────

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const HAND_RANKINGS = [
  'High Card',
  'One Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
  'Royal Flush',
] as const;

function cardRank(card: number): number {
  return card % 13; // 0=2, 1=3, ..., 12=A
}

function cardSuit(card: number): number {
  return Math.floor(card / 13); // 0=clubs, 1=diamonds, 2=hearts, 3=spades
}

function cardName(card: number): string {
  const suits = ['c', 'd', 'h', 's'];
  return `${RANKS[cardRank(card)]}${suits[cardSuit(card)]}`;
}

// ─── Hand Evaluation ────────────────────────────────────────

interface HandRank {
  ranking: number; // 0-9 (index into HAND_RANKINGS)
  tiebreakers: number[]; // for comparing same-ranking hands
  name: string;
}

function evaluate5(cards: number[]): HandRank {
  const ranks = cards.map(cardRank).sort((a, b) => b - a);
  const suits = cards.map(cardSuit);

  const isFlush = suits.every(s => s === suits[0]);

  // Check straight (accounting for A-low: A,2,3,4,5)
  let isStraight = false;
  let straightHigh = ranks[0];

  const uniqueRanks = [...new Set(ranks)];
  if (uniqueRanks.length === 5) {
    if (ranks[0] - ranks[4] === 4) {
      isStraight = true;
      straightHigh = ranks[0];
    } else if (ranks[0] === 12 && ranks[1] === 3 && ranks[2] === 2 && ranks[3] === 1 && ranks[4] === 0) {
      // A-2-3-4-5 (wheel)
      isStraight = true;
      straightHigh = 3; // 5-high straight
    }
  }

  // Count rank occurrences
  const counts: Record<number, number> = {};
  for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
  const groups = Object.entries(counts)
    .map(([rank, count]) => ({ rank: Number(rank), count }))
    .sort((a, b) => b.count - a.count || b.rank - a.rank);

  if (isStraight && isFlush) {
    if (straightHigh === 12) {
      return { ranking: 9, tiebreakers: [straightHigh], name: 'Royal Flush' };
    }
    return { ranking: 8, tiebreakers: [straightHigh], name: 'Straight Flush' };
  }

  if (groups[0].count === 4) {
    return {
      ranking: 7,
      tiebreakers: [groups[0].rank, groups[1].rank],
      name: 'Four of a Kind',
    };
  }

  if (groups[0].count === 3 && groups[1].count === 2) {
    return {
      ranking: 6,
      tiebreakers: [groups[0].rank, groups[1].rank],
      name: 'Full House',
    };
  }

  if (isFlush) {
    return { ranking: 5, tiebreakers: ranks, name: 'Flush' };
  }

  if (isStraight) {
    return { ranking: 4, tiebreakers: [straightHigh], name: 'Straight' };
  }

  if (groups[0].count === 3) {
    const kickers = groups.slice(1).map(g => g.rank).sort((a, b) => b - a);
    return {
      ranking: 3,
      tiebreakers: [groups[0].rank, ...kickers],
      name: 'Three of a Kind',
    };
  }

  if (groups[0].count === 2 && groups[1].count === 2) {
    const pairs = [groups[0].rank, groups[1].rank].sort((a, b) => b - a);
    const kicker = groups[2].rank;
    return {
      ranking: 2,
      tiebreakers: [...pairs, kicker],
      name: 'Two Pair',
    };
  }

  if (groups[0].count === 2) {
    const kickers = groups.slice(1).map(g => g.rank).sort((a, b) => b - a);
    return {
      ranking: 1,
      tiebreakers: [groups[0].rank, ...kickers],
      name: 'One Pair',
    };
  }

  return { ranking: 0, tiebreakers: ranks, name: 'High Card' };
}

/** Evaluate best 5-card hand from 7 cards (C(7,5) = 21 combinations) */
function evaluateHand(cards: number[]): HandRank {
  let best: HandRank | null = null;

  // Generate all 21 combinations of 5 from 7
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const five = cards.filter((_, idx) => idx !== i && idx !== j);
      const rank = evaluate5(five);
      if (!best || compareHands(rank, best) > 0) {
        best = rank;
      }
    }
  }

  return best!;
}

/** Compare two hand rankings. Returns >0 if a wins, <0 if b wins, 0 if tie. */
function compareHands(a: HandRank, b: HandRank): number {
  if (a.ranking !== b.ranking) return a.ranking - b.ranking;
  for (let i = 0; i < Math.max(a.tiebreakers.length, b.tiebreakers.length); i++) {
    const at = a.tiebreakers[i] ?? -1;
    const bt = b.tiebreakers[i] ?? -1;
    if (at !== bt) return at - bt;
  }
  return 0;
}

// ─── Engine ─────────────────────────────────────────────────

export class PokerEngine extends BaseEngine {
  readonly gameType = GAME_TYPES.POKER;
  readonly minPlayers = 2;
  readonly maxPlayers = 2;
  readonly turnTimeLimit = POKER_CONFIG.seedTimeLimit;

  createInitialState(players: Player[], roomId: string, wagerAmount?: number): GameState<PokerState> {
    // Player 0 is dealer (small blind), Player 1 is big blind
    const dealerPlayer = players[0];

    // Wager = starting chips; blinds scale proportionally
    const startingChips = wagerAmount && wagerAmount > 0 ? wagerAmount : 1000;
    const smallBlind = Math.max(1, Math.floor(startingChips / 10));
    const bigBlind = smallBlind * 2;

    // Start in seeding phase — no deck, no cards, no blinds yet.
    // Deck will be created deterministically from player seeds.
    const playerStates: Record<string, PokerPlayerState> = {};
    playerStates[players[0].id] = {
      holeCards: [-1, -1] as [number, number],
      committed: false,
      commitmentHash: '',
      revealed: false,
      folded: false,
      currentBet: 0,
      totalBet: 0,
      chips: startingChips,
      isDealer: true,
      hasActed: false,
    };
    playerStates[players[1].id] = {
      holeCards: [-1, -1] as [number, number],
      committed: false,
      commitmentHash: '',
      revealed: false,
      folded: false,
      currentBet: 0,
      totalBet: 0,
      chips: startingChips,
      isDealer: false,
      hasActed: false,
    };

    return {
      gameId: nanoid(),
      gameType: this.gameType,
      roomId,
      players,
      currentTurn: '', // simultaneous seeding phase
      state: {
        phase: 'seeding',
        players: playerStates,
        communityCards: [],
        pot: 0,
        currentBet: 0,
        blinds: { small: smallBlind, big: bigBlind },
        dealerPlayerId: dealerPlayer.id,
        deck: [],
        seedCommitments: {},
        seedsRevealed: {},
      },
      status: 'active',
      winner: null,
      moveHistory: [],
      turnTimeLimit: POKER_CONFIG.seedTimeLimit,
      turnStartedAt: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  validateMove(gameState: GameState<PokerState>, playerId: string, move: Move): string | null {
    const state = gameState.state;
    if (gameState.status !== 'active') return 'Game is not active';

    const isPlayer = gameState.players.some(p => p.id === playerId);
    if (!isPlayer) return 'Not a player in this game';

    const playerState = state.players[playerId];
    if (!playerState) return 'Player state not found';

    const moveData = move.data as PokerCommitMove | PokerBetMove | PokerRevealMove | PokerSeedCommitMove | PokerSeedRevealMove;

    if (moveData.type === 'seed_commit') {
      if (state.phase !== 'seeding') return 'Not in seeding phase';
      if (state.seedCommitments?.[playerId]) return 'You already submitted a seed commitment';
      if (!(moveData as PokerSeedCommitMove).seedCommitment) return 'Missing seed commitment';
      return null;
    }

    if (moveData.type === 'seed_reveal') {
      if (state.phase !== 'revealing') return 'Not in revealing phase';
      if (state.seedsRevealed?.[playerId]) return 'You already revealed your seed';
      if (!(moveData as PokerSeedRevealMove).seed) return 'Missing seed';
      return null;
    }

    if (moveData.type === 'commit') {
      if (state.phase !== 'deal') return 'Not in deal phase';
      if (playerState.committed) return 'You already committed';
      if (!moveData.commitmentHash) return 'Missing commitment hash';
      return null;
    }

    if (moveData.type === 'bet') {
      const bettingPhases: PokerPhase[] = ['preflop', 'flop', 'turn', 'river'];
      if (!bettingPhases.includes(state.phase)) return 'Not in a betting phase';
      if (playerState.folded) return 'You have folded';

      // Verify it's this player's turn
      const expectedTurn = this.getNextToAct(state, gameState.players);
      if (expectedTurn !== playerId) return 'Not your turn';

      return this.validateBetAction(state, playerId, moveData);
    }

    if (moveData.type === 'reveal') {
      if (state.phase !== 'showdown') return 'Not in showdown phase';
      if (playerState.revealed) return 'You already revealed';
      if (playerState.folded) return 'You have folded';
      if (typeof moveData.card1 !== 'number' || typeof moveData.card2 !== 'number') return 'Missing cards';
      if (!moveData.salt) return 'Missing salt';
      return null;
    }

    return 'Unknown move type';
  }

  private validateBetAction(state: PokerState, playerId: string, bet: PokerBetMove): string | null {
    const player = state.players[playerId];
    const action = bet.action;

    if (action === 'fold') return null;

    if (action === 'check') {
      if (player.currentBet < state.currentBet) return 'Cannot check — must call or raise';
      return null;
    }

    if (action === 'call') {
      const callAmount = state.currentBet - player.currentBet;
      if (callAmount <= 0) return 'Nothing to call — use check';
      return null;
    }

    if (action === 'raise') {
      const amount = bet.amount;
      if (!amount || amount <= 0) return 'Invalid raise amount';
      const minRaise = state.currentBet + state.blinds.big;
      // Allow all-in even if below minimum raise
      if (amount < minRaise && amount !== player.chips + player.currentBet) {
        return `Raise must be at least ${minRaise} (or all-in)`;
      }
      const cost = amount - player.currentBet;
      if (cost > player.chips) return 'Insufficient chips';
      return null;
    }

    return 'Invalid bet action';
  }

  applyMove(gameState: GameState<PokerState>, playerId: string, move: Move): GameState<PokerState> {
    const moveData = move.data as PokerCommitMove | PokerBetMove | PokerRevealMove | PokerSeedCommitMove | PokerSeedRevealMove;

    if (moveData.type === 'seed_commit') {
      return this.applySeedCommit(gameState, playerId, moveData as PokerSeedCommitMove, move);
    }
    if (moveData.type === 'seed_reveal') {
      return this.applySeedReveal(gameState, playerId, moveData as PokerSeedRevealMove, move);
    }
    if (moveData.type === 'commit') {
      return this.applyCommit(gameState, playerId, moveData as PokerCommitMove, move);
    }
    if (moveData.type === 'bet') {
      return this.applyBet(gameState, playerId, moveData as PokerBetMove, move);
    }
    return this.applyReveal(gameState, playerId, moveData as PokerRevealMove, move);
  }

  private applySeedCommit(
    gameState: GameState<PokerState>,
    playerId: string,
    seedCommit: PokerSeedCommitMove,
    move: Move
  ): GameState<PokerState> {
    const newState = structuredClone(gameState);
    if (!newState.state.seedCommitments) newState.state.seedCommitments = {};
    newState.state.seedCommitments[playerId] = seedCommit.seedCommitment;
    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    // Check if both players have committed seeds
    const commitCount = Object.keys(newState.state.seedCommitments).length;
    if (commitCount >= 2) {
      newState.state.phase = 'revealing';
      newState.turnTimeLimit = POKER_CONFIG.seedTimeLimit;
      newState.turnStartedAt = Date.now();
    }

    return newState;
  }

  private applySeedReveal(
    gameState: GameState<PokerState>,
    playerId: string,
    seedReveal: PokerSeedRevealMove,
    move: Move
  ): GameState<PokerState> {
    const newState = structuredClone(gameState);
    if (!newState.state.seedsRevealed) newState.state.seedsRevealed = {};
    newState.state.seedsRevealed[playerId] = seedReveal.seed;
    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    // When both seeds revealed, GameManager will call dealFromSeeds()
    // We just transition to 'deal' phase as a flag
    const revealCount = Object.keys(newState.state.seedsRevealed).length;
    if (revealCount >= 2) {
      newState.state.phase = 'deal';
      newState.turnTimeLimit = POKER_CONFIG.commitTimeLimit;
      newState.turnStartedAt = Date.now();
    }

    return newState;
  }

  /**
   * Verify that a revealed seed matches its commitment: Poseidon(seed) === commitment.
   * Called asynchronously from GameManager before applyMove.
   */
  async verifySeedReveal(commitment: string, seed: string): Promise<boolean> {
    try {
      const poseidon = await getPoseidon();
      const hash = poseidon([BigInt(seed)]);
      const computed = poseidon.F.toObject(hash).toString();
      return computed === commitment;
    } catch {
      return false;
    }
  }

  /**
   * Deterministic shuffle using Poseidon hash chain.
   * Computes deckSeed = Poseidon(seed1, seed2), then uses the hash chain
   * to perform Fisher-Yates shuffle. Same algorithm on server + client
   * means anyone can verify the shuffle given both seeds.
   */
  async dealFromSeeds(gameState: GameState<PokerState>): Promise<GameState<PokerState>> {
    const state = gameState.state;
    const seeds = state.seedsRevealed!;
    const playerIds = gameState.players.map(p => p.id).sort(); // deterministic order
    const seed1 = seeds[playerIds[0]];
    const seed2 = seeds[playerIds[1]];

    const poseidon = await getPoseidon();

    // Compute combined deck seed
    const deckSeedHash = poseidon([BigInt(seed1), BigInt(seed2)]);
    const deckSeed = poseidon.F.toObject(deckSeedHash);
    state.deckSeed = deckSeed.toString();

    // Deterministic Fisher-Yates via Poseidon hash chain
    const deck = Array.from({ length: 52 }, (_, i) => i);
    let hashState = deckSeed;
    for (let i = 51; i > 0; i--) {
      const nextHash = poseidon([hashState, BigInt(i)]);
      hashState = poseidon.F.toObject(nextHash);
      const j = Number(hashState % BigInt(i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    state.deck = deck;

    // Deal 2 cards to each player
    const p1Cards: [number, number] = [deck.pop()!, deck.pop()!];
    const p2Cards: [number, number] = [deck.pop()!, deck.pop()!];

    state.players[gameState.players[0].id].holeCards = p1Cards;
    state.players[gameState.players[1].id].holeCards = p2Cards;

    // Post blinds
    const { small: smallBlind, big: bigBlind } = state.blinds;
    state.players[gameState.players[0].id].currentBet = smallBlind;
    state.players[gameState.players[0].id].totalBet = smallBlind;
    state.players[gameState.players[0].id].chips -= smallBlind;
    state.players[gameState.players[1].id].currentBet = bigBlind;
    state.players[gameState.players[1].id].totalBet = bigBlind;
    state.players[gameState.players[1].id].chips -= bigBlind;
    state.pot = smallBlind + bigBlind;
    state.currentBet = bigBlind;

    // Phase stays 'deal' — clients commit hand ZK proofs
    gameState.turnTimeLimit = POKER_CONFIG.commitTimeLimit;
    gameState.turnStartedAt = Date.now();
    gameState.updatedAt = Date.now();

    return gameState;
  }

  private applyCommit(
    gameState: GameState<PokerState>,
    playerId: string,
    commit: PokerCommitMove,
    move: Move
  ): GameState<PokerState> {
    const newState = structuredClone(gameState);
    newState.state.players[playerId].commitmentHash = commit.commitmentHash;
    newState.state.players[playerId].committed = true;
    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    // Check if both players have committed
    const allCommitted = Object.values(newState.state.players).every(p => p.committed);
    if (allCommitted) {
      newState.state.phase = 'preflop';
      newState.turnTimeLimit = POKER_CONFIG.betTimeLimit;
      newState.turnStartedAt = Date.now();

      // In heads-up preflop: dealer (SB) acts first
      newState.currentTurn = newState.state.dealerPlayerId;
    }

    return newState;
  }

  private applyBet(
    gameState: GameState<PokerState>,
    playerId: string,
    bet: PokerBetMove,
    move: Move
  ): GameState<PokerState> {
    const newState = structuredClone(gameState);
    const player = newState.state.players[playerId];
    const opponentPlayer = gameState.players.find(p => p.id !== playerId);
    if (!opponentPlayer) throw new Error('Opponent not found');
    const opponentId = opponentPlayer.id;
    const opponent = newState.state.players[opponentId];

    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    switch (bet.action) {
      case 'fold': {
        player.folded = true;
        newState.state.lastAction = { playerId, action: 'fold' };
        // Opponent wins
        newState.state.phase = 'finished';
        newState.status = 'finished';
        newState.winner = opponentId;
        return newState;
      }

      case 'check': {
        player.hasActed = true;
        newState.state.lastAction = { playerId, action: 'check' };
        break;
      }

      case 'call': {
        const callAmount = Math.min(newState.state.currentBet - player.currentBet, player.chips);
        player.chips -= callAmount;
        player.currentBet += callAmount;
        player.totalBet += callAmount;
        newState.state.pot += callAmount;
        player.hasActed = true;
        newState.state.lastAction = { playerId, action: 'call', amount: callAmount };
        break;
      }

      case 'raise': {
        const raiseTotal = bet.amount!;
        const cost = raiseTotal - player.currentBet;
        player.chips -= cost;
        player.currentBet = raiseTotal;
        player.totalBet += cost;
        newState.state.pot += cost;
        newState.state.currentBet = raiseTotal;
        player.hasActed = true;
        // Opponent must respond
        opponent.hasActed = false;
        newState.state.lastAction = { playerId, action: 'raise', amount: raiseTotal };
        break;
      }
    }

    // Check if betting round is complete
    if (this.isBettingRoundComplete(newState.state, newState.players)) {
      this.advancePhase(newState);
    } else {
      // Set next player to act
      newState.currentTurn = this.getNextToAct(newState.state, newState.players);
      newState.turnStartedAt = Date.now();
    }

    return newState;
  }

  private isBettingRoundComplete(state: PokerState, players: Player[]): boolean {
    const activePlayers = players.filter(p => !state.players[p.id].folded);
    if (activePlayers.length <= 1) return true;

    // Both must have acted and bets must match
    return activePlayers.every(p => {
      const ps = state.players[p.id];
      return ps.hasActed && ps.currentBet === state.currentBet;
    });
  }

  /** Get next player to act in a betting round */
  private getNextToAct(state: PokerState, players: Player[]): string {
    const activePlayers = players.filter(p => !state.players[p.id].folded);
    if (activePlayers.length <= 1) return activePlayers[0]?.id ?? '';

    // In preflop heads-up: dealer (SB) acts first
    // Post-flop: non-dealer acts first
    const isPreflop = state.phase === 'preflop';

    let firstToAct: string;
    if (isPreflop) {
      // Dealer (SB) first
      firstToAct = state.dealerPlayerId;
    } else {
      // Non-dealer first
      firstToAct = activePlayers.find(p => !state.players[p.id].isDealer)?.id
        ?? activePlayers[0].id;
    }

    const secondToAct = activePlayers.find(p => p.id !== firstToAct)?.id ?? firstToAct;

    // If first player hasn't acted, they go
    if (!state.players[firstToAct].hasActed) return firstToAct;
    // Otherwise second player
    if (!state.players[secondToAct].hasActed) return secondToAct;

    // Both have acted but bets don't match (shouldn't happen if isBettingRoundComplete is correct)
    return firstToAct;
  }

  private advancePhase(gameState: GameState<PokerState>): void {
    const state = gameState.state;

    // Reset per-round betting state
    for (const pid of Object.keys(state.players)) {
      state.players[pid].currentBet = 0;
      state.players[pid].hasActed = false;
    }
    state.currentBet = 0;

    // Check if either player is all-in
    const activePlayers = gameState.players.filter(p => !state.players[p.id].folded);
    const someoneAllIn = activePlayers.some(p => state.players[p.id].chips === 0);

    const nextPhases: Record<string, PokerPhase> = {
      preflop: 'flop',
      flop: 'turn',
      turn: 'river',
      river: 'showdown',
    };

    let nextPhase = nextPhases[state.phase] ?? 'showdown';

    // If someone is all-in, deal remaining community cards and go to showdown
    if (someoneAllIn && nextPhase !== 'showdown') {
      // Deal remaining community cards
      while (state.communityCards.length < 5) {
        state.communityCards.push(state.deck.pop()!);
      }
      nextPhase = 'showdown';
    } else {
      // Deal community cards for the next phase
      switch (nextPhase) {
        case 'flop':
          state.communityCards.push(state.deck.pop()!, state.deck.pop()!, state.deck.pop()!);
          break;
        case 'turn':
          state.communityCards.push(state.deck.pop()!);
          break;
        case 'river':
          state.communityCards.push(state.deck.pop()!);
          break;
      }
    }

    state.phase = nextPhase;
    gameState.turnTimeLimit = nextPhase === 'showdown'
      ? POKER_CONFIG.revealTimeLimit
      : POKER_CONFIG.betTimeLimit;
    gameState.turnStartedAt = Date.now();

    if (nextPhase === 'showdown') {
      gameState.currentTurn = ''; // simultaneous reveal
    } else {
      // Post-flop: non-dealer acts first
      const nonDealer = gameState.players.find(p =>
        !state.players[p.id].folded && !state.players[p.id].isDealer
      );
      gameState.currentTurn = nonDealer?.id ?? gameState.players[0].id;
    }
  }

  private applyReveal(
    gameState: GameState<PokerState>,
    playerId: string,
    reveal: PokerRevealMove,
    move: Move
  ): GameState<PokerState> {
    const newState = structuredClone(gameState);
    const playerState = newState.state.players[playerId];

    playerState.revealed = true;
    playerState.holeCards = [reveal.card1, reveal.card2];
    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    // Check if all non-folded players have revealed
    const needReveal = Object.entries(newState.state.players)
      .filter(([, ps]) => !ps.folded)
      .every(([, ps]) => ps.revealed);

    if (needReveal) {
      this.resolveShowdown(newState);
    }

    return newState;
  }

  private resolveShowdown(gameState: GameState<PokerState>): void {
    const state = gameState.state;
    const activePlayers = gameState.players.filter(p => !state.players[p.id].folded);

    if (activePlayers.length === 1) {
      gameState.winner = activePlayers[0].id;
      state.phase = 'finished';
      gameState.status = 'finished';
      return;
    }

    // Evaluate hands
    let bestPlayerId = '';
    let bestHand: HandRank | null = null;

    for (const player of activePlayers) {
      const ps = state.players[player.id];
      const allCards = [...ps.holeCards, ...state.communityCards];
      const hand = evaluateHand(allCards);

      if (!bestHand || compareHands(hand, bestHand) > 0) {
        bestHand = hand;
        bestPlayerId = player.id;
      } else if (compareHands(hand, bestHand) === 0) {
        // Split pot — for simplicity, first evaluated player wins ties
        // In a real game we'd split the pot
        bestPlayerId = 'draw';
      }
    }

    if (bestPlayerId === 'draw') {
      gameState.winner = 'draw';
    } else {
      gameState.winner = bestPlayerId;
    }

    if (bestHand) {
      const winnerPs = state.players[bestPlayerId] ?? state.players[activePlayers[0].id];
      state.handResult = {
        winnerId: bestPlayerId === 'draw' ? '' : bestPlayerId,
        winnerHand: bestHand.name,
        cards: winnerPs ? [...winnerPs.holeCards] : [],
      };
    }

    state.phase = 'finished';
    gameState.status = 'finished';
  }

  /**
   * Verify that revealed cards + salt match the committed hash.
   * Called asynchronously before applyMove in the game manager.
   */
  async verifyReveal(
    commitmentHash: string,
    card1: number,
    card2: number,
    salt: string
  ): Promise<boolean> {
    try {
      const poseidon = await getPoseidon();
      const hash = poseidon([BigInt(card1), BigInt(card2), BigInt(salt)]);
      const computed = poseidon.F.toObject(hash).toString();
      return computed === commitmentHash;
    } catch {
      return false;
    }
  }

  checkWinner(gameState: GameState<PokerState>): string | null {
    return gameState.winner ?? null;
  }

  getPlayerView(gameState: GameState<PokerState>, playerId: string): GameState<PokerState> {
    const view = structuredClone(gameState);

    // Strip deck (server-only)
    view.state.deck = [];

    // During seeding, hide opponent's seed commitment (prevent deriving info)
    if (view.state.phase === 'seeding' && view.state.seedCommitments) {
      const filtered: Record<string, string> = {};
      if (view.state.seedCommitments[playerId]) {
        filtered[playerId] = view.state.seedCommitments[playerId];
      }
      // Show that opponent has committed (truthy placeholder) without revealing the value
      for (const pid of Object.keys(view.state.seedCommitments)) {
        if (pid !== playerId) filtered[pid] = 'committed';
      }
      view.state.seedCommitments = filtered;
    }

    // Hide opponent's hole cards unless showdown+revealed or finished
    for (const [pid, ps] of Object.entries(view.state.players)) {
      if (pid !== playerId) {
        if (view.state.phase !== 'finished' || !ps.revealed) {
          ps.holeCards = [-1, -1];
        }
      }
    }

    return view;
  }

  getSpectatorView(gameState: GameState<PokerState>): GameState<PokerState> {
    const view = structuredClone(gameState);

    // Strip deck
    view.state.deck = [];

    // During seeding, hide all seed commitments from spectators
    if (view.state.phase === 'seeding' && view.state.seedCommitments) {
      const filtered: Record<string, string> = {};
      for (const pid of Object.keys(view.state.seedCommitments)) {
        filtered[pid] = 'committed';
      }
      view.state.seedCommitments = filtered;
    }

    // Hide all hole cards until finished
    if (view.state.phase !== 'finished') {
      for (const ps of Object.values(view.state.players)) {
        ps.holeCards = [-1, -1];
      }
    }

    return view;
  }

  handleTimeout(state: GameState<PokerState>, _playerId: string): GameState<PokerState> {
    const newState = structuredClone(state);
    const pokerState = newState.state;

    if (pokerState.phase === 'seeding') {
      // If one player committed seed and other didn't, committed player wins
      const commitments = pokerState.seedCommitments ?? {};
      const committedIds = Object.keys(commitments);
      const allIds = newState.players.map(p => p.id);
      const uncommittedIds = allIds.filter(id => !committedIds.includes(id));

      if (committedIds.length === 1 && uncommittedIds.length === 1) {
        newState.winner = committedIds[0];
      } else {
        newState.winner = 'draw';
      }
    } else if (pokerState.phase === 'revealing') {
      // If one player revealed seed and other didn't, revealed player wins
      const reveals = pokerState.seedsRevealed ?? {};
      const revealedIds = Object.keys(reveals);
      const allIds = newState.players.map(p => p.id);
      const unrevealedIds = allIds.filter(id => !revealedIds.includes(id));

      if (revealedIds.length === 1 && unrevealedIds.length === 1) {
        newState.winner = revealedIds[0];
      } else {
        newState.winner = 'draw';
      }
    } else if (pokerState.phase === 'deal') {
      // If one committed and other didn't, committed player wins
      const entries = Object.entries(pokerState.players);
      const committed = entries.filter(([, ps]) => ps.committed);
      const uncommitted = entries.filter(([, ps]) => !ps.committed);

      if (committed.length === 1 && uncommitted.length === 1) {
        newState.winner = committed[0][0];
      } else {
        newState.winner = 'draw';
      }
    } else if (pokerState.phase === 'showdown') {
      // If one revealed and other didn't, revealed player wins
      const entries = Object.entries(pokerState.players).filter(([, ps]) => !ps.folded);
      const revealed = entries.filter(([, ps]) => ps.revealed);
      const unrevealed = entries.filter(([, ps]) => !ps.revealed);

      if (revealed.length === 1 && unrevealed.length === 1) {
        newState.winner = revealed[0][0];
      } else {
        newState.winner = 'draw';
      }
    } else {
      // Betting phase timeout: player who timed out folds
      const timedOutPlayer = newState.currentTurn;
      if (timedOutPlayer) {
        const opponent = newState.players.find(p => p.id !== timedOutPlayer);
        newState.winner = opponent?.id ?? 'draw';
      } else {
        newState.winner = 'draw';
      }
    }

    pokerState.phase = 'finished';
    newState.status = 'finished';
    return newState;
  }
}
