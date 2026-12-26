import { describe, expect, it } from 'vitest';
import { fakePeImage } from '../../testing/fake-pe.js';
import { OsUnsupportedError } from '../os.js';
import { openGame, type GameRun } from './windows-game.js';
import { READ_ACCESS, type Kernel32, type RegionInfo } from './windows-memory.js';

const BUILD = '8a9aa6d976cb69489e87c4330cf86369';
const IMAGE = 0x1000000;
const PRIVATE = 0x20000;
const MAPPED = 0x40000;
const RO = 0x02;
const RW = 0x04;
const GUARD = 0x104;
const COMMIT = 0x1000;
const START = 133_000_000_000_000_000n;
const run: GameRun = { pid: 700, startTime: START, buildId: BUILD, path: 'C:\\Games\\soh.exe' };
const LOAD = 0x140000000n;
const OTHER = 0x7ff800000000n;

interface Spec extends Partial<RegionInfo> {
    base: bigint;
    size: bigint;
    data?: Buffer;
}
const region = (r: Spec): RegionInfo & { data?: Buffer } => ({
    state: COMMIT,
    protect: RO,
    type: PRIVATE,
    allocationBase: r.base,
    ...r,
});

/* the game's image (headers, then a data region with another protection), a heap, and a library */
function layout(changes: ReturnType<typeof region>[] = []) {
    const image = fakePeImage(BUILD);
    return [
        region({ base: LOAD, size: 0x2000n, type: IMAGE, allocationBase: LOAD, data: image }),
        region({
            base: LOAD + 0x2000n,
            size: 0x2000n,
            protect: RW,
            type: IMAGE,
            allocationBase: LOAD,
        }),
        region({ base: 0x1000_0000n, size: 0x10000n, protect: RW }),
        region({
            base: OTHER,
            size: 0x2000n,
            type: IMAGE,
            allocationBase: OTHER,
            data: fakePeImage('00112233445566778899aabbccddeeff'),
        }),
        ...changes,
    ];
}

function k32Of(regions: ReturnType<typeof layout>, opts: { start?: bigint; refuse?: number } = {}) {
    const log = { opened: [] as number[], reads: [] as bigint[], closed: [] as bigint[] };
    const hooks = { afterRead: () => {} };
    const k32: Kernel32 = {
        listProcesses: () => [],
        openProcess: access => {
            log.opened.push(access);
            return opts.refuse === undefined ? 0x42n : 0n;
        },
        queryRegion: (_h, at) => {
            const found = regions.find(r => at >= r.base && at < r.base + r.size);
            if (found) return found;
            /* a gap is free memory, as VirtualQueryEx says, up to the next region */
            const next = regions
                .filter(r => r.base > at)
                .sort((x, y) => Number(x.base - y.base))[0];
            return next
                ? {
                      base: at,
                      size: next.base - at,
                      state: 0x10000,
                      protect: 1,
                      type: 0,
                      allocationBase: 0n,
                  }
                : null;
        },
        readMemory: (_h, at, target) => {
            log.reads.push(at);
            const r = regions.find(x => at >= x.base && at < x.base + x.size);
            const offset = r ? Number(at - r.base) : 0;
            target.set(
                r?.data?.subarray(offset, offset + target.length) ?? new Uint8Array(target.length),
            );
            hooks.afterRead();
            return target.length;
        },
        exitCode: () => 259,
        imagePath: () => null,
        startTime: () => opts.start ?? START,
        closeHandle: h => void log.closed.push(h),
        lastError: () => opts.refuse ?? 87,
    };
    return { k32, log, hooks, regions };
}
const open = (rig: ReturnType<typeof k32Of>) => {
    const r = openGame(rig.k32, run);
    if ('refused' in r) throw new Error(`refused ${r.refused}`);
    return r;
};

