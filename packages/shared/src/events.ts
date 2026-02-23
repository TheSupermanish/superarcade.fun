// Socket event names — single source of truth

// Client → Server
export const CLIENT_EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  ROOM_SPECTATE: 'room:spectate',
  ROOM_LEAVE: 'room:leave',
  GAME_MOVE: 'game:move',
  GAME_FORFEIT: 'game:forfeit',
  LOBBY_SUBSCRIBE: 'lobby:subscribe',
  LOBBY_UNSUBSCRIBE: 'lobby:unsubscribe',
} as const;

// Server → Client
export const SERVER_EVENTS = {
  ROOM_CREATED: 'room:created',
  ROOM_UPDATED: 'room:updated',
  ROOM_ERROR: 'room:error',
  GAME_STATE: 'game:state',
  GAME_STARTED: 'game:started',
  GAME_ENDED: 'game:ended',
  GAME_TIMEOUT: 'game:timeout',
  LOBBY_ROOMS: 'lobby:rooms',
  LOBBY_STATS: 'lobby:stats',
  // Balance events
  BALANCE_UPDATED: 'balance:updated',
  // Battleship-specific events
  BATTLESHIP_SETUP_COMPLETE: 'battleship:setup_complete',
  BATTLESHIP_SHOT_RESULT: 'battleship:shot_result',
  // ZK on-chain verification
  ZK_VERIFIED_ONCHAIN: 'zk:verified_onchain',
  // On-chain game lifecycle
  ESCROW_LOCKING: 'escrow:locking',
  ESCROW_STARTED: 'escrow:started',
  ESCROW_SETTLING: 'escrow:settling',
  ESCROW_SETTLED: 'escrow:settled',
  ESCROW_FAILED: 'escrow:failed',
} as const;
