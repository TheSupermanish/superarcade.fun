pragma circom 2.0.0;

include "../node_modules/circomlib/circuits/poseidon.circom";

// Choice Commitment Circuit for ZK Rock-Paper-Scissors
// Proves:
//   1. Choice is valid (0=rock, 1=paper, 2=scissors)
//   2. Poseidon hash of (choice, salt) matches commitment
//
// Private inputs: choice, salt
// Public inputs: commitment

template ChoiceCommitment() {
    // Private inputs
    signal input choice;  // 0=rock, 1=paper, 2=scissors
    signal input salt;    // random salt for commitment

    // Public inputs
    signal input commitment;  // Poseidon hash commitment

    // 1. Ensure choice is valid: choice * (choice - 1) * (choice - 2) === 0
    signal c1;
    signal c2;
    c1 <== choice * (choice - 1);
    c2 <== c1 * (choice - 2);
    c2 === 0;

    // 2. Compute Poseidon hash of (choice, salt) and verify commitment
    component hasher = Poseidon(2);
    hasher.inputs[0] <== choice;
    hasher.inputs[1] <== salt;
    hasher.out === commitment;
}

component main {public [commitment]} = ChoiceCommitment();
