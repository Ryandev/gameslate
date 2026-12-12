import type { ProcessMemory } from '../../common/console-memory.js';
import {
    PSX_EXE_HEADER_BYTES,
    PSX_ISO_SECTOR_BYTES,
    PSX_RAM_BYTES,
    PSX_RAW_SECTOR_BYTES,
} from '../psx-disc.js';

export function fakePsxImage(opts?: {
    /** raw 2352-byte Mode 2 Form 1 (the default) or Mode 1 sectors, or a 2048-byte `.iso` */
    sectors?: 'mode2' | 'mode1' | 'iso';
    bootPath?: string;
    loadAddress?: number;
}): { image: Uint8Array; exe: Uint8Array } {
    const sectors = opts?.sectors ?? 'mode2';
    const raw = sectors !== 'iso';
    const stride = raw ? PSX_RAW_SECTOR_BYTES : PSX_ISO_SECTOR_BYTES;
    const dataOff = sectors === 'mode2' ? 24 : sectors === 'mode1' ? 16 : 0;
    const image = new Uint8Array(64 * stride);
    const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));

    const putSector = (lba: number, payload: Uint8Array) => {
        if (raw) {
            const base = lba * stride;
            image[base] = 0x00;
            image.fill(0xff, base + 1, base + 11);
            image[base + 11] = 0x00;
            image[base + 15] = sectors === 'mode2' ? 0x02 : 0x01;
        }
        image.set(payload.subarray(0, PSX_ISO_SECTOR_BYTES), lba * stride + dataOff);
    };

    const putBytes = (lba: number, data: Uint8Array) => {
        for (let off = 0, s = 0; off < data.length; off += PSX_ISO_SECTOR_BYTES, s++) {
            const sec = new Uint8Array(PSX_ISO_SECTOR_BYTES);
            sec.set(data.subarray(off, Math.min(data.length, off + PSX_ISO_SECTOR_BYTES)));
            putSector(lba + s, sec);
        }
    };

    const pvd = new Uint8Array(PSX_ISO_SECTOR_BYTES);
    pvd[0] = 1;
    pvd.set(ascii('CD001'), 1);
    pvd[6] = 1;
    pvd.fill(0x20, 40, 72);
    pvd.set(ascii('PSXFAKE'), 40);
    const pvdView = new DataView(pvd.buffer);
    pvd[156] = 34;
    pvdView.setUint32(156 + 2, 18, true);
    pvdView.setUint32(156 + 10, PSX_ISO_SECTOR_BYTES, true);
    pvd[156 + 25] = 2;
    pvd[156 + 32] = 1;
    putSector(16, pvd);

    const boot = opts?.bootPath ?? 'SLUS_010.41;1';
    const sys = ascii(`BOOT = cdrom:\\${boot}\r\nTCB = 4\r\nEVENT = 16\r\nSTACK = 801fe000\r\n`);
    putBytes(20, sys);

    const exe = new Uint8Array(0x2800);
    exe.set(ascii('PS-X EXE'), 0);
    const exeView = new DataView(exe.buffer);
    exeView.setUint32(0x10, 0x80010008, true);
    exeView.setUint32(0x18, opts?.loadAddress ?? 0x80010000, true);
    exeView.setUint32(0x1c, 0x2000, true);
    for (let i = PSX_EXE_HEADER_BYTES; i < exe.length; i++) {
        exe[i] = (Math.imul(i, 0x9e3779b1) >>> 21) & 0xff;
    }
    putBytes(22, exe);

    const root = new Uint8Array(PSX_ISO_SECTOR_BYTES);
    const rootView = new DataView(root.buffer);
    let cursor = 0;
    const addEntry = (name: string, lba: number, size: number, isDir = false) => {
        const nb = ascii(name);
        const len = 33 + nb.length + ((33 + nb.length) % 2);
        root[cursor] = len;
        rootView.setUint32(cursor + 2, lba, true);
        rootView.setUint32(cursor + 10, size, true);
        root[cursor + 25] = isDir ? 2 : 0;
        root[cursor + 32] = nb.length;
        root.set(nb, cursor + 33);
        cursor += len;
    };
    addEntry('\x00', 18, PSX_ISO_SECTOR_BYTES, true);
    addEntry('\x01', 18, PSX_ISO_SECTOR_BYTES, true);
    addEntry('SYSTEM.CNF;1', 20, sys.length);
    addEntry(boot, 22, exe.length);
    putSector(18, root);

    return { image, exe };
}

export function sliceReaderOf(image: Uint8Array) {
    return (offset: number, length: number) =>
        offset >= 0 && offset + length <= image.length
            ? image.subarray(offset, offset + length)
            : null;
}

/** The exception vector the BIOS kernel installs at 0x80 before a game runs (little-endian
 * `lui k0, 0; addiu k0, k0, 0x0c80; jr k0; nop`). */
export const PSX_KERNEL_VECTOR = Uint8Array.from([
    0x00, 0x00, 0x1a, 0x3c, 0x80, 0x0c, 0x5a, 0x27, 0x08, 0x00, 0x40, 0x03, 0x00, 0x00, 0x00, 0x00,
]);

export function fakePsxEmulator(exe: Uint8Array, regionStart = 0x7f1ca0000000n, ramOffset = 0) {
    const buf = new Uint8Array(ramOffset + PSX_RAM_BYTES);
    const loadOff =
        new DataView(exe.buffer, exe.byteOffset, exe.byteLength).getUint32(0x18, true) & 0x1fffff;
    buf.set(exe.subarray(PSX_EXE_HEADER_BYTES), ramOffset + loadOff);
    buf.set(PSX_KERNEL_VECTOR, ramOffset + 0x80);
    const mem: ProcessMemory & { ram: Uint8Array } = {
        ram: buf,
        regions: () => [{ start: regionStart, end: regionStart + BigInt(buf.length) }],
        read: (address, length) => {
            const at = Number(address - regionStart);
            return at >= 0 && at + length <= buf.length ? buf.subarray(at, at + length) : null;
        },
    };
    return mem;
}
