
// @ts-check

/**
 * Aftercode WASM Generator
 *
 * Generates small WebAssembly modules for numeric operations.
 * This backend does not replace the JavaScript compiler.
 */

const {InputOpcode} = require('../enums');

/**
 * WebAssembly numeric operation opcodes.
 */
const OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ADD]: 0xa0,
    [InputOpcode.OP_SUBTRACT]: 0xa1,
    [InputOpcode.OP_MULTIPLY]: 0xa2,
    [InputOpcode.OP_DIVIDE]: 0xa3
});

/**
 * Encode an unsigned integer using LEB128.
 * @param {number} value
 * @returns {number[]}
 */
const encodeU32 = value => {
    const bytes = [];

    do {
        let byte = value & 0x7f;
        value >>>= 7;

        if (value !== 0) {
            byte |= 0x80;
        }

        bytes.push(byte);
    } while (value !== 0);

    return bytes;
};

/**
 * Create a WebAssembly section.
 * @param {number} id
 * @param {number[]} payload
 * @returns {number[]}
 */
const createSection = (id, payload) => [
    id,
    ...encodeU32(payload.length),
    ...payload
];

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
        1,
        0x60,
        2,
        0x7c,
        0x7c,
        1,
        0x7c
    ]);

    // One function using type index 0.
    const functionSection = createSection(3, [
        1,
        0
    ]);

    // Export the function as "run".
    const exportSection = createSection(7, [
        1,
        3,
        0x72,
        0x75,
        0x6e,
        0,
        0
    ]);

    // Function body:
    // local.get 0
    // local.get 1
    // numeric operation
    // end
    const functionBody = [
        0,
        0x20, 0,
        0x20, 1,
        wasmOpcode,
        0x0b
    ];

    const codeSection = createSection(10, [
        1,
        functionBody.length,
        ...functionBody
    ]);

    const moduleBytes = [
        // WebAssembly magic number and version.
        0x00, 0x61, 0x73, 0x6d,
        0x01, 0x00, 0x00, 0x00,

        ...typeSection,
        ...functionSection,
        ...exportSection,
        ...codeSection
    ];

    return new Uint8Array(moduleBytes);
};

module.exports = {
    generateBinaryOperation
};
  
