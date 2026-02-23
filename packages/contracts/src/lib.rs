#![no_std]

mod test;

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token,
    Address, BytesN, Env, Map, Symbol, Vec, U256,
};

// ─── Game Hub Interface ─────────────────────────────────────
// Every game must call start_game/end_game on the Game Hub contract.

#[contractclient(name = "GameHubClient")]
pub trait GameHub {
    fn start_game(
        env: Env,
        game_id: Address,
        session_id: u32,
        player1: Address,
        player2: Address,
        player1_points: i128,
        player2_points: i128,
    );

    fn end_game(env: Env, session_id: u32, player1_won: bool);
}

// ─── ZK Verifier Interface ──────────────────────────────────
// Cross-contract call to the generic ZK verifier.

#[contractclient(name = "ZkVerifierClient")]
pub trait ZkVerifier {
    fn verify(
        env: Env,
        circuit_id: Symbol,
        proof_a: BytesN<64>,
        proof_b: BytesN<128>,
        proof_c: BytesN<64>,
        public_inputs: Vec<U256>,
    ) -> bool;
}

// ─── Data Types ─────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum DataKey {
    Admin,
    GameHubAddress,
    ZkVerifierAddress,
    TokenAddress,
    PlatformWallet,
    PlatformFeeBps,
    Game(u32),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum GameStatus {
    Active,
    Finished,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct GameSession {
    pub player1: Address,
    pub player2: Address,
    pub game_type: Symbol,
    pub player1_points: i128,
    pub player2_points: i128,
    pub commitments: Map<Address, U256>,
    pub proof_verified: Map<Address, bool>,
    pub status: GameStatus,
    pub winner: Option<Address>,
    pub wager_amount: i128,
    pub escrow_funded: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum GameOutcome {
    Player1Won,
    Player2Won,
    Draw,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    NotAdmin = 3,
    GameNotFound = 4,
    GameAlreadyExists = 5,
    GameNotActive = 6,
    InvalidPlayer = 7,
    ZkVerificationFailed = 8,
    InsufficientAllowance = 9,
    TransferFailed = 10,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CommitmentVerified {
    #[topic]
    pub session_id: u32,
    #[topic]
    pub player: Address,
}

const GAME_TTL_LEDGERS: u32 = 518_400; // ~30 days

// ─── Contract ───────────────────────────────────────────────

#[contract]
pub struct MoltiplyGame;

#[contractimpl]
impl MoltiplyGame {
    /// Initialize the contract with admin, game hub, ZK verifier, token, and platform config.
    pub fn __constructor(
        env: Env,
        admin: Address,
        game_hub: Address,
        zk_verifier: Address,
        token: Address,
        platform_wallet: Address,
        platform_fee_bps: u32,
    ) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::GameHubAddress, &game_hub);
        env.storage()
            .instance()
            .set(&DataKey::ZkVerifierAddress, &zk_verifier);
        env.storage()
            .instance()
            .set(&DataKey::TokenAddress, &token);
        env.storage()
            .instance()
            .set(&DataKey::PlatformWallet, &platform_wallet);
        env.storage()
            .instance()
            .set(&DataKey::PlatformFeeBps, &platform_fee_bps);
    }

    /// Start a new game session with optional XLM wager escrow.
    /// If wager_amount > 0, transfers XLM from each player's pre-approved allowance.
    /// Calls game hub start_game().
    pub fn start_game(
        env: Env,
        session_id: u32,
        player1: Address,
        player2: Address,
        game_type: Symbol,
        player1_points: i128,
        player2_points: i128,
        wager_amount: i128,
    ) -> Result<(), Error> {
        let game_key = DataKey::Game(session_id);
        if env.storage().temporary().has(&game_key) {
            return Err(Error::GameAlreadyExists);
        }

        // Admin auth — server starts games on behalf of players
        let admin: Address = env.storage().instance()
            .get(&DataKey::Admin).ok_or(Error::NotInitialized)?;
        admin.require_auth();

        // Escrow: transfer wager from each player to contract
        let escrow_funded = if wager_amount > 0 {
            let token_addr: Address = env.storage().instance()
                .get(&DataKey::TokenAddress).ok_or(Error::NotInitialized)?;
            let token_client = token::Client::new(&env, &token_addr);

            // Transfer from each player's pre-approved allowance to contract
            token_client.transfer_from(
                &env.current_contract_address(),
                &player1,
                &env.current_contract_address(),
                &wager_amount,
            );
            token_client.transfer_from(
                &env.current_contract_address(),
                &player2,
                &env.current_contract_address(),
                &wager_amount,
            );
            true
        } else {
            false
        };

        // Call Game Hub
        let game_hub_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::GameHubAddress)
            .ok_or(Error::NotInitialized)?;

        let game_hub = GameHubClient::new(&env, &game_hub_addr);
        game_hub.start_game(
            &env.current_contract_address(),
            &session_id,
            &player1,
            &player2,
            &player1_points,
            &player2_points,
        );

        let game = GameSession {
            player1,
            player2,
            game_type,
            player1_points,
            player2_points,
            commitments: Map::new(&env),
            proof_verified: Map::new(&env),
            status: GameStatus::Active,
            winner: None,
            wager_amount,
            escrow_funded,
        };

        env.storage().temporary().set(&game_key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&game_key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        Ok(())
    }

    /// Submit a ZK commitment with proof for on-chain verification.
    /// Called by admin (server) on behalf of a player after local verification.
    /// The ZK proof itself authenticates the commitment's validity.
    /// Calls the ZK verifier contract to verify the Groth16 proof on-chain.
    pub fn submit_commitment(
        env: Env,
        session_id: u32,
        player: Address,
        commitment_hash: U256,
        proof_a: BytesN<64>,
        proof_b: BytesN<128>,
        proof_c: BytesN<64>,
        circuit_id: Symbol,
        public_inputs: Vec<U256>,
    ) -> Result<bool, Error> {
        // Admin auth — server submits proofs on behalf of players
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        let game_key = DataKey::Game(session_id);
        let mut game: GameSession = env
            .storage()
            .temporary()
            .get(&game_key)
            .ok_or(Error::GameNotFound)?;

        if game.status != GameStatus::Active {
            return Err(Error::GameNotActive);
        }

        // Verify player is a participant
        if player != game.player1 && player != game.player2 {
            return Err(Error::InvalidPlayer);
        }

        // Call ZK verifier contract
        let verifier_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::ZkVerifierAddress)
            .ok_or(Error::NotInitialized)?;

        let verifier = ZkVerifierClient::new(&env, &verifier_addr);

        let valid = verifier.verify(&circuit_id, &proof_a, &proof_b, &proof_c, &public_inputs);

        if !valid {
            return Err(Error::ZkVerificationFailed);
        }

        // Store commitment and mark as verified
        game.commitments.set(player.clone(), commitment_hash);
        game.proof_verified.set(player.clone(), true);

        env.storage().temporary().set(&game_key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&game_key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        // Emit verification event
        env.events().publish_event(&CommitmentVerified {
            session_id,
            player,
        });

        Ok(true)
    }

    /// End a game session with outcome-based escrow payout.
    /// Calls game hub end_game() and distributes XLM if wagered.
    pub fn end_game(
        env: Env,
        session_id: u32,
        outcome: GameOutcome,
    ) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        let game_key = DataKey::Game(session_id);
        let mut game: GameSession = env
            .storage()
            .temporary()
            .get(&game_key)
            .ok_or(Error::GameNotFound)?;

        if game.status != GameStatus::Active {
            return Err(Error::GameNotActive);
        }

        // Distribute escrowed funds based on outcome
        if game.wager_amount > 0 && game.escrow_funded {
            let token_addr: Address = env.storage().instance()
                .get(&DataKey::TokenAddress).ok_or(Error::NotInitialized)?;
            let token_client = token::Client::new(&env, &token_addr);
            let pot = game.wager_amount * 2;

            match outcome {
                GameOutcome::Draw => {
                    // Refund both players
                    token_client.transfer(
                        &env.current_contract_address(),
                        &game.player1,
                        &game.wager_amount,
                    );
                    token_client.transfer(
                        &env.current_contract_address(),
                        &game.player2,
                        &game.wager_amount,
                    );
                }
                _ => {
                    let winner = if outcome == GameOutcome::Player1Won {
                        &game.player1
                    } else {
                        &game.player2
                    };
                    let fee_bps: u32 = env.storage().instance()
                        .get(&DataKey::PlatformFeeBps).unwrap_or(500);
                    let fee = (pot * fee_bps as i128) / 10000;
                    let payout = pot - fee;

                    token_client.transfer(
                        &env.current_contract_address(),
                        winner,
                        &payout,
                    );
                    if fee > 0 {
                        let platform: Address = env.storage().instance()
                            .get(&DataKey::PlatformWallet)
                            .ok_or(Error::NotInitialized)?;
                        token_client.transfer(
                            &env.current_contract_address(),
                            &platform,
                            &fee,
                        );
                    }
                }
            }
        }

        let player1_won = outcome == GameOutcome::Player1Won;
        let winner = match outcome {
            GameOutcome::Draw => None,
            GameOutcome::Player1Won => Some(game.player1.clone()),
            GameOutcome::Player2Won => Some(game.player2.clone()),
        };
        game.winner = winner;
        game.status = GameStatus::Finished;

        env.storage().temporary().set(&game_key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&game_key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        // Call Game Hub
        let game_hub_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::GameHubAddress)
            .ok_or(Error::NotInitialized)?;

        let game_hub = GameHubClient::new(&env, &game_hub_addr);
        game_hub.end_game(&session_id, &player1_won);

        Ok(())
    }

    /// Query game state.
    pub fn get_game(env: Env, session_id: u32) -> Result<GameSession, Error> {
        let game_key = DataKey::Game(session_id);
        env.storage()
            .temporary()
            .get(&game_key)
            .ok_or(Error::GameNotFound)
    }

    /// Get admin address.
    pub fn get_admin(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)
    }

    /// Set new admin (admin only).
    pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        Ok(())
    }

    /// Get game hub address.
    pub fn get_hub(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::GameHubAddress)
            .ok_or(Error::NotInitialized)
    }

    /// Update game hub address (admin only).
    pub fn set_hub(env: Env, new_hub: Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::GameHubAddress, &new_hub);
        Ok(())
    }

    /// Get ZK verifier address.
    pub fn get_verifier(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::ZkVerifierAddress)
            .ok_or(Error::NotInitialized)
    }

    /// Update ZK verifier address (admin only).
    pub fn set_verifier(env: Env, new_verifier: Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::ZkVerifierAddress, &new_verifier);
        Ok(())
    }

    /// Set token address (admin only).
    pub fn set_token(env: Env, token: Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::TokenAddress, &token);
        Ok(())
    }

    /// Get token address.
    pub fn get_token(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::TokenAddress)
            .ok_or(Error::NotInitialized)
    }

    /// Set platform wallet address (admin only).
    pub fn set_platform_wallet(env: Env, wallet: Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::PlatformWallet, &wallet);
        Ok(())
    }

    /// Get platform wallet address.
    pub fn get_platform_wallet(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::PlatformWallet)
            .ok_or(Error::NotInitialized)
    }

    /// Set platform fee in basis points (admin only). 500 = 5%.
    pub fn set_platform_fee_bps(env: Env, fee_bps: u32) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::PlatformFeeBps, &fee_bps);
        Ok(())
    }

    /// Get platform fee in basis points.
    pub fn get_platform_fee_bps(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::PlatformFeeBps)
            .unwrap_or(500)
    }

    /// Emergency refund — admin can refund both players' wagers if game is stuck.
    pub fn emergency_refund(env: Env, session_id: u32) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        let game_key = DataKey::Game(session_id);
        let mut game: GameSession = env
            .storage()
            .temporary()
            .get(&game_key)
            .ok_or(Error::GameNotFound)?;

        if game.wager_amount > 0 && game.escrow_funded {
            let token_addr: Address = env.storage().instance()
                .get(&DataKey::TokenAddress).ok_or(Error::NotInitialized)?;
            let token_client = token::Client::new(&env, &token_addr);

            token_client.transfer(
                &env.current_contract_address(),
                &game.player1,
                &game.wager_amount,
            );
            token_client.transfer(
                &env.current_contract_address(),
                &game.player2,
                &game.wager_amount,
            );

            game.escrow_funded = false;
        }

        game.status = GameStatus::Finished;
        env.storage().temporary().set(&game_key, &game);

        Ok(())
    }
}
