import type { MemoryRegion, ProcessMemory } from '../../common/console-memory.js';
import { XDVDFS_SECTOR_BYTES } from '../xdvdfs.js';

/* A hand-made Xenia process and Xbox 360 disc for tests: no game data. */

export interface FakeXexOptions {
    titleId?: number;
    mediaId?: number;
    version?: number;
    discNumber?: number;
    discCount?: number;
    /** the image base optional header; null leaves it out (the security info's is read) */
    imageBase?: number | null;
    /** the security info's load address */
    loadAddress?: number;
    peChecksum?: number;
    peTimestamp?: number;
    /** leave out the execution info or the checksum and timestamp */
    withoutExecutionInfo?: boolean;
    withoutChecksum?: boolean;
    /** the header's own size field (its length is this too) */
    headerBytes?: number;
}

export const FAKE_TITLE_ID = 0x54455354;
export const FAKE_MEDIA_ID = 0x0badf00d;
export const FAKE_PE_CHECKSUM = 0x0012abcd;
export const FAKE_PE_TIMESTAMP = 0x4909cb82;
export const FAKE_IMAGE_BASE = 0x82000000;
export const FAKE_BUILD_ID = '54455354.0BADF00D';

const XEX_DEFAULTS = {
    titleId: FAKE_TITLE_ID,
    mediaId: FAKE_MEDIA_ID,
    version: 0x20003000,
    discNumber: 1,
    discCount: 1,
    loadAddress: FAKE_IMAGE_BASE,
    peChecksum: FAKE_PE_CHECKSUM,
    peTimestamp: FAKE_PE_TIMESTAMP,
    headerBytes: 0x400,
};
const EXEC_AT = 0x200;
const STAMP_AT = 0x220;
const SECURITY_AT = 0x2e0;

/* the optional headers a fake XEX names: key and value (data, or its offset) */
function fakeOptionalHeaders(o: FakeXexOptions): [number, number][] {
    const opt: [number, number][] = [];
    if (!o.withoutExecutionInfo) opt.push([0x00040006, EXEC_AT]);
    if (o.imageBase !== null) opt.push([0x00010201, o.imageBase ?? FAKE_IMAGE_BASE]);
    if (!o.withoutChecksum) opt.push([0x00018002, STAMP_AT]);
    /* one the reader has no use for: the entry point */
    opt.push([0x00010100, 0x82001000]);
    return opt;
}

/** An XEX2 header as a disc's `default.xex` starts: its optional headers, the execution info and
 * the PE image's checksum and timestamp, and a security info with a load address. */
export function fakeXexHeader(options: FakeXexOptions = {}): Uint8Array {
    const o = { ...XEX_DEFAULTS, ...options };
    const out = new Uint8Array(o.headerBytes);
    const view = new DataView(out.buffer);
    const opt = fakeOptionalHeaders(options);
    view.setUint32(0, 0x58455832, false);
    view.setUint32(0x04, 1, false);
    view.setUint32(0x08, o.headerBytes, false);
    view.setUint32(0x10, SECURITY_AT, false);
    view.setUint32(0x14, opt.length, false);
    opt.forEach(([key, value], i) => {
        view.setUint32(0x18 + i * 8, key, false);
        view.setUint32(0x1c + i * 8, value, false);
    });
    if (o.headerBytes >= SECURITY_AT + 0x114)
        view.setUint32(SECURITY_AT + 0x110, o.loadAddress, false);
    if (o.headerBytes >= STAMP_AT + 8) {
        view.setUint32(EXEC_AT, o.mediaId, false);
        view.setUint32(EXEC_AT + 4, o.version, false);
        view.setUint32(EXEC_AT + 8, o.version, false);
        view.setUint32(EXEC_AT + 12, o.titleId, false);
        view.setUint8(EXEC_AT + 18, o.discNumber);
        view.setUint8(EXEC_AT + 19, o.discCount);
        view.setUint32(STAMP_AT, o.peChecksum, false);
        view.setUint32(STAMP_AT + 4, o.peTimestamp, false);
    }
    return out;
}

