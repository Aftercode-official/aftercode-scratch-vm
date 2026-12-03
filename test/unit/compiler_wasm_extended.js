// @ts-check

const test = require('tap').test;
const vm = require('vm');
const WASMRuntime = require('../../src/compiler/wasm/wasmruntime');
const JSGenerator = require('../../src/compiler/jsgen');
const {IntermediateInput} = require('../../src/compiler/intermediate');
const {InputOpcode, InputType} = require('../../src/compiler/enums');
const MathUtil = require('../../src/util/math-util');

const mod = (n, modulus) => {
    let result = n % modulus;
    if (result / modulus < 0) result += modulus;
    return result;
};

const VALUES = [
    0, -0, 0.5, -0.5, 1.5, 2.5, -2.5, 0.49999999999999994, 4503599627370495.5,
    1e21, -90, 90, 180, 270, 45, 30, 1e-7, Infinity, -Infinity, 3, 7, -7
];

const constant = value => new IntermediateInput(
    InputOpcode.CONSTANT, InputType.NUMBER, {value}
);
const argument = index => new IntermediateInput(
    InputOpcode.PROCEDURE_ARGUMENT, InputType.NUMBER, {index}
);
const unary = (opcode, value) => new IntermediateInput(
    opcode, InputType.NUMBER, {value}
);
const binary = (opcode, left, right) => new IntermediateInput(
    opcode, InputType.NUMBER, {left, right}
);

/**
 * Build a generator. `extended` toggles runtime.wasmOptions.extended.
 * Counts how many times WASM actually produced a result.
 * @param {boolean} extended Whether extended WASM operations are enabled.
 * @returns {object} The generator, runtime, and WASM result counter.
 */

const createGenerator = extended => {
    const wasmRuntime = new WASMRuntime();
    const counter = {wasmResults: 0};
    const original = wasmRuntime.runExpressionSync.bind(wasmRuntime);
    wasmRuntime.runExpressionSync = (expression, values) => {
        const result = original(expression, values);
        if (result !== undefined) counter.wasmResults++;
        return result;
    };
    const runtime = {debug: false, wasmOptions: {enabled: true, extended}, wasmRuntime};
    const script = {isWarp: false, isProcedure: false, warpTimer: false};
    const generator = new JSGenerator(script, {}, {runtime});
    return {generator, runtime, counter};
};

const run = (source, runtime, p0, p1) => vm.runInNewContext(source, {
    runtime, p0, p1, mod, tan: angle => MathUtil.tan(angle)
});


test('Extendable numeric operations run in real WASM', t => {
    if (!new WASMRuntime().isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    const core = createGenerator(false);
    const extended = createGenerator(true);

    const operations = [
        [InputOpcode.OP_ADD_EXTENDABLE, [2, 3, 4], 9, core],
        [InputOpcode.OP_SUBTRACT_EXTENDABLE, [10, 3, 2], 5, core],
        [InputOpcode.OP_MULTIPLY_EXTENDABLE, [2, 3, 4], 24, core],
        [InputOpcode.OP_DIVIDE_EXTENDABLE, [24, 3, 2], 4, core],
        [InputOpcode.OP_POWER, [2, 3, 2], 512, extended]
    ];

    for (const [opcode, values, expected, backend] of operations) {
        const before = backend.counter.wasmResults;

        const block = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {
                count: values.length,
                operands: values.map(value => constant(value))
            }
        );

        const source = backend.generator.descendInput(block);
        const result = run(source, backend.runtime);

        t.equal(result, expected, `${opcode} returns the correct result`);
        t.equal(
            backend.counter.wasmResults - before,
            1,
            `${opcode} really executes in WASM`
        );
    }

    t.end();
});

test('Extended WASM is off by default', t => {
    const {generator} = createGenerator(false);
    const source = generator.descendInput(unary(InputOpcode.OP_ROUND, argument(0)));

    t.equal(source, 'Math.round(p0)', 'ROUND keeps its original JavaScript');
    t.notOk(source.includes('runExpressionSync'), 'No WASM call is generated');
    t.end();
});

