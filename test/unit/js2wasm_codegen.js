
// @ts-check

const test = require('tap').test;
const parser = require('../../src/compiler/js2wasm/parser');
const analyzer = require('../../src/compiler/js2wasm/analyzer');
const codegen = require('../../src/compiler/js2wasm/ast-codegen');

test('JS2WASM generates real WebAssembly modules', t => {
    if (typeof WebAssembly === 'undefined') {
        t.pass('WebAssembly is unavailable; skipping execution tests');
        t.end();
        return;
    }

    const expressions = [
        ['2 + 3', 5],
        ['10 - 4', 6],
        ['6 * 7', 42],
        ['20 / 4', 5],
        ['(2 + 3) * 4', 20],
        ['-5 + 8', 3],
        ['-(5 + 3)', -8],
        ['--5', null]
    ];

    for (const [source, expected] of expressions) {
        if (expected === null) {
            t.throws(
                () => parser.parseExpression(source),
                `${source} is rejected`
            );
            continue;
        }

        const ast = parser.parseExpression(source);
        const analysis = analyzer.analyze(ast);

        t.equal(
            analysis.supported,
            true,
            `${source} is supported`
        );

        if (!analysis.supported) {
            continue;
        }

        const bytes = codegen.generateAST(analysis.expression);

        t.ok(
            bytes instanceof Uint8Array,
            `${source} generates WASM bytes`
        );

        if (!(bytes instanceof Uint8Array)) {
            continue;
        }

        const module = new WebAssembly.Module(bytes);
        const instance = new WebAssembly.Instance(module);

        t.equal(
            instance.exports.run(),
            expected,
            `${source} executes correctly in WASM`
        );
    }

    t.end();
});
