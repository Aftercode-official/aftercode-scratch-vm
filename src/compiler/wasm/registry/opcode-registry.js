
// @ts-check

/**
 * Central registry of WebAssembly-supported IR opcodes.
 *
 * Keep opcode definitions here so the WASM generator does not need
 * to maintain large operation tables internally.
 */

const {InputOpcode} = require('../../enums');

const I32_EQZ = 0x45;
const I32_AND = 0x71;
const I32_OR = 0x72;
const I32_XOR = 0x73;

/** Basic numeric operations. */
const OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ADD]: 0xa0,
    [InputOpcode.OP_SUBTRACT]: 0xa1,
    [InputOpcode.OP_MULTIPLY]: 0xa2,
    [InputOpcode.OP_DIVIDE]: 0xa3
});

/** Extendable numeric operations. */
const EXTENDABLE_OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ADD_EXTENDABLE]: 0xa0,
    [InputOpcode.OP_SUBTRACT_EXTENDABLE]: 0xa1,
    [InputOpcode.OP_MULTIPLY_EXTENDABLE]: 0xa2,
    [InputOpcode.OP_DIVIDE_EXTENDABLE]: 0xa3
});

/** Unary numeric operations. */
const UNARY_OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_ABS]: 0x99,
    [InputOpcode.OP_CEILING]: 0x9b,
    [InputOpcode.OP_FLOOR]: 0x9c,
    [InputOpcode.OP_SQRT]: 0x9f
});

/** Numeric comparisons. */
const COMPARISON_OPERATION_CODES = Object.freeze({
    [InputOpcode.OP_EQUALS]: 0x61,
    [InputOpcode.OP_GREATER]: 0x64,
    [InputOpcode.OP_LESS]: 0x63
});

/** Binary Boolean operations. */
const LOGIC_BINARY_CODES = Object.freeze({
    [InputOpcode.OP_AND]: I32_AND,
    [InputOpcode.OP_OR]: I32_OR
});

/** Extendable Boolean operations. */
const LOGIC_EXTENDABLE_CODES = Object.freeze({
    [InputOpcode.OP_AND_EXTENDABLE]: I32_AND,
    [InputOpcode.OP_OR_EXTENDABLE]: I32_OR,
    [InputOpcode.OP_XOR_EXTENDABLE]: I32_XOR
});

/** Operations implemented through JavaScript host functions. */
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

const HOST_BINARY_OPERATIONS = Object.freeze({
    [InputOpcode.OP_MOD]: 'mod',
    [InputOpcode.OP_POWER]: 'pow'
});

const HOST_ARITY = Object.freeze({
    mod: 2,
    pow: 2
});

const HOST_TYPE_INDEX = Object.freeze({
    1: 1,
    2: 2
});

/** Inputs that can safely be evaluated before WASM execution. */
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
].filter(opcode => typeof opcode !== 'undefined'));

/** Casts that are pure when their input is pure. */
const PURE_CAST_OPCODES = new Set([
    InputOpcode.CAST_NUMBER,
    InputOpcode.CAST_NUMBER_OR_NAN,
    InputOpcode.CAST_NUMBER_INDEX
].filter(opcode => typeof opcode !== 'undefined'));

module.exports = {
    I32_EQZ,
    I32_AND,
    I32_OR,
    I32_XOR,
    OPERATION_CODES,
    EXTENDABLE_OPERATION_CODES,
    UNARY_OPERATION_CODES,
    COMPARISON_OPERATION_CODES,
    LOGIC_BINARY_CODES,
    LOGIC_EXTENDABLE_CODES,
    HOST_UNARY_OPERATIONS,
    HOST_BINARY_OPERATIONS,
    HOST_ARITY,
    HOST_TYPE_INDEX,
    PURE_INPUT_OPCODES,
    PURE_CAST_OPCODES
};
