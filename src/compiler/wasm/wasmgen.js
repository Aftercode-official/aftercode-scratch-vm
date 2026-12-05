// @ts-check

/**
 * Aftercode WASM Generator
 *
 * Generates small WebAssembly modules from numeric IR expressions.
 * This backend does not replace the JavaScript compiler: anything it cannot
 * compile returns null (or stays a JavaScript input) so the caller falls back.
 *
 * Tiers:
 * - Core (always on): add, subtract, multiply, divide, abs, ceiling, floor,
 *   sqrt, the extendable arithmetic blocks and root-level numeric comparisons.
 *   These are plain WASM instructions.
 * - Extended (options.extended === true): round (plain WASM instructions)
 *   plus mod / pow / trig / exp / log / pow10, which call back into JavaScript
 *   through the "h" import namespace (see HOST_FUNCTIONS in wasmruntime.js).
 * - Logic (options.logic === true): and / or / not / xor over numeric
 *   comparisons, only when every value read from outside is side-effect free
 *   (see isPureInput), because WASM cannot short-circuit like JavaScript.
 */

const {InputOpcode, InputType} = require('../enums');

const F64 = 0x7c;
const I32 = 0x7f;

/** i32.eqz, i32.and, i32.or, i32.xor */
const I32_EQZ = 0x45;
const I32_AND = 0x71;
const I32_OR = 0x72;
const I32_XOR = 0x73;

/** f64.add, f64.sub, f64.mul, f64.div */
const OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ADD]: 0xa0,
    [InputOpcode.OP_SUBTRACT]: 0xa1,
    [InputOpcode.OP_MULTIPLY]: 0xa2,
    [InputOpcode.OP_DIVIDE]: 0xa3
});

/** Operations accepting an ordered list of numeric operands. */
const EXTENDABLE_OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ADD_EXTENDABLE]: 0xa0,
    [InputOpcode.OP_SUBTRACT_EXTENDABLE]: 0xa1,
    [InputOpcode.OP_MULTIPLY_EXTENDABLE]: 0xa2,
    [InputOpcode.OP_DIVIDE_EXTENDABLE]: 0xa3
});

/** f64.abs, f64.ceil, f64.floor, f64.sqrt */
const UNARY_OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ABS]: 0x99,
    [InputOpcode.OP_CEILING]: 0x9b,
    [InputOpcode.OP_FLOOR]: 0x9c,
    [InputOpcode.OP_SQRT]: 0x9f
});

/** f64.eq, f64.lt, f64.gt (return i32) */
const COMPARISON_OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_EQUALS]: 0x61,
    [InputOpcode.OP_GREATER]: 0x64,
    [InputOpcode.OP_LESS]: 0x63
});

/** Logic: binary Boolean operations (i32). */
const LOGIC_BINARY_CODES = Object.freeze({
    [InputOpcode.OP_AND]: I32_AND,
    [InputOpcode.OP_OR]: I32_OR
});

/** Logic: Boolean operations accepting an ordered list of operands (i32). */
const LOGIC_EXTENDABLE_CODES = Object.freeze({
    [InputOpcode.OP_AND_EXTENDABLE]: I32_AND,
    [InputOpcode.OP_OR_EXTENDABLE]: I32_OR,
    [InputOpcode.OP_XOR_EXTENDABLE]: I32_XOR
});

/** Extended: unary operations implemented by a JavaScript host function. */
const HOST_UNARY_OPERATIONS = Object.freeze({
    [InputOpcode.OP_SIN]: 'sin',
    [InputOpcode.OP_COS]: 'cos',
    [InputOpcode.OP_TAN]: 'tan',
    [InputOpcode.OP_ASIN]: 'asin',
    [InputOpcode.OP_ACOS]: 'acos',
    [InputOpcode.OP_ATAN]: 'atan',
    [InputOpcode.OP_POW_E]: 'exp',
    [InputOpcode.OP_LOG_E]: 'log',
    [InputOpcode.OP_LOG_10]: 'log10',
    [InputOpcode.OP_POW_10]: 'pow10'
});

