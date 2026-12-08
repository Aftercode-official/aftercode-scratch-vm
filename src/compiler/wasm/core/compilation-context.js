
// @ts-check

/**
 * Quản lý trạng thái trong một lần biên dịch WASM.
 */
class CompilationContext {
    /**
     * @param {(value: number) => number[]} encodeU32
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
     * Cấp phát biến cục bộ mới.
     * @returns {number}
     */
    newLocal() {
        return this.localCount++;
    }

    /**
     * Đăng ký hàm JavaScript import, không trùng tên.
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
     * Giải quyết các token thành byte WASM.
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
     * Tạo phần khai báo biến cục bộ WASM.
     * @param {number} f64Type
     * @returns {number[]}
     */
    getLocalsDeclaration(f64Type) {
        if (this.localCount === 0) {
            return [0];
        }

        return [
            1,
            ...this.encodeU32(this.localCount),
            f64Type
        ];
    }
}

module.exports = CompilationContext;
