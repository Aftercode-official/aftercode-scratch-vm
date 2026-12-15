
// @ts-check

/**
 * JS2WASM AST Code Generator
 *
 * Supports:
 * - Numeric literals
 * - Identifiers as WASM parameters
 * - Unary + and -
 * - Binary +, -, *, /
 */

const {
    encodeFloat64,
    encodeU32
} = require('../wasm/core/wasm-binary');

const {
    buildModule
} = require('../wasm/core/module-builder');

const BINARY_CODES = Object.freeze({
    '+': 0xa0,
    '-': 0xa1,
    '*': 0xa2,
    '/': 0xa3
});

/**
 * Collect unique identifiers in left-to-right order.
 *
 * @param {*} ast
 * @returns {string[]}
 */
const collectIdentifiers = ast => {
    const identifiers = [];
    const seen = new Set();

    const visit = node => {
        if (!node || typeof node !== 'object') {
            return;
        }

        if (node.type === 'Identifier') {
            if (!seen.has(node.name)) {
                seen.add(node.name);
                identifiers.push(node.name);
            }

            return;
        }

        if (node.type === 'UnaryExpression') {
            visit(node.argument);
            return;
        }

        if (node.type === 'BinaryExpression') {
            visit(node.left);
            visit(node.right);
        }
    };

    visit(ast);

    return identifiers;
};

/**
 * Generate WASM instructions.
 *
 * @param {*} node
 * @param {Map<string, number>} parameters
 * @returns {number[]|null}
 */
const generateInstructions = (node, parameters = new Map()) => {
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

    case 'Identifier': {
        if (!parameters.has(node.name)) {
            return null;
        }

        const index = parameters.get(node.name);

        return [
            0x20,
            ...encodeU32(index)
        ];
    }

    case 'UnaryExpression': {
        const value = generateInstructions(node.argument, parameters);

        if (!value) {
            return null;
        }

        if (node.operator === '+') {
            return value;
        }

        if (node.operator === '-') {
            return [
                ...value,
                0x9a // f64.neg
            ];
        }

        return null;
    }

    case 'BinaryExpression': {
        const opcode = BINARY_CODES[node.operator];

        if (typeof opcode !== 'number') {
            return null;
        }

        const left = generateInstructions(node.left, parameters);
        const right = generateInstructions(node.right, parameters);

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
 * Compile an AST into a WebAssembly module.
 *
 * @param {*} ast
 * @returns {Uint8Array|null}
 */
const generateAST = ast => {
    const identifiers = collectIdentifiers(ast);

    const parameters = new Map(
        identifiers.map((name, index) => [name, index])
    );

    const instructions = generateInstructions(ast, parameters);

    if (!instructions) {
        return null;
    }

    return buildModule({
        inputCount: identifiers.length,
        localCount: 0,
        instructions,
        returnsBoolean: false,
        hostImports: []
    });
};

module.exports = {
    generateAST,
    generateInstructions,
    collectIdentifiers
};
