import { guard } from '@mabelguide/sdk';
import type { MemoryRegion, ProcessMemory } from '../../common/console-memory.js';
import { PS3_ELF_ADDRESS, PS3_ELF_HEADER, PS3_RESERVATION_BYTES } from '../ps3-memory.js';

/* A hand-made RPCS3 process and PS3 game files for tests: no game data. */

/** The first bytes of a PPU executable as RPCS3 loads it at guest 0x10000: the ELF header, then
 * its type (2, executable), machine (0x15, PowerPC 64) and version (1). */
export function fakePs3Elf(): Uint8Array {
    const elf = new Uint8Array(0x1000);
    elf.set(PS3_ELF_HEADER);
    elf.set([0x00, 0x02, 0x00, 0x15, 0x00, 0x00, 0x00, 0x01], 16);
    return elf;
}

const UTF8 = 0x0204;
const INT32 = 0x0404;

/** A PARAM.SFO holding `values`, laid out as the real files are (keys in order, values padded). */
export function fakeParamSfo(values: Readonly<Record<string, string | number>>): Uint8Array {
    const keys = Object.keys(values).sort();
    const encoder = new TextEncoder();
    const keyBytes = keys.map(k => encoder.encode(`${k}\0`));
    const keyTableBytes = Math.ceil(keyBytes.reduce((n, k) => n + k.length, 0) / 4) * 4;
    const data = keys.map(k => {
        const v = values[k];
        if (typeof v === 'number') {
            const b = new Uint8Array(4);
            new DataView(b.buffer).setUint32(0, v, true);
            return { format: INT32, bytes: b, max: 4 };
        }
        const b = encoder.encode(`${v ?? ''}\0`);
        return { format: UTF8, bytes: b, max: Math.ceil(b.length / 4) * 4 };
    });
    const keyTable = 20 + 16 * keys.length;
    const dataTable = keyTable + keyTableBytes;
    const out = new Uint8Array(dataTable + data.reduce((n, d) => n + d.max, 0));
    const view = new DataView(out.buffer);
    out.set([0x00, 0x50, 0x53, 0x46]);
    view.setUint32(4, 0x101, true);
    view.setUint32(8, keyTable, true);
    view.setUint32(12, dataTable, true);
    view.setUint32(16, keys.length, true);
    let keyAt = 0;
    let dataAt = 0;
    keys.forEach((_, i) => {
        const key = keyBytes[i];
        const value = data[i];
        guard(key && value, 'unreachable');
        const entry = 20 + 16 * i;
        view.setUint16(entry, keyAt, true);
        view.setUint16(entry + 2, value.format, true);
        view.setUint32(entry + 4, value.bytes.length, true);
        view.setUint32(entry + 8, value.max, true);
        view.setUint32(entry + 12, dataAt, true);
        out.set(key, keyTable + keyAt);
        out.set(value.bytes, dataTable + dataAt);
        keyAt += key.length;
        dataAt += value.max;
    });
    return out;
}

/** A game's PARAM.SFO, as a disc game's PS3_GAME/PARAM.SFO has it. */
export function fakePs3GameSfo(titleId = 'TEST00001', appVersion = '01.02'): Uint8Array {
    return fakeParamSfo({
        APP_VER: appVersion,
        CATEGORY: 'DG',
        PARENTAL_LEVEL: 5,
        TITLE: 'Test Game',
        TITLE_ID: titleId,
        VERSION: '01.00',
    });
}

interface GuestBlock {
    /** where its bytes start in the guest; below 0 for a mapping that starts before the view */
    guest: bigint;
    bytes: Uint8Array;
    /** where they are in the reservation's memfd */
    fileOffset: bigint;
}

export interface FakeRpcs3Options {
    /** the host address of each reservation's first view (its writable mirror is 4 GiB above) */
    bases?: readonly bigint[];
    /** how far before the executable its mapping starts (0 when it starts at guest 0x10000) */
    lead?: number;
    /** whether the first view's page holding the executable is readable (`r--s`) or not (`---s`) */
    firstViewReadable?: boolean;
    /** the first view mapped from another memfd than the mirror */
    firstViewBacking?: 'same' | 'other';
}

/**
 * An RPCS3 process: each reservation's guest memory in two views 4 GiB apart, mapped (as shared
 * memory) only where the guest has allocated. Blocks allocated later are seen after
 * refreshMappings, as a /proc/<pid>/maps read is.
 */
export class FakeRpcs3 implements ProcessMemory {
    private readonly blocks: GuestBlock[] = [];
    private visible: GuestBlock[] = [];
    private nextFileOffset = 0n;
    refreshes = 0;

    constructor(private readonly options: FakeRpcs3Options = {}) {
        const lead = options.lead ?? 0;
        const elf = new Uint8Array(lead + 0x1000);
        elf.set(fakePs3Elf(), lead);
        this.allocate(PS3_ELF_ADDRESS - BigInt(lead), elf);
        this.refreshMappings();
        this.refreshes = 0;
    }

    /** Guest memory the game allocates: mapped at the next refreshMappings. */
    allocate(guest: bigint, bytes: Uint8Array): void {
        this.blocks.push({ guest, bytes, fileOffset: this.nextFileOffset });
        this.nextFileOffset += BigInt(bytes.length);
    }

    refreshMappings(): void {
        this.refreshes++;
        this.visible = [...this.blocks];
    }

    private views(): Array<MemoryRegion & { bytes: Uint8Array; readable: boolean }> {
        const bases = this.options.bases ?? [0x3_0000_0000n];
        return bases.flatMap((base, i) =>
            this.visible.flatMap(block => {
                const view = (start: bigint, id: string, readable: boolean) => ({
                    start: start + block.guest,
                    end: start + block.guest + BigInt(block.bytes.length),
                    shared: { id, fileOffset: block.fileOffset },
                    bytes: block.bytes,
                    readable,
                });
                const memfd = `0:${100 + i}`;
                const first = this.options.firstViewBacking === 'other' ? `0:${900 + i}` : memfd;
                return [
                    view(base, first, this.options.firstViewReadable ?? true),
                    view(base + PS3_RESERVATION_BYTES, memfd, true),
                ];
            }),
        );
    }

    regions(): MemoryRegion[] {
        return this.views()
            .filter(v => v.readable)
            .map(({ start, end, shared }) => ({ start, end, shared }));
    }

    read(address: bigint, byteLength: number): Uint8Array | null {
        const end = address + BigInt(byteLength);
        const view = this.views().find(v => v.readable && address >= v.start && end <= v.end);
        if (!view) return null;
        const at = Number(address - view.start);
        return view.bytes.slice(at, at + byteLength);
    }
}
