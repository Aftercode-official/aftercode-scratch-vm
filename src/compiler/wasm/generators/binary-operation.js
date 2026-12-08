
// @ts-check

const {
    F64,
    MODULE_HEADER,
    createSection,
    encodeName
} = require('../core/wasm-binary');

const {
    OPERATION_CODES
} = require('../registry/opcode-registry');

/**
 * Generate a WebAssembly module for a binary f64 operation.
 *
 * The generated module exports:
 * run(left: f64, right: f64): f64
 *
 * @param {string} opcode
 * @returns {Uint8Array|null}
 */
const generateBinaryOperation = opcode => {
    const wasmOpcode = OPERATION_CODES[opcode];

    if (typeof wasmOpcode !== 'number') {
        return null;
    }

    // Type: (f64, f64) -> f64
    const typeSection = createSection(1, [
        1, 0x60, 2, F64, F64, 1, F64
    ]);

    // One function using type index 0.
    const functionSection = createSection(3, [1, 0]);

    // Export the function as "run".
    const exportSection = createSection(7, [
        1, ...encodeName('run'), 0, 0
    ]);

    // local.get 0, local.get 1, operation, end
    const functionBody = [
        0, 0x20, 0, 0x20, 1, wasmOpcode, 0x0b
    ];

    const codeSection = createSection(10, [
        1,
        functionBody.length,
        ...functionBody
    ]);

    return new Uint8Array([
        ...MODULE_HEADER,
        ...typeSection,
        ...functionSection,
        ...exportSection,
        ...codeSection
    ]);
};

module.exports = {
    generateBinaryOperation
};
