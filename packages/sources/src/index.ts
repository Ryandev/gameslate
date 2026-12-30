/* The generic sources layer: ELF/PE parsing, the OS layer (os/: /proc memory reads on Linux, Windows' through koffi), the consoles read inside
 * emulators (only through the Platform interface and PLATFORMS; each console's own modules are
 * `@mabelguide/sources/consoles/<id>`, for drive and tests), PNG encoding, and the GamePlugin contract.
 * Game-specific sources live in the plugin repos, each listed in its plugin's live.ts. */
export * from './clock.js';
export * from './elf.js';
export * from './pe.js';
export * from './memory.js';
export * from './os/current.js';
export * from './os/os.js';
export * from './os/windows/windows-kernel32.js';
/* only what the daemon may hold: the emulator names, and the narrow way to identify a program (the
 * rest of kernel32, and every access right, stay in the OS layer: OSPROC-06) */
export { isEmulatorExecutable } from './os/windows/windows-memory.js';
export {
    gameOpener,
    type GameOpener,
    type GameRefused,
    type GameRun,
} from './os/windows/windows-game.js';
export {
    checkProgramFile,
    programOpener,
    type ListedProgram,
    type OpenedProgram,
    type ProgramFileVerdict,
    type ProgramOpener,
    type ReadProgram,
} from './os/windows/windows-program.js';
export * from './png.js';
/* the plugin contract lives in the sdk (what plugins build against); re-exported for the core */
export * from '@mabelguide/sdk/plugin';
export * from './platforms/platform.js';
export * from './platforms/common/code-search.js';
export * from './platforms/common/console-memory.js';
export * from './platforms/common/crc32.js';
export * from './platforms/common/file-sha1.js';
export * from './platforms/common/live-copy.js';
export * from './platforms/common/netcmd-link.js';
export * from './platforms/common/netcmd-memory.js';
export * from './platforms/common/netcmd-snapshot.js';
export * from './platforms/common/ram-locator.js';
export * from './platforms/common/ram-search.js';
