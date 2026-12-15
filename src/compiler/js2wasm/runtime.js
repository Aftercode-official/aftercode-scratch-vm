
// @ts-check

/**
 * Aftercode JS2WASM Runtime
 *
 * Maintains the legacy Scratch WASM API and adds
 * JavaScript expression-to-WASM compilation.
 */

const LegacyWASMRuntime = require('../wasm/wasmruntime');
const parser = require('./parser');
const analyzer = require('./analyzer');
const codegen = require('./ast-codegen');

class JS2WASMRuntime extends LegacyWASMRuntime {
    constructor () {
        super();

        /** @type {Map<string, {bytes: Uint8Array, inputs: string[]}>} */
        this.sourceCache = new Map();

        /** @type {Set<string>} */
        this.failedSources = new Set();
    }

    /**
     * Compile a JavaScript expression.
     *
     * @param {string} source
     * @returns {{bytes: Uint8Array, inputs: string[]}|void 0}
     */
    compileSourceSync (source) {
        if (
            !this.enabled ||
            !this.isSupported() ||
            typeof source !== 'string'
        ) {
            return void 0;
        }

        const cached = this.sourceCache.get(source);

        if (cached) {
            return cached;
        }

        if (this.failedSources.has(source)) {
            return void 0;
        }

        try {
            const ast = parser.parseExpression(source);
            const analysis = analyzer.analyze(ast);

            if (!analysis.supported || !analysis.expression) {
                this.failedSources.add(source);
                return void 0;
            }

            const inputs = codegen.collectIdentifiers(analysis.expression);
            const bytes = codegen.generateAST(analysis.expression);

            if (
                !(bytes instanceof Uint8Array) ||
                !WebAssembly.validate(bytes)
            ) {
                this.failedSources.add(source);
                return void 0;
            }

            const expression = {
                bytes,
                inputs
            };

            this.sourceCache.set(source, expression);

            return expression;
        } catch (error) {
            this.failedSources.add(source);
            return void 0;
        }
    }

    /**
     * Compile and execute a JavaScript expression.
     *
     * @param {string} source
     * @param {Object|Array<number>} [values]
     * @returns {number|void 0}
     */
    runSourceSync (source, values = {}) {
        if (!this.enabled) {
            return void 0;
        }

        const expression = this.compileSourceSync(source);

        if (!expression) {
            return void 0;
        }

        let argumentsList;

        if (Array.isArray(values)) {
            argumentsList = values;
        } else if (values && typeof values === 'object') {
            argumentsList = expression.inputs.map(
                name => values[name]
            );
        } else {
            return void 0;
        }

        if (
            argumentsList.length !== expression.inputs.length ||
            argumentsList.some(value =>
                typeof value !== 'number' ||
                !Number.isFinite(value)
            )
        ) {
            return void 0;
        }

        return this.runExpressionSync(
            expression,
            argumentsList
        );
    }

    /**
     * Clear legacy and JS2WASM caches.
     */
    clearCache () {
        super.clearCache();

        this.sourceCache.clear();
        this.failedSources.clear();
    }
}

JS2WASMRuntime.HOST_FUNCTIONS = LegacyWASMRuntime.HOST_FUNCTIONS;

module.exports = JS2WASMRuntime;
