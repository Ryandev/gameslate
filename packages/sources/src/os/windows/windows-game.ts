import type { MemoryReader } from '../../memory.js';
import { OsUnsupportedError, type OpenRefused } from '../os.js';
import { guard } from '@gameslate/sdk';
import { buildIdInMemory } from './windows-pe-memory.js';
import {
    allRegions,
    isReadable,
    READ_ACCESS,
    type Kernel32,
    type RegionInfo,
} from './windows-memory.js';

/*
 * A PC game's memory on Windows, read only after the player's yes (WINGAME-07, 15, 16, 17,
 * docs/specs/windows-games.md): the process is opened for reading, and before a plugin is given
 * anything it is checked to be the run that was agreed to. Every read lies in the game's own image
 * or in private memory, checked against the regions Windows gives for the range before the read
 * and again after it; never on the plugin's say-so. No call here writes.
 */

const MEM_IMAGE = 0x1000000;
const MEM_PRIVATE = 0x20000;
const MEM_COMMIT = 0x1000;
const STILL_ACTIVE = 259;

/** Who the player allowed: one run of a program that was identified. */
export interface GameRun {
    pid: number;
    /** the process's start, as the identification gave it */
    startTime: bigint;
    /** the build id the program's file carried, which its image in memory must carry too */
    buildId: string;
    /** the file's checked path, kept for the reader's `exePath` */
    path: string;
}

/** Why a game was not opened for reading. `access-denied` is the process running with more rights
 * than GameSlate (as administrator, WINMEM-07). */
export type GameRefused =
    OpenRefused | { refused: 'changed' } | { refused: 'no-image' } | { refused: 'two-images' };

/** Opens `run` for reading, or says why not. */
export type GameOpener = (run: GameRun) => MemoryReader | GameRefused;

export const gameOpener =
    (k32: Kernel32): GameOpener =>
    run =>
        openGame(k32, run);

/** A region the plugin may read: committed and readable, in the game's own image (an image
 * region of this allocation) or private memory (heaps, stacks) (WINGAME-15). */
function permitted(region: RegionInfo, load: bigint): boolean {
    if (region.state !== MEM_COMMIT || !isReadable(region)) return false;
    return (
        region.type === MEM_PRIVATE || (region.type === MEM_IMAGE && region.allocationBase === load)
    );
}

/* whether unbroken permitted regions cover the range, though their protections differ (WINGAME-16) */
function covered(
    k32: Kernel32,
    process: { handle: bigint; load: bigint },
    at: bigint,
    length: number,
): boolean {
    if (length <= 0 || at < 0n) return false;
    const end = at + BigInt(length);
    for (let next = at; next < end;) {
        const region = k32.queryRegion(process.handle, next);
        if (!region || region.base > next || !permitted(region, process.load)) return false;
        const regionEnd = region.base + region.size;
        if (regionEnd <= next) return false;
        next = regionEnd;
    }
    return true;
}

/* the one image whose headers carry the build id: its allocation base is the load address. This
 * reads only the image's public headers, once at open, to identify the game (WINGAME-07); it is
 * not a way for a plugin to read anywhere. */
function loadAddress(k32: Kernel32, handle: bigint, buildId: string): bigint | GameRefused {
    const bases = new Set(
        allRegions(k32, handle)
            .filter(r => r.state === MEM_COMMIT && r.type === MEM_IMAGE)
            .map(r => r.allocationBase),
    );
    const matches = [...bases].filter(base => {
        const read = (offset: number, length: number) => {
            const target = new Uint8Array(length);
            return k32.readMemory(handle, base + BigInt(offset), target) === length
                ? Buffer.from(target)
                : null;
        };
        return buildIdInMemory(read) === buildId;
    });
    if (matches.length > 1) return { refused: 'two-images' };
    return matches[0] ?? { refused: 'no-image' };
}

const refuse = (operation: string, why: string): never => {
    throw new OsUnsupportedError('windows', operation, why);
};
const OWN_IMAGE_ONLY = 'a PC game is read through its own image and private memory only';

export function openGame(k32: Kernel32, run: GameRun): MemoryReader | GameRefused {
    const handle = k32.openProcess(READ_ACCESS, run.pid);
    if (handle === 0n) {
        const code = k32.lastError();
        return { refused: code === 5 ? 'access-denied' : code === 87 ? 'gone' : 'failed', code };
    }
    try {
        const started = k32.startTime(handle);
        /* a start time Windows can't give is a failed open, not another run: the file isn't
         * hashed again at every look for it */
        if (started === null) return closed(k32, handle, { refused: 'failed' });
        if (started !== run.startTime) return closed(k32, handle, 'changed');
        const load = loadAddress(k32, handle, run.buildId);
        if (typeof load !== 'bigint') return closed(k32, handle, load);
        return readerOf(k32, handle, load, run);
    } catch (e) {
        k32.closeHandle(handle);
        throw e;
    }
}

function closed(k32: Kernel32, handle: bigint, why: GameRefused | 'changed'): GameRefused {
    k32.closeHandle(handle);
    return why === 'changed' ? { refused: 'changed' } : why;
}

function readerOf(k32: Kernel32, handle: bigint, load: bigint, run: GameRun): MemoryReader {
    let open: bigint | null = handle;
    const live = (): bigint => {
        guard(open !== null, `PID ${run.pid}'s handle is closed`);
        return open;
    };
    const valid = (address: bigint, length: number) =>
        covered(k32, { handle: live(), load }, address, length);
    return {
        pid: run.pid,
        exePath: run.path,
        buildId: run.buildId,
        isPie: true,
        moduleBase: load,
        symbols: new Map(),
        /* the regions are asked again at every read: there is nothing for a plugin to refresh */
        refreshMappings: () => {},
        isValidRange: valid,
        /* soh.exe exports no global: the pack pins distances from the load address */
        resolveSymbol: () => null,
        read: (address, byteLength) => {
            if (!valid(address, byteLength)) return null;
            const target = new Uint8Array(byteLength);
            if (k32.readMemory(live(), address, target) !== byteLength) return null;
            /* a region that turned into a library's image between the check and the read */
            return valid(address, byteLength) ? Buffer.from(target) : null;
        },
        imageRegions: () => refuse('imageRegions', OWN_IMAGE_ONLY),
        findModule: () => refuse('findModule', OWN_IMAGE_ONLY),
        readableRegions: () => refuse('readableRegions', OWN_IMAGE_ONLY),
        sharedReadableRegions: () => refuse('sharedReadableRegions', OWN_IMAGE_ONLY),
        running: () => {
            const code = k32.exitCode(live());
            guard(code !== null, () => `GetExitCodeProcess failed (error ${k32.lastError()})`);
            return code === STILL_ACTIVE;
        },
        close: () => {
            if (open === null) return;
            const h = open;
            open = null;
            k32.closeHandle(h);
        },
    };
}
