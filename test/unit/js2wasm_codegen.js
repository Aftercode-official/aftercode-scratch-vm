// @ts-check

const test = require('tap').test;
const parser = require('../../src/compiler/js2wasm/parser');
const analyzer = require('../../src/compiler/js2wasm/analyzer');
const codegen = require('../../src/compiler/js2wasm/ast-codegen');

test('JS2WASM generates real WebAssembly modules', t => {
    const expressions = [
        ['2 + 3', 5],
        ['10 - 4', 6],
        ['6 * 7', 42],
        ['20 / 4', 5],
        ['(2 + 3) * 4', 20],
        ['-5 + 8', 3]
    ];

    for (const [source, expected] of expressions) {
        const ast = parser.parse(source);
        const analysis = analyzer.analyze(ast);

        t.equal(analysis.supported, true, `${source} is supported`);

        const bytes = codegen.generateAST(analysis.expression);

        t.ok(bytes instanceof Uint8Array, `${source} generates WASM bytes`);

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