/** Extended: binary operations implemented by a JavaScript host function. */
const HOST_BINARY_OPERATIONS = Object.freeze({
    [InputOpcode.OP_MOD]: 'mod',
    [InputOpcode.OP_POWER]: 'pow'
});

/** Number of arguments of each host function that takes two. */
const HOST_ARITY = Object.freeze({
    mod: 2,
    pow: 2
});

/** Type index (in the generated type section) of each host function arity. */
const HOST_TYPE_INDEX = Object.freeze({1: 1, 2: 2});

/**
 * Inputs that only read state and have no side effects. Reading them early,
 * all together, gives the same result as JavaScript reading them lazily.
 */
const PURE_INPUT_OPCODES = new Set([
    InputOpcode.PROCEDURE_ARGUMENT,
    InputOpcode.VAR_GET,
    InputOpcode.MOTION_X_GET,
    InputOpcode.MOTION_Y_GET,
    InputOpcode.MOTION_DIRECTION_GET,
    InputOpcode.LOOKS_SIZE_GET,
    InputOpcode.LOOKS_COSTUME_NUMBER,
    InputOpcode.LOOKS_BACKDROP_NUMBER,
    InputOpcode.SOUND_VOLUME
].filter(opcode => opcode !== undefined));

/** Casts that are pure when the value they cast is pure. */
const PURE_CAST_OPCODES = new Set([
    InputOpcode.CAST_NUMBER,
    InputOpcode.CAST_NUMBER_OR_NAN,
    InputOpcode.CAST_NUMBER_INDEX
].filter(opcode => opcode !== undefined));

const BASE64_ALPHABET =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * @param {Object} table
 * @param {*} opcode
 * @returns {boolean}
 */
const has = (table, opcode) => Object.prototype.hasOwnProperty.call(table, opcode);

/**
 * Whether an input can be read ahead of time without changing behavior.
 * @param {*} node
 * @returns {boolean}
 */
const isPureInput = node => {
    if (!node || !node.inputs) return false;
    if (node.opcode === InputOpcode.CONSTANT) return true;
    if (PURE_INPUT_OPCODES.has(node.opcode)) return true;
    if (PURE_CAST_OPCODES.has(node.opcode)) return isPureInput(node.inputs.target);
    return false;
};

/**
 * Whether a node is a Boolean operation that the logic tier compiles.
 * @param {*} node
 * @returns {boolean}
 */
const isLogicOperation = node => Boolean(node) && (
    node.opcode === InputOpcode.OP_NOT ||
    has(LOGIC_BINARY_CODES, node.opcode) ||
    has(LOGIC_EXTENDABLE_CODES, node.opcode)
);

/**
 * Encode bytes as base64 (no dependency on btoa/Buffer).
 * @param {ArrayLike<number>} bytes
 * @returns {string}
 */
const encodeBase64 = bytes => {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i];
        const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
        out += BASE64_ALPHABET[a >> 2];
        out += BASE64_ALPHABET[((a & 3) << 4) | (b >> 4)];
        out += i + 1 < bytes.length ? BASE64_ALPHABET[((b & 15) << 2) | (c >> 6)] : '=';
        out += i + 2 < bytes.length ? BASE64_ALPHABET[c & 63] : '=';
    }
    return out;
};

/**
 * Decode base64 produced by encodeBase64.
 * @param {string} text
 * @returns {Uint8Array}
 */
const decodeBase64 = text => {
    const clean = text.replace(new RegExp('=+$'), '');
    const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
    let buffer = 0;
    let bits = 0;
    let index = 0;
    for (let i = 0; i < clean.length; i++) {
        const value = BASE64_ALPHABET.indexOf(clean[i]);
        if (value < 0) throw new Error('Invalid base64 character.');
        buffer = (buffer << 6) | value;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            bytes[index++] = (buffer >> bits) & 0xff;
        }
    }
    return bytes.subarray(0, index);
};

