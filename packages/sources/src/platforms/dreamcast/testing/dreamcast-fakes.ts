import type { MemoryRegion, ProcessMemory } from '../../common/console-memory.js';
import { IP_BIN_META_BYTES, RAW_SECTOR_BYTES } from '../dreamcast-disc.js';
import { DREAMCAST_RAM_BYTES } from '../dreamcast-memory.js';

/* A hand-made Flycast process and Dreamcast disc for tests: no game data. */

const pad = (s: string, n: number) => s.padEnd(n, ' ').slice(0, n);

export interface FakeIpBinOptions {
    product?: string;
    version?: string;
    /** "GD-ROM1/1" */
    device?: string;
    hardware?: string;
}

/** IP.BIN's metadata: hardware and maker ids, device info, areas, product, version, date, boot
 * file, maker and title, as SEGA's layout has them. */
export function fakeIpBin({
    product = 'T-00001',
    version = 'V1.002',
    device = '0000 GD-ROM1/1',
    hardware = 'SEGA SEGAKATANA',
}: FakeIpBinOptions = {}): Uint8Array {
    const meta = [
        pad(hardware, 16),
        pad('SEGA ENTERPRISES', 16),
        pad(device, 16),
        pad('JUE', 8),
        pad('0', 8),
        pad(product, 10),
        pad(version, 6),
        pad('20261214', 16),
        pad('1ST_READ.BIN', 16),
        pad('TEST MAKER', 16),
        pad('TEST GAME', 128),
    ].join('');
    return Uint8Array.from(meta, c => c.charCodeAt(0)).subarray(0, IP_BIN_META_BYTES);
}

/** A data track's first raw (Mode 1) sector holding `ipBin`, and a second sector of zeros. */
export function fakeRawTrack(ipBin = fakeIpBin(), { mode = 1, sync = true } = {}): Uint8Array {
    const track = new Uint8Array(RAW_SECTOR_BYTES * 2);
    if (sync) track.set([0x00, ...Array<number>(10).fill(0xff), 0x00]);
    track[15] = mode;
    track.set(ipBin, mode === 2 ? 24 : 16);
    return track;
}

/** A `.gdi` naming a low-density data track, an audio track and the high-density data track(s). */
export function fakeGdi(highDensity: readonly string[] = ['track03.bin'], sectorBytes = 2352) {
    const lines = [
        '1 0 4 2352 track01.bin 0',
        '2 600 0 2352 track02.raw 0',
        ...highDensity.map((file, i) => {
            const name = file.includes(' ') ? `"${file}"` : file;
            return `${3 + i} ${45000 + i * 100000} ${i === 0 || i === highDensity.length - 1 ? 4 : 0} ${sectorBytes} ${name} 0`;
        }),
    ];
    return new TextEncoder().encode(`${lines.length}\n${lines.join('\n')}\n`);
}

/** A shm mapping as /proc/<pid>/maps shows Flycast's, unlinked once mapped. */
export const FLYCAST_SHM_PATH = '/dev/shm/dcnzorz_mem (deleted)';

interface FakeView extends MemoryRegion {
    bytes: Uint8Array;
}

export interface FakeFlycastOptions {
    /** IP.BIN in RAM at 0x8C008000 once booted; zeros before */
    ipBin?: Uint8Array;
    /** one Flycast memory object per entry, each mapped at that host address and once more */
    bases?: readonly bigint[];
    /** how long each view of RAM is */
    viewBytes?: number;
    /** the object's name in maps */
    path?: string;
    /** whether the object is seen before refreshMappings (Flycast makes it when it loads a game) */
    mappedAtStart?: boolean;
}

/**
 * A RetroArch process running the Flycast core: each memory object mapped twice from file offset
 * 0 (two mirrors of one RAM), VRAM and sound RAM from the same object at their offsets, and a
 * copy of IP.BIN in a private heap mapping, as RetroArch has.
 */
export class FakeFlycast implements ProcessMemory {
    readonly ram: Uint8Array;
    private mapped: boolean;
    refreshes = 0;

    constructor(private readonly options: FakeFlycastOptions = {}) {
        this.ram = new Uint8Array(DREAMCAST_RAM_BYTES);
        if (options.ipBin) this.ram.set(options.ipBin, 0x8000);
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
        if (this.options.ipBin) heap.bytes.set(this.options.ipBin, 0x100);
        if (!this.mapped) return [heap];
        const viewBytes = this.options.viewBytes ?? DREAMCAST_RAM_BYTES;
        const path = this.options.path ?? FLYCAST_SHM_PATH;
        const bases = this.options.bases ?? [0x7f00_0000_0000n];
        return [
            heap,
            ...bases.flatMap((base, i) => {
                const view = (start: bigint, fileOffset: bigint, length: number): FakeView => ({
                    start,
                    end: start + BigInt(length),
                    shared: { id: `00:1b:${200 + i}`, fileOffset, path },
                    bytes: fileOffset === 0n ? this.ram : new Uint8Array(length),
                });
                return [
                    /* VRAM and sound RAM, after RAM in the object */
                    view(base + 0x0500_0000n, 0x1000000n, 8 * 1024 * 1024),
                    view(base + 0x0080_0000n, 0x1800000n, 2 * 1024 * 1024),
                    view(base + 0x0c00_0000n, 0n, viewBytes),
                    view(base + 0x0d00_0000n, 0n, viewBytes),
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
        const out = new Uint8Array(byteLength);
        out.set(view.bytes.subarray(at, at + byteLength));
        return out;
    }
}
