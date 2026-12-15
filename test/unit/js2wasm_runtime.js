
// @ts-check

const test = require('tap').test;
const JS2WASMRuntime = require('../../src/compiler/js2wasm/runtime');

test('JS2WASM runtime compiles and executes JavaScript expressions', t => {
    if (typeof WebAssembly === 'undefined') {
        t.pass('WebAssembly unavailable; skipping execution tests');
        t.end();
        return;
    }

    const runtime = new JS2WASMRuntime();

    runtime.setEnabled(true);

    const cases = [
        ['2 + 3', {}, 5],
        ['10 - 4', {}, 6],
        ['6 * 7', {}, 42],
        ['20 / 4', {}, 5],
        ['(2 + 3) * 4', {}, 20],
        ['-5 + 8', {}, 3],
        ['-(5 + 3)', {}, -8],
        ['x + y', {x: 10, y: 20}, 30],
        ['speed * 2', {speed: 15}, 30],
        ['(x + y) * 4', {x: 2, y: 3}, 20],
        ['x + x', {x: 7}, 14],
        ['-(speed - 10)', {speed: 15}, -5]
    ];

    for (const [source, values, expected] of cases) {
        t.equal(
            runtime.runSourceSync(source, values),
            expected,
            `${source} executes correctly`
        );
    }

    t.equal(
        runtime.runSourceSync('x + y', {x: 10}),
        undefined,
        'Missing variables use JavaScript fallback'
    );

    t.equal(
        runtime.runSourceSync('myFunction()'),
        undefined,
        'Function calls use JavaScript fallback'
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

    runtime.setEnabled(true);
    runtime.clearCache();

    t.equal(
        runtime.sourceCache.size,
        0,
        'Source cache is cleared'
    );

    t.end();
});
