/*
 * An Xbox 360 disc image's file system (XDVDFS, "XISO"), enough to find the game's executable,
 * `default.xex`, in its root folder. The volume descriptor sits 32 sectors into the game
 * partition, which starts where the disc's format puts it: at 0 in a rebuilt image, at 0xFD90000
 * on an XGD2 disc, 0x2080000 on XGD3 (Xenia's src/xenia/vfs/devices/disc_image_device.cc tries
 * these; an original Xbox's XGD1 partition isn't one Xenia runs). A folder is a binary tree of
 * entries; every number is little-endian.
 */

import { guard } from '@mabelguide/sdk';

export const XDVDFS_SECTOR_BYTES = 2048;
/** Where the game partition can start, in the order they're tried: Xenia's own list and order
 * (`likely_offsets`, src/xenia/vfs/devices/disc_image_device.cc), so the disc read is Xenia's. */
export const XDVDFS_PARTITION_OFFSETS = [0, 0xfb20, 0x20600, 0x2080000, 0xfd90000] as const;
const VOLUME_DESCRIPTOR_SECTOR = 32;
const MAGIC = 'MICROSOFT*XBOX*MEDIA';
const VOLUME_DESCRIPTOR_BYTES = 28;
/* a root folder of a few hundred entries is a few KB; more is not a folder */
const ROOT_MAX_BYTES = 1024 * 1024;
const ENTRY_HEAD_BYTES = 14;
/* an entry offset of 0xffff ends a tree branch */
const NO_ENTRY = 0xffff;

/** Bytes of the image from `offset`: fewer past its end. */
export type ReadAt = (offset: number, length: number) => Uint8Array;

/** Where a file sits in the image. */
export interface XdvdfsFile {
    offset: number;
    size: number;
}

/** Where the game partition starts; null when the image has no XDVDFS volume. */
export function findXdvdfsPartition(readAt: ReadAt): number | null {
    for (const partition of XDVDFS_PARTITION_OFFSETS) {
        const magic = readAt(
            partition + VOLUME_DESCRIPTOR_SECTOR * XDVDFS_SECTOR_BYTES,
            MAGIC.length,
        );
        if (String.fromCharCode(...magic) === MAGIC) return partition;
    }
    return null;
}

/**
 * Where the root folder's `name` (any case) is; null when it has none. Throws when the volume's
 * root folder runs past the image or past the size a folder can have.
 */
export function findXdvdfsRootFile(
    readAt: ReadAt,
    partition: number,
    name: string,
): XdvdfsFile | null {
    const descriptor = readAt(
        partition + VOLUME_DESCRIPTOR_SECTOR * XDVDFS_SECTOR_BYTES,
        VOLUME_DESCRIPTOR_BYTES,
    );
    const view = new DataView(descriptor.buffer, descriptor.byteOffset, descriptor.byteLength);
    const rootSector = view.getUint32(20, true);
    const rootBytes = view.getUint32(24, true);
    guard(
        !(rootBytes > ROOT_MAX_BYTES),
        `an Xbox disc whose root folder says it is ${rootBytes} bytes long`,
    );
    const root = readAt(partition + rootSector * XDVDFS_SECTOR_BYTES, rootBytes);
    guard(root.length >= rootBytes, "an Xbox disc whose root folder runs past the image's end");
    const table = new DataView(root.buffer, root.byteOffset, root.byteLength);
    const wanted = name.toLowerCase();
    /* every entry the tree reaches, each once: a looping tree can't hang the scan */
    const seen = new Set<number>();
    const queue = [0];
    for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
        if (seen.has(at) || at + ENTRY_HEAD_BYTES > root.length) continue;
        seen.add(at);
        const left = table.getUint16(at, true);
        const right = table.getUint16(at + 2, true);
        const nameBytes = table.getUint8(at + 13);
        const entryName = String.fromCharCode(
            ...root.subarray(at + ENTRY_HEAD_BYTES, at + ENTRY_HEAD_BYTES + nameBytes),
        );
        if (entryName.toLowerCase() === wanted) {
            return {
                offset: partition + table.getUint32(at + 4, true) * XDVDFS_SECTOR_BYTES,
                size: table.getUint32(at + 8, true),
            };
        }
        for (const next of [left, right]) if (next !== 0 && next !== NO_ENTRY) queue.push(next * 4);
    }
    return null;
}