describe('WINGAME-07: the game is opened for reading only as the run that was allowed', () => {
    it('WINGAME-07: it asks for read and query rights, finds the load address, and says where the build is', () => {
        const rig = k32Of(layout());
        const reader = open(rig);
        expect(rig.log.opened).toEqual([READ_ACCESS]);
        expect(reader.moduleBase).toBe(LOAD);
        expect(reader.buildId).toBe(BUILD);
        expect(reader.pid).toBe(700);
    });

    it('WINGAME-07: a process running with more rights than GameSlate is said as access denied', () => {
        const r = openGame(k32Of(layout(), { refuse: 5 }).k32, run);
        expect(r).toEqual({ refused: 'access-denied', code: 5 });
    });

    it('WINGAME-07: another start time (the id used again) is refused, closed, and nothing is read', () => {
        const rig = k32Of(layout(), { start: START + 1n });
        expect(openGame(rig.k32, run)).toEqual({ refused: 'changed' });
        expect(rig.log.closed).toEqual([0x42n]);
        expect(rig.log.reads).toEqual([]);
    });

    it('WINGAME-07: no image with the listed build id is refused', () => {
        const rig = k32Of(layout().slice(2));
        expect(openGame(rig.k32, run)).toEqual({ refused: 'no-image' });
        expect(rig.log.closed).toEqual([0x42n]);
    });

    it('WINGAME-07: two images with the listed build id are refused, and said', () => {
        const rig = k32Of(
            layout([
                region({
                    base: 0x2_0000_0000n,
                    size: 0x2000n,
                    type: IMAGE,
                    allocationBase: 0x2_0000_0000n,
                    data: fakePeImage(BUILD),
                }),
            ]),
        );
        expect(openGame(rig.k32, run)).toEqual({ refused: 'two-images' });
        expect(rig.log.closed).toEqual([0x42n]);
    });
});

describe('WINGAME-15, WINGAME-16: what a plugin can read', () => {
    const bytes = (n: number) => n;
    it('WINGAME-15: the game’s own image and private memory are read', () => {
        const reader = open(k32Of(layout()));
        expect(reader.read(LOAD, bytes(16))).not.toBeNull();
        expect(reader.read(0x1000_0000n, bytes(64))).not.toBeNull();
        expect(reader.isValidRange(0x1000_0000n, 64)).toBe(true);
    });

    it('WINGAME-16: a range over two permitted regions with different protections is valid', () => {
        const reader = open(k32Of(layout()));
        expect(reader.read(LOAD + 0x1ff0n, 0x20)).not.toBeNull();
        expect(reader.isValidRange(LOAD + 0x1ff0n, 0x20)).toBe(true);
    });

    it.each([
        ['another library’s image', OTHER, 16],
        ['a mapped file', 0x3000_0000n, 16],
        ['a guard page', 0x4000_0000n, 16],
        ['an uncommitted page', 0x5000_0000n, 16],
        ['past the end of the image into nothing', LOAD + 0x3ff0n, 0x20],
        ['nothing at all', 0n, 16],
        ['a zero length', LOAD, 0],
        ['a negative address', -1n, 16],
    ])('WINGAME-15: %s is refused and ReadProcessMemory is never called', (_name, at, length) => {
        const rig = k32Of(
            layout([
                region({ base: 0x3000_0000n, size: 0x1000n, type: MAPPED, protect: RW }),
                region({ base: 0x4000_0000n, size: 0x1000n, protect: GUARD }),
                region({ base: 0x5000_0000n, size: 0x1000n, state: 0x2000 }),
            ]),
        );
        const reader = open(rig);
        const before = rig.log.reads.length;
        expect(reader.read(at, length)).toBeNull();
        expect(reader.isValidRange(at, length)).toBe(false);
        expect(rig.log.reads.length).toBe(before);
    });

    it('WINGAME-15: a range that starts in the game and runs into another library is refused', () => {
        const rig = k32Of(
            layout()
                .map(r => (r.base === 0x1000_0000n ? { ...r, size: 0x1000n } : r))
                .concat([
                    region({
                        base: 0x1000_1000n,
                        size: 0x1000n,
                        type: IMAGE,
                        allocationBase: 0x1000_1000n,
                    }),
                ]),
        );
        const reader = open(rig);
        expect(reader.read(0x1000_0ff0n, 0x20)).toBeNull();
    });

    it('WINGAME-15: a region Windows describes as starting after the address asked is refused', () => {
        const rig = k32Of(layout());
        const reader = open(rig);
        rig.k32.queryRegion = () =>
            region({ base: LOAD + 0x10n, size: 0x1000n, type: IMAGE, allocationBase: LOAD });
        expect(reader.read(LOAD, 16)).toBeNull();
    });

    it('WINGAME-15: a region that turns into a library’s image during the read is refused (checked again after)', () => {
        const rig = k32Of(layout());
        const reader = open(rig);
        rig.hooks.afterRead = () => {
            const heap = rig.regions.find(r => r.base === 0x1000_0000n);
            if (heap) Object.assign(heap, { type: IMAGE, allocationBase: OTHER });
        };
        expect(reader.read(0x1000_0000n, 16)).toBeNull();
    });
});

