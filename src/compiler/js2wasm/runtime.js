// @ts-check

/**
 * JS2WASM Runtime compatibility bridge.
 *
 * Temporary migration layer. Keeps the existing WASM runtime API
 * while the JS2WASM backend is being implemented.
 */

const LegacyWASMRuntime = require('../wasm/wasmruntime');

class JS2WASMRuntime extends LegacyWASMRuntime {}

JS2WASMRuntime.HOST_FUNCTIONS = LegacyWASMRuntime.HOST_FUNCTIONS;

module.exports = JS2WASMRuntime;