/**
 * Encode an unsigned integer using LEB128.
 * @param {number} value
 * @returns {number[]}
 */
const encodeU32 = value => {
    const bytes = [];

    do {
        let byte = value & 0x7f;
        value >>>= 7;

        if (value !== 0) {
            byte |= 0x80;
        }

        bytes.push(byte);
    } while (value !== 0);

    return bytes;
};

/**
 * Create a WebAssembly section.
 * @param {number} id
 * @param {number[]} payload
 * @returns {number[]}
 */
const createSection = (id, payload) => [
    id,
    ...encodeU32(payload.length),
    ...payload
];

/**
 * Encode a string as a WASM name (length-prefixed ASCII).
 * @param {string} text
 * @returns {number[]}
 */
const encodeName = text => [
    ...encodeU32(text.length),
    ...Array.from(text, ch => ch.charCodeAt(0))
];

/**
 * Encode a numeric constant as f64.const.
 * @param {number} value
 * @returns {number[]}
 */
const encodeFloat64 = value => {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value, true);
    return [0x44, ...Array.from(new Uint8Array(view.buffer))];
};

const MODULE_HEADER = [
    // WebAssembly magic number and version.
    0x00, 0x61, 0x73, 0x6d,
    0x01, 0x00, 0x00, 0x00
];

/**
 * Generate a WebAssembly module for a binary f64 operation.
 *
 * The generated module exports:
 * run(left: f64, right: f64): f64
 *
 * @param {string} opcode
 * @returns {Uint8Array|null}
 */
const generateBinaryOperation = opcode => {
    const wasmOpcode = OPERATION_CODES[opcode];

    if (typeof wasmOpcode !== 'number') {
        return null;
    }

    // Type: (f64, f64) -> f64
    const typeSection = createSection(1, [1, 0x60, 2, F64, F64, 1, F64]);
    // One function using type index 0.
    const functionSection = createSection(3, [1, 0]);
    // Export the function as "run".
    const exportSection = createSection(7, [1, ...encodeName('run'), 0, 0]);
    // local.get 0, local.get 1, operation, end
    const functionBody = [0, 0x20, 0, 0x20, 1, wasmOpcode, 0x0b];
    const codeSection = createSection(10, [
        1,
        functionBody.length,
        ...functionBody
    ]);

    return new Uint8Array([
        ...MODULE_HEADER,
        ...typeSection,
        ...functionSection,
        ...exportSection,
        ...codeSection
    ]);
};

/**
 * @typedef {object} WasmExpression
 * @property {Uint8Array} bytes Module bytes.
 * @property {string} base64 Module bytes as base64 (cheap to embed and to use as a cache key).
 * @property {Array<*>} inputs IR nodes that JavaScript must evaluate and pass in, in order.
 * @property {boolean} returnsBoolean True when run() returns i32 0/1 for a Boolean block.
 * @property {string[]} hostImports Names of host functions the module imports.
 */

/**
 * Generate a WebAssembly module from a numeric IR expression.
 *
 * Numeric constants and the supported operations are compiled. Any other
 * sub-expression that is always a number becomes an f64 parameter that
 * JavaScript evaluates (exactly once, left to right) before calling WASM.
 * If anything else is found, null is returned and the caller must use JS.
 *
 * @param {*} root
 * @param {{extended?: boolean, logic?: boolean}} [options]
 * @returns {WasmExpression|null}
 */
