// @ts-check

const test = require('tap').test;
const WASMRuntime = require('../../src/compiler/wasm/wasmruntime');
const JSGenerator = require('../../src/compiler/jsgen');
const {IntermediateInput} = require('../../src/compiler/intermediate');
const {InputOpcode, InputType} = require('../../src/compiler/enums');
const vm = require('vm');

test('WASM runtime', async t => {
    const runtime = new WASMRuntime();

    if (!runtime.isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    t.equal(
        await runtime.runBinaryOperation(InputOpcode.OP_ADD, 10, 5),
        15,
        'WASM addition'
    );

    t.equal(
        await runtime.runBinaryOperation(InputOpcode.OP_SUBTRACT, 10, 5),
        5,
        'WASM subtraction'
    );

    t.equal(
        await runtime.runBinaryOperation(InputOpcode.OP_MULTIPLY, 10, 5),
        50,
        'WASM multiplication'
    );

    t.equal(
        await runtime.runBinaryOperation(InputOpcode.OP_DIVIDE, 10, 5),
        2,
        'WASM division'
    );

    t.equal(
        runtime.runBinaryOperationSync(InputOpcode.OP_ADD, 10, 5),
        15,
        'Synchronous WASM addition'
    );

    t.equal(
        runtime.runBinaryOperationSync(InputOpcode.OP_SUBTRACT, 10, 5),
        5,
        'Synchronous WASM subtraction'
    );

    t.equal(
        runtime.runBinaryOperationSync(InputOpcode.OP_MULTIPLY, 10, 5),
        50,
        'Synchronous WASM multiplication'
    );

    t.equal(
        runtime.runBinaryOperationSync(InputOpcode.OP_DIVIDE, 10, 5),
        2,
        'Synchronous WASM division'
    );

    t.equal(
        runtime.runBinaryOperationSync(InputOpcode.OP_ADD, '10', 5),
        undefined,
        'Non-number operands use JavaScript fallback'
    );
    const firstFunction = await runtime.getFunction(InputOpcode.OP_ADD);
    const secondFunction = await runtime.getFunction(InputOpcode.OP_ADD);

    t.equal(
        firstFunction,
        secondFunction,
        'Compiled WASM function is cached'
    );

    runtime.setEnabled(false);

    t.equal(
        await runtime.runBinaryOperation(InputOpcode.OP_ADD, 1, 2),
        undefined,
        'Disabled WASM returns undefined for JavaScript fallback'
    );

    runtime.setEnabled(true);

    t.equal(
        await runtime.runBinaryOperation('unsupported.operation', 1, 2),
        undefined,
        'Unsupported operation falls back'
    );

    t.end();
});
