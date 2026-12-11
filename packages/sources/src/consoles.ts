/* Each console's own modules, for drive's emulator tooling and the tests. The daemon reaches a
 * console only through the Platform interface and PLATFORMS (`@gameslate/sources`); ESLint
 * refuses this entry point there (docs/platforms.md). */
export * from './platforms/n64/n64.js';
export * from './platforms/n64/n64-platform.js';
export * from './platforms/n64/n64-process.js';
export * from './platforms/n64/n64-video.js';
export * from './platforms/psx/psx-disc.js';
export * from './platforms/psx/psx.js';
export * from './platforms/psx/psx-platform.js';
export * from './platforms/psx/psx-process.js';
