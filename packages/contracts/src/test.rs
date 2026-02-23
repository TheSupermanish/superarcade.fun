#![cfg(test)]

use super::*;
use soroban_sdk::{contract, contractimpl, testutils::Address as _, token, Env, Symbol, U256, Map};

// ─── Mock Game Hub ──────────────────────────────────────────
// A minimal stub that accepts start_game/end_game calls without doing anything.

#[contract]
pub struct MockGameHub;

#[contractimpl]
impl MockGameHub {
    pub fn start_game(
        _env: Env,
        _game_id: Address,
        _session_id: u32,
        _player1: Address,
        _player2: Address,
        _player1_points: i128,
        _player2_points: i128,
    ) {
    }

    pub fn end_game(_env: Env, _session_id: u32, _player1_won: bool) {}
}

// ─── Helpers ────────────────────────────────────────────────

/// Helper: Register the MoltiplyGame contract with mock game hub
fn setup_contract(env: &Env) -> (MoltiplyGameClient<'_>, Address, Address, Address, Address, Address) {
    let admin = Address::generate(env);
    let game_hub = env.register(MockGameHub, ());
    let zk_verifier = Address::generate(env);
    let token_addr = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let platform_wallet = Address::generate(env);

    let contract_id = env.register(
        MoltiplyGame,
        MoltiplyGameArgs::__constructor(
            &admin,
            &game_hub,
            &zk_verifier,
            &token_addr,
            &platform_wallet,
            &500u32,
        ),
    );
    let client = MoltiplyGameClient::new(env, &contract_id);
    (client, admin, game_hub, zk_verifier, token_addr, platform_wallet)
}

/// Helper: Setup contract with funded players for escrow tests
fn setup_with_funded_players(
    env: &Env,
) -> (
    MoltiplyGameClient<'_>,
    Address,
    Address,
    Address,
    Address,
    Address,
    Address,
) {
    let admin = Address::generate(env);
    let game_hub = env.register(MockGameHub, ());
    let zk_verifier = Address::generate(env);
    let token_addr = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let platform_wallet = Address::generate(env);
    let player1 = Address::generate(env);
    let player2 = Address::generate(env);

    let contract_id = env.register(
        MoltiplyGame,
        MoltiplyGameArgs::__constructor(
            &admin,
            &game_hub,
            &zk_verifier,
            &token_addr,
            &platform_wallet,
            &500u32,
        ),
    );
    let client = MoltiplyGameClient::new(env, &contract_id);

    // Mint tokens to players
    let sac = token::StellarAssetClient::new(env, &token_addr);
    sac.mint(&player1, &10_000_000_000); // 1000 XLM
    sac.mint(&player2, &10_000_000_000);

    // Approve contract to spend player tokens
    let tok = token::Client::new(env, &token_addr);
    tok.approve(&player1, &contract_id, &10_000_000_000i128, &(env.ledger().sequence() + 1_000_000));
    tok.approve(&player2, &contract_id, &10_000_000_000i128, &(env.ledger().sequence() + 1_000_000));

    (client, admin, token_addr, platform_wallet, contract_id, player1, player2)
}

// ─── Tests ──────────────────────────────────────────────────

#[test]
fn test_constructor() {
    let env = Env::default();
    let (client, admin, game_hub, zk_verifier, token_addr, platform_wallet) = setup_contract(&env);

    assert_eq!(client.get_admin(), admin);
    assert_eq!(client.get_hub(), game_hub);
    assert_eq!(client.get_verifier(), zk_verifier);
    assert_eq!(client.get_token(), token_addr);
    assert_eq!(client.get_platform_wallet(), platform_wallet);
    assert_eq!(client.get_platform_fee_bps(), 500);
}

#[test]
fn test_set_admin() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    let new_admin = Address::generate(&env);
    client.set_admin(&new_admin);
    assert_eq!(client.get_admin(), new_admin);
}

#[test]
fn test_set_hub() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    let new_hub = Address::generate(&env);
    client.set_hub(&new_hub);
    assert_eq!(client.get_hub(), new_hub);
}

#[test]
fn test_set_verifier() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    let new_verifier = Address::generate(&env);
    client.set_verifier(&new_verifier);
    assert_eq!(client.get_verifier(), new_verifier);
}

#[test]
fn test_set_token() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    let new_token = Address::generate(&env);
    client.set_token(&new_token);
    assert_eq!(client.get_token(), new_token);
}

