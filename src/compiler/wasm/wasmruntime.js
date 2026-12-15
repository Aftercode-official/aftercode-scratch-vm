// @ts-check

/**
 * Aftercode WASM Runtime
 *
 * Manages WebAssembly compilation, instantiation and caching.
 * Supports both synchronous and asynchronous execution.
 * Returns undefined when WASM cannot execute an operation,
 * allowing the caller to fall back to JavaScript.
 */

const {generateBinaryOperation} = require('../js2wasm/codegen');
const {decodeBase64} = require('./core/wasm-binary');
const MathUtil = require('../../util/math-util');

/**
 * JavaScript functions that WASM modules may import (namespace "h").
 * Each one is written to give exactly the same result as the JavaScript the
 * compiler emits for the same Scratch block, so WASM and JS never disagree.
 */
const HOST_FUNCTIONS = Object.freeze({
    sin: x => Math.round(Math.sin((Math.PI * x) / 180) * 1e10) / 1e10,
    cos: x => Math.round(Math.cos((Math.PI * x) / 180) * 1e10) / 1e10,
    tan: x => MathUtil.tan(x),
    asin: x => (Math.asin(x) * 180) / Math.PI,
    acos: x => (Math.acos(x) * 180) / Math.PI,
    atan: x => (Math.atan(x) * 180) / Math.PI,
    exp: x => Math.exp(x),
    log: x => Math.log(x),
    log10: x => Math.log(x) / Math.LN10,
    pow10: x => 10 ** x,
    pow: (base, exponent) => Math.pow(base, exponent),
    mod: (n, modulus) => {
        let result = n % modulus;
        if (result / modulus < 0) result += modulus;
        return result;
    }
});

class WASMRuntime {
    constructor () {
        /** @type {Map<string, Promise<Function>>} */
        this.moduleCache = new Map();

        /** @type {Map<string, Function>} */
        this.syncModuleCache = new Map();

        /**
         * Cache keys whose module failed to compile, so that a bad module is
         * not recompiled on every call.
         * @type {Set<string>}
         */
        this.failedKeys = new Set();

        this.enabled = false;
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
     * Cache key of an expression. A base64 string is its own key (cheap);
     * raw bytes are joined into a string.
     * @param {*} bytes
     * @returns {string}
     */
    getExpressionKey (bytes) {
        return typeof bytes === 'string' ?
            `b64:${bytes}` :
            `expression:${Array.from(bytes).join(',')}`;
    }

    /**
     * Generate and compile a WASM expression synchronously.
     * `expression.bytes` may be a Uint8Array or a base64 string.
     * @param {{bytes: Uint8Array|string, inputs: Array<*>}} expression
     * @returns {Function|undefined}
     */
    getExpressionFunctionSync (expression) {
        if (!this.isSupported() || !expression || !expression.bytes) {
            return void 0;
        }

        const key = this.getExpressionKey(expression.bytes);

        const cached = this.syncModuleCache.get(key);
        if (cached) {
            return cached;
        }

        if (this.failedKeys.has(key)) {
            return void 0;
        }

        try {
            const bytes = typeof expression.bytes === 'string' ?
                decodeBase64(expression.bytes) :
                expression.bytes;

            if (!WebAssembly.validate(bytes)) {
                this.failedKeys.add(key);
                return void 0;
            }

            const module = new WebAssembly.Module(bytes);
            const instance = new WebAssembly.Instance(module, {h: HOST_FUNCTIONS});
            const run = instance.exports.run;

            if (typeof run !== 'function') {
                this.failedKeys.add(key);
                return void 0;
            }

            this.syncModuleCache.set(key, run);

            return run;
        } catch (error) {
            this.failedKeys.add(key);
            return void 0;
        }
    }

    /**
     * Execute a generated WASM expression synchronously.
     * @param {{bytes: Uint8Array|string, inputs: Array<*>}} expression
     * @param {number[]} values
     * @returns {number|undefined}
     */
    runExpressionSync (expression, values) {
        if (
            !this.enabled ||
            !expression ||
            !Array.isArray(expression.inputs) ||
            !Array.isArray(values) ||
            values.length !== expression.inputs.length
        ) {
            return void 0;
        }

        for (let i = 0; i < values.length; i++) {
            if (typeof values[i] !== 'number') {
                return void 0;
            }
        }

        const run = this.getExpressionFunctionSync(expression);

        if (!run) {
            return void 0;
        }

        try {
            switch (values.length) {
            case 1: return run(values[0]);
            case 2: return run(values[0], values[1]);
            case 3: return run(values[0], values[1], values[2]);
            default: return run(...values);
            }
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
        this.failedKeys.clear();
    }
}

WASMRuntime.HOST_FUNCTIONS = HOST_FUNCTIONS;

module.exports = WASMRuntime;
