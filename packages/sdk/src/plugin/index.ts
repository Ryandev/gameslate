/*
 * `@mabelguide/sdk/plugin`: what a plugin's code builds against. The contract (GamePlugin,
 * GameMemory, AssetExtractor, PluginModule), pure helpers, and the sandbox's guest side
 * (`exposeToHost`, `exposeAssetsToHost`, `wasmModule`). No Node APIs: plugin bundles run in the
 * core's QuickJS sandbox.
 */
export * from './contract.js';
export * from './seqlock.js';
export * from './sandbox-guest.js';
export * from './wasm.js';