test('Extended unary operations match JavaScript', t => {
    if (!new WASMRuntime().isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    const operations = [
        InputOpcode.OP_ROUND, InputOpcode.OP_SIN, InputOpcode.OP_COS,
        InputOpcode.OP_TAN, InputOpcode.OP_ASIN, InputOpcode.OP_ACOS,
        InputOpcode.OP_ATAN, InputOpcode.OP_POW_E, InputOpcode.OP_LOG_E,
        InputOpcode.OP_LOG_10, InputOpcode.OP_POW_10
    ];
    const wasm = createGenerator(true);
    const js = createGenerator(false);

    for (const opcode of operations) {
        const tree = unary(opcode, argument(0));
        const wasmSource = wasm.generator.descendInput(tree);
        const jsSource = js.generator.descendInput(tree);
        const before = wasm.counter.wasmResults;

        for (const value of VALUES) {
            t.ok(
                Object.is(
                    run(wasmSource, wasm.runtime, value),
                    run(jsSource, js.runtime, value)
                ),
                `${opcode}(${value}) matches JavaScript`
            );
        }

        t.equal(
            wasm.counter.wasmResults - before,
            VALUES.length,
            `${opcode} really runs in WASM`
        );
    }

    t.end();
});

test('Extended MOD matches JavaScript and sets the modulo flag', t => {
    if (!new WASMRuntime().isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    const wasm = createGenerator(true);
    const js = createGenerator(false);
    const tree = binary(InputOpcode.OP_MOD, argument(0), argument(1));
    const wasmSource = wasm.generator.descendInput(tree);
    const jsSource = js.generator.descendInput(tree);

    t.ok(wasm.generator.descendedIntoModulo, 'WASM path sets descendedIntoModulo');
    t.ok(js.generator.descendedIntoModulo, 'JS path sets descendedIntoModulo');

    for (const left of VALUES) {
        for (const right of [0, 1, -3, 2.5, 7, -0.5]) {
            t.ok(
                Object.is(
                    run(wasmSource, wasm.runtime, left, right),
                    run(jsSource, js.runtime, left, right)
                ),
                `mod(${left}, ${right}) matches JavaScript`
            );
        }
    }

    t.end();
});

test('Extended nested expressions and evaluation order', t => {
    if (!new WASMRuntime().isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    // round(sin(p0) * cos(p1) * 100) + mod(round(p0 * 2), 3)
    const tree = binary(
        InputOpcode.OP_ADD,
        unary(
            InputOpcode.OP_ROUND,
            binary(
                InputOpcode.OP_MULTIPLY,
                binary(
                    InputOpcode.OP_MULTIPLY,
                    unary(InputOpcode.OP_SIN, argument(0)),
                    unary(InputOpcode.OP_COS, argument(1))
                ),
                constant(100)
            )
        ),
        binary(
            InputOpcode.OP_MOD,
            unary(InputOpcode.OP_ROUND, binary(InputOpcode.OP_MULTIPLY, argument(0), constant(2))),
            constant(3)
        )
    );

    const wasm = createGenerator(true);
    const js = createGenerator(false);
    const wasmSource = wasm.generator.descendInput(tree);
    const jsSource = js.generator.descendInput(tree);

    for (const left of VALUES) {
        for (const right of [0, 1, -3, 2.5]) {
            t.ok(
                Object.is(
                    run(wasmSource, wasm.runtime, left, right),
                    run(jsSource, js.runtime, left, right)
                ),
                `nested expression (${left}, ${right}) matches JavaScript`
            );
        }
    }

    // Every IR leaf is evaluated exactly once, left to right.
    const order = [];
    const context = {runtime: wasm.runtime, mod, tan: angle => MathUtil.tan(angle)};
    for (const index of [0, 1]) {
        Object.defineProperty(context, `p${index}`, {
            get: () => {
                order.push(index);
                return index + 2;
            }
        });
    }
    vm.runInNewContext(wasmSource, context);
    t.same(order, [0, 1, 0], 'Leaves p0, p1, p0 are evaluated once, in order');

    t.end();
});

test('WASM comparisons return Booleans', t => {
    if (!new WASMRuntime().isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    const {generator, runtime, counter} = createGenerator(false);
    const comparison = opcode => new IntermediateInput(
        opcode, InputType.BOOLEAN, {left: argument(0), right: argument(1)}
    );

    t.equal(run(generator.descendInput(comparison(InputOpcode.OP_GREATER)), runtime, 10, 5), true);
    t.equal(run(generator.descendInput(comparison(InputOpcode.OP_GREATER)), runtime, 1, 5), false);
    t.equal(run(generator.descendInput(comparison(InputOpcode.OP_LESS)), runtime, 1, 5), true);
    t.equal(run(generator.descendInput(comparison(InputOpcode.OP_EQUALS)), runtime, 5, 5), true);
    t.equal(run(generator.descendInput(comparison(InputOpcode.OP_EQUALS)), runtime, 5, 6), false);
    t.equal(counter.wasmResults, 5, 'All five comparisons ran in WASM');
    t.end();
});

test('Fallback when WASM is disabled or given non-numbers', t => {
    const {generator, runtime} = createGenerator(true);
    const source = generator.descendInput(unary(InputOpcode.OP_ROUND, argument(0)));

    runtime.wasmOptions.enabled = false;
    t.equal(run(source, runtime, 2.5), 3, 'Disabled WASM uses JavaScript');

    runtime.wasmOptions.enabled = true;
    t.equal(run(source, runtime, '2.5'), 3, 'String input uses JavaScript');
    t.end();
});


test('Extendable numeric operations handle edge cases in real WASM', t => {
    if (!new WASMRuntime().isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    const core = createGenerator(false);
    const extended = createGenerator(true);

    const cases = [
        // Add
        [InputOpcode.OP_ADD_EXTENDABLE, [-2.5, 0.25, 1.25], -1, core],
        [InputOpcode.OP_ADD_EXTENDABLE, [Infinity, -Infinity], NaN, core],

        // Subtract
        [InputOpcode.OP_SUBTRACT_EXTENDABLE, [5.5, -2, 0.5], 7, core],
        [InputOpcode.OP_SUBTRACT_EXTENDABLE, [0, 1e-7], -1e-7, core],

        // Multiply
        [InputOpcode.OP_MULTIPLY_EXTENDABLE, [-1.5, 2, 0.5], -1.5, core],
        [InputOpcode.OP_MULTIPLY_EXTENDABLE, [Infinity, 0], NaN, core],

        // Divide
        [InputOpcode.OP_DIVIDE_EXTENDABLE, [9, -2, 0.5], -9, core],
        [InputOpcode.OP_DIVIDE_EXTENDABLE, [1, 0], Infinity, core],
        [InputOpcode.OP_DIVIDE_EXTENDABLE, [0, 0], NaN, core],

        // Power is right-associative.
        [InputOpcode.OP_POWER, [2, -2, 3], 1 / 256, extended],
        [InputOpcode.OP_POWER, [-2, 3, 2], -512, extended],
        [InputOpcode.OP_POWER, [2, 3, 2], 512, extended]
    ];

    for (const [opcode, values, expected, backend] of cases) {
        const before = backend.counter.wasmResults;

        const block = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {
                count: values.length,
                operands: values.map(value => constant(value))
            }
        );

        const source = backend.generator.descendInput(block);
        const result = run(source, backend.runtime);

        t.ok(
            Object.is(result, expected),
            `${opcode}(${values.join(', ')}) returns ${String(expected)}`
        );

        t.equal(
            backend.counter.wasmResults - before,
            1,
            `${opcode} actually executes in WASM`
        );
    }

    t.end();
});
