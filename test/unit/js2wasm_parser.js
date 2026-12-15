// @ts-check

const test = require('tap').test;
const {parseExpression, JS2WasmSyntaxError} = require('../../src/compiler/js2wasm/parser');

/**
 * Evaluate an AST node using JavaScript semantics.
 * @param {object} node AST node.
 * @param {object} scope Variables available to the expression.
 * @returns {*} Evaluated value.
 */
const evaluate = (node, scope) => {
    switch (node.type) {
    case 'Literal': return node.value;
    case 'Identifier': return node.name === 'undefined' ? void 0 : scope[node.name];
    case 'UnaryExpression': {
        const value = evaluate(node.argument, scope);
        switch (node.operator) {
        case '!': return !value;
        case '~': return ~value;
        case '+': return +value;
        case '-': return -value;
        case 'typeof': return typeof value;
        default: return void 0;
        }
    }
    case 'LogicalExpression': {
        const left = evaluate(node.left, scope);
        if (node.operator === '&&') return left ? evaluate(node.right, scope) : left;
        if (node.operator === '||') return left ? left : evaluate(node.right, scope);
        return left === null || left === void 0 ? evaluate(node.right, scope) : left;
    }
    case 'ConditionalExpression':
        return evaluate(node.test, scope) ?
            evaluate(node.consequent, scope) :
            evaluate(node.alternate, scope);
    case 'BinaryExpression': {
        const left = evaluate(node.left, scope);
        const right = evaluate(node.right, scope);
        switch (node.operator) {
        case '+': return left + right;
        case '-': return left - right;
        case '*': return left * right;
        case '/': return left / right;
        case '%': return left % right;
        case '**': return left ** right;
        case '==': return left == right; // eslint-disable-line eqeqeq
        case '!=': return left != right; // eslint-disable-line eqeqeq
        case '===': return left === right;
        case '!==': return left !== right;
        case '<': return left < right;
        case '>': return left > right;
        case '<=': return left <= right;
        case '>=': return left >= right;
        case '&': return left & right;
        case '|': return left | right;
        case '^': return left ^ right;
        case '<<': return left << right;
        case '>>': return left >> right;
        case '>>>': return left >>> right;
        default: throw new Error(`Unknown operator ${node.operator}`);
        }
    }
    case 'MemberExpression': {
        const object = evaluate(node.object, scope);
        return object[node.computed ? evaluate(node.property, scope) : node.property.name];
    }
    case 'CallExpression': {
        const callee = node.callee;
        const args = node.arguments.map(argument => evaluate(argument, scope));
        if (callee.type === 'MemberExpression') {
            const object = evaluate(callee.object, scope);
            const name = callee.computed ? evaluate(callee.property, scope) : callee.property.name;
            return object[name](...args);
        }
        return evaluate(callee, scope)(...args);
    }
    default: throw new Error(`Unknown node ${node.type}`);
    }
};

const scope = {a: 7, b: -3, c: 2.5, s: 'x', n: null, Math};

const VALID = [
    '1 + 2 * 3', '(1 + 2) * 3', '10 - 4 - 3', '2 ** 3 ** 2', '(-2) ** 2', '2 ** -1', '-a * b', '- -a', '+-+a',
    '!a', '!!b', '~a', '~~c', 'typeof a', 'typeof s === "string"', 'void 0',
    'a > b ? a : b', 'a ? b ? 1 : 2 : 3', 'a < b ? 1 : a < c ? 2 : 3',
    'a && b', 'n || c', 'n ?? c', 'a && b || c', 'a || b && c', '(n ?? 1) || 2',
    'a == "7"', 'a === "7"', 'a != b', 'a !== b', 'a <= 7 && b >= -3',
    'a & 3 | 4 ^ 1', 'a << 2 >> 1', 'a >>> 1', '1 + 2 << 3', '8 >> 1 + 1',
    'a % 4', '-a % 4', '10 / 4 / 5', '2 * 3 % 4',
    '0x1f + 0b101 + 0o17', '.5 + 5.', '1e3 + 1E-2', '1', '1..toString()',
    'Math.abs(b)', 'Math.max(a, b, c)', 'Math.pow(2, 10)', 'Math["abs"](-5)', 's.length', 's[0]', 's.length + 1',
    '"a\\nb".length', '\'it\\\'s\'.length', '"\\x41\\u0042"',
    ' 1 /* comment */ + // line\n 2 ', 'a+b*c-a/b', 'a<b==c>a', '(a)', '((a))'
];

