pragma circom 2.0.0;

include "../node_modules/circomlib/circuits/poseidon.circom";
include "../node_modules/circomlib/circuits/comparators.circom";

// Hand Commitment Circuit for ZK Poker
// Proves:
//   1. card1 is in range [0, 51]
//   2. card2 is in range [0, 51]
//   3. card1 != card2
//   4. Poseidon(card1, card2, salt) === commitment
//
// Private inputs: card1, card2, salt
// Public inputs: commitment

template HandCommitment() {
    // Private inputs
    signal input card1;  // 0-51
    signal input card2;  // 0-51
    signal input salt;   // random salt for commitment

    // Public inputs
    signal input commitment;  // Poseidon hash commitment

    // 1. card1 < 52
    component lt1 = LessThan(6); // 6 bits enough for values < 64
    lt1.in[0] <== card1;
    lt1.in[1] <== 52;
    lt1.out === 1;

    // 2. card2 < 52
    component lt2 = LessThan(6);
    lt2.in[0] <== card2;
    lt2.in[1] <== 52;
    lt2.out === 1;

    // 3. card1 != card2
    component eq = IsEqual();
    eq.in[0] <== card1;
    eq.in[1] <== card2;
    eq.out === 0;

    // 4. Poseidon(card1, card2, salt) === commitment
    component hasher = Poseidon(3);
    hasher.inputs[0] <== card1;
    hasher.inputs[1] <== card2;
    hasher.inputs[2] <== salt;
    hasher.out === commitment;
}

component main {public [commitment]} = HandCommitment();
