
// @ts-check

/**
 * Aftercode JS2WASM Runtime
 *
 * Keeps the legacy Scratch WASM API while adding
 * direct JavaScript expression-to-WASM compilation.
 *
 * Initial supported JavaScript:
 * - Numeric literals
 * - Unary + and -
 * - Binary +, -, *, /
 *
 * Unsupported expressions return undefined,
 * allowing JavaScript fallback.
 */

const LegacyWASMRuntime = require('../wasm/wasmruntime');
const parser = require('./parser');
const analyzer = require('./analyzer');
const codegen = require('./ast-codegen');

class JS2WASMRuntime extends LegacyWASMRuntime {
    constructor () {
        super();

        /** @type {Map<string, {bytes: Uint8Array, inputs: Array<*>}>} */
        this.sourceCache = new Map();

        /** @type {Set<string>} */
        this.failedSources = new Set();
    }

    /**
     * Compile a JavaScript expression into WASM.
     *
     * @param {string} source
     * @returns {{bytes: Uint8Array, inputs: Array<*>}|undefined}
     */
    compileSourceSync (source) {
        if (
            !this.enabled ||
            !this.isSupported() ||
            typeof source !== 'string'
        ) {
            return undefined;
        }

        const cached = this.sourceCache.get(source);

        if (cached) {
            return cached;
        }

        if (this.failedSources.has(source)) {
            return undefined;
        }

        try {
            const ast = parser.parseExpression(source);
            const analysis = analyzer.analyze(ast);

            if (!analysis.supported || !analysis.expression) {
                this.failedSources.add(source);
                return undefined;
            }

            const bytes = codegen.generateAST(analysis.expression);

            if (
                !(bytes instanceof Uint8Array) ||
                !WebAssembly.validate(bytes)
            ) {
                this.failedSources.add(source);
                return undefined;
            }

            const expression = {
                bytes,
                inputs: []
            };

            this.sourceCache.set(source, expression);

            return expression;
        } catch (error) {
            this.failedSources.add(source);
            return undefined;
        }
    }

    /**
     * Compile and execute a JavaScript expression using WASM.
     *
     * Returns undefined when WASM cannot handle the expression.
     * The caller must then use its normal JavaScript path.
     *
     * @param {string} source
     * @returns {number|undefined}
     */
    runSourceSync (source) {
        if (!this.enabled) {
            return undefined;
        }

        const expression = this.compileSourceSync(source);

        if (!expression) {
            return undefined;
        }

        return this.runExpressionSync(expression, []);
    }

    /**
     * Clear both legacy and JS2WASM caches.
     */
    clearCache () {
        super.clearCache();

        this.sourceCache.clear();
        this.failedSources.clear();
    }
}

JS2WASMRuntime.HOST_FUNCTIONS = LegacyWASMRuntime.HOST_FUNCTIONS;

module.exports = JS2WASMRuntime;
