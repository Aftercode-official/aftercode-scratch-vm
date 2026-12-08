
// @ts-check

/**
 * Quản lý trạng thái dùng chung trong một lần biên dịch WASM.
 *
 * Context này quản lý:
 * - Các input được JavaScript đánh giá trước khi gọi WASM.
 * - Các hàm JavaScript được WASM import.
 * - Các biến cục bộ của hàm WASM.
 *
 * @class
 */
class CompilationContext {
    constructor() {
        /** @type {Array<*>} */
        this.inputs = [];

        /** @type {string[]} */
        this.hostImports = [];

        /** @type {number} */
        this.localCount = 0;
    }

    /**
     * Cấp phát một biến cục bộ mới.
     *
     * @returns {number}
     */
    newLocal() {
        return this.localCount++;
    }

    /**
     * Đăng ký một hàm JavaScript import.
     * Không đăng ký trùng tên.
     *
     * @param {string} name
     * @returns {number}
     */
    importIndex(name) {
        let index = this.hostImports.indexOf(name);

        if (index < 0) {
            index = this.hostImports.length;
            this.hostImports.push(name);
        }

        return index;
    }

    /**
     * Giải quyết các token sau khi đã biết số lượng input.
     *
     * @param {Array<*>} rawInstructions
     * @returns {number[]}
     */
    
constructor(encodeU32) {
    /** @type {(value: number) => number[]} */
    this.encodeU32 = encodeU32;

    /** @type {Array<*>} */
    this.inputs = [];

    /** @type {string[]} */
    this.hostImports = [];

    /** @type {number} */
    this.localCount = 0;
}

/**
 * @param {Array<*>} rawInstructions
 * @returns {number[]}
 */
resolveTokens(rawInstructions) {
    const instructions = [];

    for (const token of rawInstructions) {
        if (typeof token === 'number') {
            instructions.push(token);
        } else if ('param' in token) {
            instructions.push(...this.encodeU32(token.param));
        } else if ('local' in token) {
            instructions.push(...this.encodeU32(
                this.inputs.length + token.local
            ));
        } else {
            instructions.push(...this.encodeU32(token.import));
        }
    }

    return instructions;
}

    /**
     * Tạo phần khai báo biến cục bộ trong WASM function body.
     *
     * @param {number} f64Type
     * @param {(value: number) => number[]} encodeU32
     * @returns {number[]}
     */
    getLocalsDeclaration(f64Type, encodeU32) {
        if (this.localCount === 0) {
            return [0];
        }

        return [
            1,
            ...encodeU32(this.localCount),
            f64Type
        ];
    }
}

module.exports = CompilationContext;
