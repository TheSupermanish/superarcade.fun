#![no_std]

use soroban_sdk::{contract, contractclient, contractimpl, contracttype, contracterror, Address, Env, Vec, IntoVal};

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

// ─── Data Types ─────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum DataKey {
    Admin,
    GameHubAddress,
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
pub struct Game {
    pub player1: Address,
    pub player2: Address,
    pub player1_points: i128,
    pub player2_points: i128,
    pub status: GameStatus,
    pub winner: Option<Address>,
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
}

const GAME_TTL_LEDGERS: u32 = 518_400; // ~30 days

// ─── Contract ───────────────────────────────────────────────

#[contract]
pub struct BattleshipContract;

#[contractimpl]
impl BattleshipContract {
    /// Initialize the contract with admin and game hub address.
    pub fn __constructor(env: Env, admin: Address, game_hub: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::GameHubAddress, &game_hub);
    }

    /// Start a new battleship game session.
    /// Both players must authorize their participation.
    /// Calls game hub start_game().
    pub fn start_game(
        env: Env,
        session_id: u32,
        player1: Address,
        player2: Address,
        player1_points: i128,
        player2_points: i128,
    ) -> Result<(), Error> {
        // Verify game doesn't already exist
        let game_key = DataKey::Game(session_id);
        if env.storage().temporary().has(&game_key) {
            return Err(Error::GameAlreadyExists);
        }

        // Require auth from both players
        player1.require_auth_for_args(
            Vec::from_array(
                &env,
                [
                    session_id.into_val(&env),
                    player1_points.into_val(&env),
                ],
            ),
        );
        player2.require_auth_for_args(
            Vec::from_array(
                &env,
                [
                    session_id.into_val(&env),
                    player2_points.into_val(&env),
                ],
            ),
        );

        // Call Game Hub to register this game session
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

        // Store game state
        let game = Game {
            player1,
            player2,
            player1_points,
            player2_points,
            status: GameStatus::Active,
            winner: None,
        };

        env.storage().temporary().set(&game_key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&game_key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        Ok(())
    }

    /// End a game session. Called by the server/admin when game finishes.
    /// Calls game hub end_game().
    pub fn end_game(
        env: Env,
        session_id: u32,
        player1_won: bool,
    ) -> Result<(), Error> {
        // Only admin can end games
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        let game_key = DataKey::Game(session_id);
        let mut game: Game = env
            .storage()
            .temporary()
            .get(&game_key)
            .ok_or(Error::GameNotFound)?;

        if game.status != GameStatus::Active {
            return Err(Error::GameNotActive);
        }

        // Determine winner
        let winner = if player1_won {
            game.player1.clone()
        } else {
            game.player2.clone()
        };
        game.winner = Some(winner);
        game.status = GameStatus::Finished;

        env.storage().temporary().set(&game_key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&game_key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        // Call Game Hub to end session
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
    pub fn get_game(env: Env, session_id: u32) -> Result<Game, Error> {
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
}