const generateExpression = (root, options) => {
    const extended = Boolean(options && options.extended);
    const logic = Boolean(options && options.logic);

    // A logic expression reads all its inputs before WASM runs, so every
    // input must be pure or JavaScript's short-circuiting would be lost.
    const requirePureInputs = logic && isLogicOperation(root);

    /** @type {Array<*>} */
    const inputs = [];
    /** @type {string[]} */
    const hostImports = [];
    let localCount = 0;

    /**
     * Local variables are addressed after the parameters, whose count is only
     * known at the end, so they are emitted as {local: n} tokens and resolved later.
     * @typedef {number|{local: number}} Token
     */

    /** @returns {number} */
    const newLocal = () => localCount++;

    /**
     * @param {string} name
     * @returns {number}
     */
    const importIndex = name => {
        let index = hostImports.indexOf(name);
        if (index < 0) {
            index = hostImports.length;
            hostImports.push(name);
        }
        return index;
    };

    /** @param {*} node */
    const isOperation = node => {
        if (!node) return false;
        const opcode = node.opcode;

        if (
            has(OPERATION_CODES, opcode) ||
            has(EXTENDABLE_OPERATION_CODES, opcode) ||
            has(UNARY_OPERATION_CODES, opcode) ||
            has(COMPARISON_OPERATION_CODES, opcode)
        ) {
            return true;
        }

        if (logic && isLogicOperation(node)) {
            return true;
        }

        return extended && (
            opcode === InputOpcode.OP_ROUND ||
            has(HOST_UNARY_OPERATIONS, opcode) ||
            has(HOST_BINARY_OPERATIONS, opcode)
        );
    };

    /**
     * Generate instructions for a Boolean expression (leaves an i32).
     * @param {*} node
     * @returns {Token[]|null}
     */
    const generateBoolean = node => {
        if (!node || typeof node.isAlwaysType !== 'function' || !node.inputs) {
            return null;
        }

        const opcode = node.opcode;

        // Numeric comparison: both operands must be guaranteed numbers.
        if (has(COMPARISON_OPERATION_CODES, opcode)) {
            const leftNode = node.inputs.left;
            const rightNode = node.inputs.right;

            if (
                !leftNode || !rightNode ||
                !leftNode.isAlwaysType(InputType.NUMBER) ||
                !rightNode.isAlwaysType(InputType.NUMBER)
            ) {
                return null;
            }

            const left = generateInstructions(leftNode);
            const right = generateInstructions(rightNode);

            return left && right && [...left, ...right, COMPARISON_OPERATION_CODES[opcode]];
        }

        if (opcode === InputOpcode.OP_NOT) {
            const operand = generateBoolean(node.inputs.operand);
            return operand && [...operand, I32_EQZ];
        }

        if (has(LOGIC_BINARY_CODES, opcode)) {
            const left = generateBoolean(node.inputs.left);
            const right = generateBoolean(node.inputs.right);
            return left && right && [...left, ...right, LOGIC_BINARY_CODES[opcode]];
        }

        if (has(LOGIC_EXTENDABLE_CODES, opcode)) {
            const operands = node.inputs.operands;

            // Zero or one operand keeps the original JavaScript behavior.
            if (!Array.isArray(operands) || operands.length < 2) {
                return null;
            }

            const first = generateBoolean(operands[0]);
            if (!first) return null;

            const instructions = [...first];

            for (let i = 1; i < operands.length; i++) {
                const generated = generateBoolean(operands[i]);

                if (!generated) {
                    return null;
                }

                instructions.push(...generated, LOGIC_EXTENDABLE_CODES[opcode]);
            }

            return instructions;
        }

        return null;
    };

    /**
     * Generate instructions for an IR expression.
     * @param {*} node
     * @returns {Token[]|null}
     */
    const generateInstructions = node => {
        if (!node || typeof node.isAlwaysType !== 'function' || !node.inputs) {
            return null;
        }

        // Numeric constants can be embedded directly in WASM.
        if (node.opcode === InputOpcode.CONSTANT) {
            if (
                !node.isAlwaysType(InputType.NUMBER) ||
                typeof node.inputs.value !== 'number'
            ) {
                return null;
            }

            return encodeFloat64(node.inputs.value);
        }

        const opcode = node.opcode;

        // Compile ordered numeric operands. Exponentiation needs the host
        // pow function, so it is only compiled in extended mode.
        if (
            has(EXTENDABLE_OPERATION_CODES, opcode) ||
            (extended && opcode === InputOpcode.OP_POWER)
        ) {
            const operands = node.inputs.operands;

            // Zero or one operand keeps the original JavaScript behavior.
            if (!Array.isArray(operands) || operands.length < 2) {
                return null;
            }

            const instructions = [];

            if (opcode === InputOpcode.OP_POWER) {
                // Evaluate all operands from left to right.
                for (const operand of operands) {
                    const generated = generateInstructions(operand);

                    if (!generated) {
                        return null;
                    }

                    instructions.push(...generated);
                }

                // Exponentiation is right-associative:
                // a ** b ** c === a ** (b ** c).
                for (let i = 1; i < operands.length; i++) {
                    instructions.push(
                        0x10,
                        {import: importIndex('pow')}
                    );
                }

                return instructions;
            }

            // Other extendable arithmetic operations are left-associative.
            const operation = EXTENDABLE_OPERATION_CODES[opcode];

            const first = generateInstructions(operands[0]);
            if (!first) return null;

            instructions.push(...first);

            for (let i = 1; i < operands.length; i++) {
                const generated = generateInstructions(operands[i]);

                if (!generated) {
                    return null;
                }

                instructions.push(...generated, operation);
            }

            return instructions;
        }

        // Comparisons are only compiled at the root level.
        // Both operands must be guaranteed numeric values.
        if (node === root && has(COMPARISON_OPERATION_CODES, opcode)) {
            const leftNode = node.inputs.left;
            const rightNode = node.inputs.right;

            if (
                !leftNode || !rightNode ||
                !leftNode.isAlwaysType(InputType.NUMBER) ||
                !rightNode.isAlwaysType(InputType.NUMBER)
            ) {
                return null;
            }

            const left = generateInstructions(leftNode);
            const right = generateInstructions(rightNode);

            if (!left || !right) {
                return null;
            }

            return [...left, ...right, COMPARISON_OPERATION_CODES[opcode]];
        }

        if (has(UNARY_OPERATION_CODES, opcode)) {
            const value = generateInstructions(node.inputs.value);
            return value && [...value, UNARY_OPERATION_CODES[opcode]];
        }

        if (has(OPERATION_CODES, opcode)) {
            const left = generateInstructions(node.inputs.left);
            const right = generateInstructions(node.inputs.right);
            return left && right && [...left, ...right, OPERATION_CODES[opcode]];
        }

        if (extended) {
            if (opcode === InputOpcode.OP_ROUND) {
                // Math.round: round half toward +Infinity, keeping the sign of zero.
                //   r = floor(x); result = copysign((x - r >= 0.5) ? r + 1 : r, x)
                const value = generateInstructions(node.inputs.value);
                if (!value) return null;
                const x = {local: newLocal()};
                const r = {local: newLocal()};
                return [
                    ...value, 0x21, x, // x = value
                    0x20, x, 0x9c, 0x21, r, // r = floor(x)
                    0x20, r, ...encodeFloat64(1), 0xa0, // r + 1   (selected when cond != 0)
                    0x20, r, // r       (selected when cond == 0)
                    0x20, x, 0x20, r, 0xa1, ...encodeFloat64(0.5), 0x66, // (x - r) >= 0.5
                    0x1b, // select
                    0x20, x, 0xa6 // copysign(result, x)
                ];
            }

            if (has(HOST_UNARY_OPERATIONS, opcode)) {
                const value = generateInstructions(node.inputs.value);
                if (!value) return null;
                return [...value, 0x10, {import: importIndex(HOST_UNARY_OPERATIONS[opcode])}];
            }

            if (has(HOST_BINARY_OPERATIONS, opcode)) {
                const left = generateInstructions(node.inputs.left);
                const right = generateInstructions(node.inputs.right);
                if (!left || !right) return null;
                return [...left, ...right, 0x10, {import: importIndex(HOST_BINARY_OPERATIONS[opcode])}];
            }
        }

        // Unsupported expressions remain JavaScript inputs.
        // JavaScript evaluates them before calling WASM.
        if (node.isAlwaysType(InputType.NUMBER)) {
            if (requirePureInputs && !isPureInput(node)) {
                return null;
            }

            const index = inputs.length;
            inputs.push(node);
            return [0x20, {param: index}];
        }

        return null;
    };

    // The root must itself be a supported operation, otherwise the whole
    // expression would just be one JavaScript input and WASM would add nothing.
    if (!isOperation(root)) {
        return null;
    }

    const rawInstructions = isLogicOperation(root) ?
        generateBoolean(root) :
        generateInstructions(root);

    if (!rawInstructions) {
        return null;
    }

    // Resolve tokens now that the parameter count is known.
    const instructions = [];
    for (const token of /** @type {Array<*>} */ (rawInstructions)) {
        if (typeof token === 'number') {
            instructions.push(token);
        } else if ('param' in token) {
            instructions.push(...encodeU32(token.param));
        } else if ('local' in token) {
            instructions.push(...encodeU32(inputs.length + token.local));
        } else {
            // Host imports occupy the first function indexes.
            instructions.push(...encodeU32(token.import));
        }
    }

    // Comparisons and logic return i32. Numeric expressions return f64.
    const returnsBoolean =
        has(COMPARISON_OPERATION_CODES, root.opcode) ||
        isLogicOperation(root);
    const resultType = returnsBoolean ? I32 : F64;

    const mainType = [
        0x60,
        ...encodeU32(inputs.length),
        ...new Array(inputs.length).fill(F64),
        1,
        resultType
    ];

    // Types: main function, then (f64)->f64 and (f64,f64)->f64 for host imports.
    const types = hostImports.length === 0 ?
        [mainType] :
        [mainType, [0x60, 1, F64, 1, F64], [0x60, 2, F64, F64, 1, F64]];

    const typeSection = createSection(1, [
        ...encodeU32(types.length),
        ...types.flat()
    ]);

    const importSection = hostImports.length === 0 ? [] : createSection(2, [
        ...encodeU32(hostImports.length),
        ...hostImports.flatMap(name => [
            ...encodeName('h'),
            ...encodeName(name),
            0x00, // function import
            HOST_TYPE_INDEX[/** @type {1|2} */ (HOST_ARITY[name] || 1)]
        ])
    ]);

    const functionSection = createSection(3, [1, 0]);

    // The main function comes after all imported functions.
    const exportSection = createSection(7, [
        1,
        ...encodeName('run'),
        0,
        ...encodeU32(hostImports.length)
    ]);

    const localsDeclaration = localCount === 0 ?
        [0] :
        [1, ...encodeU32(localCount), F64];

    const functionBody = [...localsDeclaration, ...instructions, 0x0b];

    const codeSection = createSection(10, [
        1,
        ...encodeU32(functionBody.length),
        ...functionBody
    ]);

    const bytes = new Uint8Array([
        ...MODULE_HEADER,
        ...typeSection,
        ...importSection,
        ...functionSection,
        ...exportSection,
        ...codeSection
    ]);

    return {
        bytes,
        base64: encodeBase64(bytes),
        inputs,
        returnsBoolean,
        hostImports
    };
};

module.exports = {
    generateBinaryOperation,
    generateExpression,
    encodeBase64,
    decodeBase64,
    OPERATION_CODES,
    EXTENDABLE_OPERATION_CODES,
    UNARY_OPERATION_CODES,
    COMPARISON_OPERATION_CODES,
    LOGIC_BINARY_CODES,
    LOGIC_EXTENDABLE_CODES,
    HOST_UNARY_OPERATIONS,
    HOST_BINARY_OPERATIONS
};