#[test]
fn test_set_platform_wallet() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    let new_wallet = Address::generate(&env);
    client.set_platform_wallet(&new_wallet);
    assert_eq!(client.get_platform_wallet(), new_wallet);
}

#[test]
fn test_set_platform_fee_bps() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    client.set_platform_fee_bps(&1000);
    assert_eq!(client.get_platform_fee_bps(), 1000);
}

#[test]
fn test_game_not_found() {
    let env = Env::default();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    let result = client.try_get_game(&999);
    assert!(result.is_err());
}

#[test]
fn test_end_game_not_found() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    let result = client.try_end_game(&999, &GameOutcome::Player1Won);
    assert!(result.is_err());
}

#[test]
fn test_submit_commitment_game_not_found() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, _hub, _verifier, _token, _platform) = setup_contract(&env);

    let player = Address::generate(&env);
    let commitment = U256::from_u32(&env, 12345);
    let proof_a = BytesN::from_array(&env, &[0u8; 64]);
    let proof_b = BytesN::from_array(&env, &[0u8; 128]);
    let proof_c = BytesN::from_array(&env, &[0u8; 64]);
    let circuit_id = Symbol::new(&env, "choice");
    let public_inputs: Vec<U256> = Vec::from_array(&env, [commitment.clone()]);

    let result = client.try_submit_commitment(
        &999,
        &player,
        &commitment,
        &proof_a,
        &proof_b,
        &proof_c,
        &circuit_id,
        &public_inputs,
    );
    assert!(result.is_err());
}

#[test]
fn test_game_session_struct() {
    let env = Env::default();
    let player1 = Address::generate(&env);
    let player2 = Address::generate(&env);

    let game = GameSession {
        player1: player1.clone(),
        player2: player2.clone(),
        game_type: Symbol::new(&env, "rps"),
        player1_points: 100,
        player2_points: 100,
        commitments: Map::new(&env),
        proof_verified: Map::new(&env),
        status: GameStatus::Active,
        winner: None,
        wager_amount: 0,
        escrow_funded: false,
    };

    assert_eq!(game.player1, player1);
    assert_eq!(game.player2, player2);
    assert_eq!(game.status, GameStatus::Active);
    assert!(game.winner.is_none());
    assert_eq!(game.wager_amount, 0);
    assert!(!game.escrow_funded);
}

#[test]
fn test_error_values() {
    assert_ne!(Error::AlreadyInitialized as u32, Error::NotInitialized as u32);
    assert_ne!(Error::NotAdmin as u32, Error::GameNotFound as u32);
    assert_ne!(Error::GameAlreadyExists as u32, Error::GameNotActive as u32);
    assert_ne!(Error::InvalidPlayer as u32, Error::ZkVerificationFailed as u32);
    assert_ne!(Error::InsufficientAllowance as u32, Error::TransferFailed as u32);
}

#[test]
fn test_commitment_verified_event() {
    let env = Env::default();
    let player = Address::generate(&env);

    let event = CommitmentVerified {
        session_id: 42,
        player: player.clone(),
    };

    assert_eq!(event.session_id, 42);
    assert_eq!(event.player, player);
}

#[test]
fn test_escrow_player1_wins() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, token_addr, platform_wallet, _contract_id, player1, player2) =
        setup_with_funded_players(&env);

    let tok = token::Client::new(&env, &token_addr);
    let wager: i128 = 100_000_000; // 10 XLM

    let p1_before = tok.balance(&player1);
    let p2_before = tok.balance(&player2);
    let plat_before = tok.balance(&platform_wallet);

    // Start game with wager
    client.start_game(
        &1u32,
        &player1,
        &player2,
        &Symbol::new(&env, "ttt"),
        &100,
        &100,
        &wager,
    );

    let game = client.get_game(&1);
    assert_eq!(game.wager_amount, wager);
    assert!(game.escrow_funded);

    // Both players should have wager deducted
    assert_eq!(tok.balance(&player1), p1_before - wager);
    assert_eq!(tok.balance(&player2), p2_before - wager);

    // End game — player1 wins
    client.end_game(&1u32, &GameOutcome::Player1Won);

    let pot = wager * 2;
    let fee = (pot * 500) / 10000; // 5%
    let payout = pot - fee;

    assert_eq!(tok.balance(&player1), p1_before - wager + payout);
    assert_eq!(tok.balance(&player2), p2_before - wager);
    assert_eq!(tok.balance(&platform_wallet), plat_before + fee);
}

