/* The Node entry for the guest: the node-free core (quickjs-guest-core.ts), the engine loader that
 * reads its wasm from disk, and Node's watchdog for plugin WebAssembly (wasm-host.ts). */
export * from './quickjs-guest-core.js';
export { engineHung, engineStopped } from './load-watch.js';
export { workedMs } from './wasm-core.js';
export { loadQuickJs, LIVE_ENGINE_MAX_BYTES } from './quickjs-node.js';
import './wasm-host.js';
