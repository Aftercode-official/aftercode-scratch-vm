
// @ts-check

/**
 * Aftercode WASM Runtime
 *
 * Manages WebAssembly compilation, instantiation and caching.
 * Returns undefined when WASM cannot execute an operation,
 * allowing the caller to fall back to JavaScript.
 */

const {generateBinaryOperation} = require('./wasmgen');

class WASMRuntime {
    constructor () {
        /** @type {Map<string, Promise<Function>>} */
        this.moduleCache = new Map();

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
            typeof WebAssembly.instantiate === 'function'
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
     * Compile and instantiate a binary operation.
     * Compiled functions are cached for reuse.
     *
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
     * Execute a binary numeric operation.
     *
     * @param {string} opcode
     * @param {number} left
     * @param {number} right
     * @returns {Promise<number|undefined>}
     */
    async runBinaryOperation (opcode, left, right) {
        if (!this.enabled || !this.isSupported()) {
            return undefined;
        }

        try {
            const run = await this.getFunction(opcode);

            return run(left, right);
        } catch (error) {
            return undefined;
        }
    }

    /**
     * Clear the compiled module cache.
     */
    clearCache () {
        this.moduleCache.clear();
    }
}

module.exports = WASMRuntime;
          
