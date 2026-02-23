pragma circom 2.0.0;

include "../node_modules/circomlib/circuits/poseidon.circom";

// Proves knowledge of a seed such that Poseidon(seed) === commitment.
// Used for provable randomness in ZK Poker: both players commit seeds,
// then reveal them to derive a deterministic deck shuffle.
template SeedCommitment() {
    signal input seed;       // private
    signal input commitment; // public

    component hasher = Poseidon(1);
    hasher.inputs[0] <== seed;

    commitment === hasher.out;
}

component main {public [commitment]} = SeedCommitment();
