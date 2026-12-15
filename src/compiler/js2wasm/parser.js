// @ts-check

/**
 * Aftercode JS2WASM parser
 *
 * Parses a JavaScript *expression* into an ESTree-compatible AST. It has no
 * dependencies, so it works with the repository's frozen lock file.
 *
 * Supported: number / string / boolean / null literals, identifiers,
 * member access (a.b, a[b]), calls, unary (+ - ! ~ typeof void),
 * binary and logical operators, and the conditional operator.
 *
 * Anything else (assignment, functions, objects, arrays, template strings,
 * statements ...) throws a JS2WasmSyntaxError. A syntax error means "this
 * source is not supported", so the caller keeps running plain JavaScript.
 */

class JS2WasmSyntaxError extends Error {
    /**
     * @param {string} message
     * @param {number} position Index in the source where the problem was found.
     */
    constructor (message, position) {
        super(`${message} (at ${position})`);
        this.name = 'JS2WasmSyntaxError';
        this.position = position;
    }
}

/**
 * @typedef {object} Token
 * @property {string} type 'number' | 'string' | 'name' | 'punct' | 'eof'
 * @property {string} value Source text (decoded text for strings).
 * @property {number} start
 * @property {number} end
 */

/**
 * Longest first, so that '>>>' wins over '>>' and '>'. '++' and '--' are tokens
 * of their own (as in JavaScript, where --a decrements a). The parser does not
 * support them, so they are rejected instead of being read as two signs.
 */
const PUNCTUATORS = [
    '>>>', '===', '!==', '**', '==', '!=', '<=', '>=', '&&', '||', '??', '<<', '>>', '++', '--',
    '+', '-', '*', '/', '%', '<', '>', '!', '~', '&', '|', '^', '?', ':', '(', ')', '[', ']', '.', ','
];

const NUMBER_PATTERN = /^(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
const NAME_START = /[A-Za-z_$]/;
const NAME_PART = /[A-Za-z0-9_$]/;

const SIMPLE_ESCAPES = {
    n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\\': '\\', '\'': '\'', '"': '"'
};

/**
 * Split source text into tokens.
 * @param {string} source
 * @returns {Token[]}
 */
const tokenize = source => {
    /** @type {Token[]} */
    const tokens = [];
    let i = 0;

    while (i < source.length) {
        const ch = source[i];

        if (/\s/.test(ch)) {
            i++;
            continue;
        }

        if (source.startsWith('//', i)) {
            while (i < source.length && source[i] !== '\n') i++;
            continue;
        }

        if (source.startsWith('/*', i)) {
            const close = source.indexOf('*/', i + 2);
            if (close < 0) throw new JS2WasmSyntaxError('Unterminated comment', i);
            i = close + 2;
            continue;
        }

        if (/\d/.test(ch) || (ch === '.' && /\d/.test(source[i + 1] || ''))) {
            const match = NUMBER_PATTERN.exec(source.slice(i));
            if (!match) throw new JS2WasmSyntaxError('Invalid number', i);
            const raw = match[0];
            // Legacy octal such as 010, and a name glued to a number (1abc), are errors.
            if (/^0\d/.test(raw) || NAME_PART.test(source[i + raw.length] || '')) {
                throw new JS2WasmSyntaxError('Invalid number', i);
            }
            tokens.push({type: 'number', value: raw, start: i, end: i + raw.length});
            i += raw.length;
            continue;
        }

        if (ch === '"' || ch === '\'') {
            const start = i;
            let text = '';
            i++;
            for (;;) {
                if (i >= source.length || source[i] === '\n') {
                    throw new JS2WasmSyntaxError('Unterminated string', start);
                }
                const current = source[i];
                if (current === ch) {
                    i++;
                    break;
                }
                if (current !== '\\') {
                    text += current;
                    i++;
                    continue;
                }
                const next = source[i + 1];
                if (Object.prototype.hasOwnProperty.call(SIMPLE_ESCAPES, next) &&
                    !(next === '0' && /\d/.test(source[i + 2] || ''))) {
                    text += SIMPLE_ESCAPES[next];
                    i += 2;
                } else if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(source.slice(i + 2, i + 4))) {
                    text += String.fromCharCode(parseInt(source.slice(i + 2, i + 4), 16));
                    i += 4;
                } else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(source.slice(i + 2, i + 6))) {
                    text += String.fromCharCode(parseInt(source.slice(i + 2, i + 6), 16));
                    i += 6;
                } else {
                    throw new JS2WasmSyntaxError('Unsupported escape sequence', i);
                }
            }
            tokens.push({type: 'string', value: text, start, end: i});
            continue;
        }

        if (NAME_START.test(ch)) {
            let end = i + 1;
            while (end < source.length && NAME_PART.test(source[end])) end++;
            tokens.push({type: 'name', value: source.slice(i, end), start: i, end});
            i = end;
            continue;
        }

        let punctuator = null;
        for (const candidate of PUNCTUATORS) {
            if (source.startsWith(candidate, i)) {
                punctuator = candidate;
                break;
            }
        }
        if (!punctuator) {
            throw new JS2WasmSyntaxError(`Unexpected character ${JSON.stringify(ch)}`, i);
        }
        tokens.push({type: 'punct', value: punctuator, start: i, end: i + punctuator.length});
        i += punctuator.length;
    }

    tokens.push({type: 'eof', value: '', start: source.length, end: source.length});
    return tokens;
};