#[test]
fn test_escrow_player2_wins() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, token_addr, platform_wallet, _contract_id, player1, player2) =
        setup_with_funded_players(&env);

    let tok = token::Client::new(&env, &token_addr);
    let wager: i128 = 50_000_000; // 5 XLM

    let p1_before = tok.balance(&player1);
    let p2_before = tok.balance(&player2);
    let plat_before = tok.balance(&platform_wallet);

    client.start_game(
        &2u32,
        &player1,
        &player2,
        &Symbol::new(&env, "rps"),
        &100,
        &100,
        &wager,
    );

    client.end_game(&2u32, &GameOutcome::Player2Won);

    let pot = wager * 2;
    let fee = (pot * 500) / 10000;
    let payout = pot - fee;

    assert_eq!(tok.balance(&player1), p1_before - wager);
    assert_eq!(tok.balance(&player2), p2_before - wager + payout);
    assert_eq!(tok.balance(&platform_wallet), plat_before + fee);
}

#[test]
fn test_escrow_draw_refund() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, token_addr, _platform_wallet, _contract_id, player1, player2) =
        setup_with_funded_players(&env);

    let tok = token::Client::new(&env, &token_addr);
    let wager: i128 = 100_000_000;

    let p1_before = tok.balance(&player1);
    let p2_before = tok.balance(&player2);

    client.start_game(
        &3u32,
        &player1,
        &player2,
        &Symbol::new(&env, "ttt"),
        &100,
        &100,
        &wager,
    );

    // End game — draw
    client.end_game(&3u32, &GameOutcome::Draw);

    // Both players should get full refund
    assert_eq!(tok.balance(&player1), p1_before);
    assert_eq!(tok.balance(&player2), p2_before);
}

#[test]
fn test_no_wager_game() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, token_addr, _platform_wallet, _contract_id, player1, player2) =
        setup_with_funded_players(&env);

    let tok = token::Client::new(&env, &token_addr);
    let p1_before = tok.balance(&player1);
    let p2_before = tok.balance(&player2);

    // Start game with zero wager
    client.start_game(
        &4u32,
        &player1,
        &player2,
        &Symbol::new(&env, "ttt"),
        &100,
        &100,
        &0i128,
    );

    let game = client.get_game(&4);
    assert_eq!(game.wager_amount, 0);
    assert!(!game.escrow_funded);

    // Balances unchanged
    assert_eq!(tok.balance(&player1), p1_before);
    assert_eq!(tok.balance(&player2), p2_before);

    // End game works normally
    client.end_game(&4u32, &GameOutcome::Player1Won);
}

#[test]
fn test_emergency_refund() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, token_addr, _platform_wallet, _contract_id, player1, player2) =
        setup_with_funded_players(&env);

    let tok = token::Client::new(&env, &token_addr);
    let wager: i128 = 100_000_000;

    let p1_before = tok.balance(&player1);
    let p2_before = tok.balance(&player2);

    client.start_game(
        &5u32,
        &player1,
        &player2,
        &Symbol::new(&env, "ttt"),
        &100,
        &100,
        &wager,
    );

    // Emergency refund
    client.emergency_refund(&5u32);

    // Both players get their wager back
    assert_eq!(tok.balance(&player1), p1_before);
    assert_eq!(tok.balance(&player2), p2_before);

    // Game should be finished
    let game = client.get_game(&5);
    assert_eq!(game.status, GameStatus::Finished);
    assert!(!game.escrow_funded);
}

#[test]
fn test_platform_fee_calculation() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin, token_addr, platform_wallet, _contract_id, player1, player2) =
        setup_with_funded_players(&env);

    // Change fee to 10%
    client.set_platform_fee_bps(&1000);

    let tok = token::Client::new(&env, &token_addr);
    let wager: i128 = 100_000_000; // 10 XLM

    let p1_before = tok.balance(&player1);
    let plat_before = tok.balance(&platform_wallet);

    client.start_game(
        &6u32,
        &player1,
        &player2,
        &Symbol::new(&env, "ttt"),
        &100,
        &100,
        &wager,
    );

    client.end_game(&6u32, &GameOutcome::Player1Won);

    let pot = wager * 2;
    let fee = (pot * 1000) / 10000; // 10%
    let payout = pot - fee;

    assert_eq!(tok.balance(&player1), p1_before - wager + payout);
    assert_eq!(tok.balance(&platform_wallet), plat_before + fee);
}
