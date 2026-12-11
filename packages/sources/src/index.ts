/* The generic sources layer: ELF/PE parsing, /proc memory reads, the N64 screen read and its PNG
 * encoding, and the GamePlugin contract.
 * Game-specific sources live in the plugin repos, each listed in its plugin's live.ts. */
export * from './elf.js';
export * from './pe.js';
export * from './memory.js';
export * from './n64.js';
export * from './n64-process.js';
export * from './n64-video.js';
export * from './png.js';
/* the plugin contract lives in the sdk (what plugins build against); re-exported for the core */
export * from '@gameslate/sdk/plugin';
export * from './platforms/common/code-search.js';
export * from './platforms/common/console-memory.js';
export * from './platforms/common/crc32.js';
export * from './platforms/common/live-copy.js';
export * from './platforms/common/ram-locator.js';
export * from './platforms/common/ram-search.js';
export * from './psx-disc.js';
export * from './psx.js';
export * from './psx-process.js';
