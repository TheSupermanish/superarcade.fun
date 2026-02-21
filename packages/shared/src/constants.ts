export const GAME_TYPES = {
  TIC_TAC_TOE: 'tic-tac-toe',
  RPS: 'rps',
  BATTLESHIP: 'battleship',
  POKER: 'poker',
} as const;

export type GameType = (typeof GAME_TYPES)[keyof typeof GAME_TYPES];

export const MONAD_TESTNET = {
  chainId: 10143,
  name: 'Monad Testnet',
  rpc: 'https://testnet-rpc.monad.xyz/',
  explorer: 'https://testnet.monadvision.com/',
  symbol: 'MON',
} as const;

export const STELLAR_TESTNET = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
  explorerUrl: 'https://stellar.expert/explorer/testnet',
  gameHubContractId: 'CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG',
  battleshipContractId: 'CC56V3KCFI2P2D5RHRFMAWASWBKUJNBWSFRVX6LNFSTM77HFIR3ZRNUU',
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