describe('WINGAME-17: what the reader gives and what it refuses', () => {
    it('WINGAME-17: moduleBase is the load address, no symbols (the pack pins distances from the load address), and no scan or Mono', () => {
        const reader = open(k32Of(layout()));
        expect(reader.resolveSymbol('anything')).toBeNull();
        expect(reader.symbols.size).toBe(0);
        for (const ask of [
            () => reader.imageRegions(),
            () => reader.findModule('x.dll'),
            () => reader.readableRegions(),
            () => reader.sharedReadableRegions(),
        ])
            expect(ask).toThrow(OsUnsupportedError);
    });

    it('WINGAME-07: a closed reader reads nothing: no handle, no ReadProcessMemory', () => {
        const rig = k32Of(layout());
        const reader = open(rig);
        const before = rig.log.reads.length;
        reader.close();
        reader.close();
        expect(rig.log.closed).toEqual([0x42n]);
        expect(() => reader.read(LOAD, 16)).toThrow(/closed/);
        expect(() => reader.running()).toThrow(/closed/);
        expect(rig.log.reads.length).toBe(before);
    });

    it('WINGAME-07: it says whether the game still runs', () => {
        expect(open(k32Of(layout())).running()).toBe(true);
    });
});

describe('review of #726: a failed read, a bad open, a region that does not move on', () => {
    it('WINGAME-15: a read Windows cut short or failed gives the plugin nothing, never zeros', () => {
        const rig = k32Of(layout());
        const reader = open(rig);
        rig.k32.readMemory = (_h, _a, target) => target.length - 1;
        expect(reader.read(0x1000_0000n, 16)).toBeNull();
        rig.k32.readMemory = () => 0;
        expect(reader.read(0x1000_0000n, 16)).toBeNull();
    });

    it('WINGAME-07: a header read that fails at open finds no image', () => {
        const rig = k32Of(layout());
        rig.k32.readMemory = () => 0;
        expect(openGame(rig.k32, run)).toEqual({ refused: 'no-image' });
        expect(rig.log.closed).toEqual([0x42n]);
    });

    it('WINGAME-07: headers in memory that is not an image (a private region) are not the game', () => {
        const rig = k32Of([
            region({ base: LOAD, size: 0x2000n, type: PRIVATE, data: fakePeImage(BUILD) }),
        ]);
        expect(openGame(rig.k32, run)).toEqual({ refused: 'no-image' });
    });

    it('WINGAME-07: a start time Windows can’t give is a failed open, not a changed run', () => {
        const rig = k32Of(layout());
        rig.k32.startTime = () => null;
        expect(openGame(rig.k32, run)).toEqual({ refused: 'failed' });
        expect(rig.log.closed).toEqual([0x42n]);
    });

    it('WINGAME-07: the handle is closed when something throws while opening', () => {
        const rig = k32Of(layout());
        rig.k32.readMemory = () => {
            throw new Error('koffi failed');
        };
        expect(() => openGame(rig.k32, run)).toThrow(/koffi failed/);
        expect(rig.log.closed).toEqual([0x42n]);
    });

    it('WINGAME-16: a region that doesn’t move the walk on makes the range invalid, never a loop', () => {
        const rig = k32Of(layout());
        const reader = open(rig);
        const asked = rig.k32.queryRegion.bind(rig.k32);
        const STUCK = 0x6000_0000n;
        rig.k32.queryRegion = (h, at) =>
            at === STUCK ? region({ base: at, size: 0n, protect: RW }) : asked(h, at);
        expect(reader.isValidRange(STUCK, 16)).toBe(false);
        expect(reader.read(STUCK, 16)).toBeNull();
    });
});
