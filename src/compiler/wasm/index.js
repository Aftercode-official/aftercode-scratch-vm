
// @ts-check

/**
 * Aftercode WASM Backend
 *
 * Provides the basic WebAssembly API for Aftercode VM.
 * This module does not modify the existing JavaScript compiler.
 */

/**
 * Get the WebAssembly API if available.
 * @returns {typeof WebAssembly | null}
 */
const getWebAssembly = () => {
    if (typeof WebAssembly === 'undefined') {
        return null;
    }

    return WebAssembly;
};

/**
 * Check whether WebAssembly is supported.
 * @returns {boolean}
 */
const isSupported = () => {
    const wasm = getWebAssembly();

    return Boolean(
        wasm &&
        typeof wasm.validate === 'function' &&
        typeof wasm.compile === 'function' &&
        typeof wasm.instantiate === 'function'
    );
};

/**
 * Check whether the provided bytes form a valid WASM module.
 * @param {BufferSource} bytes
 * @returns {boolean}
 */
const validate = bytes => {
    const wasm = getWebAssembly();

    if (!wasm) {
        return false;
    }

    return wasm.validate(bytes);
};

/**
 * Compile WASM binary bytes into a WebAssembly.Module.
 * @param {BufferSource} bytes
 * @returns {Promise<WebAssembly.Module>}
 */
const compile = async bytes => {
    const wasm = getWebAssembly();

    if (!wasm) {
        throw new Error('WebAssembly is not supported in this environment.');
    }

    return wasm.compile(bytes);
};

/**
 * Instantiate a compiled WASM module.
 * @param {WebAssembly.Module} module
 * @param {WebAssembly.Imports} [imports]
 * @returns {Promise<WebAssembly.Instance>}
 */
const instantiate = async (module, imports = {}) => {
    const wasm = getWebAssembly();

    if (!wasm) {
        throw new Error('WebAssembly is not supported in this environment.');
    }

    if (!(module instanceof wasm.Module)) {
        throw new TypeError('Expected a compiled WebAssembly.Module.');
    }

    return wasm.instantiate(module, imports);
};

module.exports = {
    isSupported,
    validate,
    compile,
    instantiate
};
