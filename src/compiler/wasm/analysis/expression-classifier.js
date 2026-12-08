
// @ts-check

const {InputOpcode} = require('../../enums');

const {
    LOGIC_BINARY_CODES,
    LOGIC_EXTENDABLE_CODES,
    PURE_INPUT_OPCODES,
    PURE_CAST_OPCODES
} = require('../registry/opcode-registry');

const has = (table, opcode) =>
    Object.prototype.hasOwnProperty.call(table, opcode);

/**
 * Kiểm tra một input có thể được đọc trước mà không làm thay đổi hành vi.
 * @param {*} node
 * @returns {boolean}
 */
const isPureInput = node => {
    if (!node || !node.inputs) return false;

    if (node.opcode === InputOpcode.CONSTANT) {
        return true;
    }

    if (PURE_INPUT_OPCODES.has(node.opcode)) {
        return true;
    }

    if (PURE_CAST_OPCODES.has(node.opcode)) {
        return isPureInput(node.inputs.target);
    }

    return false;
};

/**
 * Kiểm tra node có phải phép toán logic được hỗ trợ không.
 * @param {*} node
 * @returns {boolean}
 */
const isLogicOperation = node => Boolean(node) && (
    node.opcode === InputOpcode.OP_NOT ||
    has(LOGIC_BINARY_CODES, node.opcode) ||
    has(LOGIC_EXTENDABLE_CODES, node.opcode)
);

module.exports = {
    isPureInput,
    isLogicOperation
};
