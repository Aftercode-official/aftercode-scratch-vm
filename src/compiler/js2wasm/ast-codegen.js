// @ts-check

/**
 * Aftercode JS2WASM AST Code Generator
 *
 * Compiles supported numeric JavaScript AST expressions
 * into real WebAssembly binary modules.
 *
 * Initial support:
 * - Numeric literals
 * - Unary + and -
 * - Binary +, -, *, /
 */

const {encodeFloat64} = require('../wasm/core/wasm-binary');
const {buildModule} = require('../wasm/core/module-builder');

const BINARY_CODES = Object.freeze({
    '+': 0xa0,
    '-': 0xa1,
    '*': 0xa2,
    '/': 0xa3
});

/**
 * Generate WASM instructions from an AST.
 *
 * @param {*} node
 * @returns {number[]|null}
 */
const generateInstructions = node => {
    if (!node || typeof node !== 'object') {
        return null;
    }

    switch (node.type) {
    case 'Literal':
        if (
            typeof node.value !== 'number' ||
            !Number.isFinite(node.value)
        ) {
            return null;
        }

        return encodeFloat64(node.value);

    case 'UnaryExpression': {
        const value = generateInstructions(node.argument);

        if (!value) {
            return null;
        }

        if (node.operator === '+') {
            return value;
        }

        if (node.operator === '-') {
            return [
                ...value,
                ...encodeFloat64(-1),
                0xa2
            ];
        }

        return null;
    }

    case 'BinaryExpression': {
        const opcode = BINARY_CODES[node.operator];

        if (typeof opcode !== 'number') {
            return null;
        }

        const left = generateInstructions(node.left);
        const right = generateInstructions(node.right);

        if (!left || !right) {
            return null;
        }

        return [
            ...left,
            ...right,
            opcode
        ];
    }

    default:
        return null;
    }
};

/**
 * Compile an ESTree expression into a WebAssembly module.
 *
 * @param {*} ast
 * @returns {Uint8Array|null}
 */
const generateAST = ast => {
    const instructions = generateInstructions(ast);

    if (!instructions) {
        return null;
    }

    return buildModule({
        inputCount: 0,
        localCount: 0,
        instructions,
        returnsBoolean: false,
        hostImports: []
    });
};

module.exports = {
    generateAST,
    generateInstructions
};
