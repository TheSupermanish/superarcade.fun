#![cfg(test)]

use super::*;
use soroban_sdk::{
    crypto::bn254::{Bn254G1Affine, Bn254G2Affine, Fr},
    testutils::Address as _,
    Env, U256, Vec,
};

/// Helper: Create the ZK verifier contract
fn setup_contract(env: &Env) -> (ZkVerifierContractClient, Address) {
    let admin = Address::generate(env);
    let contract_id = env.register(
        ZkVerifierContract,
        ZkVerifierContractArgs::__constructor(&admin),
    );
    let client = ZkVerifierContractClient::new(env, &contract_id);
    (client, admin)
}

/// Helper: BN254 G1 generator point (1, 2)
fn g1_generator(env: &Env) -> BytesN<64> {
    let mut bytes = [0u8; 64];
    bytes[31] = 1; // X = 1
    bytes[63] = 2; // Y = 2
    BytesN::from_array(env, &bytes)
}

/// Helper: Create a U256 from a u32
fn u256_from_u32(env: &Env, val: u32) -> U256 {
    U256::from_u32(env, val)
}

#[test]
fn test_constructor_and_admin() {
    let env = Env::default();
    let (client, admin) = setup_contract(&env);

    let stored_admin = client.get_admin();
    assert_eq!(stored_admin, admin);
}

#[test]
fn test_set_admin() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin) = setup_contract(&env);

    let new_admin = Address::generate(&env);
    client.set_admin(&new_admin);

    assert_eq!(client.get_admin(), new_admin);
}

#[test]
fn test_set_vkey_and_retrieve() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin) = setup_contract(&env);

    let vk = VerificationKey {
        alpha_g1: g1_generator(&env),
        neg_beta_g2: BytesN::from_array(&env, &[0u8; 128]),
        neg_gamma_g2: BytesN::from_array(&env, &[0u8; 128]),
        neg_delta_g2: BytesN::from_array(&env, &[0u8; 128]),
        ic: Vec::from_array(&env, [g1_generator(&env), g1_generator(&env)]),
    };

    let circuit_id = Symbol::new(&env, "test");
    client.set_vkey(&circuit_id, &vk);
    // If we get here without panic, the vkey was stored successfully
}

#[test]
fn test_verify_invalid_input_count() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin) = setup_contract(&env);

    // VK with IC of length 2 (expects 1 public input)
    let vk = VerificationKey {
        alpha_g1: g1_generator(&env),
        neg_beta_g2: BytesN::from_array(&env, &[0u8; 128]),
        neg_gamma_g2: BytesN::from_array(&env, &[0u8; 128]),
        neg_delta_g2: BytesN::from_array(&env, &[0u8; 128]),
        ic: Vec::from_array(&env, [g1_generator(&env), g1_generator(&env)]),
    };

    let circuit_id = Symbol::new(&env, "test");
    client.set_vkey(&circuit_id, &vk);

    // Pass 2 public inputs when IC expects 1
    let public_inputs: Vec<U256> = Vec::from_array(
        &env,
        [u256_from_u32(&env, 1), u256_from_u32(&env, 2)],
    );

    let result = client.try_verify(
        &circuit_id,
        &g1_generator(&env),
        &BytesN::from_array(&env, &[0u8; 128]),
        &g1_generator(&env),
        &public_inputs,
    );

    assert!(result.is_err());
}

#[test]
fn test_verify_vkey_not_found() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, _admin) = setup_contract(&env);

    let circuit_id = Symbol::new(&env, "nonexistent");
    let public_inputs: Vec<U256> = Vec::from_array(&env, [u256_from_u32(&env, 1)]);

    let result = client.try_verify(
        &circuit_id,
        &g1_generator(&env),
        &BytesN::from_array(&env, &[0u8; 128]),
        &g1_generator(&env),
        &public_inputs,
    );

    assert!(result.is_err());
}

#[test]
fn test_g1_operations() {
    let env = Env::default();

    let g1 = Bn254G1Affine::from_bytes(g1_generator(&env));

    // G1 + G1 = 2*G1
    let sum = env.crypto().bn254().g1_add(&g1, &g1);

    // 2 * G1 = 2*G1
    let scalar_2 = Fr::from_u256(u256_from_u32(&env, 2));
    let product = env.crypto().bn254().g1_mul(&g1, &scalar_2);

    // sum and product should be the same
    assert_eq!(sum.to_array(), product.to_array());
}

#[test]
fn test_g1_mul_by_zero() {
    let env = Env::default();
    let g1 = Bn254G1Affine::from_bytes(g1_generator(&env));
    let zero = Fr::from_u256(u256_from_u32(&env, 0));
    let result = env.crypto().bn254().g1_mul(&g1, &zero);

    // Result should be point at infinity (all zeros)
    assert_eq!(result.to_array(), [0u8; 64]);
}

#[test]
fn test_g1_mul_by_one() {
    let env = Env::default();
    let g1 = Bn254G1Affine::from_bytes(g1_generator(&env));
    let one = Fr::from_u256(u256_from_u32(&env, 1));
    let result = env.crypto().bn254().g1_mul(&g1, &one);

    // Result should be the same as the input
    assert_eq!(result.to_array(), g1.to_array());
}

