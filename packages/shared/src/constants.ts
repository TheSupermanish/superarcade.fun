export const GAME_TYPES = {
  TIC_TAC_TOE: 'tic-tac-toe',
  RPS: 'rps',
  BATTLESHIP: 'battleship',
  POKER: 'poker',
} as const;

export type GameType = (typeof GAME_TYPES)[keyof typeof GAME_TYPES];

export const STELLAR_XLM_SAC = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
export const STROOPS_PER_XLM = 10_000_000;
export const DEFAULT_APPROVAL_AMOUNT = 10000 * STROOPS_PER_XLM; // 10,000 XLM approval

export const STELLAR_TESTNET = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
  explorerUrl: 'https://stellar.expert/explorer/testnet',
  gameHubContractId: 'CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG',
  battleshipContractId: 'CC56V3KCFI2P2D5RHRFMAWASWBKUJNBWSFRVX6LNFSTM77HFIR3ZRNUU',
  zkVerifierContractId: 'CC2S6BJWYF7KTGNMJNJQFVJCLM5QIRR2OMTQBGGJLJ73YBFFKB7IG6TO',
  moltiplyGameContractId: 'CA7WP4P3GMMWDE4TGQP3UT4KRC5FVGCQ2QZCARSMPQRUBZBSWJATBQAZ',
  xlmSacContractId: STELLAR_XLM_SAC,
} as const;

export const RPS_CONFIG = {
  bestOf: 3,
  commitTimeLimit: 30,
  revealTimeLimit: 15,
} as const;

export const WAGER_CONFIG = {
  INITIAL_BALANCE: 1000,
  AGENT_INITIAL_BALANCE: 10000,
  PLATFORM_FEE_RATE: 0.05,
  MIN_WAGER: 0,
  MAX_WAGER: 100,
  PRESETS: [1, 5, 10, 25, 50, 100, 0],
} as const;

export const POKER_CONFIG = {
  startingChips: 1000,
  smallBlind: 10,
  bigBlind: 20,
  minRaise: 20,
  commitTimeLimit: 45,
  betTimeLimit: 30,
  revealTimeLimit: 15,
} as const;

export const BATTLESHIP_CONFIG = {
  boardSize: 5,
  totalCells: 25,
  ships: [
    { id: 'carrier', size: 3, name: 'Carrier' },
    { id: 'destroyer', size: 2, name: 'Destroyer' },
    { id: 'scout', size: 1, name: 'Scout' },
  ],
  totalShipCells: 6, // 3 + 2 + 1
} as const;
