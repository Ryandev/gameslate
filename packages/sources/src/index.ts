/* The generic sources layer: ELF/PE parsing, /proc memory reads and the GamePlugin contract.
 * Game-specific plugins live in their pack (games/<id>/source.ts, grouped by games/plugins/<id>/plugin.ts). */
export * from './elf.js';
export * from './pe.js';
export * from './memory.js';
export * from './n64.js';
export * from './n64-process.js';
export * from './n64-search.js';
export * from './n64-video.js';
/* the plugin contract lives in the sdk (what plugins build against); re-exported for the core */
export * from '@gameslate/sdk/plugin';
export * from './n64-live-copy.js';
