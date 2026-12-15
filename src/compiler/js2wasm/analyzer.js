
'use strict';

/**
 * Aftercode JS2WASM - JavaScript AST Analyzer
 *
 * Phase 1:
 * - Analyze a JavaScript ESTree-compatible AST.
 * - Identify pure numeric expressions.
 * - Reject unsupported syntax safely.
 *
 * This module does not execute JavaScript and does not generate WASM yet.
 */

/**
 * Operators supported by the first JS2WASM analysis phase.
 */
const BINARY_OPERATORS = new Set([
    '+',
    '-',
    '*',
    '/',
    '%',
    '**'
]);

const UNARY_OPERATORS = new Set([
    '+',
    '-'
]);

/**
 * Create a standardized analysis result.
 * @param {boolean} supported
 * @param {string|null} reason
 * @returns {{supported: boolean, reason: string|null}}
 */
const result = (supported, reason = null) => ({
    supported,
    reason
});

/**
 * Check whether an AST node is a safe numeric expression.
 *
 * Supported:
 * - Numeric literals
 * - Unary + and -
 * - Binary +, -, *, /, %, **
 *
 * Identifiers, function calls, assignments and other expressions
 * are deliberately rejected in this first phase.
 *
 * @param {*} node
 * @returns {{supported: boolean, reason: string|null}}
 */
const analyzeExpression = node => {
    if (!node || typeof node !== 'object') {
        return result(false, 'Invalid or missing AST node.');
    }

    switch (node.type) {
    case 'Literal':
        if (
            typeof node.value === 'number' &&
            Number.isFinite(node.value)
        ) {
            return result(true);
        }

        return result(false, 'Only finite numeric literals are supported.');

    case 'UnaryExpression': {
        if (!UNARY_OPERATORS.has(node.operator)) {
            return result(false, `Unsupported unary operator: ${node.operator}`);
        }

        if (node.prefix !== true) {
            return result(false, 'Only prefix unary expressions are supported.');
        }

        return analyzeExpression(node.argument);
    }

    case 'BinaryExpression': {
        if (!BINARY_OPERATORS.has(node.operator)) {
            return result(false, `Unsupported binary operator: ${node.operator}`);
        }

        const left = analyzeExpression(node.left);

        if (!left.supported) {
            return left;
        }

        const right = analyzeExpression(node.right);

        if (!right.supported) {
            return right;
        }

        return result(true);
    }

    default:
        return result(false, `Unsupported expression type: ${node.type}`);
    }
};

/**
 * Analyze a JavaScript AST.
 *
 * The initial version accepts only:
 * - An Expression node containing a supported numeric expression.
 * - A Program containing exactly one ExpressionStatement.
 *
 * @param {*} ast ESTree-compatible AST.
 * @returns {{
 *   supported: boolean,
 *   reason: string|null,
 *   expression: Object|null
 * }}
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
        if (!Array.isArray(ast.body) || ast.body.length !== 1) {
            return {
                supported: false,
                reason: 'Only programs with one expression statement are supported.',
                expression: null
            };
        }

        const statement = ast.body[0];

        if (!statement || statement.type !== 'ExpressionStatement') {
            return {
                supported: false,
                reason: 'Only expression statements are supported.',
                expression: null
            };
        }

        expression = statement.expression;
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
