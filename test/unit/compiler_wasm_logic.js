// @ts-check

const test = require('tap').test;
const vm = require('vm');
const WASMRuntime = require('../../src/compiler/wasm/wasmruntime');
const JSGenerator = require('../../src/compiler/jsgen');
const {IntermediateInput} = require('../../src/compiler/intermediate');
const {InputOpcode, InputType} = require('../../src/compiler/enums');

const VALUES = [0, -0, 1, -3, 2.5, 10, Infinity, -Infinity, NaN];

const constant = value => new IntermediateInput(
    InputOpcode.CONSTANT, InputType.NUMBER, {value}
);
const argument = index => new IntermediateInput(
    InputOpcode.PROCEDURE_ARGUMENT, InputType.NUMBER, {index}
);
const boolean = (opcode, inputs) => new IntermediateInput(
    opcode, InputType.BOOLEAN, inputs
);
const compare = (opcode, left, right) => boolean(opcode, {left, right});

/**
 * Create a JavaScript generator for WASM logic tests.
 * @param {boolean} extended Whether extended WASM operations are enabled.
 * @returns {{generator: JSGenerator, runtime: object, counter: object}} The generator and its test runtime state.
 */
const createGenerator = extended => {
    const wasmRuntime = new WASMRuntime();
    wasmRuntime.setEnabled(true);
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

const countOf = (text, part) => text.split(part).length - 1;

const x = argument(0);
const y = argument(1);

const trees = {
    and: boolean(InputOpcode.OP_AND, {
        left: compare(InputOpcode.OP_GREATER, x, y),
        right: compare(InputOpcode.OP_LESS, x, constant(10))
    }),
    or: boolean(InputOpcode.OP_OR, {
        left: compare(InputOpcode.OP_EQUALS, x, constant(0)),
        right: compare(InputOpcode.OP_LESS, y, x)
    }),
    not: boolean(InputOpcode.OP_NOT, {
        operand: compare(InputOpcode.OP_GREATER, x, y)
    }),
    nested: boolean(InputOpcode.OP_NOT, {
        operand: boolean(InputOpcode.OP_AND, {
            left: compare(InputOpcode.OP_EQUALS, x, y),
            right: boolean(InputOpcode.OP_OR, {
                left: compare(InputOpcode.OP_LESS, x, constant(0)),
                right: compare(InputOpcode.OP_GREATER, y, constant(5))
            })
        })
    })
};

test('Logic WASM is off by default', t => {
    const {generator} = createGenerator(false);
    const source = generator.descendInput(trees.and);

    t.equal(countOf(source, 'runExpressionSync'), 2, 'Each comparison keeps its own call');
    t.ok(source.includes('&&'), 'AND keeps its JavaScript operator');
    t.end();
});

test('Logic expressions match JavaScript and use one WASM call', t => {
    if (!new WASMRuntime().isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    const wasm = createGenerator(true);
    const js = createGenerator(false);

    for (const name of Object.keys(trees)) {
        const wasmSource = wasm.generator.descendInput(trees[name]);
        const jsSource = js.generator.descendInput(trees[name]);
        const before = wasm.counter.wasmResults;
        let runs = 0;

        t.equal(countOf(wasmSource, 'runExpressionSync'), 1, `${name} is one WASM call`);

        for (const left of VALUES) {
            for (const right of VALUES) {
                runs++;
                t.equal(
                    vm.runInNewContext(wasmSource, {runtime: wasm.runtime, p0: left, p1: right}),
                    vm.runInNewContext(jsSource, {runtime: js.runtime, p0: left, p1: right}),
                    `${name}(${left}, ${right}) matches JavaScript`
                );
            }
        }

        t.equal(wasm.counter.wasmResults - before, runs, `${name} really runs in WASM`);
    }

    t.end();
});

test('Logic falls back when WASM is disabled or given non-numbers', t => {
    const {generator, runtime} = createGenerator(true);
    const source = generator.descendInput(trees.and);

    runtime.wasmOptions.enabled = false;
    t.equal(vm.runInNewContext(source, {runtime, p0: 5, p1: 1}), true, 'Disabled WASM uses JavaScript');

    runtime.wasmOptions.enabled = true;
    t.equal(vm.runInNewContext(source, {runtime, p0: '5', p1: 1}), true, 'String input uses JavaScript');
    t.end();
});

test('Logic keeps JavaScript short-circuiting for inputs with side effects', t => {
    const {generator, runtime} = createGenerator(true);
    // The timer is not a pure input, so the whole AND must stay JavaScript.
    const timer = new IntermediateInput(
        InputOpcode.SENSING_TIMER_GET, InputType.NUMBER, {}
    );
    const tree = boolean(InputOpcode.OP_AND, {
        left: compare(InputOpcode.OP_GREATER, x, y),
        right: compare(InputOpcode.OP_LESS, timer, constant(1))
    });
    const source = generator.descendInput(tree);

    let timerReads = 0;
    const context = {
        runtime: Object.assign({}, runtime, {
            ioDevices: {clock: {projectTimer: () => {
                timerReads++;
                return 0.5;
            }}}
        }),
        p0: 0,
        p1: 5
    };

    t.equal(vm.runInNewContext(source, context), false, 'Left side false gives false');
    t.equal(timerReads, 0, 'Right side is not evaluated when the left side is false');
    t.end();
});
