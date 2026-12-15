
// @ts-check

const test = require('tap').test;
const JS2WASMRuntime = require('../../src/compiler/js2wasm/runtime');

test('JS2WASM runtime compiles and executes JavaScript expressions', t => {
    const runtime = new JS2WASMRuntime();

    runtime.setEnabled(true);

    const cases = [
        ['2 + 3', 5],
        ['10 - 4', 6],
        ['6 * 7', 42],
        ['20 / 4', 5],
        ['(2 + 3) * 4', 20],
        ['-5 + 8', 3],
        ['-(5 + 3)', -8]
    ];

    for (const [source, expected] of cases) {
        t.equal(
            runtime.runSourceSync(source),
            expected,
            `${source} executes through WASM`
        );
    }

    t.equal(
        runtime.runSourceSync('myVariable + 5'),
        undefined,
        'Unsupported identifiers use JavaScript fallback'
    );

    t.equal(
        runtime.runSourceSync('2 ** 3'),
        undefined,
        'Unsupported exponentiation uses JavaScript fallback'
    );

    runtime.setEnabled(false);

    t.equal(
        runtime.runSourceSync('2 + 3'),
        undefined,
        'Disabled WASM does not execute'
    );

    runtime.clearCache();

    t.equal(runtime.sourceCache.size, 0, 'Source cache is cleared');

    t.end();
});
