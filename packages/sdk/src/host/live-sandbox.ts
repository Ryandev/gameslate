/*
 * The live-code sandbox. Its code is live-sandbox-core.ts, which reaches no Node module (a page
 * imports it: docs/specs/demo-page.md, DEMO-23); this file keeps the Node entry's name and adds
 * the Node half: QuickJS loaded from disk and the watchdog for plugin WebAssembly.
 */
export * from './live-sandbox-core.js';
export { PluginLimits } from './plugin-limits.js';
export * from './sandbox-limits.js';
export { loadQuickJs, LIVE_ENGINE_MAX_BYTES } from './quickjs-guest.js';