/** Binary operator precedence. Higher binds tighter. ** is handled separately. */
const BINARY_PRECEDENCE = {
    '??': 1,
    '||': 2,
    '&&': 3,
    '|': 4,
    '^': 5,
    '&': 6,
    '==': 7, '!=': 7, '===': 7, '!==': 7,
    '<': 8, '>': 8, '<=': 8, '>=': 8,
    '<<': 9, '>>': 9, '>>>': 9,
    '+': 10, '-': 10,
    '*': 11, '/': 11, '%': 11
};

const LOGICAL_OPERATORS = new Set(['&&', '||', '??']);
const UNARY_PUNCTUATORS = new Set(['!', '~', '+', '-']);
const UNARY_KEYWORDS = new Set(['typeof', 'void']);
const LITERAL_KEYWORDS = {true: true, false: false, null: null};
const RESERVED = new Set([
    'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
    'else', 'enum', 'export', 'extends', 'finally', 'for', 'function', 'if', 'import', 'in',
    'instanceof', 'new', 'return', 'super', 'switch', 'this', 'throw', 'try', 'var', 'while',
    'with', 'yield', 'let', 'static', 'await', 'async'
]);

class Parser {
    /**
     * @param {string} source
     */
    constructor (source) {
        this.tokens = tokenize(source);
        this.index = 0;
        /** Nodes that were written inside parentheses. */
        this.parenthesized = new WeakSet();
    }

    /** @returns {Token} */
    peek () {
        return this.tokens[this.index];
    }

    /** @returns {Token} */
    next () {
        return this.tokens[this.index++];
    }

    /**
     * @param {string} value
     * @returns {boolean}
     */
    isPunct (value) {
        const token = this.peek();
        return token.type === 'punct' && token.value === value;
    }

    /**
     * @param {string} value
     * @returns {Token}
     */
    expectPunct (value) {
        const token = this.next();
        if (token.type !== 'punct' || token.value !== value) {
            throw new JS2WasmSyntaxError(`Expected ${JSON.stringify(value)}`, token.start);
        }
        return token;
    }

    /**
     * @param {number} start
     * @param {number} end
     * @param {object} node
     * @returns {*}
     */
    finish (start, end, node) {
        return Object.assign(node, {start, end});
    }

    /** @returns {*} */
    parseProgram () {
        const expression = this.parseConditional();
        const token = this.peek();
        if (token.type !== 'eof') {
            throw new JS2WasmSyntaxError(`Unexpected token ${JSON.stringify(token.value)}`, token.start);
        }
        return expression;
    }

    /** @returns {*} */
    parseConditional () {
        const test = this.parseBinary(1);

        if (!this.isPunct('?')) {
            return test;
        }

        this.next();
        const consequent = this.parseConditional();
        this.expectPunct(':');
        const alternate = this.parseConditional();

        return this.finish(test.start, alternate.end, {
            type: 'ConditionalExpression', test, consequent, alternate
        });
    }

    /**
     * Precedence climbing for left-associative binary and logical operators.
     * @param {number} minPrecedence
     * @returns {*}
     */
    parseBinary (minPrecedence) {
        let left = this.parseExponentiation();

        for (;;) {
            const token = this.peek();
            if (token.type !== 'punct') break;
            const precedence = BINARY_PRECEDENCE[token.value];
            if (typeof precedence === 'undefined' || precedence < minPrecedence) break;

            this.next();
            const right = this.parseBinary(precedence + 1);
            const operator = token.value;
            const logical = LOGICAL_OPERATORS.has(operator);

            if (logical) {
                this.checkNullishMixing(operator, left, token.start);
                this.checkNullishMixing(operator, right, token.start);
            }

            left = this.finish(left.start, right.end, {
                type: logical ? 'LogicalExpression' : 'BinaryExpression',
                operator,
                left,
                right
            });
        }

        return left;
    }

