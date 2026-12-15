# Aftercode JS2WASM

JavaScript to WebAssembly compiler for Aftercode Scratch VM.

## Goals

- Compile supported JavaScript source code into WebAssembly.
- Use a JavaScript AST parser.
- Preserve JavaScript execution as a compatibility fallback.
- Integrate with the existing Aftercode compiler.
- Keep Scratch runtime APIs and side effects in the JavaScript host.

## Architecture

1. Parse JavaScript into an AST.
2. Analyze supported syntax and semantics.
3. Transform supported operations into a WebAssembly-compatible representation.
4. Generate WebAssembly modules.
5. Execute compiled modules through the Aftercode WASM runtime.
6. Fall back to JavaScript for unsupported features.

## Reference

https://github.com/drogus/jawsm

## Status

Early development. This project does not yet provide complete JavaScript compatibility.