export interface FakeIsoEntry {
    name: string;
    bytes: Uint8Array;
}

/**
 * An XDVDFS image: the volume descriptor 32 sectors into the partition, a root folder whose
 * binary tree holds `entries` (the first is the tree's root, the next its left child, the one
 * after its right child), and each file's bytes in its own sectors.
 */
export function fakeXbox360Iso(
    entries: readonly FakeIsoEntry[] = [
        { name: 'media', bytes: new Uint8Array(16) },
        { name: 'AUDIO', bytes: new Uint8Array(16) },
        { name: 'default.xex', bytes: fakeXexHeader() },
    ],
    { partition = 0, magic = 'MICROSOFT*XBOX*MEDIA' } = {},
): Uint8Array {
    const ROOT_SECTOR = 40;
    const sectors = (n: number) => Math.ceil(n / XDVDFS_SECTOR_BYTES);
    /* each entry's place in the folder, 4-byte aligned */
    const places: number[] = [];
    let tableBytes = 0;
    for (const e of entries) {
        places.push(tableBytes);
        tableBytes += Math.ceil((14 + e.name.length) / 4) * 4;
    }
    let nextSector = ROOT_SECTOR + sectors(tableBytes);
    const fileSectors = entries.map(e => {
        const at = nextSector;
        nextSector += Math.max(1, sectors(e.bytes.length));
        return at;
    });
    const out = new Uint8Array(partition + nextSector * XDVDFS_SECTOR_BYTES);
    const view = new DataView(out.buffer);
    const vd = partition + 32 * XDVDFS_SECTOR_BYTES;
    out.set(
        [...magic].map(c => c.charCodeAt(0)),
        vd,
    );
    view.setUint32(vd + 20, ROOT_SECTOR, true);
    view.setUint32(vd + 24, tableBytes, true);
    const table = partition + ROOT_SECTOR * XDVDFS_SECTOR_BYTES;
    entries.forEach((e, i) => {
        const at = table + (places[i] ?? 0);
        const left = places[2 * i + 1];
        const right = places[2 * i + 2];
        view.setUint16(at, left === undefined ? 0 : left / 4, true);
        view.setUint16(at + 2, right === undefined ? 0 : right / 4, true);
        view.setUint32(at + 4, fileSectors[i] ?? 0, true);
        view.setUint32(at + 8, e.bytes.length, true);
        view.setUint8(at + 12, e.name.includes('.') ? 0x80 : 0x10);
        view.setUint8(at + 13, e.name.length);
        out.set(
            [...e.name].map(c => c.charCodeAt(0)),
            at + 14,
        );
        out.set(e.bytes, partition + (fileSectors[i] ?? 0) * XDVDFS_SECTOR_BYTES);
    });
    return out;
}

/** A PE image's first bytes, as Xenia loads it at the executable's base: the DOS header and its
 * e_lfanew, then the PE signature, file header (TimeDateStamp) and optional header (CheckSum). */
export function fakePeHead(
    checksum = FAKE_PE_CHECKSUM,
    timestamp = FAKE_PE_TIMESTAMP,
    { lfanew = 0x120 } = {},
): Uint8Array {
    const out = new Uint8Array(0x400);
    const view = new DataView(out.buffer);
    out.set([0x4d, 0x5a]);
    view.setUint32(0x3c, lfanew, true);
    if (lfanew + 0x60 <= out.length) {
        view.setUint32(lfanew, 0x00004550, true);
        view.setUint32(lfanew + 8, timestamp, true);
        view.setUint32(lfanew + 24 + 64, checksum, true);
    }
    return out;
}

/* Xenia's file mapping: 4 GiB of guest virtual space, then 512 MiB of physical memory */
const PHYSICAL_FILE_OFFSET = 0x1_0000_0000n;

export interface FakeXeniaOptions {
    /** one Xenia guest per entry, its views at that host address */
    bases?: readonly bigint[];
    /** what the executable's load address holds (null: nothing loaded yet) */
    peHead?: Uint8Array | null;
    imageBase?: number;
}

