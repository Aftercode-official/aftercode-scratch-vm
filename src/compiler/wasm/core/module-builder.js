
// @ts-check

/**
 * Dựng WebAssembly Module từ các thành phần đã được biên dịch.
 *
 * Module này chỉ chịu trách nhiệm ghép các section WASM.
 * Không xử lý Scratch block hoặc phân tích biểu thức.
 */

const {
    F64,
    I32,
    MODULE_HEADER,
    encodeU32,
    createSection,
    encodeName
} = require('./wasm-binary');

const {
    HOST_ARITY,
    HOST_TYPE_INDEX
} = require('../registry/opcode-registry');

/**
 * @typedef {Object} ModuleBuilderOptions
 * @property {number} inputCount
 * @property {number} localCount
 * @property {number[]} instructions
 * @property {boolean} returnsBoolean
 * @property {string[]} hostImports
 */

/**
 * Tạo bytecode hoàn chỉnh của một WebAssembly Module.
 *
 * @param {ModuleBuilderOptions} options
 * @returns {Uint8Array}
 */
const buildModule = options => {
    const {
        inputCount,
        localCount,
        instructions,
        returnsBoolean,
        hostImports
    } = options;

    const resultType = returnsBoolean ? I32 : F64;

    // Type 0: hàm chính.
    const mainType = [
        0x60,
        ...encodeU32(inputCount),
        ...new Array(inputCount).fill(F64),
        1,
        resultType
    ];

    // Các kiểu hàm được import từ JavaScript.
    const types = hostImports.length === 0 ?
        [mainType] :
        [
            mainType,
            [0x60, 1, F64, 1, F64],
            [0x60, 2, F64, F64, 1, F64]
        ];

    const typeSection = createSection(1, [
        ...encodeU32(types.length),
        ...types.flat()
    ]);

    // Import các hàm JavaScript.
    const importSection = hostImports.length === 0 ?
        [] :
        createSection(2, [
            ...encodeU32(hostImports.length),
            ...hostImports.flatMap(name => [
                ...encodeName('h'),
                ...encodeName(name),
                0x00,
                HOST_TYPE_INDEX[
                    /** @type {1|2} */ (HOST_ARITY[name] || 1)
                ]
            ])
        ]);

    const functionSection = createSection(3, [1, 0]);

    // Hàm chính được export với tên "run".
    const exportSection = createSection(7, [
        1,
        ...encodeName('run'),
        0,
        ...encodeU32(hostImports.length)
    ]);

    // Khai báo các biến cục bộ.
    const localsDeclaration = localCount === 0 ?
        [0] :
        [
            1,
            ...encodeU32(localCount),
            F64
        ];

    const functionBody = [
        ...localsDeclaration,
        ...instructions,
        0x0b
    ];

    const codeSection = createSection(10, [
        1,
        ...encodeU32(functionBody.length),
        ...functionBody
    ]);

    return new Uint8Array([
        ...MODULE_HEADER,
        ...typeSection,
        ...importSection,
        ...functionSection,
        ...exportSection,
        ...codeSection
    ]);
};

module.exports = {
    buildModule
};
