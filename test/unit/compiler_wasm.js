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
    t.equal(
        runtime.runExpressionSync(null, []),
        undefined,
        'Invalid expression uses JavaScript fallback'
    );

    t.equal(
        runtime.runExpressionSync({}, []),
        undefined,
        'Expression without inputs uses JavaScript fallback'
    );

    t.equal(
        runtime.runExpressionSync({inputs: []}, [1]),
        undefined,
        'Mismatched input count uses JavaScript fallback'
    );

    t.equal(
        runtime.runExpressionSync({inputs: [0]}, ['10']),
        undefined,
        'Non-number expression input uses JavaScript fallback'
    );
    t.end();
});

test('JSGenerator WASM integration', t => {
    let wasmCalls = 0;

    const runtime = {
        debug: false,
        wasmOptions: {
            enabled: true
        },
        wasmRuntime: {
            runExpressionSync: () => {
                wasmCalls++;
                return 999;
            }
        }
    };

    const script = {
        isWarp: false,
        isProcedure: false,
        warpTimer: false
    };

    const target = {runtime};
    const generator = new JSGenerator(script, {}, target);

    const left = new IntermediateInput(
        InputOpcode.CONSTANT,
        InputType.NUMBER,
        {value: 10}
    );

    const right = new IntermediateInput(
        InputOpcode.CONSTANT,
        InputType.NUMBER,
        {value: 5}
    );

    const block = new IntermediateInput(
        InputOpcode.OP_ADD,
        InputType.NUMBER,
        {left, right}
    );

    const expression = generator.descendBinaryOperation(block, '+');

    t.equal(
        vm.runInNewContext(expression, {runtime}),
        999,
        'Generated JavaScript calls WASM'
    );

    t.equal(wasmCalls, 1, 'WASM was called exactly once');

    const operations = [
        [InputOpcode.OP_ADD, '+', 'addition'],
        [InputOpcode.OP_SUBTRACT, '-', 'subtraction'],
        [InputOpcode.OP_MULTIPLY, '*', 'multiplication'],
        [InputOpcode.OP_DIVIDE, '/', 'division']
    ];

    for (const [opcode, , name] of operations) {
        const operationBlock = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {left, right}
        );

        const operationExpression = generator.descendInput(operationBlock);

        t.equal(
            vm.runInNewContext(operationExpression, {runtime}),
            999,
            `JSGenerator WASM ${name}`
        );
    }

        const sqrtInput = new IntermediateInput(
        InputOpcode.CONSTANT,
        InputType.NUMBER,
        {value: 9}
    );

    const sqrtBlock = new IntermediateInput(
        InputOpcode.OP_SQRT,
        InputType.NUMBER,
        {value: sqrtInput}
    );

    t.equal(
        vm.runInNewContext(generator.descendInput(sqrtBlock), {runtime}),
        3,
        'SQRT uses JavaScript fallback'
    );

    const sinInput = new IntermediateInput(
        InputOpcode.CONSTANT,
        InputType.NUMBER,
        {value: 30}
    );

    const sinBlock = new IntermediateInput(
        InputOpcode.OP_SIN,
        InputType.NUMBER,
        {value: sinInput}
    );

    t.equal(
        vm.runInNewContext(generator.descendInput(sinBlock), {runtime}),
        0.5,
        'SIN uses JavaScript fallback'
    );

    t.equal(
        wasmCalls,
        5,
        'Unsupported operations do not call WASM'
    );
    t.equal(wasmCalls, 5, 'All four operations called WASM');
    runtime.wasmOptions.enabled = false;

    t.equal(
        vm.runInNewContext(expression, {runtime}),
        15,
        'JavaScript fallback works when WASM is disabled'
    );

    t.equal(wasmCalls, 5, 'Disabled WASM is not called again');

    runtime.wasmOptions.enabled = true;
    runtime.wasmRuntime.runExpressionSync = () => {
        wasmCalls++;
        return undefined;
    };

    t.equal(
        vm.runInNewContext(expression, {runtime}),
        15,
        'JavaScript fallback works when WASM returns undefined'
    );

    t.equal(
        wasmCalls,
        6,
        'WASM was called but JavaScript fallback was used'
    );

    t.end();
});
test('JSGenerator with real WASM runtime', t => {
    const wasmRuntime = new WASMRuntime();

    if (!wasmRuntime.isSupported()) {
        t.pass('WebAssembly is unavailable; runtime can fall back.');
        t.end();
        return;
    }

    const runtime = {
        debug: false,
        wasmOptions: {
            enabled: true
        },
        wasmRuntime
    };

    const script = {
        isWarp: false,
        isProcedure: false,
        warpTimer: false
    };

    const generator = new JSGenerator(script, {}, {runtime});

    const left = new IntermediateInput(
        InputOpcode.CONSTANT,
        InputType.NUMBER,
        {value: 10}
    );

    const right = new IntermediateInput(
        InputOpcode.CONSTANT,
        InputType.NUMBER,
        {value: 5}
    );

    const operations = [
        [InputOpcode.OP_ADD, 15, 'addition'],
        [InputOpcode.OP_SUBTRACT, 5, 'subtraction'],
        [InputOpcode.OP_MULTIPLY, 50, 'multiplication'],
        [InputOpcode.OP_DIVIDE, 2, 'division']
    ];

    for (const [opcode, expected, name] of operations) {
        const block = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {left, right}
        );

        const expression = generator.descendInput(block);

        t.equal(
            vm.runInNewContext(expression, {runtime}),
            expected,
            `Real WASM ${name}`
        );
    }
    const dynamicInput = new IntermediateInput(
        InputOpcode.PROCEDURE_ARGUMENT,
        InputType.NUMBER,
        {index: 0}
    );

    const five = new IntermediateInput(
        InputOpcode.CONSTANT,
        InputType.NUMBER,
        {value: 5}
    );

    const two = new IntermediateInput(
        InputOpcode.CONSTANT,
        InputType.NUMBER,
        {value: 2}
    );

    const addition = new IntermediateInput(
        InputOpcode.OP_ADD,
        InputType.NUMBER,
        {
            left: dynamicInput,
            right: five
        }
    );

    const nestedExpression = new IntermediateInput(
        InputOpcode.OP_MULTIPLY,
        InputType.NUMBER,
        {
            left: addition,
            right: two
        }
    );

    const generatedNestedExpression = generator.descendInput(nestedExpression);

    t.equal(
        vm.runInNewContext(generatedNestedExpression, {
            runtime,
            p0: 7
        }),
        24,
        'Real WASM supports nested expressions with dynamic inputs'
    );

    
    const nanInput = new IntermediateInput(
        InputOpcode.PROCEDURE_ARGUMENT,
        InputType.NUMBER_OR_NAN,
        {index: 0}
    );

    const castNanInput = nanInput.toType(InputType.NUMBER);

    const nanAddition = new IntermediateInput(
        InputOpcode.OP_ADD,
        InputType.NUMBER_OR_NAN,
        {
            left: castNanInput,
            right: five
        }
    );

    const nanExpression = generator.descendInput(nanAddition);

    const nanResult = vm.runInNewContext(nanExpression, {
        runtime,
        p0: NaN,
        toNotNaN: value => (Number.isNaN(value) ? 0 : value)
    });

    t.equal(
        nanResult,
        5,
        'Real WASM converts dynamic NaN to zero before addition'
    );
    
    const specialValues = [
        [InputOpcode.OP_ADD, NaN, 1, NaN, 'NaN addition'],
        [InputOpcode.OP_ADD, Infinity, 1, Infinity, 'Infinity addition'],
        [InputOpcode.OP_MULTIPLY, -0, 1, -0, 'Negative zero multiplication'],
        [InputOpcode.OP_DIVIDE, 1, 0, Infinity, 'Division by positive zero'],
        [InputOpcode.OP_DIVIDE, 1, -0, -Infinity, 'Division by negative zero'],
        [InputOpcode.OP_DIVIDE, -1, 0, -Infinity, 'Division by negative numerator and zero']
    ];

    for (const [opcode, leftValue, rightValue, expected, name] of specialValues) {
        const leftType = Number.isNaN(leftValue) ?
            InputType.NUMBER_NAN : InputType.NUMBER;

        const rightType = Number.isNaN(rightValue) ?
            InputType.NUMBER_NAN : InputType.NUMBER;

        const specialLeft = new IntermediateInput(
            InputOpcode.CONSTANT,
            leftType,
            {value: leftValue}
        );

        const specialRight = new IntermediateInput(
            InputOpcode.CONSTANT,
            rightType,
            {value: rightValue}
        );

        const specialBlock = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {
                left: specialLeft,
                right: specialRight
            }
        );

        const specialExpression = generator.descendInput(specialBlock);
        const actual = vm.runInNewContext(specialExpression, {runtime});

        if (Number.isNaN(expected)) {
            t.ok(Number.isNaN(actual), `Real WASM ${name}`);
        } else if (Object.is(expected, -0)) {
            t.ok(Object.is(actual, -0), `Real WASM ${name}`);
        } else {
            t.equal(actual, expected, `Real WASM ${name}`);
        }
    }

    t.end();
});
