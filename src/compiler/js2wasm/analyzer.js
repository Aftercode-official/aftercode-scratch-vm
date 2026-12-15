
// @ts-check

'use strict';

/**
 * JS2WASM AST Analyzer
 *
 * Supports numeric expressions containing:
 * - Numeric literals
 * - Identifiers
 * - Unary + and -
 * - Binary +, -, *, /
 */

const BINARY_OPERATORS = new Set([
    '+',
    '-',
    '*',
    '/'
]);

const UNARY_OPERATORS = new Set([
    '+',
    '-'
]);

const result = (supported, reason = null) => ({
    supported,
    reason
});

/**
 * Analyze an expression recursively.
 *
 * @param {*} node
 * @returns {{supported: boolean, reason: string|null}}
 */
const analyzeExpression = node => {
    if (!node || typeof node !== 'object') {
        return result(false, 'Invalid AST node.');
    }

    switch (node.type) {
    case 'Literal':
        return typeof node.value === 'number' &&
            Number.isFinite(node.value) ?
            result(true) :
            result(false, 'Only finite numeric literals are supported.');

    case 'Identifier':
        return typeof node.name === 'string' &&
            node.name.length > 0 ?
            result(true) :
            result(false, 'Invalid identifier.');

    case 'UnaryExpression':
        if (
            !node.prefix ||
            !UNARY_OPERATORS.has(node.operator)
        ) {
            return result(false, 'Unsupported unary expression.');
        }

        return analyzeExpression(node.argument);

    case 'BinaryExpression': {
        if (!BINARY_OPERATORS.has(node.operator)) {
            return result(false, `Unsupported operator: ${node.operator}`);
        }

        const left = analyzeExpression(node.left);

        if (!left.supported) {
            return left;
        }

        return analyzeExpression(node.right);
    }

    default:
        return result(false, `Unsupported expression: ${node.type}`);
    }
};

/**
 * Analyze an expression or a single-expression Program.
 *
 * @param {*} ast
 */
const analyze = ast => {
    if (!ast || typeof ast !== 'object') {
        return {
            supported: false,
            reason: 'Invalid AST.',
            expression: null
        };
    }

    let expression = ast;

    if (ast.type === 'Program') {
        if (
            !Array.isArray(ast.body) ||
            ast.body.length !== 1 ||
            ast.body[0].type !== 'ExpressionStatement'
        ) {
            return {
                supported: false,
                reason: 'Only one expression statement is supported.',
                expression: null
            };
        }

        expression = ast.body[0].expression;
    }

    const analysis = analyzeExpression(expression);

    return {
        supported: analysis.supported,
        reason: analysis.reason,
        expression: analysis.supported ? expression : null
    };
};

module.exports = {
    analyze,
    analyzeExpression
};
