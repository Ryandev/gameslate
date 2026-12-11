/* The generic sources layer: ELF/PE parsing, /proc memory reads, the consoles read inside
 * emulators (platforms/), PNG encoding, and the GamePlugin contract.
 * Game-specific sources live in the plugin repos, each listed in its plugin's live.ts. */
export * from './elf.js';
export * from './pe.js';
export * from './memory.js';
export * from './png.js';
/* the plugin contract lives in the sdk (what plugins build against); re-exported for the core */
export * from '@gameslate/sdk/plugin';
export * from './platforms/platform.js';
export * from './platforms/common/code-search.js';
export * from './platforms/common/console-memory.js';
export * from './platforms/common/crc32.js';
export * from './platforms/common/live-copy.js';
export * from './platforms/common/ram-locator.js';
export * from './platforms/common/ram-search.js';
/* each console's own modules, for drive's emulator tooling and the core's tests */
export * from './platforms/n64/n64.js';
export * from './platforms/n64/n64-platform.js';
export * from './platforms/n64/n64-process.js';
export * from './platforms/n64/n64-video.js';
export * from './platforms/psx/psx-disc.js';
export * from './platforms/psx/psx.js';
export * from './platforms/psx/psx-platform.js';
export * from './platforms/psx/psx-process.js';
