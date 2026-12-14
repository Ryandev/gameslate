import type { MemoryRegion, ProcessMemory } from '../../common/console-memory.js';
import { GAMECUBE_MEM1_BYTES } from '../gamecube-memory.js';

/* A hand-made Dolphin process and GameCube disc for tests: no game data. */

/** The first bytes of a GameCube disc image: its game id, disc number, revision and the
 * GameCube magic word at 0x1c, then zeros. */
export function fakeGameCubeDisc(
    gameId = 'TEST01',
    revision = 2,
    discNumber = 0,
    { magic = 0xc2339f3d, wiiMagic = 0, bytes = 0x440 } = {},
): Uint8Array {
    const disc = new Uint8Array(bytes);
    disc.set([...gameId].map(c => c.charCodeAt(0)));
    disc[6] = discNumber;
    disc[7] = revision;
    if (bytes >= 0x20) {
        new DataView(disc.buffer).setUint32(0x18, wiiMagic, false);
        new DataView(disc.buffer).setUint32(0x1c, magic, false);
    }
    return disc;
}

/** A shm mapping as /proc/<pid>/maps shows Dolphin's, unlinked once mapped. */
export const dolphinShmPath = (pid: number) => `/dev/shm/dolphin-emu.${pid} (deleted)`;

interface FakeView extends MemoryRegion {
    bytes: Uint8Array;
}

export interface FakeDolphinOptions {
    /** what MEM1 starts with: the disc's first bytes once booted, zeros before */
    mem1Head?: Uint8Array;
    /** one Dolphin memory object per entry, each mapped at that host address and once more */
    bases?: readonly bigint[];
    /** how long each view of MEM1 is (Dolphin maps 24 MiB, 32 MiB and 64.25 MiB views) */
    viewBytes?: number;
    /** the object's name in maps */
    path?: string;
    /** whether the object is seen before refreshMappings (Dolphin makes it when it loads a game) */
    mappedAtStart?: boolean;
}

/**
 * A RetroArch process running the Dolphin core: each memory object mapped twice from file offset
 * 0 (two views of one MEM1), mappings of the same object at other offsets (Dolphin's other
 * memory), and a copy of the disc header in a private heap mapping, as RetroArch has.
 */
export class FakeDolphin implements ProcessMemory {
    readonly mem1: Uint8Array;
    private mapped: boolean;
    refreshes = 0;

    constructor(private readonly options: FakeDolphinOptions = {}) {
        /* one buffer behind every object: the views share it, as a shm object's views do */
        this.mem1 = new Uint8Array(GAMECUBE_MEM1_BYTES);
        if (options.mem1Head) this.mem1.set(options.mem1Head);
        this.mapped = options.mappedAtStart ?? true;
    }

    refreshMappings(): void {
        this.refreshes++;
        this.mapped = true;
    }

    private views(): FakeView[] {
        const heap: FakeView = {
            start: 0x5000_0000n,
            end: 0x5000_1000n,
            bytes: new Uint8Array(0x1000),
        };
        if (this.options.mem1Head) heap.bytes.set(this.options.mem1Head, 0x100);
        if (!this.mapped) return [heap];
        const viewBytes = this.options.viewBytes ?? GAMECUBE_MEM1_BYTES;
        const path = this.options.path ?? dolphinShmPath(4242);
        const bases = this.options.bases ?? [0x7f00_0000_0000n];
        return [
            heap,
            ...bases.flatMap((base, i) => {
                const view = (start: bigint, fileOffset: bigint, length: number): FakeView => ({
                    start,
                    end: start + BigInt(length),
                    shared: { id: `00:1a:${100 + i}`, fileOffset, path },
                    bytes: fileOffset === 0n ? this.mem1 : new Uint8Array(length),
                });
                return [
                    /* Dolphin's other memory, after MEM1's slot: its L1 cache and a 32 MiB region */
                    view(base, 0x2000000n, 0x40000),
                    view(base + 0x0800_0000n, 0x2040000n, 32 * 1024 * 1024),
                    view(base + 0x1000_0000n, 0n, viewBytes),
                    view(base + 0x2000_0000n, 0n, viewBytes),
                ];
            }),
        ];
    }

    regions(): MemoryRegion[] {
        return this.views().map(({ start, end, shared }) => ({
            start,
            end,
            ...(shared ? { shared } : {}),
        }));
    }

    read(address: bigint, byteLength: number): Uint8Array | null {
        const end = address + BigInt(byteLength);
        const view = this.views().find(v => address >= v.start && end <= v.end);
        if (!view) return null;
        const at = Number(address - view.start);
        /* a view longer than MEM1 reads zeros past it */
        const out = new Uint8Array(byteLength);
        out.set(view.bytes.subarray(at, at + byteLength));
        return out;
    }
}
