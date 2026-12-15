// @ts-check

/**
 * Aftercode JS2WASM Code Generator
 *
 * Migration adapter.
 *
 * Exposes the existing Scratch IR-to-WASM generator through the new
 * JS2WASM architecture. This preserves current functionality while
 * the JavaScript AST-to-WASM compiler is being implemented.
 *
 * IMPORTANT:
 * This is not yet a general JavaScript-to-WASM code generator.
 */

const legacyGenerator = require('../wasm/wasmgen');

module.exports = legacyGenerator;
