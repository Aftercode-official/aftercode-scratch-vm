// @ts-check

/**
 * Aftercode WASM Runtime
 *
 * Manages WebAssembly compilation, instantiation and caching.
 * Supports both synchronous and asynchronous execution.
 * Returns undefined when WASM cannot execute an operation,
 * allowing the caller to fall back to JavaScript.
 */

const {generateBinaryOperation} = require('./wasmgen');

class WASMRuntime {
    constructor () {
        /** @type {Map<string, Promise<Function>>} */
        this.moduleCache = new Map();

        /** @type {Map<string, Function>} */
        this.syncModuleCache = new Map();

        this.enabled = true;
    }

    /**
     * Check whether WebAssembly is available.
     * @returns {boolean}
     */
    isSupported () {
        return (
            typeof WebAssembly !== 'undefined' &&
            typeof WebAssembly.compile === 'function' &&
            typeof WebAssembly.instantiate === 'function' &&
            typeof WebAssembly.Module === 'function' &&
            typeof WebAssembly.Instance === 'function'
        );
    }

    /**
     * Enable or disable WASM execution.
     * @param {boolean} enabled
     */
    setEnabled (enabled) {
        this.enabled = Boolean(enabled);
    }
    
    /**
     * Generate and compile a WASM function synchronously.
     * @param {string} opcode
     * @returns {Function|undefined}
     */
    getFunctionSync (opcode) {
        if (!this.isSupported()) {
            return void 0;
        }

        if (this.syncModuleCache.has(opcode)) {
            return this.syncModuleCache.get(opcode);
        }

        try {
            const bytes = generateBinaryOperation(opcode);

            if (!bytes || !WebAssembly.validate(bytes)) {
                return void 0;
            }

            const module = new WebAssembly.Module(bytes);
            const instance = new WebAssembly.Instance(module);

            const run = instance.exports.run;

            if (typeof run !== 'function') {
                return void 0;
            }

            this.syncModuleCache.set(opcode, run);

            return run;
        } catch (error) {
            return void 0;
        }
    }

    /**
     * Execute a numeric operation synchronously.
     *
     * Only accepts actual JavaScript numbers.
     * Other values must use the JavaScript fallback.
     *
     * @param {string} opcode
     * @param {*} left
     * @param {*} right
     * @returns {number|undefined}
     */
    runBinaryOperationSync (opcode, left, right) {
        if (!this.enabled || typeof left !== 'number' || typeof right !== 'number') {
            return void 0;
        }

        const run = this.getFunctionSync(opcode);

        if (!run) {
            return void 0;
        }

        try {
            return run(left, right);
        } catch (error) {
            return void 0;
        }
    }
    
    /**
     * Generate and compile a WASM expression synchronously.
     * @param {{bytes: Uint8Array, inputs: Array<*>}} expression
     * @returns {Function|undefined}
     */
    getExpressionFunctionSync (expression) {
        if (!this.isSupported() || !expression || !expression.bytes) {
            return void 0;
        }

        const key = `expression:${Array.from(expression.bytes).join(',')}`;

        if (this.syncModuleCache.has(key)) {
            return this.syncModuleCache.get(key);
        }

        try {
            const bytes = expression.bytes;

            if (!WebAssembly.validate(bytes)) {
                return void 0;
            }

            const module = new WebAssembly.Module(bytes);
            const instance = new WebAssembly.Instance(module);
            const run = instance.exports.run;

            if (typeof run !== 'function') {
                return void 0;
            }

            this.syncModuleCache.set(key, run);

            return run;
        } catch (error) {
            return void 0;
        }
    }

    /**
     * Execute a generated WASM expression synchronously.
     * @param {{bytes: Uint8Array, inputs: Array<*>}} expression
     * @param {number[]} values
     * @returns {number|undefined}
     */
        runExpressionSync (expression, values) {
        if (
            !this.enabled ||
            !expression ||
            !Array.isArray(expression.inputs) ||
            !Array.isArray(values) ||
            values.length !== expression.inputs.length ||
            !values.every(value => typeof value === 'number')
        ) {
            return void 0;
        }

        const run = this.getExpressionFunctionSync(expression);

        if (!run) {
            return void 0;
        }

        try {
            return run(...values);
        } catch (error) {
            return void 0;
        }
    }

    /**
     * Compile and instantiate a binary operation asynchronously.
     * @param {string} opcode
     * @returns {Promise<Function>}
     */
    getFunction (opcode) {
        if (!this.isSupported()) {
            return Promise.reject(
                new Error('WebAssembly is not supported.')
            );
        }

        if (this.moduleCache.has(opcode)) {
            return this.moduleCache.get(opcode);
        }

        const promise = (async () => {
            const bytes = generateBinaryOperation(opcode);

            if (!bytes || !WebAssembly.validate(bytes)) {
                throw new Error('Invalid or unsupported WASM operation.');
            }

            const module = await WebAssembly.compile(bytes);
            const instance = await WebAssembly.instantiate(module);

            const run = instance.exports.run;

            if (typeof run !== 'function') {
                throw new Error('WASM module does not export run().');
            }

            return run;
        })();

        this.moduleCache.set(opcode, promise);

        promise.catch(() => {
            this.moduleCache.delete(opcode);
        });

        return promise;
    }

    /**
     * Execute a binary numeric operation asynchronously.
     * @param {string} opcode
     * @param {number} left
     * @param {number} right
     * @returns {Promise<number|undefined>}
     */
    async runBinaryOperation (opcode, left, right) {
        if (!this.enabled || !this.isSupported()) {
            return void 0;
        }

        try {
            const run = await this.getFunction(opcode);
            return run(left, right);
        } catch (error) {
            return void 0;
        }
    }

    /**
     * Clear all compiled function caches.
     */
    clearCache () {
        this.moduleCache.clear();
        this.syncModuleCache.clear();
    }
}

module.exports = WASMRuntime;