interface View extends MemoryRegion {
    shared: { id: string; fileOffset: bigint; path: string };
}

/**
 * A Xenia process under Wine: for each guest, views of one memfd as Memory::MapViews makes them
 * (a low virtual view, the executable's 64 KiB view, its 4 KiB alias 0x10000000 up, the 0xA0000000
 * and 0xE0000000 physical views), and, as Wine has, other memfd mappings, and a copy of the PE
 * header in a private heap mapping.
 */
export class FakeXenia implements ProcessMemory {
    /** each memfd's bytes by file offset, written with `poke` */
    private readonly files = new Map<string, Map<bigint, number>>();
    private readonly views: View[] = [];
    private readonly heap: { start: bigint; bytes: Uint8Array };

    constructor(options: FakeXeniaOptions = {}) {
        const imageBase = BigInt(options.imageBase ?? FAKE_IMAGE_BASE);
        const pe = options.peHead === undefined ? fakePeHead() : options.peHead;
        (options.bases ?? [0x2_0000_0000n]).forEach((base, i) => {
            const id = `00:01:${9725 + i}`;
            const path = '/memfd:wine-mapping (deleted)';
            const view = (guest: bigint, fileOffset: bigint, length: bigint) =>
                this.views.push({
                    start: base + guest,
                    end: base + guest + length,
                    shared: { id, fileOffset, path },
                });
            view(0x10000n, 0x10000n, 0x10000n);
            view(0x4000_0000n, 0x4000_0000n, 0x10_0000n);
            view(imageBase, imageBase, 0x10_0000n);
            view(imageBase + 0x1000_0000n, imageBase, 0x10_0000n);
            view(0xa000_0000n, PHYSICAL_FILE_OFFSET, 0x10_0000n);
            /* the 0xE0000000 view maps the same physical memory, 0x1000 further on for the guest */
            view(0xe000_0000n, PHYSICAL_FILE_OFFSET, 0x10_0000n);
            if (pe) this.pokeFile(id, imageBase, pe);
        });
        /* another Wine section, its file offset 0 at a low address */
        this.views.push({
            start: 0x7ffe_0000n,
            end: 0x7ffe_1000n,
            shared: { id: '00:01:815', fileOffset: 0n, path: '/memfd:wine-mapping (deleted)' },
        });
        this.heap = { start: 0x1_4100_0000n, bytes: new Uint8Array(0x1000) };
        if (pe) this.heap.bytes.set(pe.subarray(0, 0x200));
    }

    /** writes `bytes` into the memory behind guest `id`'s file, at `fileOffset` */
    pokeFile(id: string, fileOffset: bigint, bytes: Uint8Array): void {
        const file = this.files.get(id) ?? new Map<bigint, number>();
        this.files.set(id, file);
        bytes.forEach((b, i) => file.set(fileOffset + BigInt(i), b));
    }

    /** the first guest's memfd id */
    get firstId(): string {
        return this.views[0]?.shared.id ?? '';
    }

    regions(): MemoryRegion[] {
        return [
            ...this.views.map(({ start, end, shared }) => ({ start, end, shared })),
            { start: this.heap.start, end: this.heap.start + BigInt(this.heap.bytes.length) },
        ];
    }

    read(address: bigint, byteLength: number): Uint8Array | null {
        const end = address + BigInt(byteLength);
        if (address >= this.heap.start && end <= this.heap.start + BigInt(this.heap.bytes.length)) {
            const at = Number(address - this.heap.start);
            return this.heap.bytes.slice(at, at + byteLength);
        }
        const view = this.views.find(v => address >= v.start && end <= v.end);
        if (!view) return null;
        const file = this.files.get(view.shared.id);
        const from = view.shared.fileOffset + (address - view.start);
        return Uint8Array.from({ length: byteLength }, (_, i) => file?.get(from + BigInt(i)) ?? 0);
    }
}
