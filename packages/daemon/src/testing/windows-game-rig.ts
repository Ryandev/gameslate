import type { ProcessEntry, programOpener } from '@mabelguide/sources';
import { fakePe, fakePeImage } from '../../../sources/src/testing/fake-pe.js';

type Kernel32 = Parameters<typeof programOpener>[0];
type RegionInfo = NonNullable<ReturnType<Kernel32['queryRegion']>>;
/* the rights a read open asks for: PROCESS_VM_READ and PROCESS_QUERY_INFORMATION */
const READ_ACCESS = 0x0410;

/* A made-up Windows with one PC game running, for tests of the reader that identifies it, is
 * asked about it, and reads it: a kernel32 that logs every open, read and close (a read of a
 * running program's memory is the thing these tests watch for). */

export const GAME_BUILD = '8a9aa6d976cb69489e87c4330cf86369';
export const GAME_PID = 700;
export const GAME_FILE = fakePe(GAME_BUILD);
export const GAME_PATH = 'C:\\Users\\Bob\\Games\\SoH\\soh.exe';
export const HEAP = 0x1000_0000n;
const LOAD = 0x140000000n;
const IMAGE = 0x1000000;
const PRIVATE = 0x20000;
const COMMIT = 0x1000;
const RO = 0x02;
const RW = 0x04;
export const START = 133_000_000_000_000_000n;

export interface GameRig {
    k32: Kernel32;
    log: {
        /** every OpenProcess: its rights and the process id, in order */
        opened: Array<{ access: number; pid: number }>;
        reads: number;
        closed: bigint[];
    };
    /** the process table: a test changes it */
    processes: ProcessEntry[];
    /** what a test changes about the game */
    game: {
        exited: boolean;
        startTime: bigint;
        administrator: boolean;
        pids: Set<number>;
        /** process ids whose open for reading Windows refuses, with the error code it gives */
        readFails: Map<number, number>;
    };
    /** handles that opened for reading */
    readHandles: Set<bigint>;
}

const region = (r: Partial<RegionInfo> & { base: bigint; size: bigint }): RegionInfo => ({
    state: COMMIT,
    protect: RO,
    type: PRIVATE,
    allocationBase: r.base,
    ...r,
});

/* the game's image (headers, then data) and a heap */
const REGIONS = [
    region({ base: LOAD, size: 0x2000n, type: IMAGE, allocationBase: LOAD }),
    region({ base: HEAP, size: 0x1000n, protect: RW }),
];

export function gameRig(): GameRig {
    const state: Omit<GameRig, 'k32'> = {
        log: { opened: [], reads: 0, closed: [] },
        processes: [
            { pid: 4, parentPid: 0, exeName: 'System' },
            { pid: GAME_PID, parentPid: 1, exeName: 'soh.exe' },
        ],
        game: {
            exited: false,
            startTime: START,
            administrator: false,
            pids: new Set([GAME_PID]),
            readFails: new Map(),
        },
        readHandles: new Set(),
    };
    let next = 0x100n;
    let lastCode = 87;
    const owners = new Map<bigint, number>();
    const rig = state;
    const k32: Kernel32 = {
        listProcesses: () => rig.processes,
        openProcess: (access, pid) => {
            rig.log.opened.push({ access, pid });
            const failing = access === READ_ACCESS ? rig.game.readFails.get(pid) : undefined;
            lastCode = failing ?? (rig.game.administrator ? 5 : 87);
            if (
                !rig.game.pids.has(pid) ||
                failing !== undefined ||
                (access === READ_ACCESS && rig.game.administrator)
            )
                return 0n;
            const handle = next++;
            owners.set(handle, pid);
            if (access === READ_ACCESS) rig.readHandles.add(handle);
            return handle;
        },
        queryRegion: (_h, at) => {
            const found = REGIONS.find(r => at >= r.base && at < r.base + r.size);
            if (found) return found;
            const after = REGIONS.filter(r => r.base > at).sort((a, b) => Number(a.base - b.base));
            const [first] = after;
            return first
                ? {
                      base: at,
                      size: first.base - at,
                      state: 0x10000,
                      protect: 1,
                      type: 0,
                      allocationBase: 0n,
                  }
                : null;
        },
        readMemory: (_h, at, target) => {
            rig.log.reads++;
            target.fill(0);
            if (at >= LOAD && at < LOAD + 0x2000n) {
                const image = fakePeImage(GAME_BUILD);
                const offset = Number(at - LOAD);
                target.set(image.subarray(offset, offset + target.length));
            }
            return target.length;
        },
        exitCode: () => (rig.game.exited ? 0 : 259),
        imagePath: () => GAME_PATH,
        startTime: h => rig.game.startTime + BigInt((owners.get(h) ?? GAME_PID) - GAME_PID),
        closeHandle: h => {
            rig.log.closed.push(h);
        },
        lastError: () => lastCode,
    };
    return { ...state, k32 };
}
