pragma circom 2.0.0;

include "../node_modules/circomlib/circuits/poseidon.circom";

// Board Commitment Circuit for ZK Battleship
// Proves:
//   1. Board cells are binary (0 or 1)
//   2. Total ship cells equals expected count (6)
//   3. Poseidon hash of (board + salt) matches commitment
//
// Private inputs: board[25], salt
// Public inputs: commitment, totalShipCells

template BoardCommitment(n) {
    // Private inputs
    signal input board[n];    // 25 cells, 0 = empty, 1 = ship
    signal input salt;        // random salt for commitment

    // Public inputs
    signal input commitment;       // Poseidon hash commitment
    signal input totalShipCells;   // expected total ship cells (6)

    // 1. Ensure all cells are binary (0 or 1)
    for (var i = 0; i < n; i++) {
        board[i] * (1 - board[i]) === 0;
    }

    // 2. Count total ship cells and verify
    signal sums[n + 1];
    sums[0] <== 0;
    for (var i = 0; i < n; i++) {
        sums[i + 1] <== sums[i] + board[i];
    }
    sums[n] === totalShipCells;

    // 3. Compute Poseidon hash of board + salt
    // Poseidon can handle up to 16 inputs per call, so we chain:
    // Hash first 16 board cells
    component hash1 = Poseidon(16);
    for (var i = 0; i < 16; i++) {
        hash1.inputs[i] <== board[i];
    }

    // Hash remaining 9 board cells + salt + first hash
    component hash2 = Poseidon(11);
    for (var i = 0; i < 9; i++) {
        hash2.inputs[i] <== board[16 + i];
    }
    hash2.inputs[9] <== salt;
    hash2.inputs[10] <== hash1.out;

    // Verify commitment matches
    hash2.out === commitment;
}

component main {public [commitment, totalShipCells]} = BoardCommitment(25);
