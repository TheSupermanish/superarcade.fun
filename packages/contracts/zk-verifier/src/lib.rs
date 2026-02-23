#![no_std]

mod test;

use soroban_sdk::{
    contract, contractimpl, contracttype, contracterror,
    crypto::bn254::{Bn254G1Affine, Bn254G2Affine, Fr},
    Address, BytesN, Env, Symbol, Vec, U256,
};

// ─── Data Types ─────────────────────────────────────────────

/// Verification key stored per circuit.
/// Points are stored as raw bytes for contract storage compatibility.
#[contracttype]
#[derive(Clone, Debug)]
pub struct VerificationKey {
    pub alpha_g1: BytesN<64>,      // G1 point (X || Y, 32 bytes each, big-endian)
    pub neg_beta_g2: BytesN<128>,  // Pre-negated G2 point
    pub neg_gamma_g2: BytesN<128>, // Pre-negated G2 point
    pub neg_delta_g2: BytesN<128>, // Pre-negated G2 point
    pub ic: Vec<BytesN<64>>,       // IC[0..n] G1 points (n = public inputs + 1)
}

#[contracttype]
#[derive(Clone, Debug)]
pub enum DataKey {
    Admin,
    VKey(Symbol),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotAdmin = 1,
    NotInitialized = 2,
    VKeyNotFound = 3,
    InvalidInputCount = 4,
    VerificationFailed = 5,
}

// ─── Contract ───────────────────────────────────────────────

#[contract]
pub struct ZkVerifierContract;

#[contractimpl]
impl ZkVerifierContract {
    /// Initialize with admin address.
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    /// Store a verification key for a circuit. Admin only.
    pub fn set_vkey(
        env: Env,
        circuit_id: Symbol,
        vk: VerificationKey,
    ) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();

        env.storage()
            .persistent()
            .set(&DataKey::VKey(circuit_id), &vk);

        Ok(())
    }

    /// Verify a Groth16 proof for the given circuit and public inputs.
    ///
    /// Groth16 verification equation:
    ///   e(A, B) * e(prepared_inputs, -gamma) * e(C, -delta) * e(alpha, -beta) == 1
    ///
    /// Using pairing_check with 4 pairs:
    ///   g1_vec = [proof_a, prepared_inputs, proof_c, alpha_g1]
    ///   g2_vec = [proof_b, neg_gamma_g2, neg_delta_g2, neg_beta_g2]
    pub fn verify(
        env: Env,
        circuit_id: Symbol,
        proof_a: BytesN<64>,
        proof_b: BytesN<128>,
        proof_c: BytesN<64>,
        public_inputs: Vec<U256>,
    ) -> Result<bool, Error> {
        // Load verification key
        let vk: VerificationKey = env
            .storage()
            .persistent()
            .get(&DataKey::VKey(circuit_id))
            .ok_or(Error::VKeyNotFound)?;

        let num_inputs = public_inputs.len();
        let ic_len = vk.ic.len();

        // IC must have exactly (num_inputs + 1) elements
        if ic_len != num_inputs + 1 {
            return Err(Error::InvalidInputCount);
        }

        // Convert IC[0] from storage bytes to G1 affine point
        let mut prepared_inputs = Bn254G1Affine::from_bytes(vk.ic.get(0).unwrap());

        // Compute prepared_inputs = IC[0] + sum(public_inputs[i] * IC[i+1])
        for i in 0..num_inputs {
            let scalar = Fr::from_u256(public_inputs.get(i).unwrap());
            let ic_point = Bn254G1Affine::from_bytes(vk.ic.get(i + 1).unwrap());

            // scalar * G1 point
            let product = env.crypto().bn254().g1_mul(&ic_point, &scalar);
            // accumulate
            prepared_inputs = env.crypto().bn254().g1_add(&prepared_inputs, &product);
        }

        // Convert proof and vkey points to native types
        let a = Bn254G1Affine::from_bytes(proof_a);
        let b = Bn254G2Affine::from_bytes(proof_b);
        let c = Bn254G1Affine::from_bytes(proof_c);
        let alpha = Bn254G1Affine::from_bytes(vk.alpha_g1);
        let neg_beta = Bn254G2Affine::from_bytes(vk.neg_beta_g2);
        let neg_gamma = Bn254G2Affine::from_bytes(vk.neg_gamma_g2);
        let neg_delta = Bn254G2Affine::from_bytes(vk.neg_delta_g2);

        // Build pairing check vectors
        // e(A, B) * e(prepared_inputs, -gamma) * e(C, -delta) * e(alpha, -beta) == 1
        let g1_vec: Vec<Bn254G1Affine> = Vec::from_array(
            &env,
            [a, prepared_inputs, c, alpha],
        );
        let g2_vec: Vec<Bn254G2Affine> = Vec::from_array(
            &env,
            [b, neg_gamma, neg_delta, neg_beta],
        );

        // pairing_check returns true if the check passes, false otherwise
        let valid = env.crypto().bn254().pairing_check(g1_vec, g2_vec);

        Ok(valid)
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
}
