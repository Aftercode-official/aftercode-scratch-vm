// @ts-check

const test = require('tap').test;
const WASMRuntime = require('../../src/compiler/wasm/wasmruntime');
const JSGenerator = require('../../src/compiler/jsgen');
const {IntermediateInput} = require('../../src/compiler/intermediate');
const {InputOpcode, InputType} = require('../../src/compiler/enums');
const vm = require('vm');
const MathUtil = require('../../src/util/math-util');

test('WASM runtime', async t => {
    const runtime = new WASMRuntime();
    runtime.setEnabled(true);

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

    const wasmUnaryOperations = [
        [InputOpcode.OP_ABS, -4, 'ABS'],
        [InputOpcode.OP_CEILING, 1.2, 'CEILING'],
        [InputOpcode.OP_FLOOR, 1.8, 'FLOOR'],
        [InputOpcode.OP_SQRT, 9, 'SQRT']
    ];

    for (const [opcode, value, name] of wasmUnaryOperations) {
        const input = new IntermediateInput(
            InputOpcode.CONSTANT,
            InputType.NUMBER,
            {value}
        );

        const operationBlock = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {value: input}
        );

        const result = vm.runInNewContext(
            generator.descendInput(operationBlock),
            {runtime}
        );

        t.equal(
            result,
            999,
            `${name} uses WASM`
        );
    }

    const fallbackOperations = [
        [InputOpcode.OP_COS, 60, 0.5, 'COS'],
        [InputOpcode.OP_POW_E, 1, Math.E, 'POW_E'],
        [InputOpcode.OP_LOG_E, Math.E, 1, 'LOG_E'],
        [InputOpcode.OP_LOG_10, 100, 2, 'LOG_10'],
        [InputOpcode.OP_ROUND, 1.5, 2, 'ROUND'],
        [InputOpcode.OP_SIN, 30, 0.5, 'SIN'],
        [InputOpcode.OP_POW_10, 3, 1000, 'POW_10'],
        [InputOpcode.OP_ASIN, 0.5, 30, 'ASIN'],
        [InputOpcode.OP_ACOS, 0.5, 60, 'ACOS'],
        [InputOpcode.OP_ATAN, 1, 45, 'ATAN']
    ];

    for (const [opcode, value, expected, name] of fallbackOperations) {
        const input = new IntermediateInput(
            InputOpcode.CONSTANT,
            InputType.NUMBER,
            {value}
        );

        const operationBlock = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {value: input}
        );

        const result = vm.runInNewContext(
            generator.descendInput(operationBlock),
            {runtime}
        );

        t.ok(
            Math.abs(result - expected) < 1e-10,
            `${name} uses JavaScript fallback`
        );
    }

    const modBlock = new IntermediateInput(
        InputOpcode.OP_MOD,
        InputType.NUMBER,
        {
            left: new IntermediateInput(
                InputOpcode.CONSTANT,
                InputType.NUMBER,
                {value: -5}
            ),
            right: new IntermediateInput(
                InputOpcode.CONSTANT,
                InputType.NUMBER,
                {value: 3}
            )
        }
    );

    const modResult = vm.runInNewContext(
        generator.descendInput(modBlock),
        {
            runtime,
            mod: (n, modulus) => {
                let result = n % modulus;
                if (result / modulus < 0) result += modulus;
                return result;
            }
        }
    );

    t.equal(modResult, 1, 'MOD uses Scratch JavaScript fallback');

    const tanBlock = new IntermediateInput(
        InputOpcode.OP_TAN,
        InputType.NUMBER,
        {
            value: new IntermediateInput(
                InputOpcode.CONSTANT,
                InputType.NUMBER,
                {value: 45}
            )
        }
    );

    t.equal(
        vm.runInNewContext(
            generator.descendInput(tanBlock),
            {runtime, tan: MathUtil.tan}
        ),
        1,
        'TAN uses Scratch JavaScript fallback'
    );

    
    const extendableOperations = [
        [InputOpcode.OP_ADD_EXTENDABLE, [2, 3, 4], 9, 'ADD_EXTENDABLE'],
        [InputOpcode.OP_SUBTRACT_EXTENDABLE, [10, 3, 2], 5, 'SUBTRACT_EXTENDABLE'],
        [InputOpcode.OP_MULTIPLY_EXTENDABLE, [2, 3, 4], 24, 'MULTIPLY_EXTENDABLE'],
        [InputOpcode.OP_DIVIDE_EXTENDABLE, [24, 3, 2], 4, 'DIVIDE_EXTENDABLE'],
        [InputOpcode.OP_POWER, [2, 3, 2], 512, 'POWER']
    ];

    for (const [opcode, values, expected, name] of extendableOperations) {
        const operationBlock = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {
                count: values.length,
                operands: values.map(value => new IntermediateInput(
                    InputOpcode.CONSTANT,
                    InputType.NUMBER,
                    {value}
                ))
            }
        );

        const result = vm.runInNewContext(
            generator.descendInput(operationBlock),
            {runtime}
        );

        const usesWasm = opcode !== InputOpcode.OP_POWER;

        t.equal(
            result,
            usesWasm ? 999 : expected,
            `${name} uses ${usesWasm ? 'WASM' : 'JavaScript fallback'}`
        );
    }
    // Test extendable operations with zero and one operand.
    for (const [opcode, name] of extendableOperations) {
        const emptyBlock = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {
                count: 0,
                operands: []
            }
        );

        t.equal(
            vm.runInNewContext(
                generator.descendInput(emptyBlock),
                {runtime}
            ),
            0,
            `${name} with zero operands`
        );

        const singleBlock = new IntermediateInput(
            opcode,
            InputType.NUMBER,
            {
                count: 1,
                operands: [
                    new IntermediateInput(
                        InputOpcode.CONSTANT,
                        InputType.NUMBER,
                        {value: 7}
                    )
                ]
            }
        );

        t.equal(
            vm.runInNewContext(
                generator.descendInput(singleBlock),
                {runtime}
            ),
            7,
            `${name} with one operand`
        );
    }

    // Test left-to-right evaluation and single evaluation.
    const evaluationOrder = [];

    const sideEffectOperands = [0, 1, 2].map(index =>
        new IntermediateInput(
            InputOpcode.PROCEDURE_ARGUMENT,
            InputType.NUMBER,
            {index}
        )
    );

    const sideEffectBlock = new IntermediateInput(
        InputOpcode.OP_ADD_EXTENDABLE,
        InputType.NUMBER,
        {
            count: sideEffectOperands.length,
            operands: sideEffectOperands
        }
    );

    const evaluationContext = {runtime};

    for (let index = 0; index < 3; index++) {
        Object.defineProperty(evaluationContext, `p${index}`, {
            get: () => {
                evaluationOrder.push(index);
                return index + 1;
            }
        });
    }

    const sideEffectResult = vm.runInNewContext(
        generator.descendInput(sideEffectBlock),
        evaluationContext
    );

    t.equal(
        sideEffectResult,
        999,
        'Extendable addition uses WASM'
    );

    t.same(
        evaluationOrder,
        [0, 1, 2],
        'Extendable operands are evaluated once from left to right'
    );
    t.equal(
        wasmCalls,
        14,
        'Unsupported operations do not call WASM'
    );
    runtime.wasmOptions.enabled = false;

    t.equal(
        vm.runInNewContext(expression, {runtime}),
        15,
        'JavaScript fallback works when WASM is disabled'
    );

    t.equal(wasmCalls, 14, 'Disabled WASM is not called again');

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
        15,
        'WASM was called but JavaScript fallback was used'
    );

    t.end();
});
test('JSGenerator with real WASM runtime', t => {
    const wasmRuntime = new WASMRuntime();
    wasmRuntime.setEnabled(true);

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
    
    // Test numeric comparisons using real WASM.
    const comparisonOperations = [
        [InputOpcode.OP_EQUALS, 10, 5, false, 'equals'],
        [InputOpcode.OP_EQUALS, 10, 10, true, 'equals true'],
        [InputOpcode.OP_GREATER, 10, 5, true, 'greater'],
        [InputOpcode.OP_GREATER, 5, 10, false, 'greater false'],
        [InputOpcode.OP_LESS, 5, 10, true, 'less'],
        [InputOpcode.OP_LESS, 10, 5, false, 'less false']
    ];

    for (const [opcode, leftValue, rightValue, expected, name] of comparisonOperations) {
        const block = new IntermediateInput(
            opcode,
            InputType.BOOLEAN,
            {
                left: new IntermediateInput(
                    InputOpcode.CONSTANT,
                    InputType.NUMBER,
                    {value: leftValue}
                ),
                right: new IntermediateInput(
                    InputOpcode.CONSTANT,
                    InputType.NUMBER,
                    {value: rightValue}
                )
            }
        );

        const expression = generator.descendInput(block);

        t.equal(
            vm.runInNewContext(expression, {runtime}),
            expected,
            `Real WASM comparison: ${name}`
        );
    }

    // Test dynamic comparison inputs and evaluation order.
    const comparisonEvaluationOrder = [];

    const comparisonLeft = new IntermediateInput(
        InputOpcode.PROCEDURE_ARGUMENT,
        InputType.NUMBER,
        {index: 0}
    );

    const comparisonRight = new IntermediateInput(
        InputOpcode.PROCEDURE_ARGUMENT,
        InputType.NUMBER,
        {index: 1}
    );

    const dynamicComparison = new IntermediateInput(
        InputOpcode.OP_GREATER,
        InputType.BOOLEAN,
        {
            left: comparisonLeft,
            right: comparisonRight
        }
    );

    const comparisonContext = {runtime};

    Object.defineProperty(comparisonContext, 'p0', {
        get: () => {
            comparisonEvaluationOrder.push(0);
            return 10;
        }
    });

    Object.defineProperty(comparisonContext, 'p1', {
        get: () => {
            comparisonEvaluationOrder.push(1);
            return 5;
        }
    });

    t.equal(
        vm.runInNewContext(
            generator.descendInput(dynamicComparison),
            comparisonContext
        ),
        true,
        'Real WASM comparison supports dynamic inputs'
    );

    t.same(
        comparisonEvaluationOrder,
        [0, 1],
        'Comparison inputs are evaluated once from left to right'
    );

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
    // Test WASM input evaluation order and single evaluation.
    const evaluationOrder = [];

    const orderedInputs = [0, 1, 2].map(index =>
        new IntermediateInput(
            InputOpcode.PROCEDURE_ARGUMENT,
            InputType.NUMBER,
            {index}
        )
    );

    const orderedAddition = new IntermediateInput(
        InputOpcode.OP_ADD,
        InputType.NUMBER,
        {
            left: orderedInputs[0],
            right: new IntermediateInput(
                InputOpcode.OP_MULTIPLY,
                InputType.NUMBER,
                {
                    left: orderedInputs[1],
                    right: orderedInputs[2]
                }
            )
        }
    );

    const orderedExpression = generator.descendInput(orderedAddition);
    const orderedContext = {runtime};

    for (let index = 0; index < 3; index++) {
        Object.defineProperty(orderedContext, `p${index}`, {
            get: () => {
                evaluationOrder.push(index);
                return index + 2;
            }
        });
    }

    t.equal(
        vm.runInNewContext(orderedExpression, orderedContext),
        14,
        'WASM evaluates nested dynamic inputs correctly'
    );

    t.same(
        evaluationOrder,
        [0, 1, 2],
        'WASM evaluates dynamic inputs once from left to right'
    );

    evaluationOrder.length = 0;
    runtime.wasmOptions.enabled = false;

    t.equal(
        vm.runInNewContext(orderedExpression, orderedContext),
        14,
        'JavaScript fallback evaluates nested inputs correctly'
    );

    t.same(
        evaluationOrder,
        [0, 1, 2],
        'JavaScript fallback evaluates inputs once from left to right'
    );

    
    runtime.wasmOptions.enabled = true;

    // Compare WASM results with JavaScript for numeric edge cases.
    const numericValues = [
        0,
        -0,
        1.5,
        -2,
        Infinity,
        -Infinity,
        Number.MAX_VALUE,
        Number.MIN_VALUE
    ];

    const differentialOperations = [
        [InputOpcode.OP_ADD, (a, b) => a + b, 'addition'],
        [InputOpcode.OP_SUBTRACT, (a, b) => a - b, 'subtraction'],
        [InputOpcode.OP_MULTIPLY, (a, b) => a * b, 'multiplication'],
        [InputOpcode.OP_DIVIDE, (a, b) => a / b, 'division']
    ];

    for (const [opcode, calculate, name] of differentialOperations) {
        for (const leftValue of numericValues) {
            for (const rightValue of numericValues) {
                const leftInput = new IntermediateInput(
                    InputOpcode.CONSTANT,
                    InputType.NUMBER,
                    {value: leftValue}
                );

                const rightInput = new IntermediateInput(
                    InputOpcode.CONSTANT,
                    InputType.NUMBER,
                    {value: rightValue}
                );

                const block = new IntermediateInput(
                    opcode,
                    InputType.NUMBER,
                    {
                        left: leftInput,
                        right: rightInput
                    }
                );

                const expression = generator.descendInput(block);
                const expected = calculate(leftValue, rightValue);

                runtime.wasmOptions.enabled = true;
                const wasmResult = vm.runInNewContext(
                    expression,
                    {runtime}
                );

                runtime.wasmOptions.enabled = false;
                const jsResult = vm.runInNewContext(
                    expression,
                    {runtime}
                );

                t.ok(
                    Object.is(wasmResult, expected),
                    `WASM ${name}: ${leftValue} and ${rightValue}`
                );

                t.ok(
                    Object.is(jsResult, expected),
                    `JavaScript ${name}: ${leftValue} and ${rightValue}`
                );
            }
        }
    }

    runtime.wasmOptions.enabled = true;

    t.end();
});