const INVALID = [
    '', ' ', '1 +', '(1', '1)', '1 2', '-a ** b', '-(a) ** 2', 'typeof a ** 2', 'a ?? b || c', 'a || b ?? c',
    'a && b ?? c', '1 = 2', 'a = 1', 'a++', '--a', 'a += 1', '010', '1abc', '1.toString()', '"abc', '\'abc\n\'', '@',
    'a ? b', 'a ? b :', '[1]', '{a: 1}', '`t`', 'function () {}', '() => 1', 'new Foo()', 'this', 'a in b',
    'a instanceof b', 'delete a.b', '0x', '1e', 'a.', 'a..b', 'f(1,', 'f(,)', 'typeof', 'a b', 'a, b',
    '"\\q"', '/* open', 'a ?', '1 +* 2'
];

test('Parser builds the same tree as JavaScript', t => {
    for (const source of VALID) {
        // eslint-disable-next-line no-new-func
        const expected = new Function(
            'a', 'b', 'c', 's', 'n', 'Math',
            `return (${source});`
        )(scope.a, scope.b, scope.c, scope.s, scope.n, Math);
        const actual = evaluate(parseExpression(source), scope);
        t.ok(Object.is(actual, expected), `${JSON.stringify(source)} -> ${String(expected)}`);
    }
    t.end();
});

test('Parser rejects invalid or unsupported source', t => {
    for (const source of INVALID) {
        let error = null;
        try {
            parseExpression(source);
        } catch (caught) {
            error = caught;
        }
        t.ok(error instanceof JS2WasmSyntaxError, `rejects ${JSON.stringify(source)}`);
    }
    t.end();
});

test('Parser records positions and node types', t => {
    const tree = parseExpression('a + 12');
    t.equal(tree.type, 'BinaryExpression');
    t.equal(tree.operator, '+');
    t.equal(tree.start, 0);
    t.equal(tree.end, 6);
    t.equal(tree.right.type, 'Literal');
    t.equal(tree.right.value, 12);
    t.equal(tree.left.type, 'Identifier');
    t.equal(tree.left.name, 'a');

    let position = -1;
    try {
        parseExpression('1 + @');
    } catch (error) {
        position = error.position;
    }
    t.equal(position, 4, 'Error reports where the problem is');
    t.end();
});

test('Parser agrees with JavaScript on random expressions', t => {
    // Small deterministic generator so failures are reproducible.
    let seed = 12345;
    const random = () => {
        seed = ((seed * 1664525) + 1013904223) % 4294967296;
        return seed / 4294967296;
    };
    const pick = list => list[Math.floor(random() * list.length)];
    const operators = [
        '+', '-', '*', '/', '%', '**', '<', '>', '<=', '>=', '==', '!=', '===', '!==', '&', '|', '^', '<<', '>>', '>>>',
        '&&', '||'
    ];
    const make = depth => {
        if (depth <= 0 || random() < 0.2) {
            return pick(['a', 'b', 'c', '0', '1', '2', '3.5', '10', '0.1', '(-1)']);
        }
        const kind = random();
        if (kind < 0.55) return `${make(depth - 1)} ${pick(operators)} ${make(depth - 1)}`;
        if (kind < 0.7) return `(${make(depth - 1)})`;
        if (kind < 0.8) return `${pick(['!', '~', '+', '-'])}${make(depth - 1)}`;
        if (kind < 0.9) return `${make(depth - 1)} ? ${make(depth - 1)} : ${make(depth - 1)}`;
        return `Math.abs(${make(depth - 1)})`;
    };

    let compared = 0;
    for (let i = 0; i < 3000; i++) {
        const source = make(4);
        let expected;
        let valid = true;
        try {
            // eslint-disable-next-line no-new-func
            expected = new Function('a', 'b', 'c', 'Math', `return (${source});`)(scope.a, scope.b, scope.c, Math);
        } catch (error) {
            valid = false; // JavaScript itself rejects it (for example -a ** b).
        }

        let tree = null;
        try {
            tree = parseExpression(source);
        } catch (error) {
            tree = null;
        }

        if (!valid) {
            t.equal(tree, null, `rejects what JavaScript rejects: ${source}`);
        } else if (tree === null) {
            // ++ and -- are valid JavaScript but assign to a variable, so they
            // are intentionally unsupported. Nothing else may be rejected.
            t.ok(/\+\+|--/.test(source), `only unsupported syntax is rejected: ${source}`);
        } else {
            compared++;
            t.ok(Object.is(evaluate(tree, scope), expected), `matches JavaScript: ${source}`);
        }
    }
    t.ok(compared > 1500, `compared ${compared} valid expressions`);
    t.end();
});