    /**
     * JavaScript forbids mixing ?? with && or || without parentheses.
     * @param {string} operator
     * @param {*} child
     * @param {number} position
     */
    checkNullishMixing (operator, child, position) {
        if (child.type !== 'LogicalExpression' || this.parenthesized.has(child)) return;
        if ((operator === '??') !== (child.operator === '??')) {
            throw new JS2WasmSyntaxError('Cannot mix ?? with && or || without parentheses', position);
        }
    }

    /**
     * ** is right-associative and its left side may not be an unparenthesized
     * unary expression, exactly as in JavaScript.
     * @returns {*}
     */
    parseExponentiation () {
        const left = this.parseUnary();

        if (!this.isPunct('**')) {
            return left;
        }

        if (left.type === 'UnaryExpression' && !this.parenthesized.has(left)) {
            throw new JS2WasmSyntaxError('Unary operator before ** needs parentheses', this.peek().start);
        }

        this.next();
        const right = this.parseExponentiation();

        return this.finish(left.start, right.end, {
            type: 'BinaryExpression', operator: '**', left, right
        });
    }

    /** @returns {*} */
    parseUnary () {
        const token = this.peek();
        const isOperator =
            (token.type === 'punct' && UNARY_PUNCTUATORS.has(token.value)) ||
            (token.type === 'name' && UNARY_KEYWORDS.has(token.value));

        if (!isOperator) {
            return this.parseCallOrMember();
        }

        this.next();
        const argument = this.parseUnary();

        return this.finish(token.start, argument.end, {
            type: 'UnaryExpression', operator: token.value, prefix: true, argument
        });
    }

    /** @returns {*} */
    parseCallOrMember () {
        let node = this.parsePrimary();

        for (;;) {
            if (this.isPunct('.')) {
                this.next();
                const property = this.next();
                if (property.type !== 'name') {
                    throw new JS2WasmSyntaxError('Expected a property name', property.start);
                }
                node = this.finish(node.start, property.end, {
                    type: 'MemberExpression',
                    computed: false,
                    object: node,
                    property: this.finish(property.start, property.end, {type: 'Identifier', name: property.value})
                });
            } else if (this.isPunct('[')) {
                this.next();
                const property = this.parseConditional();
                const close = this.expectPunct(']');
                node = this.finish(node.start, close.end, {
                    type: 'MemberExpression', computed: true, object: node, property
                });
            } else if (this.isPunct('(')) {
                this.next();
                const args = [];
                if (!this.isPunct(')')) {
                    for (;;) {
                        args.push(this.parseConditional());
                        if (!this.isPunct(',')) break;
                        this.next();
                    }
                }
                const close = this.expectPunct(')');
                node = this.finish(node.start, close.end, {
                    type: 'CallExpression', callee: node, arguments: args
                });
            } else {
                return node;
            }
        }
    }

    /** @returns {*} */
    parsePrimary () {
        const token = this.next();

        if (token.type === 'number') {
            return this.finish(token.start, token.end, {
                type: 'Literal', value: Number(token.value), raw: token.value
            });
        }

        if (token.type === 'string') {
            return this.finish(token.start, token.end, {
                type: 'Literal', value: token.value, raw: JSON.stringify(token.value)
            });
        }

        if (token.type === 'name') {
            if (Object.prototype.hasOwnProperty.call(LITERAL_KEYWORDS, token.value)) {
                return this.finish(token.start, token.end, {
                    type: 'Literal', value: LITERAL_KEYWORDS[token.value], raw: token.value
                });
            }
            if (RESERVED.has(token.value) || UNARY_KEYWORDS.has(token.value)) {
                throw new JS2WasmSyntaxError(`Unsupported keyword ${token.value}`, token.start);
            }
            return this.finish(token.start, token.end, {type: 'Identifier', name: token.value});
        }

        if (token.type === 'punct' && token.value === '(') {
            const expression = this.parseConditional();
            this.expectPunct(')');
            this.parenthesized.add(expression);
            return expression;
        }

        throw new JS2WasmSyntaxError(
            token.type === 'eof' ? 'Unexpected end of input' : `Unexpected token ${JSON.stringify(token.value)}`,
            token.start
        );
    }
}

/**
 * Parse a JavaScript expression.
 * @param {string} source
 * @returns {*} ESTree expression node.
 * @throws {JS2WasmSyntaxError} If the source is invalid or not supported.
 */
const parseExpression = source => {
    if (typeof source !== 'string') {
        throw new JS2WasmSyntaxError('Source must be a string', 0);
    }
    return new Parser(source).parseProgram();
};

module.exports = {parseExpression, tokenize, JS2WasmSyntaxError};
