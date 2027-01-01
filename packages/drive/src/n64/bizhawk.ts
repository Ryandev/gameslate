import { accessSizeOf } from '../common/access-size.js';
import { type Resume, type Watch, bizhawkSnapshotLua } from '../common/bizhawk.js';
import { N64_LUA_RAM } from './n64-lua-ram.js';
import { type Poke, pokeLua } from './poke.js';
import { guard } from '@mabelguide/sdk';

/*
 * The N64's side of a BizHawk replay (common/bizhawk.ts has the rest): its RDRAM as the script
 * reads it, and the watches it takes. Its core (Mupen64Plus, or Ares64) exists only in the
 * Windows builds.
 */

/* the shared plumbing, under the names the N64's modules and tests use */
export {
    type MovieOrigin,
    type Resume,
    type Watch,
    HEARTBEAT_FRAMES,
    HEARTBEAT_PREFIX,
    bizhawkVersionFlag,
    bizhawkVersionFor,
    compareVersions,
    movieOrigin,
    snapshotName,
    windowsAsset,
    windowsPath,
} from '../common/bizhawk.js';

/** `0x8016e0a4:4` */
export function parseWatch(spec: string): Watch {
    const m = /^0x(80[0-7][0-9a-f]{5}):([124])$/i.exec(spec);
    guard(m?.[1] && m[2], `"${spec}" isn't 0x80xxxxxx:<1|2|4> in RDRAM`);
    return { address: Number.parseInt(m[1], 16), size: accessSizeOf(m[2]) };
}

/**
 * The Lua script BizHawk runs: wait for the movie, then at each frame in `frames` (movie frame
 * numbers: the game after that many frames) write `<dir>\<frame>.rdram` (big-endian, read a
 * word at a time, which every 2.x API has), `.state` and `.png`; then `done.txt`, and exit.
 */
export function snapshotLua(
    outDir: string,
    frames: readonly number[],
    watches: readonly Watch[] = [],
    run: { resume?: Resume; pokes?: readonly Poke[] } = {},
): string {
    return bizhawkSnapshotLua(outDir, frames, watches, {
        ram: N64_LUA_RAM,
        pokeLua: pokeLua(run.pokes ?? []),
        resume: run.resume,
    });
}
