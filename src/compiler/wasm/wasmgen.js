// @ts-check

/**
 * Aftercode WASM Generator
 *
 * Generates small WebAssembly modules for numeric operations.
 * This backend does not replace the JavaScript compiler.
 */

const {InputOpcode, InputType} = require('../enums');

/**
 * WebAssembly numeric operation opcodes.
 */
const OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ADD]: 0xa0,
    [InputOpcode.OP_SUBTRACT]: 0xa1,
    [InputOpcode.OP_MULTIPLY]: 0xa2,
    [InputOpcode.OP_DIVIDE]: 0xa3
});

const UNARY_OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ABS]: 0x99,
    [InputOpcode.OP_CEILING]: 0x9b,
    [InputOpcode.OP_FLOOR]: 0x9c,
    [InputOpcode.OP_SQRT]: 0x9f
});

const COMPARISON_OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_EQUALS]: 0x61,
    [InputOpcode.OP_GREATER]: 0x64,
    [InputOpcode.OP_LESS]: 0x63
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


/**
 * Generate a WebAssembly module from a numeric IR expression.
 *
 * Supported operations:
 * - Numeric constants
 * - Addition
 * - Subtraction
 * - Multiplication
 * - Division
 *
 * Unsupported numeric expressions are returned as JavaScript inputs.
 *
 * @param {*} root
 * @returns {{bytes: Uint8Array, inputs: Array<*>}|null}
 */
const generateExpression = root => {
    /** @type {Array<*>} */
    const inputs = [];

    /**
     * Encode a numeric constant as f64.const.
     * @param {number} value
     * @returns {number[]}
     */
    const encodeFloat64 = value => {
        const buffer = new ArrayBuffer(8);
        const view = new DataView(buffer);

        view.setFloat64(0, value, true);

        return [
            0x44,
            ...Array.from(new Uint8Array(buffer))
        ];
    };

    /**
     * Generate instructions for an IR expression.
     * @param {*} node
     * @returns {number[]|null}
     */
    const generateInstructions = node => {
        if (!node || typeof node.isAlwaysType !== 'function') {
            return null;
        }

        // Numeric constants can be embedded directly in WASM.
        if (node.opcode === InputOpcode.CONSTANT) {
            if (
                !node.isAlwaysType(InputType.NUMBER) ||
                typeof node.inputs.value !== 'number'
            ) {
                return null;
            }

            return encodeFloat64(node.inputs.value);
        }

                const operation = OPERATION_CODES[node.opcode];

        const unaryOperation = UNARY_OPERATION_CODES[node.opcode];

        const comparisonOperation = node === root
            ? COMPARISON_OPERATION_CODES[node.opcode]
            : undefined;

        // Comparisons are only compiled at the root level.
        // Both operands must be guaranteed numeric values.
        if (typeof comparisonOperation === 'number') {
            const leftNode = node.inputs.left;
            const rightNode = node.inputs.right;

            if (
                !leftNode.isAlwaysType(InputType.NUMBER) ||
                !rightNode.isAlwaysType(InputType.NUMBER)
            ) {
                return null;
            }

            const left = generateInstructions(leftNode);
            const right = generateInstructions(rightNode);

            if (!left || !right) {
                return null;
            }

            return [
                ...left,
                ...right,
                comparisonOperation
            ];
        }

        if (typeof unaryOperation === 'number') {
            const value = generateInstructions(node.inputs.value);

            if (!value) {
                return null;
            }

            return [
                ...value,
                unaryOperation
            ];
        }
        // Recursively compile supported binary operations.
        if (typeof operation === 'number') {
            const left = generateInstructions(node.inputs.left);
            const right = generateInstructions(node.inputs.right);

            if (!left || !right) {
                return null;
            }

            return [
                ...left,
                ...right,
                operation
            ];
        }

        // Unsupported expressions remain JavaScript inputs.
        // JavaScript evaluates them before calling WASM.
        if (node.isAlwaysType(InputType.NUMBER)) {
            const index = inputs.length;
            inputs.push(node);

            return [
                0x20,
                ...encodeU32(index)
            ];
        }

        return null;
    };

    const instructions = generateInstructions(root);

    if (!instructions) {
        return null;
    }

        // Comparisons return i32. Numeric expressions return f64.
    const resultType = COMPARISON_OPERATION_CODES[root.opcode] !== undefined
        ? 0x7f
        : 0x7c;

    const parameterTypes = new Array(inputs.length).fill(0x7c);

    const typeSection = createSection(1, [
        1,
        0x60,
        ...encodeU32(inputs.length),
        ...parameterTypes,
        1,
        resultType
    ]);

    const functionSection = createSection(3, [
        1,
        0
    ]);

    const exportSection = createSection(7, [
        1,
        3,
        0x72,
        0x75,
        0x6e,
        0,
        0
    ]);

    const functionBody = [
        0,
        ...instructions,
        0x0b
    ];

    const codeSection = createSection(10, [
        1,
        ...encodeU32(functionBody.length),
        ...functionBody
    ]);

    const moduleBytes = [
        0x00, 0x61, 0x73, 0x6d,
        0x01, 0x00, 0x00, 0x00,

        ...typeSection,
        ...functionSection,
        ...exportSection,
        ...codeSection
    ];

    return {
        bytes: new Uint8Array(moduleBytes),
        inputs
    };
};

module.exports = {
    generateBinaryOperation,
    generateExpression
};