#[test]
fn test_pairing_check_trivial() {
    // Test: e(G1, G2) * e(-G1, G2) == 1
    let env = Env::default();

    let g1 = Bn254G1Affine::from_bytes(g1_generator(&env));
    let neg_g1 = -&g1;

    // BN254 G2 generator (from Ethereum test vectors / CAP-0074)
    // Format: X_c1 || X_c0 || Y_c1 || Y_c0
    let g2_bytes: [u8; 128] = [
        0x19, 0x8e, 0x93, 0x93, 0x92, 0x0d, 0x48, 0x3a, 0x72, 0x60, 0xbf, 0xb7, 0x31, 0xfb,
        0x5d, 0x25, 0xf1, 0xaa, 0x49, 0x33, 0x35, 0xa9, 0xe7, 0x12, 0x97, 0xe4, 0x85, 0xb7,
        0xae, 0xf3, 0x12, 0xc2,
        0x18, 0x00, 0xde, 0xef, 0x12, 0x1f, 0x1e, 0x76, 0x42, 0x6a, 0x00, 0x66, 0x5e, 0x5c,
        0x44, 0x79, 0x67, 0x43, 0x22, 0xd4, 0xf7, 0x5e, 0xda, 0xdd, 0x46, 0xde, 0xbd, 0x5c,
        0xd9, 0x92, 0xf6, 0xed,
        0x09, 0x06, 0x89, 0xd0, 0x58, 0x5f, 0xf0, 0x75, 0xec, 0x9e, 0x99, 0xad, 0x69, 0x0c,
        0x33, 0x95, 0xbc, 0x4b, 0x31, 0x33, 0x70, 0xb3, 0x8e, 0xf3, 0x55, 0xac, 0xda, 0xdc,
        0xd1, 0x22, 0x97, 0x5b,
        0x12, 0xc8, 0x5e, 0xa5, 0xdb, 0x8c, 0x6d, 0xeb, 0x4a, 0xab, 0x71, 0x80, 0x8d, 0xcb,
        0x40, 0x8f, 0xe3, 0xd1, 0xe7, 0x69, 0x0c, 0x43, 0xd3, 0x7b, 0x4c, 0xe6, 0xcc, 0x01,
        0x66, 0xfa, 0x7d, 0xaa,
    ];
    let g2 = Bn254G2Affine::from_bytes(BytesN::from_array(&env, &g2_bytes));

    let g1_vec: Vec<Bn254G1Affine> = Vec::from_array(&env, [g1, neg_g1]);
    let g2_vec: Vec<Bn254G2Affine> = Vec::from_array(&env, [g2.clone(), g2]);

    let result = env.crypto().bn254().pairing_check(g1_vec, g2_vec);
    assert!(result);
}

#[test]
fn test_g1_add_commutative() {
    // Verify g1_add(A, B) == g1_add(B, A)
    let env = Env::default();

    let g1 = Bn254G1Affine::from_bytes(g1_generator(&env));
    let scalar_3 = Fr::from_u256(u256_from_u32(&env, 3));
    let g1_3 = env.crypto().bn254().g1_mul(&g1, &scalar_3); // 3*G1

    let sum_ab = env.crypto().bn254().g1_add(&g1, &g1_3);
    let sum_ba = env.crypto().bn254().g1_add(&g1_3, &g1);

    assert_eq!(sum_ab.to_array(), sum_ba.to_array());
}

#[test]
fn test_g1_add_identity() {
    // G1 + 0 = G1
    let env = Env::default();

    let g1 = Bn254G1Affine::from_bytes(g1_generator(&env));
    let zero = Bn254G1Affine::from_bytes(BytesN::from_array(&env, &[0u8; 64]));

    let result = env.crypto().bn254().g1_add(&g1, &zero);
    assert_eq!(result.to_array(), g1.to_array());
}

#[test]
fn test_g1_add_inverse() {
    // G1 + (-G1) = 0
    let env = Env::default();

    let g1 = Bn254G1Affine::from_bytes(g1_generator(&env));
    let neg_g1 = -&g1;

    let result = env.crypto().bn254().g1_add(&g1, &neg_g1);
    assert_eq!(result.to_array(), [0u8; 64]);
}

#[test]
fn test_scalar_mul_distributive() {
    // (a + b) * G = a*G + b*G
    let env = Env::default();

    let g1 = Bn254G1Affine::from_bytes(g1_generator(&env));
    let a = Fr::from_u256(u256_from_u32(&env, 5));
    let b = Fr::from_u256(u256_from_u32(&env, 7));
    let ab = Fr::from_u256(u256_from_u32(&env, 12));

    let ag = env.crypto().bn254().g1_mul(&g1, &a);
    let bg = env.crypto().bn254().g1_mul(&g1, &b);
    let sum = env.crypto().bn254().g1_add(&ag, &bg);

    let abg = env.crypto().bn254().g1_mul(&g1, &ab);

    assert_eq!(sum.to_array(), abg.to_array());
}
