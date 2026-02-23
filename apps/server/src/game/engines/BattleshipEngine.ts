import { nanoid } from 'nanoid';
import type {
  GameState,
  Move,
  Player,
  BattleshipState,
  BattleshipSetupMove,
  BattleshipShotMove,
  PlayerBoard,
  CellState,
  Ship,
  OpponentBoardView,
} from '@superarcade/shared';
import { GAME_TYPES, BATTLESHIP_CONFIG } from '@superarcade/shared';
import { BaseEngine } from './BaseEngine';

const { boardSize, totalCells, ships: SHIP_DEFS, totalShipCells } = BATTLESHIP_CONFIG;

export class BattleshipEngine extends BaseEngine {
  readonly gameType = GAME_TYPES.BATTLESHIP;
  readonly minPlayers = 2;
  readonly maxPlayers = 2;
  readonly turnTimeLimit = 120; // 2 min for setup, 60s for shots (checked in validate)

  createInitialState(players: Player[], roomId: string): GameState<BattleshipState> {
    const boards: Record<string, PlayerBoard> = {};
    const setupComplete: Record<string, boolean> = {};

    for (const p of players) {
      boards[p.id] = {
        cells: Array(totalCells).fill('empty') as CellState[],
        ships: [],
      };
      setupComplete[p.id] = false;
    }

    return {
      gameId: nanoid(),
      gameType: this.gameType,
      roomId,
      players,
      currentTurn: '', // no turn during setup
      state: {
        phase: 'setup',
        boardSize,
        boards,
        setupComplete,
        shotsRemaining: totalShipCells,
      },
      status: 'active',
      winner: null,
      moveHistory: [],
      turnTimeLimit: this.turnTimeLimit,
      turnStartedAt: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  validateMove(gameState: GameState<BattleshipState>, playerId: string, move: Move): string | null {
    const state = gameState.state;

    if (gameState.status !== 'active') return 'Game is not active';

    const isPlayer = gameState.players.some(p => p.id === playerId);
    if (!isPlayer) return 'Not a player in this game';

    const moveData = move.data as BattleshipSetupMove | BattleshipShotMove;

    if (moveData.type === 'setup') {
      if (state.phase !== 'setup') return 'Not in setup phase';
      if (state.setupComplete[playerId]) return 'You already placed your ships';
      return this.validateSetup(moveData);
    }

    if (moveData.type === 'shot') {
      if (state.phase !== 'playing') return 'Not in playing phase';
      if (gameState.currentTurn !== playerId) return 'Not your turn';
      return this.validateShot(state, playerId, moveData);
    }

    return 'Unknown move type';
  }

  private validateSetup(setup: BattleshipSetupMove): string | null {
    const { ships } = setup;

    // Check correct number of ships
    if (ships.length !== SHIP_DEFS.length) {
      return `Must place exactly ${SHIP_DEFS.length} ships`;
    }

    // Check each ship matches expected config
    const usedCells = new Set<number>();
    for (const shipDef of SHIP_DEFS) {
      const placed = ships.find(s => s.id === shipDef.id);
      if (!placed) return `Missing ship: ${shipDef.id}`;
      if (placed.size !== shipDef.size) return `Ship ${shipDef.id} must be size ${shipDef.size}`;
      if (placed.positions.length !== shipDef.size) return `Ship ${shipDef.id} has wrong number of positions`;

      // Validate positions are in-bounds and form a line
      for (const pos of placed.positions) {
        if (pos < 0 || pos >= totalCells) return `Position ${pos} out of bounds`;
        if (usedCells.has(pos)) return `Position ${pos} overlaps another ship`;
        usedCells.add(pos);
      }

      // Validate contiguous line (horizontal or vertical)
      if (!this.isValidShipPlacement(placed.positions)) {
        return `Ship ${shipDef.id} must be placed in a straight line`;
      }
    }

    return null;
  }

  private isValidShipPlacement(positions: number[]): boolean {
    if (positions.length === 1) return true;

    const sorted = [...positions].sort((a, b) => a - b);

    // Check horizontal (consecutive indices, same row)
    const isHorizontal = sorted.every((pos, i) => {
      if (i === 0) return true;
      return pos === sorted[i - 1] + 1 && Math.floor(pos / boardSize) === Math.floor(sorted[0] / boardSize);
    });

    // Check vertical (same column, consecutive rows)
    const isVertical = sorted.every((pos, i) => {
      if (i === 0) return true;
      return pos === sorted[i - 1] + boardSize;
    });

    return isHorizontal || isVertical;
  }

  private validateShot(state: BattleshipState, playerId: string, shot: BattleshipShotMove): string | null {
    const { position } = shot;
    if (position < 0 || position >= totalCells) return 'Position out of bounds';

    // Find opponent
    const opponentId = Object.keys(state.boards).find(id => id !== playerId);
    if (!opponentId) return 'No opponent found';

    const opponentBoard = state.boards[opponentId];
    const cell = opponentBoard.cells[position];
    if (cell === 'hit' || cell === 'miss') return 'Already shot at this position';

    return null;
  }

  applyMove(gameState: GameState<BattleshipState>, playerId: string, move: Move): GameState<BattleshipState> {
    const moveData = move.data as BattleshipSetupMove | BattleshipShotMove;

    if (moveData.type === 'setup') {
      return this.applySetup(gameState, playerId, moveData, move);
    }
    return this.applyShot(gameState, playerId, moveData as BattleshipShotMove, move);
  }

  private applySetup(
    gameState: GameState<BattleshipState>,
    playerId: string,
    setup: BattleshipSetupMove,
    move: Move
  ): GameState<BattleshipState> {
    const newState = structuredClone(gameState);
    const board = newState.state.boards[playerId];

    // Place ships on board
    const ships: Ship[] = [];
    for (const shipData of setup.ships) {
      const ship: Ship = {
        id: shipData.id,
        size: shipData.size,
        positions: shipData.positions,
      };
      ships.push(ship);
      for (const pos of shipData.positions) {
        board.cells[pos] = 'ship';
      }
    }
    board.ships = ships;
    board.commitmentHash = setup.commitmentHash;
    newState.state.setupComplete[playerId] = true;
    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    // Check if both players have completed setup
    const allReady = Object.values(newState.state.setupComplete).every(Boolean);
    if (allReady) {
      newState.state.phase = 'playing';
      newState.currentTurn = newState.players[0].id;
      newState.turnStartedAt = Date.now();
      newState.turnTimeLimit = 60; // shorter turns for shooting
    }

    return newState;
  }

  private applyShot(
    gameState: GameState<BattleshipState>,
    playerId: string,
    shot: BattleshipShotMove,
    move: Move
  ): GameState<BattleshipState> {
    const newState = structuredClone(gameState);
    const opponentPlayer = newState.players.find(p => p.id !== playerId);
    if (!opponentPlayer) throw new Error('Opponent not found');
    const opponentId = opponentPlayer.id;
    const opponentBoard = newState.state.boards[opponentId];

    const isHit = opponentBoard.cells[shot.position] === 'ship';
    opponentBoard.cells[shot.position] = isHit ? 'hit' : 'miss';
    if (isHit) {
      newState.state.shotsRemaining = Math.max(0, newState.state.shotsRemaining - 1);
    }

    newState.state.lastShot = {
      playerId,
      position: shot.position,
      result: isHit ? 'hit' : 'miss',
    };

    newState.moveHistory = [...newState.moveHistory, move];
    newState.updatedAt = Date.now();

    // Check win: all opponent ship cells hit
    const winner = this.checkWinner(newState);
    if (winner) {
      newState.state.phase = 'finished';
      newState.status = 'finished';
      newState.winner = winner;
    } else {
      // Switch turns
      newState.currentTurn = opponentId;
      newState.turnStartedAt = Date.now();
    }

    return newState;
  }

  checkWinner(gameState: GameState<BattleshipState>): string | null {
    const state = gameState.state;
    if (state.phase !== 'playing' && state.phase !== 'finished') return null;

    for (const player of gameState.players) {
      const opponentPlayer = gameState.players.find(p => p.id !== player.id);
      if (!opponentPlayer) continue;
      const opponentId = opponentPlayer.id;
      const opponentBoard = state.boards[opponentId];

      // Count unhit ship cells
      const unhitShipCells = opponentBoard.cells.filter(c => c === 'ship').length;
      if (unhitShipCells === 0) {
        return player.id; // this player sunk all opponent's ships
      }
    }

    return null;
  }

  getPlayerView(gameState: GameState<BattleshipState>, playerId: string): GameState<BattleshipState> {
    const view = structuredClone(gameState);

    // During setup, hide opponent's board entirely
    // During play, hide opponent's un-hit ship positions
    for (const pid of Object.keys(view.state.boards)) {
      if (pid !== playerId) {
        const board = view.state.boards[pid];
        // Replace ship cells with empty (hide unhit ships)
        board.cells = board.cells.map(c => (c === 'ship' ? 'empty' : c)) as CellState[];
        // Hide ship placement details
        board.ships = [];
      }
    }

    return view;
  }

  getSpectatorView(gameState: GameState<BattleshipState>): GameState<BattleshipState> {
    const view = structuredClone(gameState);

    // Hide all un-hit ships for spectators
    for (const pid of Object.keys(view.state.boards)) {
      const board = view.state.boards[pid];
      board.cells = board.cells.map(c => (c === 'ship' ? 'empty' : c)) as CellState[];
      board.ships = [];
    }

    return view;
  }

  handleTimeout(state: GameState<BattleshipState>, playerId: string): GameState<BattleshipState> {
    const cloned = structuredClone(state);

    // During setup phase (currentTurn is ''), determine who timed out
    // by checking who has NOT completed setup yet
    if (cloned.state.phase === 'setup') {
      const incompletePlayers = cloned.players.filter(
        p => !cloned.state.setupComplete[p.id]
      );
      // If only one player hasn't set up, they timed out — other player wins
      // If neither has set up, first player in the list wins (arbitrary tiebreak)
      if (incompletePlayers.length === 1) {
        const winner = cloned.players.find(p => p.id !== incompletePlayers[0].id)!;
        return {
          ...cloned,
          status: 'finished',
          winner: winner.id,
          state: { ...cloned.state, phase: 'finished' },
        };
      }
      // Both incomplete or both complete — first player wins as fallback
      return {
        ...cloned,
        status: 'finished',
        winner: cloned.players[0].id,
        state: { ...cloned.state, phase: 'finished' },
      };
    }

    // During playing phase, the timed-out player loses
    const otherPlayer = cloned.players.find(p => p.id !== playerId)!;
    return {
      ...cloned,
      status: 'finished',
      winner: otherPlayer.id,
      state: { ...cloned.state, phase: 'finished' },
    };
  }
}
