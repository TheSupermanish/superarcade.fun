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
